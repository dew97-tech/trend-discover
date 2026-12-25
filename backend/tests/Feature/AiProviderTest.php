<?php

namespace Tests\Feature;

use App\Jobs\RefreshAiModelsJob;
use App\Models\AiGeneration;
use App\Models\ContentPost;
use App\Models\SystemSetting;
use App\Models\Trend;
use App\Models\User;
use App\Services\AI\AIManager;
use App\Services\AI\HashtagService;
use App\Services\AI\ImagePromptService;
use App\Services\AI\MockProvider;
use App\Services\AI\ModelCatalogService;
use App\Services\AI\OpenCodeGoProvider;
use App\Services\AI\PostGenerationService;
use App\Services\AI\PostSpec;
use App\Services\AI\QualityGateService;
use App\Services\AI\ResearchService;
use App\Services\AI\SnippetService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Sleep;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** The live gateway is replaced here: what it can answer, and what we do then. */
class AiProviderTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Sleep::fake();
        config([
            'ai.default_provider' => 'opencode_go',
            'ai.auto_discover.enabled' => true,
            'ai.providers.opencode_go' => [
                'base_url' => 'https://ai.example.com/v1/chat/completions',
                'api_key' => 'key',
                'session_id' => '',
                'model' => 'first',
                'timeout' => 5,
                'max_retries' => 1,
                'fallback_order' => ['first', 'second'],
                'allowed_models' => [
                    'first' => ['label' => 'First', 'reasoning' => true, 'effort' => 'low', 'max_output' => 1000],
                    'second' => ['label' => 'Second', 'max_output' => 1000],
                ],
            ],
        ]);
    }

    /** @param  array<string, mixed>  $byModel  answer per model: text, a status, or a list for each call */
    private function gateway(array $byModel, array $roster = []): void
    {
        Http::swap(new Factory);
        Http::fake(function ($request) use (&$byModel, $roster) {
            if (str_ends_with($request->url(), '/models')) {
                return $roster === [] ? Http::response('', 500) : Http::response(['data' => array_map(fn ($id) => ['id' => $id], $roster)]);
            }

            $answer = $byModel[$request['model']] ?? 404;
            if (is_array($answer)) {
                $answer = array_shift($byModel[$request['model']]);
            }
            if ($answer instanceof \Throwable) {
                throw $answer;
            }

            return is_int($answer)
                ? Http::response('nope', $answer)
                : Http::response(['choices' => [['message' => ['content' => $answer], 'finish_reason' => $answer === '' ? 'length' : 'stop']], 'usage' => ['prompt_tokens' => 10, 'completion_tokens' => 20]]);
        });
    }

    private function ask(): \App\Services\AI\AiResponse
    {
        return app(AIManager::class)->provider()->complete('system', 'user');
    }

    private function makePost(): ContentPost
    {
        $trend = Trend::query()->create(['title' => 'Index tips', 'summary' => 'S', 'status' => 'discovered']);

        return ContentPost::query()->create(['trend_id' => $trend->id, 'title' => 'T', 'hook' => 'Hook', 'body' => 'Body', 'format' => 'quick_tip', 'status' => 'ready']);
    }

    // ── One call ────────────────────────────────────────────────────

    public function test_an_answer_is_read_from_plain_fenced_or_chatty_json(): void
    {
        foreach (['{"a":1}', "```json\n{\"a\":1}\n```", 'Sure! {"a":1} Hope it helps.'] as $answer) {
            $this->gateway(['first' => $answer]);
            $this->assertSame(['a' => 1], $this->ask()->data);
        }

        $response = $this->ask();
        $this->assertSame(['first', 10, 20], [$response->model, $response->tokensIn, $response->tokensOut]);
        Http::assertSent(fn ($request) => $request->url() === 'https://ai.example.com/v1/chat/completions'
            && $request->hasHeader('Authorization', 'Bearer key')
            && $request->hasHeader('x-opencode-session', SystemSetting::get('ai.session_id'))
            && $request['reasoning_effort'] === 'low');
    }

    public function test_an_answer_that_is_not_json_fails_clearly(): void
    {
        $this->gateway(['first' => 'I cannot do that {really}']);

        $this->expectExceptionMessage('non-JSON content');
        $this->ask();
    }

    public function test_a_model_that_used_its_budget_thinking_gets_a_larger_one(): void
    {
        $this->gateway(['first' => ['', '{"ok":true}']]);

        $this->assertSame(['ok' => true], $this->ask()->data);
        Http::assertSentInOrder([fn ($request) => $request['max_tokens'] === 1000, fn ($request) => $request['max_tokens'] === 2000]);
    }

    public function test_a_failing_model_is_replaced_by_the_next(): void
    {
        foreach ([500, 'connection' => new ConnectionException('timeout'), 'empty' => ['', '']] as $failure) {
            $this->gateway(['first' => $failure, 'second' => '{"ok":true}']);
            $this->assertSame('second', $this->ask()->model);
        }
    }

    public function test_discovered_models_are_the_last_resort_and_total_failure_looks_for_new_ones(): void
    {
        Queue::fake();
        SystemSetting::put('ai.auto_models', [['id' => 'third'], 'broken entry']);
        $this->gateway(['first' => 500, 'second' => 500, 'third' => '{"ok":true}']);
        $this->assertSame('third', $this->ask()->model);

        $this->gateway([]);
        try {
            $this->ask();
            $this->fail('No error.');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('All models failed', $e->getMessage());
        }
        Queue::assertPushed(RefreshAiModelsJob::class, 1);
    }

    public function test_a_chosen_model_that_disappeared_is_replaced(): void
    {
        SystemSetting::put('ai.model', 'retired');
        $this->gateway(['first' => '{"ok":true}']);
        $this->assertSame('first', $this->ask()->model);

        config(['ai.providers.opencode_go.allowed_models' => []]);
        $this->expectExceptionMessage('No usable model');
        $this->ask();
    }

    public function test_the_built_in_writer_is_used_without_a_key(): void
    {
        $this->assertInstanceOf(OpenCodeGoProvider::class, app(AIManager::class)->provider());
        config(['ai.providers.opencode_go.api_key' => ' ']);
        $this->assertInstanceOf(MockProvider::class, app(AIManager::class)->provider());
        config(['ai.default_provider' => 'mock']);
        $this->assertInstanceOf(MockProvider::class, app(AIManager::class)->provider());
    }

    // ── Finding working models ──────────────────────────────────────

    public function test_refreshing_keeps_the_working_models_and_their_health(): void
    {
        $this->gateway(['qwen3-mini' => '{"ok":true}', 'glm5' => 500, 'hy4' => ''], roster: ['first', 'qwen3-mini', 'glm5', 'hy4', 'qwen3-mini']);

        $this->artisan('ai:refresh-models')->expectsOutputToContain('Stored as automatic fallbacks')->assertSuccessful();

        $this->assertSame(['qwen3-mini'], array_column(app(ModelCatalogService::class)->autoModels(), 'id'));
        $health = app(ModelCatalogService::class)->health();
        $this->assertSame([true, false, false], [$health['qwen3-mini']['ok'], $health['glm5']['ok'], $health['hy4']['ok']]);
        $this->assertArrayNotHasKey('first', $health);

        dispatch_sync(new RefreshAiModelsJob);
        $this->assertDatabaseHas('job_runs', ['job_class' => RefreshAiModelsJob::class, 'status' => 'success']);

        $this->app->bind(ModelCatalogService::class, fn () => new class extends ModelCatalogService
        {
            public function roster(): array
            {
                throw new \RuntimeException('Gateway trouble');
            }
        });
        try {
            dispatch_sync(new RefreshAiModelsJob);
            $this->fail('No error.');
        } catch (\RuntimeException) {
        }
        $this->assertDatabaseHas('job_runs', ['error' => 'Gateway trouble', 'status' => 'failed']);
    }

    public function test_refreshing_without_a_gateway_or_working_model_keeps_what_was_there(): void
    {
        SystemSetting::put('ai.auto_models', [['id' => 'kept']]);
        $this->gateway([]);
        $this->artisan('ai:refresh-models')->expectsOutputToContain('empty or unreachable')->assertFailed();
        $this->assertSame('kept', app(ModelCatalogService::class)->refreshBest()[0]['id']);

        Cache::flush();
        $this->gateway(['new' => 500], roster: ['new']);
        $this->artisan('ai:refresh-models')->expectsOutputToContain('No working candidates')->assertFailed();
    }

    public function test_checking_models_reports_each_and_warns_about_the_active_one(): void
    {
        SystemSetting::put('ai.auto_models', [['id' => 'third'], ['id' => 'first']]);
        $this->gateway(['first' => '{"ok":true}', 'second' => '{"ok":true}', 'third' => '{"ok":true}']);
        $this->artisan('ai:check-models')->assertSuccessful();

        $this->gateway(['first' => new ConnectionException('down'), 'second' => '{"ok":true}', 'third' => '{"ok":true}']);
        $this->artisan('ai:check-models')->expectsOutputToContain('BROKEN')->assertFailed();
        $this->artisan('ai:check-models', ['--model' => 'second'])->expectsOutputToContain('is not in the allowlist')->assertSuccessful();
        $this->artisan('ai:check-models', ['--model' => 'who'])->expectsOutputToContain('neither')->assertFailed();
    }

    public function test_the_settings_page_lists_models_with_their_state(): void
    {
        Sanctum::actingAs(User::factory()->create());
        SystemSetting::put('ai.auto_models', [['id' => 'third', 'latency_ms' => 90]]);
        $this->gateway([], roster: ['first', 'third']);

        $models = $this->getJson('/api/settings/models')->assertOk()->assertJsonPath('gateway_reachable', true)->json('models');
        $this->assertSame([['first', true], ['second', false], ['third', true]], array_map(fn ($m) => [$m['id'], $m['on_gateway']], $models));

        $this->patchJson('/api/settings', ['model' => 'third', 'auto_discover' => false, 'limits' => ['daily_ai_call_budget' => 9]])->assertOk();
        $this->assertSame(['third', false, 9], [SystemSetting::get('ai.model'), SystemSetting::get('ai.auto_discover'), SystemSetting::get('generation.limits')['daily_ai_call_budget']]);
        $this->patchJson('/api/settings', ['model' => 'who'])->assertUnprocessable();

        Queue::fake();
        $this->postJson('/api/settings/models/refresh')->assertAccepted();
        Queue::assertPushed(RefreshAiModelsJob::class);

        Http::swap(new Factory);
        Http::fake(fn () => throw new ConnectionException('down'));
        $this->getJson('/api/settings/models')->assertOk()->assertJsonPath('gateway_reachable', false);
    }

    public function test_scoring_weights_must_add_up(): void
    {
        Sanctum::actingAs(User::factory()->create());
        $even = ['freshness' => .2, 'momentum' => .1, 'technical_relevance' => .1, 'practical_usefulness' => .1, 'novelty' => .1, 'developer_interest' => .1, 'discussion_potential' => .1, 'source_reliability' => .1, 'topic_focus' => .1];

        $this->patchJson('/api/settings', ['weights' => $even])->assertOk();
        $this->patchJson('/api/settings', ['weights' => ['freshness' => .9]])->assertUnprocessable()->assertJsonValidationErrorFor('weights');
    }

    // ── What each task does with a failure ──────────────────────────

    public function test_every_task_records_its_failure_and_passes_it_on(): void
    {
        config(['ai.auto_discover.enabled' => false]);
        $this->gateway([]);
        $post = $this->makePost();

        foreach ([
            fn () => app(ResearchService::class)->getOrGenerate($post->trend),
            fn () => app(SnippetService::class)->buildSpec($post),
            fn () => app(HashtagService::class)->generate($post),
        ] as $task) {
            try {
                $task();
                $this->fail('No error.');
            } catch (\RuntimeException) {
            }
        }

        $this->assertSame(['research', 'snippet', 'hashtags'], AiGeneration::query()->where('status', 'failed')->pluck('kind')->all());
    }

    public function test_a_failed_writing_or_image_prompt_call_is_recorded(): void
    {
        config(['ai.auto_discover.enabled' => false]);
        $research = '{"context":"c","key_points":["p"],"tradeoffs":["t"]}';
        $post = $this->makePost();

        $this->gateway(['first' => [$research, 500], 'second' => 500]);
        try {
            app(PostGenerationService::class)->generate($post->trend, new PostSpec('quick_tip'));
            $this->fail('No error.');
        } catch (\RuntimeException) {
        }
        try {
            app(ImagePromptService::class)->buildPrompt($post);
            $this->fail('No error.');
        } catch (\RuntimeException) {
        }

        $this->assertSame(['post', 'image_prompt'], AiGeneration::query()->where('status', 'failed')->pluck('kind')->all());
    }

    public function test_a_judge_that_is_down_gives_a_careful_score(): void
    {
        $this->gateway([]);
        Queue::fake();

        $verdict = app(QualityGateService::class)->evaluate($this->makePost(), []);

        $this->assertContains('Quality judge unavailable — scored conservatively.', $verdict['issues']);
        $this->assertNotSame('ready', $verdict['status']->value);
    }

    public function test_judging_the_same_text_twice_gives_the_judges_score_both_times(): void
    {
        $this->gateway(['first' => '{"technical_accuracy":90,"novelty":90,"practical_value":90,"readability":90,"engagement_potential":90,"source_confidence":90}']);
        $post = $this->makePost();

        $first = app(QualityGateService::class)->evaluate($post, []);
        $second = app(QualityGateService::class)->evaluate($post, []);

        $this->assertSame($first['total'], $second['total']);
        $this->assertSame($first['issues'], $second['issues']);
    }

    public function test_the_judge_flags_common_problems(): void
    {
        config(['ai.default_provider' => 'mock']);
        $issues = function (string $hook, string $body): string {
            $post = $this->makePost()->forceFill(['hook' => $hook, 'body' => $body]);

            return implode(' ', app(QualityGateService::class)->evaluate($post, [])['issues']);
        };

        $this->assertStringContainsString('Too short', $issues('Hi', 'x'));
        $this->assertStringContainsString('Too long', $issues('Hi', str_repeat('word ', 700)));
        $this->assertStringContainsString('emojis', $issues('Hi', '🚀🚀🚀🚀🚀'));
        $this->assertStringContainsString('percentage figures', $issues('Hi', 'It is 40% faster.'));
        $this->assertStringContainsString('Banned opener', $issues("In today's fast-paced world", 'x'));
    }
}
