<?php

namespace Tests\Feature;

use App\Models\AiGeneration;
use App\Models\ContentPost;
use App\Models\PostRevision;
use App\Models\Source;
use App\Models\SourceItem;
use App\Models\SystemSetting;
use App\Models\Trend;
use App\Models\User;
use App\Repositories\Contracts\ContentPostRepositoryInterface;
use App\Services\AI\AIManager;
use App\Services\AI\AIProvider;
use App\Services\AI\AiResponse;
use App\Services\AI\PostGenerationService;
use App\Services\AI\PostSpec;
use App\Services\AI\RevisionService;
use App\Support\Heartbeat;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class QualityOfLifeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        (new \ReflectionProperty(Heartbeat::class, 'lastWrite'))->setValue(null, []);
        Sanctum::actingAs(User::factory()->create());
    }

    private function trend(string $title = 'A trend', array $attributes = []): Trend
    {
        return Trend::query()->create(['title' => $title, 'status' => 'discovered', 'trend_score' => 70, ...$attributes]);
    }

    private function makePost(): ContentPost
    {
        return app(ContentPostRepositoryInterface::class)->createWithVersion([
            'trend_id' => $this->trend()->id, 'title' => 'T1', 'hook' => 'First hook', 'body' => 'First body',
            'format' => 'quick_tip', 'tone' => 'technical', 'status' => 'ready',
        ]);
    }

    // ── Is everything running? ──────────────────────────────────────

    public function test_a_scheduler_that_just_started_counts_as_running(): void
    {
        $this->getJson('/api/system/status')->assertJsonPath('scheduler.running', false);

        event(new \Illuminate\Console\Events\CommandStarting('list', new \Symfony\Component\Console\Input\ArrayInput([]), new \Symfony\Component\Console\Output\NullOutput));
        $this->getJson('/api/system/status')->assertJsonPath('scheduler.running', false);
        event(new \Illuminate\Console\Events\CommandStarting('schedule:work', new \Symfony\Component\Console\Input\ArrayInput([]), new \Symfony\Component\Console\Output\NullOutput));

        $this->getJson('/api/system/status')->assertJsonPath('scheduler.running', true);
    }

    public function test_status_reports_what_is_not_running(): void
    {
        config(['queue.default' => 'database']);
        $this->getJson('/api/system/status')->assertOk()
            ->assertJsonPath('scheduler.running', false)
            ->assertJsonPath('worker.running', false);

        $this->artisan('schedule:run');
        Heartbeat::beat(Heartbeat::WORKER);
        $this->getJson('/api/system/status')
            ->assertJsonPath('scheduler.running', true)
            ->assertJsonPath('worker.running', true);

        $this->travel(5)->minutes();
        $this->getJson('/api/system/status')
            ->assertJsonPath('scheduler.running', false)
            ->assertJsonPath('worker.running', false);
    }

    public function test_a_worker_busy_with_a_long_job_counts_as_running(): void
    {
        config(['queue.default' => 'database']);
        $job = ['queue' => 'default', 'payload' => '{}', 'attempts' => 1, 'created_at' => time(), 'available_at' => time() - 1];
        DB::table('jobs')->insert([...$job, 'reserved_at' => time() - 400]);
        DB::table('jobs')->insert([...$job, 'reserved_at' => null]);

        $this->getJson('/api/system/status')
            ->assertJsonPath('worker.running', true)
            ->assertJsonPath('waiting_jobs', 1);
    }

    // ── Versions ────────────────────────────────────────────────────

    public function test_a_version_can_be_restored_and_the_restore_undone(): void
    {
        $post = $this->makePost();
        $this->patchJson("/api/posts/{$post->id}", ['title' => 'T2', 'hook' => 'Second hook', 'body' => str_repeat('Second body ', 6)])->assertOk();

        $versions = $this->getJson("/api/posts/{$post->id}/versions")->assertOk()->json('data');
        $this->assertSame([2, 1], array_column($versions, 'version'));

        $this->postJson("/api/posts/{$post->id}/versions/{$versions[1]['id']}/restore")
            ->assertOk()->assertJsonPath('data.hook', 'First hook')->assertJsonPath('data.version_count', 3);
        $this->getJson("/api/posts/{$post->id}/versions")->assertJsonPath('data.0.restored_from', 1);

        $this->postJson("/api/posts/{$post->id}/versions/{$versions[0]['id']}/restore")
            ->assertOk()->assertJsonPath('data.hook', 'Second hook');
    }

    public function test_a_version_cannot_be_restored_onto_another_post(): void
    {
        $version = $this->makePost()->versions()->sole();

        $this->postJson("/api/posts/{$this->makePost()->id}/versions/{$version->id}/restore")->assertNotFound();
    }

    // ── Undo removing a trend ───────────────────────────────────────

    public function test_restoring_a_trend_puts_its_stories_back_except_regrouped_ones(): void
    {
        $source = Source::query()->create(['name' => 's', 'type' => 'rss']);
        $items = collect(['a', 'b'])->map(fn ($id) => SourceItem::query()->create([
            'source_id' => $source->id, 'external_id' => $id, 'url' => "https://x.test/{$id}", 'title' => $id, 'content_hash' => hash('sha256', $id),
        ]));
        $trend = $this->trend('Keep me', ['metrics' => ['hack_style' => true]]);
        $trend->sourceItems()->attach($items->pluck('id'));

        $this->deleteJson("/api/trends/{$trend->id}")->assertOk();
        $this->assertSame(0, $items[0]->trends()->count());
        $this->trend('Regrouped')->sourceItems()->attach($items[1]->id);

        $this->postJson("/api/trends/{$trend->id}/restore")->assertOk();
        $this->assertSame([$items[0]->id], $trend->refresh()->sourceItems()->pluck('source_items.id')->all());
        $this->assertSame(['hack_style' => true], $trend->metrics);
        $this->assertNull($trend->deleted_at);
    }

    // ── Search ──────────────────────────────────────────────────────

    public function test_search_matches_parts_of_words_short_words_and_any_order(): void
    {
        $this->trend('Postgres vacuum in production');
        $this->trend('Why we moved from Go to C#');
        $this->trend('A 100% coverage myth');
        $titles = fn (string $q) => $this->getJson('/api/trends?search='.urlencode($q))->assertOk()->json('data.*.title');

        $this->assertSame(['Postgres vacuum in production'], $titles('production postg'));
        $this->assertSame(['Why we moved from Go to C#'], $titles('C#'));
        $this->assertSame(['A 100% coverage myth'], $titles('100%'));
        $this->assertSame([], $titles('_'));
    }

    // ── Writing in the author's voice ───────────────────────────────

    /** @return object{prompts: list<string>} */
    private function recordSystemPrompts(): object
    {
        $provider = new class implements AIProvider
        {
            public array $prompts = [];

            public function complete(string $systemPrompt, string $userPrompt): AiResponse
            {
                $this->prompts[] = $systemPrompt;

                return new AiResponse(data: ['hook' => 'H', 'body' => 'B', 'context' => 'c'], durationMs: 1, tokensIn: 0, tokensOut: 0, model: 'fake');
            }
        };
        $this->mock(AIManager::class)->shouldReceive('provider')->andReturn($provider);

        return $provider;
    }

    public function test_the_writing_profile_is_saved_and_used_when_writing_and_revising(): void
    {
        $this->patchJson('/api/settings', ['writing_profile' => ['about' => 'Backend lead in Dhaka', 'samples' => 'We broke prod. Twice.', 'avoid' => null]])
            ->assertOk()->assertJsonPath('writing_profile.about', 'Backend lead in Dhaka')->assertJsonPath('writing_profile.avoid', '');
        $post = $this->makePost();
        $ai = $this->recordSystemPrompts();

        app(PostGenerationService::class)->generate($post->trend, new PostSpec('quick_tip'));
        app(RevisionService::class)->revise(PostRevision::query()->create([
            'content_post_id' => $post->id, 'target' => 'hook', 'instruction' => 'Shorter', 'body_before' => 'B', 'status' => 'pending',
        ]));

        $writing = array_values(array_filter($ai->prompts, fn ($p) => str_contains($p, 'LinkedIn posts')));
        $this->assertCount(2, $writing);
        foreach ($writing as $prompt) {
            $this->assertStringContainsString('Backend lead in Dhaka', $prompt);
            $this->assertStringContainsString('We broke prod. Twice.', $prompt);
            // Revisions used to send the placeholder instead of the writing rules.
            $this->assertStringNotContainsString('{{', $prompt);
            $this->assertStringContainsString('Never invent statistics', $prompt);
        }
    }

    public function test_a_retry_finds_the_first_post_whatever_order_the_database_returns_keys_in(): void
    {
        $trend = $this->trend();
        $write = fn () => app(PostGenerationService::class)->generate($trend, new PostSpec('quick_tip'));
        $write();

        // What MySQL does to JSON columns on its own.
        AiGeneration::query()->where('kind', 'research')->get()->each(function (AiGeneration $row): void {
            $row->forceFill(['result' => array_reverse($row->result, true)])->save();
        });

        $this->assertTrue($write()['cached']);
        $this->assertSame(1, ContentPost::query()->count());
    }

    public function test_changing_the_voice_writes_a_new_post_instead_of_reusing_one(): void
    {
        $trend = $this->trend();
        $write = fn () => app(PostGenerationService::class)->generate($trend, new PostSpec('quick_tip'));

        $first = $write();
        $this->assertTrue($write()['cached']);

        SystemSetting::put('writing.profile', ['about' => 'Someone new']);
        $second = $write();

        $this->assertFalse($second['cached']);
        $this->assertNotSame($first['post']->id, $second['post']->id);
    }
}
