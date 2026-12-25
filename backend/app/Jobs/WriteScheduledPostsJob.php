<?php

namespace App\Jobs;

use App\Models\JobRun;
use App\Models\PostSchedule;
use App\Models\Trend;
use App\Repositories\Contracts\JobRunRepositoryInterface;
use App\Services\AI\PostGenerationService;
use App\Services\AI\PostSpec;
use App\Services\NightlyPostSelector;
use App\Support\UniqueJobDispatcher;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

/**
 * Picks the topics for one scheduled run and queues a post for each.
 */
class WriteScheduledPostsJob implements ShouldQueue
{
    use Queueable;

    /** One post takes research, writing and a quality check, plus room to retry. */
    private const AI_CALLS_PER_POST = 4;

    // Not retried: a second attempt could pick topics again and write extra posts.
    public int $tries = 1;

    public int $timeout = 900;

    public function __construct(
        public readonly int $scheduleId,
        /** Set after a refresh: group and score the new stories before picking. */
        public readonly bool $detectFirst = false,
    ) {}

    public function handle(NightlyPostSelector $selector, JobRunRepositoryInterface $runs): void
    {
        $schedule = PostSchedule::query()->find($this->scheduleId);

        if ($schedule === null) {
            return;
        }

        if ($this->detectFirst) {
            // Inline, so scoring is finished before topics are picked.
            dispatch_sync(new DetectTrendsJob(chainCleanup: false, scoreInline: true));
        }

        $run = $runs->start(static::class);
        $log = $runs->logger($run);

        try {
            if (PostGenerationService::dailyBudgetRemaining() < self::AI_CALLS_PER_POST) {
                $this->stop($schedule, $run, $runs, 'The daily AI call budget is used up.');

                return;
            }

            $topics = $selector->topicsFor($schedule, $schedule->posts_per_run);

            if ($topics->isEmpty()) {
                $this->stop($schedule, $run, $runs, 'No unused trend fits this schedule. Widen its topic or wait for new stories.');

                return;
            }

            $topics->each(fn (Trend $trend, int $index) => UniqueJobDispatcher::dispatch(new GeneratePostJob(
                $trend->id,
                new PostSpec(
                    format: $selector->resolveFormat($trend, $schedule->format, now()->addDays($index))->value,
                    tone: $schedule->tone,
                    angle: $schedule->angle ?: NightlyPostSelector::DEFAULT_ANGLE,
                ),
                scheduleId: $schedule->id,
            )));

            $log->info('topics picked', ['schedule' => $schedule->name, 'trends' => $topics->pluck('id')->all()]);
            $runs->finish($run, JobRun::STATUS_SUCCESS, meta: [
                'schedule' => $schedule->name,
                'posts_queued' => $topics->count(),
            ]);
        } catch (Throwable $e) {
            // failed() tells the author; this closes the run.
            $runs->finish($run, JobRun::STATUS_FAILED, error: $e->getMessage(), meta: ['schedule' => $schedule->name]);

            throw $e;
        }
    }

    public function failed(?Throwable $e): void
    {
        PostSchedule::query()->find($this->scheduleId)?->recordFailure($e?->getMessage() ?? 'The run failed.');
    }

    private function stop(PostSchedule $schedule, JobRun $run, JobRunRepositoryInterface $runs, string $reason): void
    {
        $schedule->recordFailure($reason);
        $runs->finish($run, JobRun::STATUS_FAILED, error: $reason, meta: ['schedule' => $schedule->name]);
    }
}
