<?php

namespace App\Jobs;

use App\Enums\PostStatus;
use App\Models\ContentPost;
use App\Models\JobRun;
use App\Models\Notice;
use App\Models\PostSchedule;
use App\Models\Trend;
use App\Repositories\Contracts\JobRunRepositoryInterface;
use App\Services\AI\PostGenerationService;
use App\Services\AI\PostSpec;
use App\Services\AI\QualityGateService;
use App\Services\Notifications\Notifier;
use App\Services\Scheduling\ScheduledPostFinisher;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

class GeneratePostJob implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    // 3 attempts across ~4 minutes: rides out transient gateway incidents
    // (free-tier models occasionally return 500s for minutes at a time).
    public int $tries = 3;

    public array $backoff = [60, 180];

    public int $timeout = 600;

    public function uniqueId(): string
    {
        // Hashed: the raw fingerprint embeds the user's angle (up to 500
        // chars) and would overflow cache_locks.key (varchar 255) for long
        // angles — a swallowed insert error that silently dropped dispatches.
        return "generate-{$this->trendId}-".md5($this->spec->fingerprint());
    }

    public function __construct(
        public readonly int $trendId,
        public readonly PostSpec $spec,
        public readonly bool $force = false,
        /** The schedule that asked for this post, if any. */
        public readonly ?int $scheduleId = null,
    ) {}

    public function handle(
        PostGenerationService $generation,
        QualityGateService $gate,
        JobRunRepositoryInterface $runs,
    ): void {
        $run = $runs->start(static::class);
        $log = $runs->logger($run);

        $trend = Trend::query()->find($this->trendId);

        if ($trend === null) {
            $log->warning('skipped — trend no longer exists');
            $runs->finish($run, JobRun::STATUS_SUCCESS, meta: ['skipped' => 'trend deleted']);

            return;
        }

        try {
            if (! $this->force && $generation->limitReached($trend)) {
                $log->error('blocked — generation limit reached for this trend');
                $runs->finish($run, JobRun::STATUS_FAILED, error: 'Generation limit reached for this trend.');
                $this->reportFailure('Generation limit reached for this trend.');

                return;
            }

            if (PostGenerationService::dailyBudgetRemaining() <= 0) {
                $log->error('blocked — daily AI call budget exhausted');
                $runs->finish($run, JobRun::STATUS_FAILED, error: 'Daily AI call budget exhausted.');
                $this->reportFailure('The daily AI call budget ran out. Raise it in Settings, or try again tomorrow.');

                return;
            }

            $log->info('generating post', [
                'trend' => (string) str($trend->title)->limit(80),
                'format' => $this->spec->format,
                'tone' => $this->spec->tone,
                'angle' => $this->spec->angle,
                'force' => $this->force,
            ]);

            $trend->forceFill(['status' => 'researching'])->save();
            $log->info('researching trend signals…');

            ['post' => $post, 'cached' => $cached] = $generation->generate($trend, $this->spec, $this->force);
            $log->info($cached ? 'post generated (cached research reused)' : 'post generated', [
                'post_id' => $post->id,
                'hook' => (string) str((string) $post->hook)->limit(80),
            ]);

            // Asking again for a post that is already out must not reopen it.
            if ($cached && in_array($post->status, [PostStatus::Published, PostStatus::Archived], true)) {
                $trend->forceFill(['status' => 'researched'])->save();
                $log->info('this exact post already exists — left as it is', ['post_id' => $post->id]);
                $runs->finish($run, JobRun::STATUS_SUCCESS, meta: ['post_id' => $post->id, 'skipped' => 'already exists']);

                return;
            }

            // Research used for the post is reused as the judge's ground truth.
            ['research' => $research] = app(\App\Services\AI\ResearchService::class)->getOrGenerate($trend);

            $log->info('running quality gate…');

            $verdict = $gate->evaluate($post, $research);

            $post->forceFill([
                'status' => $verdict['status'],
                'quality_score' => $verdict['total'],
                'quality_breakdown' => [
                    'dimensions' => $verdict['breakdown'],
                    'issues' => $verdict['issues'],
                ],
            ])->save();

            $trend->forceFill(['status' => 'researched', 'researched_at' => now()])->save();

            if ($schedule = $this->schedule()) {
                app(ScheduledPostFinisher::class)->finish($post, $schedule);
                $log->info('schedule tags and image added', ['schedule' => $schedule->name]);
            }

            $log->info('quality verdict', [
                'score' => $verdict['total'],
                'routed_to' => $verdict['status']->value,
                'rule_violations' => $verdict['breakdown']['rule_violations'] ?? 0,
                'issues' => count($verdict['issues']),
            ]);

            Notifier::send(Notice::POST_READY, 'Your post is ready', $post->hook ?: $post->title, "/studio/{$post->id}");

            $runs->finish($run, JobRun::STATUS_SUCCESS, meta: [
                'post_id' => $post->id,
                'quality' => $verdict['total'],
                'routed_to' => $verdict['status']->value,
            ]);
        } catch (\Throwable $e) {
            $log->error('generation failed', ['error' => $e->getMessage(), 'attempt' => $this->attempts()]);

            $trend?->forceFill(['status' => 'researched'])->save();

            $runs->finish($run, JobRun::STATUS_FAILED, error: $e->getMessage());

            throw $e;
        }
    }

    /** Runs once every attempt has failed. */
    public function failed(?\Throwable $e): void
    {
        $this->reportFailure($e?->getMessage() ?? 'Writing a post failed.');
    }

    private function schedule(): ?PostSchedule
    {
        // Jobs queued before this property existed restore without it.
        $id = $this->scheduleId ?? null;

        return $id === null ? null : PostSchedule::query()->find($id);
    }

    private function reportFailure(string $error): void
    {
        if ($schedule = $this->schedule()) {
            $schedule->recordFailure($error);

            return;
        }

        // Links back to the topic, where writing can be tried again.
        $title = Trend::query()->whereKey($this->trendId)->value('title');

        if ($title !== null) {
            Notifier::send(Notice::WRITING_FAILED, 'A post could not be written', "{$title}\n{$error}", "/trends?trend={$this->trendId}");
        }
    }
}
