<?php

namespace App\Services\AI;

use App\Support\AiProviders;
use Illuminate\Support\Facades\Log;

/**
 * Gives the provider chosen in Settings. Without a key the built-in writer
 * answers instead, so the app can be tried before one is set up.
 */
class AIManager
{
    private const DRIVERS = [
        AiProviders::OPENCODE => OpenCodeGoProvider::class,
        'openai' => OpenAiProvider::class,
        'gemini' => GeminiProvider::class,
    ];

    /** Seconds to wait when someone is watching a test. */
    private const TEST_TIMEOUT = 40;

    public function __construct(private readonly PromptRegistry $prompts) {}

    public function provider(): AIProvider
    {
        $id = AiProviders::active();

        if (! isset(self::DRIVERS[$id])) {
            return new MockProvider($this->prompts);
        }

        if (AiProviders::key($id) === null) {
            Log::warning('AI: no '.AiProviders::label($id).' key, so placeholder text is written.');

            return new MockProvider($this->prompts);
        }

        return $this->make($id);
    }

    public function make(string $id, ?string $model = null, bool $forTest = false): AIProvider
    {
        if ($id === AiProviders::OPENCODE) {
            if ($forTest) {
                config(['ai.providers.opencode_go.timeout' => self::TEST_TIMEOUT, 'ai.providers.opencode_go.max_retries' => 1]);
            }

            return new OpenCodeGoProvider;
        }

        $driver = self::DRIVERS[$id];

        return $forTest ? new $driver($model, self::TEST_TIMEOUT, attempts: 1) : new $driver($model);
    }
}
