<?php

namespace Tests\Feature;

use App\Domain\Trending\Scoring\DimensionScorers;
use App\Domain\Trending\Scoring\ScoreEngine;
use App\Jobs\CalculateTrendScoreJob;
use App\Jobs\DetectTrendsJob;
use App\Models\ContentPost;
use App\Models\PostRevision;
use App\Models\Source;
use App\Models\SourceItem;
use App\Models\Trend;
use App\Models\User;
use App\Services\AI\AIManager;
use App\Services\AI\AIProvider;
use App\Services\AI\AiResponse;
use App\Services\AI\RevisionService;
use App\Support\Hashtags;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class StudioAndScoringTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Sanctum::actingAs(User::factory()->create());
    }

    private function trend(array $attributes = []): Trend
    {
        return Trend::query()->create(['title' => 'Index tips', 'status' => 'discovered', ...$attributes]);
    }

    private function makePost(Trend $trend, array $attributes = []): ContentPost
    {
        return ContentPost::query()->create(['trend_id' => $trend->id, 'title' => 'T', 'hook' => 'Hook', 'body' => 'Body', 'format' => 'quick_tip', 'status' => 'ready', ...$attributes]);
    }

    // ── Studio ──────────────────────────────────────────────────────

    public function test_posts_are_grouped_by_trend_filtered_and_paged(): void
    {
        $kept = $this->trend(['title' => 'Kept']);
        $gone = $this->trend(['title' => 'Gone']);
        $this->makePost($kept, ['body' => 'About indexes']);
        $this->makePost($kept, ['status' => 'draft', 'format' => 'sql_hack']);
        $this->makePost($gone, ['status' => 'archived']);
        $gone->delete();

        $all = $this->getJson('/api/posts/grouped')->assertOk();
        $this->assertEqualsCanonicalizing(['Kept', 'Gone'], $all->json('data.*.trend.title'));
        $this->getJson('/api/posts/grouped?status=ready,draft')->assertJsonPath('data.0.post_count', 2)->assertJsonCount(1, 'data')->assertJsonPath('data.0.trend.deleted', false);
        $this->getJson('/api/posts/grouped?status=archived')->assertJsonPath('data.0.trend.deleted', true);
        $this->getJson('/api/posts/grouped?status=nonsense')->assertJsonCount(2, 'data');
        $this->getJson('/api/posts/grouped?format=sql_hack')->assertJsonPath('data.0.post_count', 1);
        $this->getJson('/api/posts/grouped?search=index')->assertJsonCount(1, 'data.0.posts');

        $page = $this->getJson('/api/posts/grouped?per_page=1')->assertJsonCount(1, 'data');
        $next = $this->getJson('/api/posts/grouped?per_page=1&cursor='.$page->json('next_cursor'))->assertJsonCount(1, 'data')->assertJsonPath('next_cursor', null);
        $this->assertNotSame($page->json('data.0.trend.id'), $next->json('data.0.trend.id'));
    }

    public function test_posts_are_edited_and_deleted_one_by_one_or_per_trend(): void
    {
        $trend = $this->trend();
        $first = $this->makePost($trend);
        $this->makePost($trend);
        $other = $this->makePost($this->trend());

        $this->patchJson("/api/posts/{$first->id}", ['title' => 'New', 'hook' => 'H', 'body' => 'Three little words'.str_repeat(' and more', 6), 'hashtags' => ['#my-sql', 'MySql']])
            ->assertOk()->assertJsonPath('data.hashtags', ['MySql'])->assertJsonPath('data.word_count', 15);
        $this->postJson("/api/posts/{$first->id}/hashtags")->assertAccepted();
        $this->deleteJson("/api/posts/{$other->id}")->assertOk();
        $this->deleteJson("/api/posts?trend_id={$trend->id}")->assertOk()->assertJsonPath('deleted', 2);
        $this->assertSame(0, ContentPost::query()->count());
        $this->getJson("/api/posts/{$first->id}")->assertNotFound();
    }

    // ── Fixing part of a post ───────────────────────────────────────

    private function answering(array $data): void
    {
        $this->app->bind(AIManager::class, fn () => new class($data) extends AIManager
        {
            public function __construct(private readonly array $data) {}

            public function provider(): AIProvider
            {
                return new class($this->data) implements AIProvider
                {
                    public function __construct(private readonly array $data) {}

                    public function complete(string $systemPrompt, string $userPrompt): AiResponse
                    {
                        return $this->data === []
                            ? throw new \RuntimeException('AI is down')
                            : new AiResponse(data: $this->data, durationMs: 1, tokensIn: 1, tokensOut: 1, model: 'x');
                    }
                };
            }
        });
    }

    private function revise(string $target): array
    {
        $post = $this->makePost($this->trend());
        $revision = $post->revisions()->create(['target' => $target, 'instruction' => 'Shorter', 'status' => 'pending', 'hook_before' => 'Hook', 'body_before' => 'Body', 'reference' => 'Like this']);

        return app(RevisionService::class)->revise($revision);
    }

    public function test_a_fix_returns_only_the_part_that_was_asked_for(): void
    {
        $this->answering(['hook' => str_repeat('a', 900), 'body' => 'New body', 'notes' => 'Cut a line']);

        $hook = $this->revise(PostRevision::TARGET_HOOK);
        $this->assertNull($hook['body']);
        $this->assertLessThan(900, mb_strlen($hook['hook']));
        $this->assertSame(['hook' => null, 'body' => 'New body', 'notes' => 'Cut a line'], $this->revise('body'));
    }

    public static function badFixes(): array
    {
        return [
            'no hook' => ['hook', ['hook' => ' '], 'without a hook'],
            'no body' => ['body', ['notes' => 'x'], 'without a body'],
            'too long' => ['body', ['body' => str_repeat('a', 3001)], '3000-character limit'],
            'AI is down' => ['body', [], 'AI is down'],
        ];
    }

    #[DataProvider('badFixes')]
    public function test_a_bad_fix_is_refused_with_a_reason(string $target, array $answer, string $reason): void
    {
        $this->answering($answer);

        $this->expectExceptionMessage($reason);
        $this->revise($target);
    }

    // ── Scores ──────────────────────────────────────────────────────

    public function test_scores_react_to_junk_age_and_repetition(): void
    {
        $this->assertSame(25.0, DimensionScorers::usefulness($this->trend(['metrics' => ['flags' => ['repo_no_description' => true]]])));
        $loud = $this->trend(['title' => 'Performance tips and tricks guide', 'metrics' => ['flags' => ['emoji_heavy' => true]]]);
        $this->assertLessThanOrEqual(45.0, DimensionScorers::usefulness($loud));
        config(['trending.hack_keywords' => []]);
        $this->assertSame(0, DimensionScorers::hackHits($loud));

        $undated = new Trend(['title' => 'x']);
        $this->assertSame([5.0, 0.0], [DimensionScorers::freshness($undated), DimensionScorers::momentum($undated)]);

        foreach (range(1, 4) as $n) {
            $this->trend(['title' => 'MySQL 9 release adds vector search support', 'item_count' => 1, 'first_seen_at' => now()]);
        }
        $crowded = $this->trend(['title' => 'MySQL 9 release adds vector search support', 'item_count' => 9, 'first_seen_at' => now()]);
        $alone = $this->trend(['title' => 'Rust compiler gets twice as fast', 'item_count' => 1, 'first_seen_at' => now()]);
        $engine = app(ScoreEngine::class);
        $this->assertGreaterThan($engine->score($alone)['saturation_score'], $engine->score($crowded)['saturation_score']);

        CalculateTrendScoreJob::dispatchSync(9999);
        $this->assertDatabaseHas('job_runs', ['job_class' => CalculateTrendScoreJob::class, 'status' => 'success']);
    }

    public function test_grouping_flags_farmed_repositories_and_keeps_the_best_title(): void
    {
        Queue::fake([CalculateTrendScoreJob::class]);
        $source = Source::query()->create(['name' => 'github', 'type' => 'github']);
        $item = fn (string $title, array $more = []) => SourceItem::query()->create(['source_id' => $source->id, 'external_id' => md5($title), 'title' => $title, 'url' => 'https://a.example.com/'.md5($title), 'content_hash' => hash('sha256', $title), 'metrics' => [], 'metadata' => [], 'published_at' => now()->subHours(2), ...$more]);
        $item('🚀🚀 a/b — New repository', ['metrics' => ['stars' => 900], 'metadata' => ['kind' => 'repository', 'github_created_at' => now()->subDay()->toIso8601String()]]);
        $item('MySQL release adds native vector search support', ['metrics' => ['points' => 1]]);
        $item('MySQL release adds native vector search support today', ['metrics' => ['points' => 80], 'summary' => 'Better', 'published_at' => now()->subHour()]);

        dispatch_sync(new DetectTrendsJob);

        $repo = Trend::query()->where('title', 'like', '%a/b%')->sole();
        $this->assertEqualsCanonicalizing(['repo_no_description', 'suspect_velocity', 'emoji_heavy'], array_keys($repo->metrics['flags']));
        $story = Trend::query()->where('title', 'like', '%vector%')->sole();
        $this->assertSame(['MySQL release adds native vector search support today', 'Better', 2], [$story->title, $story->summary, $story->item_count]);

        // The very same article seen again joins by its address, whatever its title.
        $item('Completely different words here', ['content_hash' => hash('sha256', 'MySQL release adds native vector search support'), 'external_id' => 'again']);
        dispatch_sync(new DetectTrendsJob);
        $this->assertSame(3, $story->refresh()->item_count);
        dispatch_sync(new DetectTrendsJob);
        $this->assertSame(2, Trend::query()->count());
    }

    public function test_hashtags_are_cleaned(): void
    {
        $this->assertSame(['MySQL', 'WebDev'], Hashtags::sanitize('#MySQL, web-dev mysql'));
        $this->assertSame(['Ok'], Hashtags::sanitize([1, '  ', '##', '!!', str_repeat('a', 200), 'ok']));
        $this->assertSame([], Hashtags::sanitize(null));
        $this->assertLessThanOrEqual(10, count(Hashtags::sanitize(range('a', 'z'))));
    }

    // ── Schedules ───────────────────────────────────────────────────

    public function test_schedules_are_listed_and_their_images_managed(): void
    {
        Storage::fake('public');
        $id = $this->postJson('/api/schedules', ['name' => 'Weekly', 'days' => [1], 'run_at' => '08:00', 'timezone' => 'UTC', 'posts_per_run' => 1, 'tone' => 'technical', 'plan_posts' => false])->assertCreated()->assertJsonPath('data.plan_posts', false)->json('data.id');
        $this->getJson('/api/schedules')->assertOk()->assertJsonPath('data.*.id', fn (array $ids) => in_array($id, $ids, true));

        $upload = fn () => $this->post("/api/schedules/{$id}/images", ['image' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json']);
        $image = $upload()->assertCreated()->json('data.images.0.id');
        $other = \App\Models\PostSchedule::query()->create(['name' => 'Other', 'days' => [1], 'run_at' => '08:00']);
        $this->deleteJson("/api/schedules/{$other->id}/images/{$image}")->assertNotFound();
        $this->deleteJson("/api/schedules/{$id}/images/{$image}")->assertOk()->assertJsonCount(0, 'data.images');
        $this->assertSame([], Storage::disk('public')->allFiles());

        foreach (range(1, 30) as $n) {
            \App\Models\PostSchedule::query()->find($id)->images()->create(['file_path' => "x{$n}", 'original_name' => 'x']);
        }
        $upload()->assertUnprocessable();
    }
}
