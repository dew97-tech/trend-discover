<?php

namespace Tests\Feature;

use App\Jobs\WriteScheduledPostsJob;
use App\Models\ContentPost;
use App\Models\PostSchedule;
use App\Models\Trend;
use App\Models\User;
use App\Services\Scheduling\DayPlanner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class CalendarAndBulkTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        Sanctum::actingAs(User::factory()->create());
    }

    private function makePost(array $attributes = []): ContentPost
    {
        $trend = Trend::query()->create(['title' => 'T', 'status' => 'discovered', 'trend_score' => 70]);

        return ContentPost::query()->create(['trend_id' => $trend->id, 'title' => 'Title', 'hook' => 'Hook', 'body' => 'Body', 'format' => 'quick_tip', 'status' => 'ready', ...$attributes]);
    }

    // ── Calendar ────────────────────────────────────────────────────

    public function test_the_calendar_sorts_posts_into_planned_posted_and_unplanned(): void
    {
        $planned = $this->makePost(['planned_for' => '2026-12-10']);
        $posted = $this->makePost(['planned_for' => '2026-12-09', 'status' => 'published', 'published_at' => '2026-12-11 20:00:00']);
        $free = $this->makePost(['hook' => null]);
        $this->makePost(['status' => 'draft']);
        $this->makePost(['planned_for' => '2026-12-12', 'status' => 'archived']);
        $this->makePost(['planned_for' => '2027-01-20']);

        $this->getJson('/api/calendar?from=2026-12-01&to=2026-12-31')->assertOk()
            ->assertJsonPath('planned.*.id', [$planned->id])
            ->assertJsonPath('planned.0.planned_for', '2026-12-10')
            ->assertJsonPath('posted.*.id', [$posted->id])
            ->assertJsonPath('unplanned.*.id', [$free->id])
            ->assertJsonPath('unplanned.0.title', 'Title');
    }

    public function test_a_post_can_be_planned_moved_and_taken_off(): void
    {
        $post = $this->makePost();

        $this->patchJson("/api/posts/{$post->id}/plan", ['planned_for' => '2026-12-10'])->assertOk()->assertJsonPath('data.planned_for', '2026-12-10');
        $this->patchJson("/api/posts/{$post->id}/plan", ['planned_for' => null])->assertOk()->assertJsonPath('data.planned_for', null);
        $this->patchJson("/api/posts/{$post->id}/plan", ['planned_for' => 'soon'])->assertUnprocessable();
        $this->patchJson("/api/posts/{$post->id}/plan", [])->assertUnprocessable();
    }

    public function test_calendar_ranges_are_limited(): void
    {
        $this->getJson('/api/calendar')->assertUnprocessable();
        $this->getJson('/api/calendar?from=2026-12-31&to=2026-12-01')->assertUnprocessable();
        $this->getJson('/api/calendar?from=2026-01-01&to=2026-12-01')->assertUnprocessable();
    }

    public function test_scheduled_posts_spread_over_free_days_in_the_schedules_time_zone(): void
    {
        // 20:00 UTC on the 21st is already the 22nd in Dhaka.
        $this->travelTo('2026-12-21 20:00:00');
        $this->makePost(['planned_for' => '2026-12-23']);
        $this->makePost(['planned_for' => '2026-12-24', 'status' => 'archived']);
        foreach (['Index tip', 'Cache tip', 'Debug tip'] as $title) {
            Trend::query()->create(['title' => $title, 'status' => 'discovered', 'trend_score' => 70, 'usefulness_score' => 80, 'saturation_score' => 5]);
        }
        $schedule = PostSchedule::query()->create(['name' => 'Batch', 'days' => [7], 'run_at' => '08:00', 'timezone' => 'Asia/Dhaka', 'posts_per_run' => 3, 'refresh_first' => false]);

        WriteScheduledPostsJob::dispatchSync($schedule->id);

        $this->assertSame(['2026-12-22', '2026-12-24', '2026-12-25'], $schedule->posts()->orderBy('id')->get()->map(fn ($p) => $p->planned_for->toDateString())->all());

        $schedule->update(['plan_posts' => false]);
        Trend::query()->create(['title' => 'Another tip', 'status' => 'discovered', 'trend_score' => 70, 'usefulness_score' => 80, 'saturation_score' => 5]);
        WriteScheduledPostsJob::dispatchSync($schedule->id);
        $this->assertNull($schedule->posts()->latest('id')->first()->planned_for);
    }

    public function test_a_full_calendar_leaves_the_post_unplanned(): void
    {
        $this->travelTo('2026-01-01');
        $trend = Trend::query()->create(['title' => 'T', 'status' => 'discovered']);
        ContentPost::query()->insert(array_map(fn ($n) => ['trend_id' => $trend->id, 'body' => 'x', 'status' => 'ready', 'planned_for' => now()->addDays($n)->toDateString()], range(0, 95)));
        $post = $this->makePost();

        app(DayPlanner::class)->planNextFreeDay($post, 'UTC');

        $this->assertNull($post->refresh()->planned_for);
    }

    // ── Bulk actions ────────────────────────────────────────────────

    public function test_several_posts_change_status_together(): void
    {
        [$a, $b, $done] = [$this->makePost(), $this->makePost(['status' => 'draft']), $this->makePost(['status' => 'published', 'published_at' => now()])];
        $ids = [$a->id, $b->id, $done->id, 9999];

        $this->postJson('/api/posts/bulk', ['ids' => $ids, 'action' => 'status', 'status' => 'published'])
            ->assertOk()->assertJsonPath('changed', 2)->assertJsonPath('message', '2 posts marked as posted.');
        $this->assertNotNull($a->refresh()->published_at);
        $this->assertSame('posted', $a->trend->workflow_status->value);

        $this->postJson('/api/posts/bulk', ['ids' => [$a->id], 'action' => 'status', 'status' => 'archived'])->assertJsonPath('message', '1 post archived.');
        $this->postJson('/api/posts/bulk', ['ids' => [$a->id], 'action' => 'status', 'status' => 'ready'])->assertJsonPath('message', '1 post moved to Ready.');
    }

    public function test_undo_restores_each_status_and_the_original_posted_date(): void
    {
        $posted = $this->makePost(['status' => 'published', 'published_at' => '2026-01-05 09:30:00']);
        $draft = $this->makePost(['status' => 'draft']);

        $undo = $this->postJson('/api/posts/bulk', ['ids' => [$posted->id, $draft->id], 'action' => 'status', 'status' => 'archived'])
            ->assertOk()->assertJsonCount(2, 'undo')->json('undo');
        $this->assertNull($posted->refresh()->published_at);

        $this->postJson('/api/posts/bulk/undo', ['posts' => $undo])->assertOk();

        $this->assertSame(['published', '2026-01-05 09:30:00'], [$posted->refresh()->status->value, $posted->published_at->toDateTimeString()]);
        $this->assertSame(['draft', null], [$draft->refresh()->status->value, $draft->published_at]);
        $this->postJson('/api/posts/bulk/undo', ['posts' => [['id' => 1, 'status' => 'nope']]])->assertUnprocessable();
    }

    public function test_several_posts_are_deleted_with_their_files(): void
    {
        Storage::fake('public');
        $post = $this->makePost();
        Storage::disk('public')->put('post-images/1/a.png', 'x');
        $post->images()->create(['type' => 'manual_upload', 'status' => 'ready', 'file_path' => 'post-images/1/a.png']);
        $kept = $this->makePost();

        $this->postJson('/api/posts/bulk', ['ids' => [$post->id], 'action' => 'delete'])->assertOk()->assertJsonPath('message', '1 post deleted.');

        Storage::disk('public')->assertMissing('post-images/1/a.png');
        $this->assertSame([$kept->id], ContentPost::query()->pluck('id')->all());
    }

    public function test_bulk_requests_are_checked(): void
    {
        foreach ([[], ['ids' => [], 'action' => 'delete'], ['ids' => [1], 'action' => 'explode'], ['ids' => [1], 'action' => 'status'], ['ids' => [1], 'action' => 'status', 'status' => 'nope'], ['ids' => range(1, 101), 'action' => 'delete']] as $input) {
            $this->postJson('/api/posts/bulk', $input)->assertUnprocessable();
        }
    }
}
