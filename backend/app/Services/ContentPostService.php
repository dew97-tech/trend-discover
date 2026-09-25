<?php

namespace App\Services;

use App\Enums\PostStatus;
use App\Enums\TrendWorkflowStatus;
use App\Models\ContentPost;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Post lifecycle operations with side effects the repositories should not own
 * (storage cleanup, pipeline logging, bulk deletes, publishing state).
 */
class ContentPostService
{
    /**
     * Changes a post's status. Setting `published` stamps the publish date and
     * marks its trend posted; leaving `published` clears the stamp and restores
     * the trend to Ready when no other published post remains.
     */
    public function changeStatus(ContentPost $post, PostStatus $status, ?string $channel = 'linkedin'): ContentPost
    {
        DB::transaction(function () use ($post, $status, $channel): void {
            $attributes = ['status' => $status->value];

            if ($status === PostStatus::Published) {
                $attributes['published_at'] = $post->published_at ?? now();
                $attributes['published_channel'] = $post->published_channel ?? ($channel ?? 'linkedin');
            } elseif ($post->status === PostStatus::Published) {
                // Leaving posted: clear the publish stamp.
                $attributes['published_at'] = null;
                $attributes['published_channel'] = null;
            }

            $post->forceFill($attributes)->save();

            $this->syncTrendWorkflowStatus($post->fresh(), $status);
        });

        Log::channel('pipeline')->info('[ContentPostService] post status changed', [
            'post_id' => $post->id,
            'trend_id' => $post->trend_id,
            'status' => $status->value,
            'published_at' => $post->fresh()->published_at?->toIso8601String(),
        ]);

        return $post->refresh();
    }

    /**
     * A trend is "posted" once one of its posts is published. On unpublish it
     * goes back to Ready only when no published post remains. Soft-deleted
     * trends are skipped — status changes must never fail because of cleanup.
     */
    private function syncTrendWorkflowStatus(ContentPost $post, PostStatus $status): void
    {
        $trend = $post->trend;

        if ($trend === null) {
            return;
        }

        if ($status === PostStatus::Published) {
            if ($trend->workflow_status !== TrendWorkflowStatus::Posted) {
                $trend->forceFill(['workflow_status' => TrendWorkflowStatus::Posted->value])->save();
            }

            return;
        }

        if ($trend->workflow_status !== TrendWorkflowStatus::Posted) {
            return;
        }

        $stillPublished = ContentPost::query()
            ->where('trend_id', $trend->id)
            ->where('status', PostStatus::Published->value)
            ->exists();

        if (! $stillPublished) {
            $trend->forceFill(['workflow_status' => TrendWorkflowStatus::Ready->value])->save();
        }
    }

    /**
     * Permanently deletes a post: versions + image rows cascade at the DB
     * level, stored image files are purged from the public disk.
     */
    public function delete(ContentPost $post): void
    {
        $paths = $post->images()
            ->whereNotNull('file_path')
            ->pluck('file_path')
            ->all();

        DB::transaction(fn () => $post->delete());

        if ($paths !== []) {
            Storage::disk('public')->delete($paths);
        }

        Log::channel('pipeline')->info('[ContentPostService] post deleted', [
            'post_id' => $post->id,
            'trend_id' => $post->trend_id,
            'format' => $post->format,
            'tone' => $post->tone,
            'files_purged' => count($paths),
        ]);
    }

    /**
     * Deletes every variant generated for a trend. Returns the count removed.
     */
    public function deleteForTrend(int $trendId): int
    {
        $posts = ContentPost::query()
            ->where('trend_id', $trendId)
            ->get();

        foreach ($posts as $post) {
            $this->delete($post);
        }

        Log::channel('pipeline')->info('[ContentPostService] trend variants deleted', [
            'trend_id' => $trendId,
            'deleted' => $posts->count(),
        ]);

        return $posts->count();
    }
}
