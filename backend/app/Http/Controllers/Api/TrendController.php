<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\TrendFilterRequest;
use App\Http\Requests\UpdateTrendWorkflowStatusRequest;
use App\Http\Resources\TrendResource;
use App\Jobs\CalculateTrendScoreJob;
use App\Jobs\GeneratePostJob;
use App\Models\Category;
use App\Models\SourceItem;
use App\Models\Trend;
use App\Services\AI\PostGenerationService;
use App\Support\FocusTopics;
use App\Models\Technology;
use Illuminate\Support\Facades\Log;
use App\Repositories\Contracts\TrendRepositoryInterface;
use Illuminate\Cache\Repository as CacheRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class TrendController extends Controller
{
    public function __construct(private readonly TrendRepositoryInterface $trends) {}

    public function index(TrendFilterRequest $request): AnonymousResourceCollection
    {
        $page = $this->trends->filterPaginated(
            $request->filters(),
            (int) $request->input('per_page', 25),
        );

        return TrendResource::collection($page);
    }

    public function show(int $id): TrendResource
    {
        $trend = $this->trends->findWithRelations($id);

        abort_unless($trend !== null, 404);

        $trend->load([
            'posts:id,trend_id,status',
            'signals' => fn ($q) => $q
                ->where('type', 'source_coverage')
                ->with('source:id,name')
                ->orderByDesc('detected_at')
                ->limit(20),
        ]);

        $breakdown = $trend->signals()
            ->where('type', 'score_breakdown')
            ->orderByDesc('detected_at')
            ->first()?->value;

        $resource = new TrendResource($trend);
        $resource->additional([
            'why_matters' => $trend->why_matters,
            'score_breakdown' => $breakdown['dimensions'] ?? null,
            'applied_weights' => $breakdown['weights'] ?? null,
            'sources' => $trend->signals->map(fn ($signal) => [
                'source' => $signal->source?->name,
                'title' => $signal->value['title'] ?? null,
                'url' => $signal->value['url'] ?? null,
                'metrics' => $signal->value['metrics'] ?? [],
                'published_at' => $signal->value['published_at'] ?? null,
            ]),
            'post_statuses' => $trend->posts->pluck('status')->all(),
        ]);

        return $resource;
    }

    public function rescore(int $id): JsonResponse
    {
        abort_unless($this->trends->findWithRelations($id) !== null, 404);

        CalculateTrendScoreJob::dispatch($id);

        return response()->json(['message' => "Re-score queued for trend #{$id}."], 202);
    }

    /**
     * Soft delete: hides the trend everywhere, frees its source items for
     * future clustering, keeps generated posts in the library.
     */
    public function destroy(int $id): JsonResponse
    {
        $trend = $this->trends->findWithRelations($id);
        abort_unless($trend !== null, 404);

        \Illuminate\Support\Facades\DB::transaction(function () use ($trend): void {
            // Detach first so items are eligible for fresh clustering. Remember
            // them so that restoring the trend can put them back.
            $items = $trend->sourceItems()->pluck('source_items.id')->all();
            $trend->forceFill(['metrics' => [...($trend->metrics ?? []), 'detached_items' => $items]])->save();
            $trend->sourceItems()->detach();
            $trend->delete();
        });

        Log::channel('pipeline')->info('[TrendController] trend soft-deleted', [
            'trend_id' => $trend->id,
            'title' => (string) str($trend->title)->limit(80),
            'items_freed' => $trend->item_count,
        ]);

        return response()->json([
            'message' => 'Trend deleted. Its source items are free to re-cluster, and it can be restored.',
        ]);
    }

    public function restore(int $id): JsonResponse
    {
        $trend = Trend::withTrashed()->find($id);
        abort_unless($trend !== null, 404);

        if (! $trend->trashed()) {
            return response()->json(['message' => 'Trend is not deleted.']);
        }

        \Illuminate\Support\Facades\DB::transaction(function () use ($trend): void {
            $metrics = $trend->metrics ?? [];
            // Leave out items that have joined another trend in the meantime.
            $free = SourceItem::query()
                ->whereKey($metrics['detached_items'] ?? [])
                ->unclustered()
                ->pluck('id');

            $trend->restore();
            $trend->sourceItems()->syncWithoutDetaching($free);
            unset($metrics['detached_items']);
            $trend->forceFill(['metrics' => $metrics])->save();
        });

        Log::channel('pipeline')->info('[TrendController] trend restored', ['trend_id' => $id]);

        return response()->json(['message' => 'Trend restored.']);
    }

    /**
     * Manual workflow state (draft|ready|posted) — user-owned, never written
     * by the automation lifecycle.
     */
    public function updateWorkflowStatus(UpdateTrendWorkflowStatusRequest $request, int $id): JsonResponse
    {
        $trend = $this->trends->findWithRelations($id);
        abort_unless($trend !== null, 404);

        $trend->forceFill(['workflow_status' => $request->validated('status')])->save();

        Log::channel('pipeline')->info('[TrendController] workflow status changed', [
            'trend_id' => $trend->id,
            'workflow_status' => $trend->workflow_status->value,
        ]);

        return response()->json([
            'message' => 'Trend marked as '.$trend->workflow_status->label().'.',
            'data' => new TrendResource(
                $trend->fresh(['category:id,name,slug', 'technologies:id,name,slug']),
            ),
        ]);
    }

    public function generate(\App\Http\Requests\GeneratePostRequest $request, int $id, PostGenerationService $writer): JsonResponse
    {
        $trend = $this->trends->findWithRelations($id);

        abort_unless($trend !== null, 404);

        $spec = new \App\Services\AI\PostSpec(
            format: $request->string('format')->toString(),
            tone: $request->input('tone', 'technical'),
            angle: $request->input('angle'),
        );

        $force = $request->boolean('force');

        // Say so now. The job checks again, but nobody is watching it.
        if (! $force) {
            if ($writer->limitReached($trend)) {
                return response()->json(['message' => 'This trend already has the most posts allowed. Delete one, or raise the limit in Settings under Usage limits.'], 422);
            }

            // Asking for a style that was used before means wanting another one.
            // Without force the job would find the old post and stop there.
            $force = $trend->posts()
                ->where(['format' => $spec->format, 'tone' => $spec->tone, 'angle' => $spec->angle])
                ->exists();
        }

        $queued = \App\Support\UniqueJobDispatcher::dispatch(new GeneratePostJob($id, $spec, force: $force));

        if (! $queued) {
            Log::channel('pipeline')->warning('[TrendController] generate skipped — identical job already queued', [
                'trend_id' => $id,
                'format' => $spec->format,
                'tone' => $spec->tone,
            ]);

            return response()->json([
                'message' => 'This exact style, voice and angle is already queued — wait for it or change the angle.',
            ], 409);
        }

        return response()->json([
            'message' => 'Post generation queued.',
            'status_url' => "/api/posts?filter[trend_id]={$id}",
        ], 202);
    }

    public function taxonomy(CacheRepository $cache): JsonResponse
    {
        $payload = $cache->remember('taxonomy:categories-technologies', now()->addHours(24), fn () => [
            // Plain arrays only cross the cache boundary — Collections
            // unserialize as __PHP_Incomplete_Class on cache hits.
            'categories' => Category::query()
                ->orderBy('name')
                ->get(['id', 'name', 'slug'])
                ->toArray(),
            'technologies' => Technology::query()
                ->where('is_active', true)
                ->orderBy('name')
                ->get(['id', 'name', 'slug', 'category_id'])
                ->toArray(),
        ]);

        return response()->json([...$payload, 'focus' => FocusTopics::get()]);
    }
}
