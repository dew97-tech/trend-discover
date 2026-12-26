<?php

namespace Tests\Feature;

use App\Domain\Trending\Clustering\TitleSimilarity;
use App\Domain\Trending\Collectors\DevToCollector;
use App\Domain\Trending\Collectors\GitHubCollector;
use App\Domain\Trending\Collectors\HnCollector;
use App\Domain\Trending\Collectors\LobsteRsCollector;
use App\Domain\Trending\Collectors\RawItem;
use App\Domain\Trending\Collectors\RssCollector;
use App\Jobs\CollectSourceItemsJob;
use App\Jobs\DetectTrendsJob;
use App\Models\JobRun;
use App\Models\Source;
use App\Models\SourceItem;
use App\Models\Trend;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Sleep;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Each outside service's answer is turned into the same kind of story. */
class CollectorsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Sleep::fake();
        $this->travelTo('2026-12-25 12:00:00');
    }

    private function source(string $type, array $config = []): Source
    {
        return Source::query()->create(['name' => $type, 'type' => $type, 'is_enabled' => true, 'config' => $config]);
    }

    public function test_hacker_news(): void
    {
        Http::fake(['*' => Http::response(['hits' => [
            ['objectID' => '1', 'title' => 'With a link', 'url' => 'https://a.example.com/x', 'points' => 90, 'num_comments' => 12, 'author' => 'ann', 'created_at' => '2026-12-24T10:00:00Z'],
            ['objectID' => '2', 'title' => 'Ask HN', 'story_text' => 'Question'],
            ['objectID' => '3', 'title' => ''],
        ]])]);

        $items = app(HnCollector::class)->collect($this->source('hn', ['min_points' => 40, 'search_window_days' => 1]));

        $this->assertSame(['With a link', 'Ask HN'], $items->pluck('title')->all());
        $this->assertSame(['points' => 90, 'comments' => 12], $items[0]->metrics);
        $this->assertSame('https://news.ycombinator.com/item?id=2', $items[1]->url);
        $this->assertNull($items[1]->publishedAt);
        Http::assertSent(fn ($request) => $request['numericFilters'] === 'points>40,created_at_i>'.now()->subDay()->getTimestamp());
    }

    public function test_lobsters_filters_old_and_weak_stories_and_reads_pages(): void
    {
        $story = fn (string $id, array $more = []) => ['short_id' => $id, 'title' => "Story {$id}", 'score' => 30, 'url' => "https://a.example.com/{$id}", 'created_at' => '2026-12-25T08:00:00Z', ...$more];
        Http::fake([
            '*/newest.json' => Http::response([
                $story('a'), $story('weak', ['score' => 3]), $story('old', ['created_at' => '2026-12-01T00:00:00Z']), $story('blank', ['title' => '']),
                $story('text', ['url' => '', 'created_at' => null, 'short_id_url' => 'https://lobste.rs/s/text']),
            ]),
            '*/newest/page/2.json' => Http::response([$story('b')]),
            '*' => Http::response('', 404),
        ]);

        $items = app(LobsteRsCollector::class)->collect($this->source('lobsters', ['pages' => 3]));

        $this->assertSame(['Story a', 'Story text', 'Story b'], $items->pluck('title')->all());
        $this->assertSame('https://lobste.rs/s/text', $items[1]->url);
        $this->assertTrue($items[1]->metadata['is_text_post']);
    }

    public function test_dev_to_keeps_recent_popular_articles_once(): void
    {
        $article = fn (int $id, int $reactions, string $at) => ['id' => $id, 'title' => "Article {$id}", 'url' => "https://dev.to/{$id}", 'positive_reactions_count' => $reactions, 'published_at' => $at];
        Http::fake(['*' => Http::response([$article(1, 50, '2026-12-24T00:00:00Z'), $article(2, 1, '2026-12-24T00:00:00Z'), $article(3, 50, '2026-01-01T00:00:00Z')])]);

        $items = app(DevToCollector::class)->collect($this->source('devto', ['tags' => ['php', 'sql'], 'min_reactions' => 5, 'window_days' => 7]));

        $this->assertSame(['[Dev.to/php] Article 1'], $items->pluck('title')->all());
    }

    public function test_github_repositories_and_releases(): void
    {
        config(['services.github.token' => null]);
        Http::fake([
            '*/search/repositories*' => Http::response(['items' => [['id' => 7, 'html_url' => 'https://github.com/a/b', 'full_name' => 'a/b', 'description' => null, 'stargazers_count' => 1500, 'pushed_at' => '2026-12-24T00:00:00Z']]]),
            '*/repos/laravel/framework/releases/latest' => Http::response(['id' => 9, 'name' => 'v13', 'tag_name' => 'v13.0', 'body' => 'Notes', 'published_at' => '2026-12-24T00:00:00Z']),
            '*/repos/gone/*' => Http::response('', 404),
            '*/repos/none/*' => Http::response([]),
        ]);

        $items = app(GitHubCollector::class)->collect($this->source('github', ['release_repos' => ['laravel/framework', 'gone/repo', 'none/repo']]))->values();

        $this->assertSame(['a/b — New repository ⭐ 1,500', '[Release] laravel/framework v13'], $items->pluck('title')->all());
        $this->assertSame('https://github.com/laravel/framework/releases', $items[1]->url);
        // An empty token must not be sent as a broken one.
        Http::assertSent(fn ($request) => ! $request->hasHeader('Authorization'));

        config(['services.github.token' => 'secret']);
        app(GitHubCollector::class)->collect(new Source(['type' => 'github', 'config' => []]));
        Http::assertSent(fn ($request) => $request->hasHeader('Authorization', 'Bearer secret'));
    }

    public function test_rss_items_without_links_or_dates_and_with_views(): void
    {
        Http::fake(['*' => Http::response('<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><entry><title>Video</title><id>yt:1</id><link href="https://youtu.be/1"/><published>2026-12-24T00:00:00Z</published><media:group><media:community><media:statistics views="4000"/></media:community></media:group></entry><entry><title>Bad date</title><link href="https://youtu.be/2"/><published>soonish</published></entry></feed>')]);

        $items = app(RssCollector::class)->collect($this->source('rss', ['feeds' => [['name' => 'Tube', 'url' => 'https://yt.example.com/f']]]));

        $this->assertCount(2, $items);
        $this->assertStringContainsString('Video', $items[0]->title);
        $this->assertNotEmpty($items[0]->metrics);
        $this->assertTrue(app(RssCollector::class)->collect(new Source(['type' => 'rss', 'config' => []]))->isEmpty());
    }

    public static function services(): array
    {
        return [[HnCollector::class], [LobsteRsCollector::class], [DevToCollector::class], [GitHubCollector::class]];
    }

    #[DataProvider('services')]
    public function test_a_service_that_is_down_is_reported(string $collector): void
    {
        Http::fake(['*' => Http::response('', 503)]);

        $this->expectException(ConnectionException::class);
        app($collector)->collect(new Source(['type' => 'hn', 'config' => []]));
    }

    public function test_every_type_runs_through_the_job_and_failures_are_logged(): void
    {
        Queue::fake([DetectTrendsJob::class]);
        Http::fake(['*' => Http::response('', 503)]);

        foreach (['hn', 'lobsters', 'devto', 'github'] as $type) {
            try {
                dispatch_sync(new CollectSourceItemsJob($this->source($type)));
            } catch (ConnectionException) {
            }
        }

        $this->assertSame(4, JobRun::query()->where('status', 'failed')->count());
    }

    public function test_the_same_story_under_different_addresses_has_one_identity(): void
    {
        $hash = fn (string $url) => (new RawItem('1', $url, 'T'))->contentHash();

        $this->assertSame($hash('https://www.a.example.com/Post?utm=1#x'), $hash('http://a.example.com/post'));
        $this->assertNotSame($hash('https://a.example.com/1'), $hash('https://a.example.com/2'));
        $this->assertSame($hash('no address'), $hash(' NO address '));
    }

    public function test_similar_titles_are_grouped_and_different_ones_are_not(): void
    {
        $same = ['[Laravel News] MySQL 9 release adds vector search support', 'MySQL 9 release adds vector search support today'];
        $this->assertGreaterThan(0.6, TitleSimilarity::similarity(...$same));
        $this->assertTrue(TitleSimilarity::passesThreshold($same[0], $same[1], 0.5));
        $this->assertFalse(TitleSimilarity::passesThreshold('MySQL tips', 'MySQL tricks', 0.1));
        $this->assertFalse(TitleSimilarity::passesThreshold('Fast MySQL index lookups', 'Fast MySQL index builds', 0.3));
        $this->assertSame(0.0, TitleSimilarity::similarity('', 'Anything here'));
        $this->assertSame(1.0, TitleSimilarity::similarity('Laravel', 'The Laravel'));
    }

    public function test_detection_groups_the_same_story_from_two_sources(): void
    {
        Queue::fake([\App\Jobs\CalculateTrendScoreJob::class]);
        $item = fn (Source $source, string $title, string $url) => SourceItem::query()->create(['source_id' => $source->id, 'external_id' => md5($url), 'title' => $title, 'url' => $url, 'content_hash' => hash('sha256', $url), 'metrics' => ['points' => 10], 'metadata' => [], 'published_at' => now()]);
        $item($this->source('hn'), 'MySQL 9 release adds native vector search support', 'https://a.example.com/1');
        $item($this->source('devto'), 'MySQL 9 release adds native vector search', 'https://b.example.com/2');
        $item($this->source('lobsters'), 'Rust compiler gets twice as fast on Linux', 'https://c.example.com/3');

        dispatch_sync(new DetectTrendsJob);

        $this->assertEqualsCanonicalizing([2, 1], Trend::query()->pluck('item_count')->all());

        // A later mention joins the trend that is already there.
        $item($this->source('rss'), 'MySQL 9 release adds native vector search support', 'https://d.example.com/4');
        dispatch_sync(new DetectTrendsJob);
        $this->assertSame(3, (int) Trend::query()->max('item_count'));
        $this->assertSame(2, Trend::query()->count());
    }
}
