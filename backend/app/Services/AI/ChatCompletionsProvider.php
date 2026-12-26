<?php

namespace App\Services\AI;

use App\Exceptions\AiUnavailable;
use App\Support\AiProviders;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Any service that speaks OpenAI's chat completions format. A subclass only
 * names its entry in config/ai.php.
 */
abstract class ChatCompletionsProvider implements AIProvider
{
    protected const ID = '';

    private const RETRY_STATUSES = [429, 500, 502, 503, 504];

    public function __construct(
        private readonly ?string $model = null,
        private readonly int $timeout = 180,
        private readonly int $attempts = 2,
    ) {}

    public function complete(string $systemPrompt, string $userPrompt): AiResponse
    {
        $model = $this->model ?? AiProviders::model(static::ID)
            ?? throw new AiUnavailable("No {$this->label()} model is chosen. Pick one in Settings under AI provider.");

        $body = [
            'model' => $model,
            'messages' => [
                ['role' => 'system', 'content' => $systemPrompt],
                ['role' => 'user', 'content' => $userPrompt],
            ],
            // Optional ones only. Newer models reject settings such as
            // temperature, so nothing is sent that the post does not need.
            'response_format' => ['type' => 'json_object'],
            (string) $this->config('max_tokens_field') => (int) $this->config('max_output'),
        ];

        $started = now()->getTimestampMs();
        $response = $this->send(fn (PendingRequest $http) => $http->post('/chat/completions', $body));

        // A model that does not know an optional field names it in the error.
        foreach (['response_format', (string) $this->config('max_tokens_field')] as $field) {
            if ($response->status() === 400 && str_contains($this->reason($response), $field)) {
                unset($body[$field]);
                $response = $this->send(fn (PendingRequest $http) => $http->post('/chat/completions', $body));
            }
        }

        if ($response->failed()) {
            throw $this->explain($response, $model);
        }

        $content = (string) $response->json('choices.0.message.content');

        if (trim($content) === '') {
            throw new AiUnavailable("{$model} sent an empty answer. Try again, or choose another model in Settings.");
        }

        return new AiResponse(
            data: JsonAnswer::decode($content)
                ?? throw new AiUnavailable("{$model} did not answer in the expected format. Try again, or choose another model in Settings."),
            durationMs: max(0, now()->getTimestampMs() - $started),
            tokensIn: $response->json('usage.prompt_tokens'),
            tokensOut: $response->json('usage.completion_tokens'),
            model: $model,
        );
    }

    /**
     * Text models this key may use, newest first.
     *
     * @return list<string>
     *
     * @throws AiUnavailable
     */
    public function models(?string $key = null): array
    {
        $response = $this->send(fn (PendingRequest $http) => $http->get('/models'), $key);

        if ($response->failed()) {
            throw $this->explain($response);
        }

        $models = collect($response->json('data', []))
            ->map(fn (array $model) => ['id' => preg_replace('#^models/#', '', (string) ($model['id'] ?? '')), 'created' => (int) ($model['created'] ?? 0)])
            ->filter(fn (array $model) => preg_match($this->config('models_include'), $model['id']) === 1
                && preg_match($this->config('models_exclude'), $model['id']) !== 1)
            ->unique('id')
            ->all();

        usort($models, fn (array $a, array $b) => [$b['created'], 0] <=> [$a['created'], 0] ?: strnatcmp($b['id'], $a['id']));

        return array_column($models, 'id');
    }

    /** A sensible first choice: the newest small, fast model. */
    public function suggested(array $models): ?string
    {
        foreach ($models as $model) {
            if (preg_match($this->config('models_suggest'), $model) === 1) {
                return $model;
            }
        }

        return $models[0] ?? null;
    }

    /** @param  \Closure(PendingRequest): Response  $request */
    private function send(\Closure $request, ?string $key = null): Response
    {
        $http = Http::baseUrl((string) $this->config('base_url'))
            ->withToken($key ?? (string) AiProviders::key(static::ID))
            ->timeout($this->timeout)
            ->retry($this->attempts, 1500, throw: false, when: fn ($e, $request) => $e instanceof ConnectionException
                || in_array($e?->response?->status(), self::RETRY_STATUSES, true));

        try {
            return $request($http);
        } catch (ConnectionException) {
            throw new AiUnavailable("{$this->label()} could not be reached. Check your connection and try again.");
        }
    }

    private function explain(Response $response, ?string $model = null): AiUnavailable
    {
        $reason = $this->reason($response);
        $status = $response->status();
        $name = $this->label();

        // Some services quote the key back when they refuse it, so their text
        // is never passed on here.
        if (in_array($status, [401, 403], true) || preg_match('/api[ _]key/i', $reason) === 1) {
            return new AiUnavailable("{$name} did not accept the API key. Check it in Settings under AI provider.");
        }

        return new AiUnavailable(match (true) {
            $status === 429 => "{$name} is refusing requests for now. Your account may be out of credit or over its limit. Check billing there, or try again later.",
            $status === 404 => "Your {$name} key cannot use ".($model ?? 'that model').'. Choose another model in Settings.',
            $status >= 500 => "{$name} has a problem right now ({$status}). Try again later.",
            default => "{$name} refused the request ({$status}): ".str($reason ?: 'no reason given')->limit(200),
        });
    }

    private function reason(Response $response): string
    {
        // Gemini wraps the same error in a list.
        return (string) ($response->json('error.message') ?? $response->json('0.error.message') ?? '');
    }

    private function label(): string
    {
        return AiProviders::label(static::ID);
    }

    private function config(string $key): mixed
    {
        return config('ai.providers.'.static::ID.".{$key}");
    }
}
