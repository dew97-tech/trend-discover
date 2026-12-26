<?php

namespace Tests\Feature;

use App\Exceptions\AiUnavailable;
use App\Models\AiGeneration;
use App\Models\SystemSetting;
use App\Models\Trend;
use App\Models\User;
use App\Services\AI\AIManager;
use App\Services\AI\GeminiProvider;
use App\Services\AI\MockProvider;
use App\Services\AI\ModelCatalogService;
use App\Services\AI\OpenAiProvider;
use App\Services\AI\OpenCodeGoProvider;
use App\Services\AI\PostGenerationService;
use App\Services\AI\PostSpec;
use App\Support\AiProviders;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** OpenAI and Gemini are replaced with recorded answers. */
class AiProviderSwitchTest extends TestCase
{
    use RefreshDatabase;

    private const KEY = 'sk-very-secret-key-123';

    protected function setUp(): void
    {
        parent::setUp();

        Sleep::fake();
        Sanctum::actingAs(User::factory()->create());
    }

    private function answer(string $content = '{"ok":true}'): array
    {
        return ['choices' => [['message' => ['content' => $content]]], 'usage' => ['prompt_tokens' => 3, 'completion_tokens' => 4]];
    }

    private function fake(mixed $chat = null, array $models = ['gpt-6-luna'], int $modelsStatus = 200): void
    {
        Http::swap(new Factory);
        Http::fake([
            '*/models' => Http::response(['data' => array_map(fn ($id) => is_array($id) ? $id : ['id' => $id], $models)], $modelsStatus),
            '*/chat/completions' => $chat ?? Http::response($this->answer()),
        ]);
    }

    private function connect(string $id = 'openai', string $model = 'gpt-6-luna'): void
    {
        AiProviders::saveKey($id, self::KEY);
        AiProviders::saveModel($id, $model);
        AiProviders::activate($id);
    }

    // ── Choosing in Settings ────────────────────────────────────────

    public function test_a_provider_is_connected_tested_and_used(): void
    {
        $this->fake();
        $this->getJson('/api/system/status')->assertJsonPath('ai.connected', false);
        $this->getJson('/api/settings/ai')->assertOk()->assertJsonPath('active', 'opencode_go')->assertJsonPath('connected', false)
            ->assertJsonPath('providers.*.id', ['opencode_go', 'openai', 'gemini'])->assertJsonPath('providers.1.key_source', null);

        $saved = $this->putJson('/api/settings/ai/openai/key', ['key' => '  '.self::KEY."\n"])->assertOk()->assertJsonPath('providers.1.key_source', 'settings');
        $this->assertSame('opencode_go', $saved->json('active'));
        $this->getJson('/api/settings/ai/openai/models')->assertOk()->assertExactJson(['models' => ['gpt-6-luna'], 'suggested' => 'gpt-6-luna']);

        $this->postJson('/api/settings/ai/openai/activate', ['model' => 'gpt-6-luna'])->assertOk()
            ->assertJsonPath('active', 'openai')->assertJsonPath('connected', true)->assertJsonPath('providers.1.model', 'gpt-6-luna');

        $this->assertInstanceOf(OpenAiProvider::class, app(AIManager::class)->provider());
        $this->getJson('/api/system/status')->assertJsonPath('ai.connected', true);
        Http::assertSent(fn ($r) => $r->url() === 'https://api.openai.com/v1/chat/completions'
            && $r->hasHeader('Authorization', 'Bearer '.self::KEY)
            && $r['model'] === 'gpt-6-luna' && $r['max_completion_tokens'] === 16384 && $r['response_format'] === ['type' => 'json_object']
            && ! isset($r['temperature'], $r['max_tokens']));
    }

    public function test_the_key_is_encrypted_and_never_returned(): void
    {
        $this->fake();
        $response = $this->putJson('/api/settings/ai/gemini/key', ['key' => self::KEY]);

        $this->assertStringNotContainsString(self::KEY, $response->content().$this->getJson('/api/settings')->content());
        $this->assertStringNotContainsString(self::KEY, json_encode(SystemSetting::query()->pluck('value')));
        $this->assertSame(self::KEY, AiProviders::key('gemini'));
        Http::assertSent(fn ($r) => str_starts_with($r->url(), 'https://generativelanguage.googleapis.com/v1beta/openai/'));

        SystemSetting::put('ai.keys', ['gemini' => 'saved with another app key']);
        $this->assertNull(AiProviders::key('gemini'));
    }

    public function test_a_refused_key_is_not_saved_or_quoted(): void
    {
        foreach ([[401, ['error' => ['message' => 'Incorrect API key provided: '.self::KEY]]], [400, [['error' => ['message' => 'API key not valid. '.self::KEY]]]]] as [$status, $body]) {
            Http::swap(new Factory);
            Http::fake(['*' => Http::response($body, $status)]);
            $response = $this->putJson('/api/settings/ai/openai/key', ['key' => self::KEY])->assertUnprocessable();
            $this->assertStringContainsString('did not accept the API key', $response->json('message'));
            $this->assertStringNotContainsString(self::KEY, $response->content());
        }

        $this->assertNull(AiProviders::key('openai'));
        foreach (['', 'two words', str_repeat('a', 301)] as $bad) {
            $this->putJson('/api/settings/ai/openai/key', ['key' => $bad])->assertUnprocessable();
        }
    }

