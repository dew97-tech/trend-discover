<?php

namespace Tests\Feature;

use App\Domain\Trending\Collectors\RssCollector;
use App\Enums\SourceType;
use App\Jobs\CollectSourceItemsJob;
use App\Jobs\GenerateHashtagsJob;
use App\Jobs\GenerateImagePromptJob;
use App\Jobs\SuggestSnippetJob;
use App\Models\AiGeneration;
use App\Models\ContentPost;
use App\Models\Source;
use App\Models\SourceItem;
use App\Models\SystemSetting;
use App\Models\Trend;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SecurityHardeningTest extends TestCase
{
    use RefreshDatabase;

    private const STRONG = 'correct-horse-battery';

    private function registration(string $email): array
    {
        return [
            'name' => 'Someone',
            'email' => $email,
            'password' => self::STRONG,
            'password_confirmation' => self::STRONG,
        ];
    }

    private function makePost(): ContentPost
    {
        $trend = Trend::query()->create(['title' => 'T', 'status' => 'discovered', 'trend_score' => 70]);

        return ContentPost::query()->create([
            'trend_id' => $trend->id, 'title' => 'Post', 'hook' => 'Hook',
            'body' => str_repeat('body ', 100), 'format' => 'quick_tip',
            'tone' => 'technical', 'status' => 'ready',
        ]);
    }

    public function test_first_account_can_register_then_registration_closes(): void
    {
        $this->postJson('/api/auth/register', $this->registration('owner@example.test'))->assertCreated();
        $this->postJson('/api/auth/register', $this->registration('stranger@example.test'))->assertForbidden();

        $this->assertDatabaseCount('users', 1);
    }

    public function test_login_throttle_cannot_be_bypassed_by_changing_email_case(): void
    {
        User::factory()->create(['email' => 'owner@example.test']);

        foreach (['owner', 'Owner', 'oWner', 'owNer', 'ownEr'] as $local) {
            $this->postJson('/api/auth/login', ['email' => $local.'@example.test', 'password' => 'nope']);
        }

        $this->postJson('/api/auth/login', ['email' => 'OWNER@example.test', 'password' => 'nope'])
            ->assertStatus(429);
    }

    public function test_login_throttle_caps_password_spraying_from_one_ip(): void
    {
        $statuses = [];

        for ($i = 0; $i < 30; $i++) {
            $statuses[] = $this->postJson('/api/auth/login', [
                'email' => "victim{$i}@example.test", 'password' => 'nope',
            ])->status();
        }

        $this->assertContains(429, $statuses);
    }

    public static function malformedFilters(): array
    {
        return [
            'status array' => ['/api/posts?filter[status][]=draft'],
            'search array' => ['/api/posts?search[]=x'],
            'format array' => ['/api/posts?format[a][b]=x'],
            'filter scalar' => ['/api/posts?filter=x'],
        ];
    }

    #[DataProvider('malformedFilters')]
    public function test_malformed_post_filters_never_cause_a_server_error(string $url): void
    {
        Sanctum::actingAs(User::factory()->create());

        $this->assertLessThan(500, $this->getJson($url)->status());
    }

    public static function aiJobs(): array
    {
        return [
            'hashtags' => [GenerateHashtagsJob::class],
            'snippet' => [SuggestSnippetJob::class],
            'image prompt' => [GenerateImagePromptJob::class],
        ];
    }

    #[DataProvider('aiJobs')]
    public function test_every_ai_job_honours_the_daily_budget(string $job): void
    {
        $post = $this->makePost();
        SystemSetting::put('generation.limits', ['daily_ai_call_budget' => 1], group: 'cost_control');
        AiGeneration::query()->create([
            'provider' => 'x', 'kind' => 'post', 'idempotency_key' => 'k', 'model' => 'm',
            'status' => 'success', 'request_hash' => 'h',
        ]);

        dispatch_sync(new $job($post->id));

        $this->assertSame(1, AiGeneration::query()->count(), 'An AI call was made after the budget ran out.');
    }

    public function test_ai_endpoints_are_rate_limited(): void
    {
        Queue::fake();
        Sanctum::actingAs(User::factory()->create());
        $post = $this->makePost();

        $statuses = [];
        for ($i = 0; $i < 40; $i++) {
            $statuses[] = $this->postJson("/api/posts/{$post->id}/images/snippet", ['force' => true])->status();
        }

        $this->assertContains(429, $statuses);
    }

    public function test_api_responses_carry_security_headers(): void
    {
        $this->getJson('/api/health')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Referrer-Policy', 'no-referrer');
    }

    public function test_health_does_not_disclose_the_environment(): void
    {
        $this->getJson('/api/health')->assertOk()->assertJsonMissingPath('environment');
    }

    private function feedSource(string $item): Source
    {
        Http::fake(['*' => Http::response("<rss><channel>{$item}</channel></rss>")]);

        return new Source([
            'name' => 'feeds', 'type' => SourceType::Rss,
            'config' => ['feeds' => [['name' => 'F', 'url' => 'https://feed.example.test/rss']]],
        ]);
    }

    public function test_feed_items_with_script_urls_are_dropped(): void
    {
        $source = $this->feedSource(
            '<item><title>Bad</title><link>javascript:alert(1)</link></item>'
            .'<item><title>Good</title><link>https://ok.example.test/a</link></item>',
        );
        $source->save();

        dispatch_sync(new CollectSourceItemsJob($source, chainDetection: false));

        $this->assertSame(['https://ok.example.test/a'], SourceItem::query()->pluck('url')->all());
    }

    public function test_one_malformed_feed_date_does_not_abort_collection(): void
    {
        $items = (new RssCollector)->collect($this->feedSource(
            '<item><title>A</title><link>https://ok.example.test/a</link><pubDate>not a date</pubDate></item>'
            .'<item><title>B</title><link>https://ok.example.test/b</link></item>',
        ));

        $this->assertCount(2, $items);
    }

    public function test_svg_uploads_are_rejected(): void
    {
        Storage::fake('public');
        Sanctum::actingAs(User::factory()->create());
        $post = $this->makePost();

        $svg = UploadedFile::fake()->createWithContent(
            'x.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        );

        $this->postJson("/api/posts/{$post->id}/images/upload", ['image' => $svg])->assertUnprocessable();
    }

    public function test_browser_login_uses_a_session_cookie_and_never_exposes_a_token(): void
    {
        User::factory()->create(['email' => 'owner@example.test', 'password' => self::STRONG]);
        $origin = ['Origin' => 'http://localhost:5173'];

        $this->postJson('/api/auth/login', ['email' => 'Owner@example.test', 'password' => self::STRONG], $origin)
            ->assertOk()
            ->assertJsonPath('user.email', 'owner@example.test')
            ->assertJsonMissingPath('token');

        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->getJson('/api/auth/me', $origin)->assertOk();
        $this->postJson('/api/auth/logout', [], $origin)->assertOk();
        $this->assertGuest('web');
    }

    public function test_non_browser_clients_still_receive_a_bearer_token(): void
    {
        User::factory()->create(['email' => 'cli@example.test', 'password' => self::STRONG]);

        $token = $this->postJson('/api/auth/login', ['email' => 'cli@example.test', 'password' => self::STRONG])
            ->assertOk()->json('token');

        $this->withToken($token)->getJson('/api/auth/me')->assertOk();
        $this->withToken($token)->postJson('/api/auth/logout')->assertOk();
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_registration_can_be_reopened_by_configuration(): void
    {
        User::factory()->create();
        $this->getJson('/api/auth/registration')->assertExactJson(['open' => false]);

        config(['auth.allow_registration' => true]);

        $this->getJson('/api/auth/registration')->assertExactJson(['open' => true]);
        $this->postJson('/api/auth/register', $this->registration('second@example.test'))->assertCreated();
    }

    public function test_trend_search_works_without_fulltext_support(): void
    {
        if (DB::getDriverName() !== 'sqlite') {
            $this->markTestSkipped('Covers the SQLite fallback. MySQL full-text needs committed rows.');
        }

        Sanctum::actingAs(User::factory()->create());
        $this->makePost();

        $this->getJson('/api/trends?search=T')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/trends?search=missing')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_browser_sessions_end_after_sixty_minutes_even_when_active(): void
    {
        User::factory()->create(['email' => 'owner@example.test', 'password' => self::STRONG]);
        $origin = ['Origin' => 'http://localhost:5173'];

        $this->postJson('/api/auth/login', ['email' => 'owner@example.test', 'password' => self::STRONG], $origin)
            ->assertOk()->assertJsonStructure(['expires_at']);

        foreach ([30, 29] as $minutes) {
            $this->travel($minutes)->minutes();
            $this->getJson('/api/auth/me', $origin)->assertOk()->assertJsonStructure(['data', 'expires_at']);
        }

        $this->travel(2)->minutes();
        $this->getJson('/api/dashboard', $origin)->assertUnauthorized();
        // Guards cache their user for the whole test process, unlike real requests.
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/auth/me', $origin)->assertUnauthorized();
    }

    public function test_closed_registration_does_not_reveal_which_emails_exist(): void
    {
        User::factory()->create(['email' => 'owner@example.test']);

        foreach (['owner@example.test', 'stranger@example.test', 'not-an-email'] as $email) {
            $this->postJson('/api/auth/register', $this->registration($email))
                ->assertForbidden()
                ->assertJsonPath('message', 'Registration is closed on this workspace.');
        }
    }

    public function test_client_ip_is_only_taken_from_trusted_proxies(): void
    {
        $attempt = fn (int $i) => $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.1'])->postJson(
            '/api/auth/login',
            ['email' => "u{$i}@example.test", 'password' => 'nope'],
            ['X-Forwarded-For' => "203.0.113.{$i}"],
        )->status();

        // Untrusted: rotating the header must not dodge the per-IP limit.
        $this->assertContains(429, array_map($attempt, range(1, 25)));

        // Trusted: each real client gets its own limit.
        config(['trustedproxy.proxies' => '10.0.0.1']);
        $this->assertNotContains(429, array_map($attempt, range(101, 125)));
    }

    public function test_overview_reflects_post_changes_immediately(): void
    {
        Sanctum::actingAs(User::factory()->create());
        $this->getJson('/api/dashboard')->assertJsonPath('generated_posts', 0);

        $post = $this->makePost();
        $this->getJson('/api/dashboard')->assertJsonPath('generated_posts', 1)->assertJsonPath('published', 0)->assertJsonPath('queue_count', 1);

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'published'])->assertOk();
        $this->getJson('/api/dashboard')->assertJsonPath('published', 1)->assertJsonPath('queue_count', 0);

        $this->deleteJson("/api/posts/{$post->id}")->assertOk();
        $this->getJson('/api/dashboard')->assertJsonPath('generated_posts', 0);
    }
}
