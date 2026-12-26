<?php

namespace Tests\Feature;

use App\Domain\Trending\Collectors\RssCollector;
use App\Domain\Trending\Scoring\DimensionScorers;
use App\Jobs\CollectSourceItemsJob;
use App\Models\Category;
use App\Models\Source;
use App\Models\SourceItem;
use App\Models\SystemSetting;
use App\Models\Technology;
use App\Models\Trend;
use App\Models\User;
use App\Support\FocusTopics;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Console\QueuedCommand;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FeedsAndTopicsTest extends TestCase
{
    use RefreshDatabase;

    private const CHANNEL = 'UCabcdefghijklmnopqrstuv';

    protected function setUp(): void
    {
        parent::setUp();

        Sanctum::actingAs(User::factory()->create());
    }

    private function rss(string $title = 'My Blog', string $item = 'Newest story'): string
    {
        return "<?xml version=\"1.0\"?><rss><channel><title>{$title}</title><item><title>{$item}</title><link>https://blog.example.com/1</link></item></channel></rss>";
    }

    private function atom(string $title): string
    {
        return "<feed xmlns=\"http://www.w3.org/2005/Atom\"><title>{$title}</title><entry><title>Video</title><link href=\"https://youtu.be/1\"/></entry></feed>";
    }

    private function feedsOf(string $source): array
    {
        return Source::query()->where('name', $source)->first()?->config['feeds'] ?? [];
    }

    // ── Following feeds ─────────────────────────────────────────────

    public function test_a_feed_address_is_followed_and_collected_at_once(): void
    {
        Queue::fake();
        Http::fake(['*' => Http::response($this->rss())]);

        $this->postJson('/api/feeds', ['url' => 'https://blog.example.com/feed'])->assertCreated()
            ->assertJsonPath('message', 'Following My Blog. Latest: Newest story')
            ->assertJsonPath('data.feeds.0', ['name' => 'My Blog', 'url' => 'https://blog.example.com/feed', 'problem' => null]);

        Queue::assertPushed(CollectSourceItemsJob::class);
    }

    public function test_a_home_page_leads_to_its_feed(): void
    {
        Queue::fake();
        Http::fake([
            'https://blog.example.com/posts.xml' => Http::response($this->rss('Found it')),
            'https://plain.example.com/rss.xml' => Http::response($this->rss('Guessed it')),
            'https://blog.example.com/' => Http::response('<link rel="alternate" type="application/rss+xml" href="/posts.xml">'),
            'https://plain.example.com/about' => Http::response('<p>No hints here</p>'),
            '*' => Http::response('', 404),
        ]);

        $this->postJson('/api/feeds', ['url' => 'https://blog.example.com/', 'name' => 'Chosen name'])->assertCreated();
        $this->postJson('/api/feeds', ['url' => 'plain.example.com/about'])->assertCreated();

        // Equal, not same: MySQL returns JSON keys in its own order.
        $this->assertEquals([
            ['name' => 'Chosen name', 'url' => 'https://blog.example.com/posts.xml'],
            ['name' => 'Guessed it', 'url' => 'https://plain.example.com/rss.xml'],
        ], $this->feedsOf('engineering-rss'));
    }

    public function test_youtube_channels_are_followed_by_id_or_handle(): void
    {
        Queue::fake();
        $feed = 'https://www.youtube.com/feeds/videos.xml?channel_id=';
        Http::fake([
            $feed.self::CHANNEL => Http::response($this->atom('By id')),
            $feed.'UCzzzzzzzzzzzzzzzzzzzzzz' => Http::response($this->atom('By handle')),
            'https://www.youtube.com/@someone' => Http::response('{"externalId":"UCzzzzzzzzzzzzzzzzzzzzzz"}'),
            'https://www.youtube.com/@nobody' => Http::response('<html></html>'),
        ]);

        $this->postJson('/api/feeds', ['url' => 'https://www.youtube.com/channel/'.self::CHANNEL])->assertCreated();
        $this->postJson('/api/feeds', ['url' => 'https://www.youtube.com/@someone'])->assertCreated();
        $this->postJson('/api/feeds', ['url' => 'https://www.youtube.com/@nobody'])->assertUnprocessable();

        $this->assertSame(['By id', 'By handle'], array_column($this->feedsOf('youtube'), 'name'));
        $this->assertSame([], $this->feedsOf('engineering-rss'));
    }

    public function test_duplicates_shared_names_and_the_limit_are_handled(): void
    {
        Queue::fake();
        Http::fake(['*' => Http::response($this->rss())]);

        $this->postJson('/api/feeds', ['url' => 'https://blog.example.com/feed'])->assertCreated();
        $this->postJson('/api/feeds', ['url' => 'http://www.blog.example.com/feed/'])->assertUnprocessable()->assertJsonPath('errors.url.0', 'You already follow that feed.');
        $this->postJson('/api/feeds', ['url' => 'https://other.example.com/feed'])->assertCreated();
        $this->assertSame(['My Blog', 'My Blog 2'], array_column($this->feedsOf('engineering-rss'), 'name'));

        Source::query()->where('name', 'engineering-rss')->sole()->update(['config' => ['feeds' => array_map(fn ($n) => ['name' => "f{$n}", 'url' => "https://x{$n}.example.com"], range(1, 60))]]);
        $this->postJson('/api/feeds', ['url' => 'https://more.example.com/feed'])->assertUnprocessable();
    }

    public function test_a_site_without_a_feed_or_on_a_private_network_is_explained(): void
    {
        Http::fake(['*' => Http::response('<p>Just a page</p>')]);

        $this->assertStringContainsString('No feed was found', $this->postJson('/api/feeds', ['url' => 'https://blog.example.com'])->assertUnprocessable()->json('errors.url.0'));
        $this->assertStringContainsString('private network', $this->postJson('/api/feeds', ['url' => 'http://192.168.1.1/feed'])->assertUnprocessable()->json('errors.url.0'));
    }

    public function test_a_feed_can_be_removed(): void
    {
        $source = Source::query()->create(['name' => 'engineering-rss', 'type' => 'rss', 'config' => ['items_per_feed' => 5, 'feeds' => [['name' => 'A', 'url' => 'https://a.example.com'], ['name' => 'B', 'url' => 'https://b.example.com']]]]);

        $this->deleteJson("/api/sources/{$source->id}/feeds", ['url' => 'https://a.example.com'])->assertOk()->assertJsonCount(1, 'data.feeds');
        $this->deleteJson("/api/sources/{$source->id}/feeds", ['url' => 'https://a.example.com'])->assertNotFound();
        $this->assertSame(5, $source->refresh()->config['items_per_feed']);
    }

    public function test_broken_feeds_do_not_stop_the_others_and_are_shown(): void
    {
        Http::fake([
            'https://good.example.com/*' => Http::response($this->rss()),
            'https://html.example.com/*' => Http::response('<html><b>not a feed'),
            'https://gone.example.com/*' => Http::response('', 410),
        ]);
        $feeds = fn (string ...$hosts) => ['feeds' => array_map(fn ($h) => ['name' => $h, 'url' => "https://{$h}.example.com/feed"], $hosts)];
        $source = Source::query()->create(['name' => 'engineering-rss', 'type' => 'rss', 'is_enabled' => true, 'config' => $feeds('html', 'gone', 'good')]);

        dispatch_sync(new CollectSourceItemsJob($source, chainDetection: false));

        $this->assertSame(1, SourceItem::query()->count());
        $shown = collect($this->getJson('/api/sources')->json('data.0.feeds'))->pluck('problem', 'name');
        $this->assertNull($shown['good']);
        $this->assertStringContainsString('no longer returns a feed', $shown['html']);
        $this->assertStringContainsString('410', $shown['gone']);

        $this->expectException(ConnectionException::class);
        app(RssCollector::class)->collect(new Source(['type' => 'rss', 'config' => $feeds('html')]));
    }

    public function test_rss_1_feeds_are_understood(): void
    {
        Http::fake(['*' => Http::response('<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"><channel><title>Old</title></channel><item><title>One</title><link>https://a.example.com/1</link></item></rdf:RDF>')]);

        $this->assertCount(1, app(RssCollector::class)->fetchFeed('https://a.example.com/rdf'));
    }

    public function test_seeding_again_keeps_what_was_changed_in_settings(): void
    {
        $this->seed(DatabaseSeeder::class);
        Source::query()->where('name', 'youtube')->sole()->update(['is_enabled' => false, 'config' => ['feeds' => []]]);
        SystemSetting::put('generation.limits', ['daily_ai_call_budget' => 7]);

        $this->seed(DatabaseSeeder::class);

        $this->assertFalse(Source::query()->where('name', 'youtube')->sole()->is_enabled);
        $this->assertSame([], $this->feedsOf('youtube'));
        $this->assertSame(7, SystemSetting::get('generation.limits')['daily_ai_call_budget']);
    }

    // ── Focus topics ────────────────────────────────────────────────

    public function test_choosing_focus_topics_changes_scores_filters_and_rescoring(): void
    {
        $go = Technology::query()->create(['name' => 'Golang', 'slug' => 'golang']);
        Category::query()->create(['name' => 'Databases', 'slug' => 'databases']);
        $trend = Trend::query()->create(['title' => 'Golang generics', 'status' => 'discovered', 'trend_score' => 50]);
        $trend->technologies()->attach($go);
        $before = DimensionScorers::focus($trend->load('technologies', 'category'));
        Queue::fake();

        $choice = ['technology_slugs' => ['golang'], 'category_slugs' => ['databases']];
        $this->patchJson('/api/settings', ['focus' => $choice])->assertOk()->assertJsonPath('focus', $choice);
        $this->patchJson('/api/settings', ['focus' => $choice])->assertOk();

        Queue::assertPushed(QueuedCommand::class, 1);
        $this->assertGreaterThan($before, DimensionScorers::focus($trend));
        $this->getJson('/api/trends?focus=1')->assertJsonCount(1, 'data');
        $this->getJson('/api/taxonomy')->assertJsonPath('focus', $choice);

        $this->patchJson('/api/settings', ['focus' => ['technology_slugs' => [], 'category_slugs' => []]])->assertOk();
        $this->getJson('/api/trends?focus=1')->assertJsonCount(0, 'data');
        $this->patchJson('/api/settings', ['focus' => ['technology_slugs' => ['nope'], 'category_slugs' => []]])->assertUnprocessable();
    }

    public function test_every_default_focus_topic_exists(): void
    {
        $this->seed(DatabaseSeeder::class);

        $this->assertEqualsCanonicalizing(FocusTopics::technologies(), Technology::query()->whereIn('slug', FocusTopics::technologies())->pluck('slug')->all());
        $this->assertEqualsCanonicalizing(FocusTopics::categories(), Category::query()->whereIn('slug', FocusTopics::categories())->pluck('slug')->all());
    }

    public function test_technologies_can_be_added_matched_and_removed(): void
    {
        $trend = Trend::query()->create(['title' => 'Why C# records matter', 'status' => 'discovered']);
        Trend::query()->create(['title' => 'Plain C pointers', 'status' => 'discovered']);

        $id = $this->postJson('/api/technologies', ['name' => 'C#', 'aliases' => ['csharp', 'csharp']])->assertCreated()->assertJsonPath('data.slug', 'c-sharp')->json('data.id');
        $this->postJson('/api/technologies', ['name' => 'C++'])->assertCreated()->assertJsonPath('data.slug', 'c-plus-plus');
        $this->postJson('/api/technologies', ['name' => 'c#'])->assertUnprocessable();
        $this->postJson('/api/technologies', ['name' => '!!'])->assertUnprocessable();
        $this->assertSame([$id], $trend->refresh()->technologies->pluck('id')->all());

        $this->patchJson('/api/settings', ['focus' => ['technology_slugs' => ['c-sharp'], 'category_slugs' => []]])->assertOk();
        $this->deleteJson("/api/technologies/{$id}")->assertOk();
        $this->assertSame([], FocusTopics::technologies());
        $this->assertCount(0, $trend->refresh()->technologies);
        $this->assertNotContains('C#', array_column($this->getJson('/api/taxonomy')->json('technologies'), 'name'));

        $this->postJson('/api/technologies', ['name' => 'C#'])->assertCreated()->assertJsonPath('data.id', $id);
        $this->assertSame(['csharp'], Technology::query()->find($id)->aliases);
    }
}
