<?php

namespace App\Jobs;

use App\Domain\Trending\Clustering\TrendClusterer;
use App\Models\JobRun;
use App\Repositories\Contracts\JobRunRepositoryInterface;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

class DetectTrendsJob implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $tries = 2;

    public array $backoff = [60];

    public function uniqueId(): string
    {
        return 'detect-trends';
    }

    public function uniqueFor(): int
    {
        return 600;
    }

    public function __construct(
        /** Daily pipeline chains cleanup at the end of the workflow. */
        public readonly bool $chainCleanup = true,
        /** Score before returning, for callers that need the results. */
        public readonly bool $scoreInline = false,
    ) {}

    public function handle(TrendClusterer $clusterer, JobRunRepositoryInterface $runs): void
    {
        $run = $runs->start(static::class);
        $log = $runs->logger($run);

        try {
            $log->info('clustering started');

            /** @var Collection<int, int> $trendIds */
            // One at a time: two runs would build two trends from the same stories.
            $trendIds = Cache::lock('trend-clustering', 600)->block(300, fn () => $clusterer->cluster());

            $log->info('clustering finished', ['trends_touched' => $trendIds->count()]);

            // Score every touched trend — queued individually so one bad
            // trend can't block the rest.
            $trendIds->each(fn (int $id) => $this->scoreInline
                ? rescue(fn () => dispatch_sync(new CalculateTrendScoreJob($id)))
                : CalculateTrendScoreJob::dispatch($id));

            $log->info($this->scoreInline ? 'trends scored' : 'scoring jobs queued', ['count' => $trendIds->count()]);

            // Final workflow step: hide stale trends once the cycle's trends
            // exist (cleanup only affects trends without recent activity).
            if ($this->chainCleanup) {
                CleanupOldTrendsJob::dispatch();

                $log->info('cleanup job queued');
            }

            $runs->finish($run, JobRun::STATUS_SUCCESS, meta: [
                'trends_touched' => $trendIds->count(),
                'items_clustered' => \App\Models\SourceItem::query()
                    ->whereHas('trends')
                    ->where('created_at', '>=', now()->subDay())
                    ->count(),
            ]);
        } catch (\Throwable $e) {
            $log->error('detection failed', ['error' => $e->getMessage()]);

            $runs->finish($run, JobRun::STATUS_FAILED, error: $e->getMessage());

            throw $e;
        }
    }
}
