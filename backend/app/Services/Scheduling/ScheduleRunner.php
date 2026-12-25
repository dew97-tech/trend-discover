<?php

namespace App\Services\Scheduling;

use App\Jobs\CollectSourceItemsJob;
use App\Jobs\WriteScheduledPostsJob;
use App\Models\PostSchedule;
use App\Models\Source;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;

/**
 * Starts schedules: fetch fresh stories if asked to, then write the posts.
 */
final class ScheduleRunner
{
    /** Sources fetched more recently than this are fresh enough to reuse. */
    private const FRESH_MINUTES = 30;

    /** Repeated "run now" clicks within this window start only one run. */
    private const DEBOUNCE_SECONDS = 60;

    /**
     * Starts every schedule whose time has come, including one missed while the
     * machine was off. However many runs were missed, it catches up with one.
     */
    public function runDue(): int
    {
        $started = 0;

        PostSchedule::query()
            ->where('is_enabled', true)
            ->where('next_run_at', '<=', now())
            ->get()
            ->each(function (PostSchedule $schedule) use (&$started): void {
                // Conditional update: of two schedulers, only one gets the run.
                $claimed = PostSchedule::query()
                    ->whereKey($schedule->id)
                    ->where('next_run_at', $schedule->next_run_at)
                    ->update(['next_run_at' => $schedule->nextRunAfter(now())]);

                if ($claimed === 1) {
                    $this->start($schedule);
                    $started++;
                }
            });

        return $started;
    }

    /** Runs a schedule now without moving its next run. False if it just started. */
    public function runNow(PostSchedule $schedule): bool
    {
        if (! Cache::add("schedule-run:{$schedule->id}", true, self::DEBOUNCE_SECONDS)) {
            return false;
        }

        $this->start($schedule);

        return true;
    }

    private function start(PostSchedule $schedule): void
    {
        PostSchedule::query()->whereKey($schedule->id)->update([
            'last_run_at' => now(),
            'last_error' => null,
        ]);

        $id = $schedule->id;
        $stale = $schedule->refresh_first ? $this->staleSources() : [];

        if ($stale === []) {
            WriteScheduledPostsJob::dispatch($id);

            return;
        }

        // finally(), not then(): one unreachable source must not cancel the post.
        Bus::batch($stale)
            ->name("schedule-{$id}-refresh")
            ->allowFailures()
            ->finally(static fn () => WriteScheduledPostsJob::dispatch($id, detectFirst: true))
            ->dispatch();
    }

    /**
     * @return list<CollectSourceItemsJob>
     */
    private function staleSources(): array
    {
        return Source::query()
            ->enabled()
            ->where(fn ($q) => $q
                ->whereNull('last_collected_at')
                ->orWhere('last_collected_at', '<', now()->subMinutes(self::FRESH_MINUTES)))
            ->get()
            ->map(function (Source $source): CollectSourceItemsJob {
                $job = new CollectSourceItemsJob($source, chainDetection: false);
                // One try: the usual retries take 12 minutes and the post waits for them.
                $job->tries = 1;

                return $job;
            })
            ->values()
            ->all();
    }
}
