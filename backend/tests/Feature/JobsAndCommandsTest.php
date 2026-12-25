<?php

namespace Tests\Feature;

use App\Jobs\CalculateTrendScoreJob;
use App\Jobs\CleanupOldTrendsJob;
use App\Jobs\CollectSourceItemsJob;
use App\Jobs\DetectTrendsJob;
use App\Jobs\GenerateHashtagsJob;
use App\Jobs\GenerateImagePromptJob;
use App\Jobs\GeneratePostJob;
use App\Jobs\RevisePostJob;
use App\Jobs\ScorePostQualityJob;
use App\Jobs\SuggestSnippetJob;
use App\Models\ContentImage;
use App\Models\ContentPost;
use App\Models\JobRun;
use App\Models\Notice;
use App\Models\Source;
use App\Models\SystemSetting;
use App\Models\Trend;
use App\Models\User;
use App\Services\AI\AIManager;
use App\Services\AI\PostSpec;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class JobsAndCommandsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        Storage::fake('public');
        Sanctum::actingAs(User::factory()->create());
    }

    private function makePost(array $attributes = []): ContentPost
    {
        $trend = Trend::query()->create(['title' => 'Index tips', 'status' => 'discovered', 'trend_score' => 70, 'usefulness_score' => 80, 'saturation_score' => 5]);

        return ContentPost::query()->create(['trend_id' => $trend->id, 'title' => 'T', 'hook' => 'Hook', 'body' => 'Body', 'format' => 'quick_tip', 'status' => 'ready', ...$attributes]);
    }

    private function breakTheAi(): void
    {
        $this->app->bind(AIManager::class, fn () => throw new \RuntimeException('AI is down'));
    }

    private function spendTheBudget(): void
    {
        SystemSetting::put('generation.limits', ['daily_ai_call_budget' => 0, 'max_generations_per_trend' => 3, 'max_image_prompts_per_post' => 2]);
    }

    private function lastRun(): JobRun
    {
        return JobRun::query()->latest('id')->firstOrFail();
    }

    // ── Jobs about one post ─────────────────────────────────────────

    public static function postJobs(): array
    {
        return [
            'hashtags' => [GenerateHashtagsJob::class],
            'quality' => [ScorePostQualityJob::class],
            'snippet' => [SuggestSnippetJob::class],
            'image prompt' => [GenerateImagePromptJob::class],
        ];
    }

    #[DataProvider('postJobs')]
    public function test_a_post_job_succeeds(string $job): void
    {
        dispatch_sync(new $job($this->makePost()->id));

        $this->assertSame('success', $this->lastRun()->status);
        $this->assertArrayNotHasKey('skipped', $this->lastRun()->meta);
    }

    /** Trends are hidden after two days. Their posts stay and must keep working. */
    #[DataProvider('postJobs')]
    public function test_a_post_job_works_after_its_trend_was_cleaned_up(string $job): void
    {
        $post = $this->makePost();
        $post->trend->delete();

        dispatch_sync(new $job($post->id));

        $this->assertSame('success', $this->lastRun()->status);
        $this->assertArrayNotHasKey('skipped', $this->lastRun()->meta);
    }

    #[DataProvider('postJobs')]
    public function test_a_post_job_skips_a_deleted_post(string $job): void
    {
        dispatch_sync(new $job(999));

        $this->assertSame('post deleted', $this->lastRun()->meta['skipped']);
    }

    #[DataProvider('postJobs')]
    public function test_a_post_job_makes_no_call_without_budget(string $job): void
    {
        $this->spendTheBudget();

        dispatch_sync(new $job($this->makePost()->id));

        $this->assertDatabaseCount('ai_generations', 0);
    }

    // ── Images ──────────────────────────────────────────────────────

    public function test_snippets_and_image_prompts_from_the_editor(): void
    {
        $post = $this->makePost();

        $this->postJson("/api/posts/{$post->id}/images/snippet")->assertAccepted();
        $this->postJson("/api/posts/{$post->id}/images/snippet")->assertOk()->assertJsonPath('data.status', 'ready');
        $this->postJson("/api/posts/{$post->id}/images/snippet", ['force' => true])->assertAccepted();
        $this->postJson("/api/posts/{$post->id}/images/prompt")->assertAccepted();
        $this->postJson("/api/posts/{$post->id}/images/prompt")->assertAccepted();
        $this->postJson("/api/posts/{$post->id}/images/prompt")->assertUnprocessable();

        $this->assertSame(['ready', 'ready', 'ready'], $post->images()->pluck('status')->all());
        $this->getJson("/api/posts/{$post->id}/images")->assertJsonCount(3, 'data');

        // The limit is checked again by the job itself.
        $post->images()->create(['type' => 'prompt', 'status' => 'pending']);
        dispatch_sync(new GenerateImagePromptJob($post->id));
        $this->assertSame('failed', $this->lastRun()->status);
        $this->assertSame(0, $post->images()->where('status', 'pending')->count());
    }

    public function test_a_failed_image_prompt_is_marked_and_a_retry_reuses_its_place(): void
    {
        $post = $this->makePost();
        $post->images()->create(['type' => 'prompt', 'status' => 'pending']);
        $this->breakTheAi();
        $this->assertJobThrows(new GenerateImagePromptJob($post->id), before: false);

        $this->app->bind(AIManager::class);
        $post->images()->update(['status' => 'failed']);
        dispatch_sync(new GenerateImagePromptJob($post->id));

        $this->assertSame(['ready'], $post->images()->pluck('status')->all());
    }

    public function test_images_are_uploaded_and_deleted(): void
    {
        $post = $this->makePost();
        $id = $this->post("/api/posts/{$post->id}/images/upload", ['image' => UploadedFile::fake()->image('a.png', 30, 20)], ['Accept' => 'application/json'])
            ->assertCreated()->json('data.id');
        $image = ContentImage::query()->findOrFail($id);

        $this->assertSame([30, 20], [$image->width, $image->height]);
        Storage::disk('public')->assertExists($image->file_path);
        $this->deleteJson("/api/images/{$id}")->assertOk();
        Storage::disk('public')->assertMissing($image->file_path);
        $this->deleteJson("/api/images/{$id}")->assertNotFound();
    }

    private function assertJobThrows(object $job, bool $before = true): void
    {
        try {
            dispatch_sync($job);
            $this->fail('The job did not fail.');
        } catch (\Throwable $e) {
            $this->assertStringContainsString('AI is down', $e->getMessage());
        }
    }

    // ── Revisions ───────────────────────────────────────────────────

    public function test_a_revision_is_listed_and_handles_every_ending(): void
    {
        $post = $this->makePost();
        $id = $this->postJson("/api/posts/{$post->id}/revisions", ['target' => 'hook', 'instruction' => 'Shorter please'])->assertAccepted()->json('data.id');
        $this->getJson("/api/posts/{$post->id}/revisions")->assertOk()->assertJsonPath('data.0.id', $id);

        dispatch_sync(new RevisePostJob($id));
        $this->assertArrayHasKey('skipped', $this->lastRun()->meta);
        dispatch_sync(new RevisePostJob(999));
        $this->assertSame('revision deleted', $this->lastRun()->meta['skipped']);

        $this->spendTheBudget();
        $revision = $post->revisions()->create(['target' => 'body', 'instruction' => 'x', 'status' => 'pending', 'body_before' => 'Body']);
        dispatch_sync(new RevisePostJob($revision->id));
        $this->assertSame('failed', $revision->refresh()->status);
        $this->assertStringContainsString('budget', $revision->error);
    }

    // ── Writing a post ──────────────────────────────────────────────

    public function test_writing_stops_politely_when_blocked_and_says_why(): void
    {
        $post = $this->makePost();
        dispatch_sync(new GeneratePostJob(999, new PostSpec('quick_tip')));
        $this->assertSame('trend deleted', $this->lastRun()->meta['skipped']);

        $this->spendTheBudget();
        dispatch_sync(new GeneratePostJob($post->trend_id, new PostSpec('quick_tip')));
        $this->assertStringContainsString('daily AI call budget', Notice::query()->sole()->body);

        SystemSetting::put('generation.limits', ['daily_ai_call_budget' => 50, 'max_generations_per_trend' => 1]);
        dispatch_sync(new GeneratePostJob($post->trend_id, new PostSpec('quick_tip')));
        dispatch_sync(new GeneratePostJob($post->trend_id, new PostSpec('sql_hack')));
        $this->assertSame('Generation limit reached for this trend.', $this->lastRun()->error);
    }

    // ── Automation page ─────────────────────────────────────────────

    public function test_runs_and_their_logs_can_be_read(): void
    {
        dispatch_sync(new GenerateHashtagsJob(999));
        $run = $this->lastRun();

        $this->getJson('/api/jobs')->assertOk()->assertJsonPath('data.0.id', $run->id);
        $lines = $this->getJson("/api/jobs/{$run->id}/log")->assertOk()->json('data.lines');
        $this->assertStringContainsString('no longer exists', implode("\n", $lines));
        $this->getJson('/api/jobs/999/log')->assertNotFound();
    }

    public function test_runs_left_behind_by_a_dead_worker_are_closed(): void
    {
        $this->artisan('jobs:reconcile-stale')->expectsOutputToContain('No stale runs');
        $stale = JobRun::query()->create(['job_class' => 'App\\Jobs\\X', 'status' => 'running', 'started_at' => now()->subHours(3)]);
        $fresh = JobRun::query()->create(['job_class' => 'App\\Jobs\\X', 'status' => 'running', 'started_at' => now()]);

        $this->artisan('jobs:reconcile-stale')->assertSuccessful();

        $this->assertSame(['failed', 'running'], [$stale->refresh()->status, $fresh->refresh()->status]);
    }

    public function test_sources_can_be_switched_and_collected_now(): void
    {
        Queue::fake();
        $source = Source::query()->create(['name' => 'hacker-news', 'type' => 'hn', 'is_enabled' => true]);

        $this->postJson("/api/sources/{$source->id}/collect-now")->assertAccepted();
        Queue::assertPushed(CollectSourceItemsJob::class, 1);
        $this->patchJson("/api/sources/{$source->id}", ['is_enabled' => false])->assertOk()->assertJsonPath('data.is_enabled', false);
        $this->postJson("/api/sources/{$source->id}/collect-now")->assertUnprocessable();
    }

    // ── Commands ────────────────────────────────────────────────────

    public function test_collection_can_be_limited_by_type_or_name(): void
    {
        Queue::fake();
        Source::query()->create(['name' => 'blogs', 'type' => 'rss', 'is_enabled' => true]);
        Source::query()->create(['name' => 'youtube', 'type' => 'rss', 'is_enabled' => true]);
        Source::query()->create(['name' => 'github', 'type' => 'github', 'is_enabled' => false]);

        $this->artisan('trends:collect rss');
        Queue::assertPushed(CollectSourceItemsJob::class, 2);
        $this->artisan('trends:collect youtube');
        Queue::assertPushed(CollectSourceItemsJob::class, 3);
        $this->artisan('trends:collect github')->expectsOutputToContain('No enabled sources matched');
        $this->artisan('trends:detect');
        Queue::assertPushed(DetectTrendsJob::class);
        $this->artisan('posts:run-schedules')->assertSuccessful();
    }

    public function test_scoring_and_hashtags_are_queued_from_the_command_line(): void
    {
        $post = $this->makePost(['hashtags' => ['MySQL']]);
        $this->makePost();
        Queue::fake();

        $this->artisan("trends:score --trend={$post->trend_id}");
        Queue::assertPushed(CalculateTrendScoreJob::class, 1);
        $this->artisan('posts:generate-hashtags --missing')->expectsOutputToContain('1 post');
        $this->artisan('posts:generate-hashtags')->expectsOutputToContain('2 post');
    }

    public function test_the_nightly_command_writes_once_a_day(): void
    {
        $this->artisan('posts:nightly')->expectsOutputToContain('No suitable trends')->assertFailed();
        $trend = Trend::query()->create(['title' => 'Index tips', 'status' => 'discovered', 'trend_score' => 70, 'usefulness_score' => 80, 'saturation_score' => 5]);

        $this->artisan('posts:nightly --dry-run')->expectsOutputToContain('nothing generated')->assertSuccessful();
        $this->assertDatabaseCount('content_posts', 0);
        $this->artisan('posts:nightly --trend=999')->expectsOutputToContain('not found')->assertFailed();
        $this->artisan("posts:nightly --trend={$trend->id} --format=poem")->expectsOutputToContain('Unknown format')->assertSuccessful();
        $this->assertCount(2, Storage::disk('local')->allFiles('daily-posts'));

        Trend::query()->create(['title' => 'Cache tips', 'status' => 'discovered', 'trend_score' => 70, 'usefulness_score' => 80, 'saturation_score' => 5]);
        $this->artisan('posts:nightly')->expectsOutputToContain('already generated')->assertSuccessful();
        $this->spendTheBudget();
        $this->artisan('posts:nightly --force')->expectsOutputToContain('budget nearly exhausted')->assertFailed();
    }

    public function test_the_nightly_command_reports_an_ai_failure(): void
    {
        config(['ai.default_provider' => 'opencode_go', 'ai.providers.opencode_go.api_key' => 'key', 'ai.providers.opencode_go.max_retries' => 1]);
        \Illuminate\Support\Facades\Http::fake(['*' => \Illuminate\Support\Facades\Http::response('', 401)]);
        Queue::fake();
        $this->makePost(['created_at' => now()->subDays(9)]);
        $trend = Trend::query()->create(['title' => 'Cache tips', 'status' => 'discovered', 'trend_score' => 70, 'usefulness_score' => 80, 'saturation_score' => 5]);

        $this->artisan("posts:nightly --trend={$trend->id}")->expectsOutputToContain('Generation failed')->assertFailed();
    }

    // ── A job that crashes ──────────────────────────────────────────

    /** @return array<string, array{\Closure, string}> the job, and the query to fail in the middle of its work */
    public static function crashingJobs(): array
    {
        return [
            'score' => [fn (ContentPost $post) => new CalculateTrendScoreJob($post->trend_id), 'update "trends"'],
            'detect' => [fn () => new DetectTrendsJob, 'from "source_items"'],
            'cleanup' => [fn () => new CleanupOldTrendsJob, 'from "trends"'],
            'write' => [fn (ContentPost $post) => new GeneratePostJob($post->trend_id, new PostSpec('sql_hack')), 'insert into "content_posts"'],
            'hashtags' => [fn (ContentPost $post) => new GenerateHashtagsJob($post->id), 'insert into "ai_generations"'],
            'quality' => [fn (ContentPost $post) => new ScorePostQualityJob($post->id), 'update "content_posts"'],
            'snippet' => [fn (ContentPost $post) => new SuggestSnippetJob($post->id), 'insert into "content_images"'],
            'image prompt' => [fn (ContentPost $post) => new GenerateImagePromptJob($post->id), 'insert into "content_images"'],
            'revision' => [fn (ContentPost $post) => new RevisePostJob($post->revisions()->create(['target' => 'body', 'instruction' => 'x', 'status' => 'pending', 'body_before' => 'Body'])->id), 'insert into "ai_generations"'],
        ];
    }

    #[DataProvider('crashingJobs')]
    public function test_a_crash_is_recorded_and_passed_on(\Closure $make, string $query): void
    {
        $job = $make($this->makePost());
        DB::listen(function ($event) use ($query): void {
            if (str_contains(str_replace('`', '"', $event->sql), $query)) {
                throw new \RuntimeException('Database went away');
            }
        });

        try {
            dispatch_sync($job);
            $this->fail('The job did not fail.');
        } catch (\RuntimeException $e) {
            $this->assertSame('Database went away', $e->getMessage());
        }

        $this->assertSame(['failed', 'Database went away'], [$this->lastRun()->status, $this->lastRun()->error]);
    }
}
