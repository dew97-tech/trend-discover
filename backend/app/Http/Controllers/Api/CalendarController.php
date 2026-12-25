<?php

namespace App\Http\Controllers\Api;

use App\Enums\PostStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\PostResource;
use App\Models\ContentPost;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class CalendarController extends Controller
{
    private const MAX_DAYS = 62;

    private const UNPLANNED_LIMIT = 50;

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $from = Carbon::parse($validated['from']);
        $to = Carbon::parse($validated['to']);
        abort_if($from->diffInDays($to) > self::MAX_DAYS, 422, 'Ask for at most two months at a time.');

        return response()->json([
            'planned' => $this->list(fn (Builder $q) => $q
                ->whereNot('status', PostStatus::Published)
                ->whereDate('planned_for', '>=', $from)
                ->whereDate('planned_for', '<=', $to)
                ->orderBy('planned_for')),
            // A day wider, because the browser places posts by its own time zone.
            'posted' => $this->list(fn (Builder $q) => $q
                ->where('status', PostStatus::Published)
                ->whereBetween('published_at', [$from->copy()->subDay(), $to->copy()->addDays(2)])
                ->orderBy('published_at')),
            'unplanned' => $this->list(fn (Builder $q) => $q
                ->whereIn('status', [PostStatus::Ready, PostStatus::Review])
                ->whereNull('planned_for')
                ->orderByDesc('updated_at')
                ->limit(self::UNPLANNED_LIMIT)),
        ]);
    }

    public function plan(Request $request, ContentPost $post): JsonResponse
    {
        $validated = $request->validate(['planned_for' => ['present', 'nullable', 'date_format:Y-m-d']]);

        $post->update(['planned_for' => $validated['planned_for']]);

        return response()->json([
            'message' => $validated['planned_for'] === null ? 'Taken off the calendar.' : 'Planned.',
            'data' => new PostResource($post->fresh(['trend:id,title,origin,source_url'])->loadCount('versions')),
        ]);
    }

    private function list(\Closure $limit): array
    {
        return $limit(ContentPost::query()->whereNot('status', PostStatus::Archived))
            ->orderBy('id')
            ->get(['id', 'title', 'hook', 'status', 'format', 'planned_for', 'published_at'])
            ->map(fn (ContentPost $post) => [
                'id' => $post->id,
                'title' => $post->hook ?: $post->title,
                'status' => $post->status->value,
                'format' => $post->format,
                'planned_for' => $post->planned_for?->toDateString(),
                'published_at' => $post->published_at?->toIso8601String(),
            ])
            ->all();
    }
}