    public function test_a_model_that_does_not_answer_changes_nothing(): void
    {
        $this->fake(Http::response(['error' => ['message' => 'gone']], 404));
        AiProviders::saveKey('openai', self::KEY);

        $message = $this->postJson('/api/settings/ai/openai/activate', ['model' => 'gpt-old'])->assertUnprocessable()->json('message');

        $this->assertStringContainsString('cannot use gpt-old', $message);
        $this->assertSame(['opencode_go', null], [AiProviders::active(), AiProviders::model('openai')]);
    }

    public function test_requests_that_make_no_sense_are_refused(): void
    {
        $this->postJson('/api/settings/ai/openai/activate', ['model' => 'gpt-6-luna'])->assertUnprocessable()->assertJsonPath('message', 'Add your OpenAI key first.');
        $this->postJson('/api/settings/ai/openai/activate')->assertUnprocessable()->assertJsonPath('message', 'Choose a model first.');
        $this->getJson('/api/settings/ai/openai/models')->assertUnprocessable();
        $this->getJson('/api/settings/ai/opencode_go/models')->assertUnprocessable();
        $this->putJson('/api/settings/ai/nobody/key', ['key' => 'x'])->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/settings/ai')->assertUnauthorized();
    }

    public function test_going_back_to_opencode_and_removing_a_key(): void
    {
        $this->connect();
        AiProviders::saveKey('opencode_go', 'go-key');
        config(['ai.auto_discover.enabled' => false]);
        $this->fake();

        $this->postJson('/api/settings/ai/opencode_go/activate')->assertOk()->assertJsonPath('active', 'opencode_go');
        $this->assertInstanceOf(OpenCodeGoProvider::class, app(AIManager::class)->provider());
        Http::assertSent(fn ($r) => str_starts_with($r->url(), 'https://opencode.ai') && $r->hasHeader('Authorization', 'Bearer go-key'));

        $this->deleteJson('/api/settings/ai/opencode_go/key')->assertOk()->assertJsonPath('connected', false);
        $this->assertInstanceOf(MockProvider::class, app(AIManager::class)->provider());
    }

    public function test_backend_env_works_and_settings_win(): void
    {
        config(['ai.default_provider' => 'gemini', 'ai.providers.gemini.api_key' => 'from-env', 'ai.providers.gemini.model' => 'gemini-3.8-flash']);
        $this->assertInstanceOf(GeminiProvider::class, app(AIManager::class)->provider());
        $this->assertSame(['env', 'from-env', 'gemini-3.8-flash'], [AiProviders::keySource('gemini'), AiProviders::key('gemini'), AiProviders::model('gemini')]);

        AiProviders::saveKey('gemini', 'from-settings');
        AiProviders::saveModel('gemini', 'gemini-4');
        $this->assertSame(['settings', 'from-settings', 'gemini-4'], [AiProviders::keySource('gemini'), AiProviders::key('gemini'), AiProviders::model('gemini')]);
    }

    // ── Models ──────────────────────────────────────────────────────

