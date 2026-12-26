<?php

namespace App\Services\Scheduling;

use App\Enums\ImageType;
use App\Models\ContentImage;
use App\Models\ContentPost;
use App\Models\PostSchedule;
use App\Models\ScheduleImage;
use App\Services\PostExporter;
use App\Support\Hashtags;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Adds a schedule's own tags and image to a freshly written post.
 */
final class ScheduledPostFinisher
{
    public function __construct(
        private readonly PostExporter $exporter,
        private readonly DayPlanner $planner,
    ) {}

    public function finish(ContentPost $post, PostSchedule $schedule): void
    {
        // A retried job gets the same post back; finish it only once.
        if ($post->post_schedule_id !== null) {
            return;
        }

        DB::transaction(function () use ($post, $schedule): void {
            // The schedule's tags come first so the tag limit never drops them.
            $tags = Hashtags::sanitize([...($schedule->hashtags ?? []), ...($post->hashtags ?? [])]);

            $post->forceFill([
                'post_schedule_id' => $schedule->id,
                'hashtags' => $tags === [] ? null : $tags,
            ])->save();

            $this->attachNextImage($post, $schedule);
        });

        if ($schedule->plan_posts) {
            $this->planner->planNextFreeDay($post, $schedule->timezone);
        }

        $this->exporter->export($post);
    }

    /** Images take turns: never used first, then the one used longest ago. */
    private function attachNextImage(ContentPost $post, PostSchedule $schedule): void
    {
        /** @var ScheduleImage|null $image */
        $image = $schedule->images()
            ->orderBy('last_used_at')
            ->orderBy('id')
            ->lockForUpdate()
            ->first();

        if ($image === null) {
            return;
        }

        // Copied, because deleting a post deletes its files.
        $path = "post-images/{$post->id}/".basename($image->file_path);

        if (! Storage::disk('public')->copy($image->file_path, $path)) {
            return;
        }

        ContentImage::query()->create([
            'content_post_id' => $post->id,
            'type' => ImageType::ManualUpload->value,
            'status' => 'ready',
            'file_path' => $path,
            'width' => $image->width,
            'height' => $image->height,
            'generated_at' => now(),
        ]);

        $image->forceFill(['last_used_at' => now()])->save();
    }
}
