<?php

namespace Tests\Feature;

use App\Jobs\CollectSourceItemsJob;
use App\Jobs\DetectTrendsJob;
use App\Jobs\GeneratePostJob;
use App\Jobs\WriteScheduledPostsJob;
use App\Models\Category;
use App\Models\ContentPost;
use App\Models\JobRun;
use App\Models\PostSchedule;
use App\Models\Source;
use App\Models\SystemSetting;
use App\Models\Technology;
use App\Models\Trend;
use App\Models\User;
use App\Services\Scheduling\ScheduleRunner;
use App\Support\TimeZones;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PostScheduleTest extends TestCase
{
    use RefreshDatabase;

    /** What the migration itself created. */
    private Collection $migrated;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('public');
        Storage::fake('local');
        $this->migrated = PostSchedule::query()->get();
        PostSchedule::query()->delete();
    }

    private function schedule(array $attributes = []): PostSchedule
    {
        return PostSchedule::query()->create([
            'name' => 'Test', 'days' => [1, 2, 3, 4, 5, 6, 7], 'run_at' => '08:00',
            'timezone' => 'UTC', 'refresh_first' => false, ...$attributes,
        ]);
    }

    private function trend(string $title = 'How to index a slow query', array $attributes = []): Trend
    {
        return Trend::query()->create([
            'title' => $title, 'status' => 'discovered', 'trend_score' => 70,
            'usefulness_score' => 80, 'focus_score' => 60, 'saturation_score' => 10,
            'item_count' => 2, 'metrics' => [], ...$attributes,
        ]);
    }

    private function signIn(): void
    {
        Sanctum::actingAs(User::factory()->create());
    }

    public function test_the_old_nightly_post_carries_on_as_an_editable_schedule(): void
    {
        $schedule = $this->migrated->sole();

        $this->assertSame(['02:30', [1, 2, 3, 4, 5, 6, 7], true], [$schedule->run_at, $schedule->days, $schedule->is_enabled]);
        $this->assertNotNull($schedule->next_run_at);
    }

    public static function nextRuns(): array
    {
        return [
            'later today' => [[1, 2, 3, 4, 5, 6, 7], '08:00', 'UTC', '2026-12-21 07:59', '2026-12-21 08:00'],
            'already passed, so tomorrow' => [[1, 2, 3, 4, 5, 6, 7], '08:00', 'UTC', '2026-12-21 08:00', '2026-12-22 08:00'],
            'weekly, same day passed' => [[1], '08:00', 'UTC', '2026-12-21 09:00', '2026-12-28 08:00'],
            'weekdays skip the weekend' => [[1, 2, 3, 4, 5], '08:00', 'UTC', '2026-12-25 09:00', '2026-12-28 08:00'],
            'local time in Dhaka' => [[1, 2, 3, 4, 5, 6, 7], '08:00', 'Asia/Dhaka', '2026-12-21 00:00', '2026-12-21 02:00'],
            'local weekday differs from UTC' => [[2], '01:00', 'Asia/Dhaka', '2026-12-21 12:00', '2026-12-21 19:00'],
            'before the clocks change' => [[1, 2, 3, 4, 5, 6, 7], '08:00', 'America/New_York', '2027-03-13 00:00', '2027-03-13 13:00'],
            'after the clocks change' => [[1, 2, 3, 4, 5, 6, 7], '08:00', 'America/New_York', '2027-03-14 00:00', '2027-03-14 12:00'],
        ];
    }

    #[DataProvider('nextRuns')]
    public function test_next_run(array $days, string $at, string $zone, string $now, string $expected): void
    {
        $schedule = new PostSchedule(['name' => 'x', 'days' => $days, 'run_at' => $at, 'timezone' => $zone]);

        $this->assertSame($expected, $schedule->nextRunAfter(Carbon::parse($now, 'UTC'))->format('Y-m-d H:i'));
    }

    public function test_due_schedules_start_once_and_move_to_the_next_run(): void
    {
        Queue::fake();
        $this->travelTo('2026-12-21 07:00');
        $due = $this->schedule();
        $this->schedule(['run_at' => '20:00']);
        $this->schedule(['is_enabled' => false]);

        $this->travelTo('2026-12-21 08:00:30');
        $this->assertSame(1, app(ScheduleRunner::class)->runDue());
        $this->assertSame(0, app(ScheduleRunner::class)->runDue());

        Queue::assertPushed(WriteScheduledPostsJob::class, 1);
        $this->assertSame('2026-12-22 08:00', $due->refresh()->next_run_at->format('Y-m-d H:i'));
    }

    public function test_runs_missed_while_the_machine_was_off_are_caught_up_with_a_single_run(): void
    {
        Queue::fake();
        $this->travelTo('2026-12-21 07:00');
        $schedule = $this->schedule();

        $this->travelTo('2026-12-24 15:00');
        app(ScheduleRunner::class)->runDue();

        Queue::assertPushed(WriteScheduledPostsJob::class, 1);
        $this->assertSame('2026-12-25 08:00', $schedule->refresh()->next_run_at->format('Y-m-d H:i'));
    }

    public function test_a_run_writes_the_requested_posts_with_tags_and_rotating_images(): void
    {
        foreach (['How to index', 'Cache design guide', 'Debug pattern'] as $title) {
            $this->trend($title);
        }
        $schedule = $this->schedule(['posts_per_run' => 3, 'hashtags' => ['MyBrand', 'Backend'], 'tone' => 'storytelling', 'format' => 'case_study']);
        foreach (['a', 'b'] as $name) {
            Storage::disk('public')->put("schedule-images/{$schedule->id}/{$name}.png", $name);
            $schedule->images()->create(['file_path' => "schedule-images/{$schedule->id}/{$name}.png", 'original_name' => "{$name}.png"]);
        }

        WriteScheduledPostsJob::dispatchSync($schedule->id);

        $posts = $schedule->posts()->with('images')->orderBy('id')->get();
        $this->assertCount(3, $posts);
        $this->assertCount(3, $posts->pluck('trend_id')->unique());
        $this->assertSame(['case_study', 'storytelling'], [$posts[0]->format, $posts[0]->tone]);

        foreach ($posts as $post) {
            $this->assertSame(['MyBrand', 'Backend'], array_slice($post->hashtags, 0, 2));
            $this->assertLessThanOrEqual(8, count($post->hashtags));
            Storage::disk('public')->assertExists($post->images->sole()->file_path);
        }

        $this->assertSame(['a.png', 'b.png', 'a.png'], $posts->map(fn ($p) => basename($p->images->sole()->file_path))->all());
        $this->assertNull($schedule->refresh()->last_error);
        $this->assertCount(6, Storage::disk('local')->files('daily-posts'));

        // Deleting a post must not remove the image from the schedule.
        $this->signIn();
        $this->deleteJson("/api/posts/{$posts[0]->id}")->assertOk();
        Storage::disk('public')->assertExists("schedule-images/{$schedule->id}/a.png");
    }

    public function test_topics_respect_the_schedule_and_are_never_reused(): void
    {
        $databases = Category::query()->create(['name' => 'Databases', 'slug' => 'databases']);
        $php = Technology::query()->create(['name' => 'PHP', 'slug' => 'php']);
        $match = $this->trend('Postgres vacuum', ['category_id' => $databases->id]);
        $match->technologies()->attach($php);
        $this->trend('Better scoring but off topic', ['trend_score' => 99, 'usefulness_score' => 99]);

        $schedule = $this->schedule(['posts_per_run' => 5, 'category_id' => $databases->id, 'technology_id' => $php->id]);
        WriteScheduledPostsJob::dispatchSync($schedule->id);
        $this->assertSame([$match->id], $schedule->posts()->pluck('trend_id')->all());

        WriteScheduledPostsJob::dispatchSync($schedule->id);
        $this->assertSame(1, $schedule->posts()->count());
        $this->assertStringContainsString('No unused trend', $schedule->refresh()->last_error);
    }

    public function test_an_exhausted_budget_is_reported_and_writes_nothing(): void
    {
        $this->trend();
        SystemSetting::put('generation.limits', ['daily_ai_call_budget' => 1]);
        $schedule = $this->schedule();

        WriteScheduledPostsJob::dispatchSync($schedule->id);

        $this->assertSame(0, ContentPost::query()->count());
        $this->assertStringContainsString('budget', $schedule->refresh()->last_error);
    }

    public function test_a_final_generation_failure_shows_on_the_schedule(): void
    {
        $schedule = $this->schedule();
        $job = new GeneratePostJob($this->trend()->id, new \App\Services\AI\PostSpec('quick_tip'), scheduleId: $schedule->id);

        $job->failed(new \RuntimeException('Gateway down'));

        $this->assertSame('Gateway down', $schedule->refresh()->last_error);
    }

    public function test_refresh_fetches_only_stale_sources_first(): void
    {
        Bus::fake();
        $stale = Source::query()->create(['name' => 'stale', 'type' => 'rss', 'is_enabled' => true, 'last_collected_at' => now()->subHours(5)]);
        Source::query()->create(['name' => 'fresh', 'type' => 'rss', 'is_enabled' => true, 'last_collected_at' => now()->subMinutes(5)]);
        Source::query()->create(['name' => 'off', 'type' => 'rss', 'is_enabled' => false]);

        app(ScheduleRunner::class)->runNow($this->schedule(['refresh_first' => true]));

        Bus::assertBatched(fn ($batch) => $batch->jobs->map(fn (CollectSourceItemsJob $job) => [$job->source->id, $job->tries])->all() === [[$stale->id, 1]]);
        Bus::assertNotDispatched(WriteScheduledPostsJob::class);
    }

    /** Runs the real database queue, the way a worker does. */
    private function work(int $jobs): void
    {
        for ($i = 0; $i < $jobs; $i++) {
            $this->artisan('queue:work', ['--once' => true, '--sleep' => 0]);
            $this->travel(20)->minutes();
        }
    }

    private function oneGoodAndOneBrokenSource(): void
    {
        config(['queue.default' => 'database']);
        $published = now()->subHour()->toRfc2822String();
        Http::fake([
            'ok.example.test/*' => Http::response("<rss><channel><item><title>How to index a slow query</title><link>https://ok.example.test/a</link><pubDate>{$published}</pubDate></item></channel></rss>"),
            '*' => Http::response('', 404),
        ]);
        Source::query()->create(['name' => 'good', 'type' => 'rss', 'is_enabled' => true, 'config' => ['feeds' => [['name' => 'F', 'url' => 'https://ok.example.test/rss']]]]);
        Source::query()->create(['name' => 'broken', 'type' => 'hn', 'is_enabled' => true]);
    }

    public function test_one_broken_source_does_not_stop_the_daily_pipeline(): void
    {
        $this->oneGoodAndOneBrokenSource();

        $this->artisan('pipeline:run');
        $this->work(8);

        $this->assertDatabaseHas('job_runs', ['job_class' => DetectTrendsJob::class, 'status' => JobRun::STATUS_SUCCESS]);
        $this->assertSame(1, Trend::query()->count());
    }

    public function test_a_scheduled_run_goes_from_fresh_stories_to_a_post_despite_a_broken_source(): void
    {
        $this->oneGoodAndOneBrokenSource();
        $schedule = $this->schedule(['refresh_first' => true]);

        app(ScheduleRunner::class)->runNow($schedule);
        $this->work(8);

        $trend = Trend::query()->sole();
        $this->assertGreaterThan(0, (float) $trend->trend_score, 'Scored before being picked.');

        // One brand-new story may score below the usefulness bar; either way
        // the run must end with a post or a reason, never silently.
        $this->assertTrue($schedule->posts()->exists() || $schedule->refresh()->last_error !== null);
        $this->assertDatabaseHas('job_runs', ['job_class' => WriteScheduledPostsJob::class]);
    }

    public function test_api_creates_updates_and_deletes_a_schedule(): void
    {
        $this->signIn();
        $this->travelTo('2026-12-21 00:00');

        $id = $this->postJson('/api/schedules', [
            'name' => 'Weekly', 'days' => [5, 1], 'run_at' => '09:15', 'timezone' => 'Asia/Dhaka',
            'hashtags' => ['#my brand', 'PHP'],
        ])->assertCreated()
            ->assertJsonPath('data.days', [1, 5])
            ->assertJsonPath('data.hashtags', ['MyBrand', 'PHP'])
            ->assertJsonPath('data.next_run_at', '2026-12-21T03:15:00+00:00')
            ->json('data.id');

        $this->patchJson("/api/schedules/{$id}", ['is_enabled' => false])
            ->assertOk()->assertJsonPath('data.next_run_at', null)->assertJsonPath('data.name', 'Weekly');
        $this->patchJson("/api/schedules/{$id}", ['is_enabled' => true, 'run_at' => '10:00'])
            ->assertOk()->assertJsonPath('data.next_run_at', '2026-12-21T04:00:00+00:00');

        $this->postJson("/api/schedules/{$id}/images", ['image' => UploadedFile::fake()->image('Team photo.png', 600, 400)])
            ->assertCreated()->assertJsonPath('data.images.0.name', 'Team photo.png');
        $this->postJson("/api/schedules/{$id}/images", ['image' => UploadedFile::fake()->create('x.svg', 1, 'image/svg+xml')])
            ->assertUnprocessable();
        $path = PostSchedule::query()->find($id)->images()->sole()->file_path;
        Storage::disk('public')->assertExists($path);

        $this->deleteJson("/api/schedules/{$id}")->assertOk();
        Storage::disk('public')->assertMissing($path);
        $this->assertDatabaseCount('schedule_images', 0);
    }

    public function test_retired_time_zone_names_from_browsers_are_saved_under_their_current_name(): void
    {
        $this->signIn();
        $names = (new \ReflectionClassConstant(TimeZones::class, 'RENAMED'))->getValue();

        foreach ($names as $retired => $current) {
            $this->postJson('/api/schedules', ['name' => 'x', 'days' => [1], 'run_at' => '08:00', 'timezone' => $retired])
                ->assertCreated()->assertJsonPath('data.timezone', $current);
        }
    }

    public static function invalidSchedules(): array
    {
        return [
            'no days' => [['days' => []], 'days'],
            'bad day' => [['days' => [8]], 'days.0'],
            'bad time' => [['run_at' => '25:00'], 'run_at'],
            'bad zone' => [['timezone' => 'Mars/Base'], 'timezone'],
            'offset instead of a zone' => [['timezone' => '+06:00'], 'timezone'],
            'too many posts' => [['posts_per_run' => 50], 'posts_per_run'],
            'unknown format' => [['format' => 'poem'], 'format'],
        ];
    }

    #[DataProvider('invalidSchedules')]
    public function test_invalid_schedules_are_rejected(array $change, string $field): void
    {
        $this->signIn();

        $this->postJson('/api/schedules', ['name' => 'x', 'days' => [1], 'run_at' => '08:00', 'timezone' => 'UTC', ...$change])
            ->assertUnprocessable()->assertJsonValidationErrorFor($field);
    }

    public function test_images_can_only_be_removed_through_their_own_schedule(): void
    {
        $this->signIn();
        $image = $this->schedule()->images()->create(['file_path' => 'schedule-images/1/a.png', 'original_name' => 'a.png']);

        $this->deleteJson("/api/schedules/{$this->schedule()->id}/images/{$image->id}")->assertNotFound();
        $this->assertModelExists($image);
    }

    public function test_run_now_ignores_a_double_click_and_topics_can_be_previewed(): void
    {
        Queue::fake();
        $this->signIn();
        $trend = $this->trend();
        $schedule = $this->schedule();

        $this->getJson('/api/schedules/topics')->assertOk()->assertJsonPath('data.0.id', $trend->id);
        $this->postJson("/api/schedules/{$schedule->id}/run")->assertAccepted();
        $this->postJson("/api/schedules/{$schedule->id}/run")->assertConflict();

        Queue::assertPushed(WriteScheduledPostsJob::class, 1);
    }

    public function test_schedules_require_sign_in(): void
    {
        $this->getJson('/api/schedules')->assertUnauthorized();
        $this->postJson('/api/schedules', [])->assertUnauthorized();
    }
}