    public function test_only_text_models_are_offered_newest_first(): void
    {
        AiProviders::saveKey('openai', self::KEY);
        AiProviders::saveKey('gemini', self::KEY);

        $this->fake(models: [['id' => 'gpt-5-mini', 'created' => 10], ['id' => 'gpt-6-luna', 'created' => 30], ['id' => 'gpt-6.3-astra', 'created' => 40], 'gpt-5.2-pro', 'gpt-image-2', 'whisper-1', 'text-embedding-3-small', 'gpt-realtime']);
        $this->getJson('/api/settings/ai/openai/models')->assertExactJson(['models' => ['gpt-6.3-astra', 'gpt-6-luna', 'gpt-5-mini'], 'suggested' => 'gpt-6-luna']);

        $this->fake(models: ['models/gemini-3.5-flash-lite', 'models/gemini-3.8-flash', 'models/gemini-embedding-001', 'models/gemini-3.8-pro', 'models/veo-3', 'models/gemini-3.6-flash']);
        $this->getJson('/api/settings/ai/gemini/models')->assertExactJson(['models' => ['gemini-3.8-pro', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'], 'suggested' => 'gemini-3.8-flash']);

        $this->fake(models: ['gemini-exp']);
        $this->getJson('/api/settings/ai/gemini/models')->assertJsonPath('suggested', 'gemini-exp');
        $this->fake(modelsStatus: 500);
        $this->getJson('/api/settings/ai/gemini/models')->assertUnprocessable();
    }

    // ── Writing ─────────────────────────────────────────────────────

    public function test_a_post_is_written_and_logged_under_the_chosen_provider(): void
    {
        $this->connect('gemini', 'gemini-3.8-flash');
        $this->fake(Http::sequence()
            ->push($this->answer('{"context":"c","key_points":["p"],"tradeoffs":["t"]}'))
            ->push($this->answer("```json\n".'{"title":"T","hook":"H","body":"Body text"}'."\n```")));
        $trend = Trend::query()->create(['title' => 'Index tips', 'status' => 'discovered']);

        ['post' => $post] = app(PostGenerationService::class)->generate($trend, new PostSpec('quick_tip'));

        $this->assertSame('H', $post->hook);
        $this->assertSame([['GeminiProvider', 'gemini-3.8-flash']], AiGeneration::query()->get()->map(fn ($g) => [$g->provider, $g->model])->unique()->values()->all());
        Http::assertSent(fn ($r) => $r['max_tokens'] === 16384);
    }

    public function test_an_optional_field_a_model_does_not_know_is_left_out(): void
    {
        $this->connect();
        $this->fake(Http::sequence()
            ->push(['error' => ['message' => "Unsupported parameter: 'max_completion_tokens'"]], 400)
            ->push(['error' => ['message' => "Unsupported parameter: 'response_format'"]], 400)
            ->push($this->answer()));

        $this->assertSame(['ok' => true], app(AIManager::class)->provider()->complete('s', 'u')->data);
        Http::assertSentCount(3);
    }

    public static function failures(): array
    {
        return [
            'no credit' => [fn () => Http::response(['error' => ['message' => 'quota']], 429), 'out of credit'],
            'their problem' => [fn () => Http::response('', 503), 'has a problem right now (503)'],
            'refused' => [fn () => Http::response(['error' => ['message' => 'Too long']], 400), 'refused the request (400): Too long'],
            'offline' => [fn () => fn () => throw new ConnectionException('cURL error 6'), 'could not be reached'],
            'too slow' => [fn () => fn () => throw new ConnectionException('cURL error 28: Operation timed out'), 'took too long'],
            'cut off' => [fn () => Http::response(['choices' => [['message' => ['content' => '{"a":'], 'finish_reason' => 'length']]]), 'ran out of room'],
            'empty' => [fn () => Http::response(['choices' => [['message' => ['content' => null]]]]), 'sent an empty answer'],
            'not JSON' => [fn () => Http::response(['choices' => [['message' => ['content' => 'Sorry']]]]), 'expected format'],
        ];
    }

    #[DataProvider('failures')]
    public function test_failures_say_what_to_do(\Closure $response, string $reason): void
    {
        $this->connect();
        $this->fake($response());

        $this->expectException(AiUnavailable::class);
        $this->expectExceptionMessage($reason);
        app(AIManager::class)->provider()->complete('s', 'u');
    }

    public function test_a_short_outage_is_retried_and_a_missing_model_is_explained(): void
    {
        $this->connect();
        $this->fake(Http::sequence()->push('', 503)->push($this->answer()));
        $this->assertSame('gpt-6-luna', app(AIManager::class)->provider()->complete('s', 'u')->model);

        SystemSetting::put('ai.models', []);
        $this->expectExceptionMessage('No OpenAI model is chosen');
        app(AIManager::class)->provider()->complete('s', 'u');
    }

    public function test_a_slow_answer_is_not_paid_for_twice_but_a_lost_connection_is_retried(): void
    {
        $this->connect();

        foreach (['cURL error 28: Operation timed out' => 1, 'cURL error 7: Failed to connect' => 2] as $error => $attempts) {
            $sent = 0;
            $this->fake(function () use ($error, &$sent) {
                $sent++;
                throw new ConnectionException($error);
            });
            try {
                app(AIManager::class)->provider()->complete('s', 'u');
                $this->fail('No error.');
            } catch (AiUnavailable) {
            }
            $this->assertSame($attempts, $sent, $error);
        }
    }

    public function test_a_new_opencode_key_forgets_the_model_list_read_without_it(): void
    {
        $catalog = app(ModelCatalogService::class);
        $this->fake(modelsStatus: 401);
        $this->assertSame([], $catalog->roster());

        $this->fake(models: ['qwen4-mini']);
        $this->putJson('/api/settings/ai/opencode_go/key', ['key' => 'go-key'])->assertOk();
        $this->assertSame(['qwen4-mini'], $catalog->roster());
    }

    // ── Commands ────────────────────────────────────────────────────

    public function test_commands_check_the_provider_in_use(): void
    {
        $this->connect();
        $this->fake();
        $this->artisan('ai:check-models')->expectsOutputToContain('OpenAI is working: gpt-6-luna')->assertSuccessful();
        $this->artisan('ai:refresh-models')->expectsOutputToContain('Skipped: OpenAI')->assertSuccessful();

        $this->fake(Http::response('', 500));
        $this->artisan('ai:check-models')->expectsOutputToContain('has a problem')->assertFailed();
        AiProviders::saveKey('openai', null);
        $this->artisan('ai:check-models')->expectsOutputToContain('No OpenAI key is set')->assertFailed();
    }
}
