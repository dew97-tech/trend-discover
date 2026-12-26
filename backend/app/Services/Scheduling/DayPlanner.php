<?php

namespace App\Services\Scheduling;

use App\Enums\PostStatus;
use App\Models\ContentPost;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/** Gives posts their own day, so several written at once do not pile up. */
final class DayPlanner
{
    private const LOOK_AHEAD_DAYS = 90;

    public function planNextFreeDay(ContentPost $post, string $timezone): void
    {
        // One at a time: two workers would otherwise choose the same day.
        Cache::lock('plan-next-day', 10)->block(5, function () use ($post, $timezone): void {
            $today = Carbon::now($timezone)->startOfDay();

            $taken = ContentPost::query()
                ->whereDate('planned_for', '>=', $today->toDateString())
                ->whereNotIn('status', [PostStatus::Archived])
                ->pluck('planned_for')
                ->map(fn (Carbon $day) => $day->toDateString())
                ->flip();

            for ($offset = 0; $offset < self::LOOK_AHEAD_DAYS; $offset++) {
                $day = $today->copy()->addDays($offset)->toDateString();

                if (! $taken->has($day)) {
                    $post->update(['planned_for' => $day]);

                    return;
                }
            }
        });
    }
}
