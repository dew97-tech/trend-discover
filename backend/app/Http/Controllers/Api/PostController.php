<?php

namespace App\Http\Controllers\Api;

use App\Enums\PostStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\PostFilterRequest;
use App\Http\Requests\UpdatePostRequest;
use App\Http\Resources\PostResource;
use App\Jobs\GenerateHashtagsJob;
use App\Jobs\GeneratePostJob;
use App\Models\ContentPost;
use App\Repositories\Contracts\ContentPostRepositoryInterface;
use App\Services\AI\PostSpec;
use App\Services\ContentPostService;
use App\Support\Hashtags;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class PostController extends Controller
{
    public function __construct(private readonly ContentPostRepositoryInterface $posts) {}

    public function index(PostFilterRequest $request): AnonymousResourceCollection
    {
        return PostResource::collection(
            $this->posts->filterPaginated(
                $request->filters(),
                max(1, min(50, (int) $request->input('per_page', 20))),
            ),
        );
    }

    /**
     * Posts grouped under their trend — the Studio's working view.
     */
    public function grouped(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['nullable', 'string'],
            'format' => ['nullable', 'string'],
            'search' => ['nullable', 'string', 'max:255'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:25'],
        ]);

        $page = $this->posts->groupedByTrend(
            $validated,
            (int) ($validated['per_page'] ?? 10),
        );

        return response()->json([
            'data' => collect($page->items())->map(fn ($trend) => [
                'trend' => [
                    'id' => $trend->id,
                    'title' => $trend->title,
                    'origin' => $trend->origin,
                    'category' => $trend->category?->only(['id', 'name', 'slug']),
                    'trend_score' => (float) $trend->trend_score,
                    'focus_score' => (float) $trend->focus_score,
                    'hack_style' => (bool) ($trend->metrics['hack_style'] ?? false),
                    'deleted' => $trend->trashed(),
                ],
                'post_count' => (int) $trend->post_count,
                'latest_at' => $trend->latest_post_at
                    ? \Illuminate\Support\Carbon::parse($trend->latest_post_at)->toIso8601String()
                    : null,
                'posts' => PostResource::collection($trend->posts)->resolve(),
            ])->all(),
            'next_cursor' => $page->nextCursor()?->encode(),
        ]);
    }

    public function show(int $id): PostResource
    {
        $post = ContentPost::query()
            ->with([
                'trend' => fn ($q) => $q->withTrashed()->select(['id', 'title', 'origin', 'source_url']),
                'versions:id,content_post_id,version,created_by,created_at',
            ])
            ->withCount('versions')
            ->find($id);

        abort_unless($post !== null, 404);

        return new PostResource($post);
    }

    public function update(UpdatePostRequest $request, int $id): PostResource
    {
        $post = ContentPost::query()->find($id);
        abort_unless($post !== null, 404);

        $attributes = [
            'title' => $request->input('title', $post->title),
            'hook' => $request->input('hook', $post->hook),
            'body' => $request->input('body'),
            'word_count' => str_word_count((string) $request->input('body')),
        ];

        if ($request->has('hashtags')) {
            $tags = Hashtags::sanitize($request->input('hashtags', []));
            $attributes['hashtags'] = $tags === [] ? null : $tags;
        }

        // Every user save creates an immutable version snapshot.
        $post->forceFill($attributes)->save();

        $this->posts->saveNewVersion($post->fresh(), 'user');

        return new PostResource($post->fresh(['trend:id,title,origin,source_url'])->loadCount('versions'));
    }

    /**
     * Queues AI hashtag selection for a post that has none (or wants new ones).
     */
    public function generateHashtags(int $id): JsonResponse
    {
        $post = ContentPost::query()->find($id);
        abort_unless($post !== null, 404);

        GenerateHashtagsJob::dispatch($post->id);

        return response()->json(['message' => 'Hashtag generation queued.'], 202);
    }

    /**
     * Status transitions, including publishing. Marking `published` stamps the
     * publish date and syncs the trend; leaving it clears the stamp.
     */
    public function updateStatus(Request $request, int $id, ContentPostService $service): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'string', 'in:draft,review,ready,published,archived'],
            'channel' => ['nullable', 'string', 'max:32'],
        ]);

        $post = ContentPost::query()->find($id);
        abort_unless($post !== null, 404);

        $status = PostStatus::from($validated['status']);

        $post = $service->changeStatus($post, $status, $validated['channel'] ?? null);

        return response()->json([
            'message' => $status === \App\Enums\PostStatus::Published
                ? 'Marked as posted.'
                : "Post moved to {$status->label()}.",
            'data' => new PostResource($post->fresh(['trend:id,title,origin,source_url'])->loadCount('versions')),
        ]);
    }

    /** Changes the status of several posts, or deletes them. */
    public function bulk(Request $request, ContentPostService $service): JsonResponse
    {
        $validated = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct'],
            'action' => ['required', 'in:status,delete'],
            'status' => ['required_if:action,status', 'string', 'in:draft,review,ready,published,archived'],
        ]);

        $posts = ContentPost::query()->whereKey($validated['ids'])->get();

        // Already gone or already there is not an error when acting on many.
        if ($validated['action'] === 'delete') {
            $posts->each(fn (ContentPost $post) => $service->delete($post));
            $done = $posts->count();
            $undo = [];
        } else {
            $status = \App\Enums\PostStatus::from($validated['status']);
            $posts = $posts->reject(fn (ContentPost $post) => $post->status === $status);
            // Leaving "posted" clears the date, so undo needs to know it.
            $undo = $posts->map(fn (ContentPost $post) => [
                'id' => $post->id,
                'status' => $post->status->value,
                'published_at' => $post->published_at?->toIso8601String(),
            ])->values()->all();
            $done = $posts
                ->each(fn (ContentPost $post) => $service->changeStatus($post, $status))
                ->count();
        }

        return response()->json([
            'changed' => $done,
            'undo' => $undo,
            'message' => ($done === 1 ? '1 post ' : "{$done} posts ").match (true) {
                $validated['action'] === 'delete' => 'deleted.',
                $validated['status'] === 'published' => 'marked as posted.',
                $validated['status'] === 'archived' => 'archived.',
                default => 'moved to '.$status->label().'.',
            },
        ]);
    }

    /** Puts posts back as they were, from the `undo` list that bulk() returned. */
    public function undoBulk(Request $request, ContentPostService $service): JsonResponse
    {
        $validated = $request->validate([
            'posts' => ['required', 'array', 'min:1', 'max:100'],
            'posts.*.id' => ['required', 'integer', 'distinct'],
            'posts.*.status' => ['required', Rule::enum(PostStatus::class)],
            'posts.*.published_at' => ['nullable', 'date', 'before_or_equal:now'],
        ]);

        $before = collect($validated['posts'])->keyBy('id');

        ContentPost::query()->whereKey($before->keys())->get()->each(function (ContentPost $post) use ($before, $service): void {
            $service->changeStatus($post, PostStatus::from($before[$post->id]['status']));

            if ($post->status === PostStatus::Published && ($at = $before[$post->id]['published_at'] ?? null)) {
                $post->forceFill(['published_at' => Carbon::parse($at)->utc()])->save();
            }
        });

        return response()->json(['message' => 'Undone.']);
    }

    /**
     * Permanent delete — versions and image rows cascade, stored files purge.
     */
    public function destroy(int $id, ContentPostService $service): JsonResponse
    {
        $post = ContentPost::query()->find($id);
        abort_unless($post !== null, 404);

        $service->delete($post);

        return response()->json(['message' => 'Post deleted.']);
    }

    /**
     * Deletes every variant generated for one trend.
     */
    public function destroyByTrend(Request $request, ContentPostService $service): JsonResponse
    {
        $validated = $request->validate([
            'trend_id' => ['required', 'integer', 'exists:trends,id'],
        ]);

        $deleted = $service->deleteForTrend((int) $validated['trend_id']);

        return response()->json([
            'message' => $deleted === 1 ? '1 variant deleted.' : "{$deleted} variants deleted.",
            'deleted' => $deleted,
        ]);
    }

    public function regenerate(int $id): JsonResponse
    {
        $post = ContentPost::query()->with('trend')->find($id);
        abort_unless($post !== null, 404);

        $spec = new PostSpec(
            format: $post->format,
            tone: (string) $post->tone,
            angle: $post->angle,
        );

        $queued = \App\Support\UniqueJobDispatcher::dispatch(
            new GeneratePostJob($post->trend_id, $spec, force: true),
        );

        if (! $queued) {
            return response()->json([
                'message' => 'An identical generation is already queued for this post — wait for it to finish.',
            ], 409);
        }

        return response()->json(['message' => 'Regeneration queued.'], 202);
    }
}
