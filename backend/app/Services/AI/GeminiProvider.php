<?php

namespace App\Services\AI;

/** Google Gemini, through its OpenAI-compatible address. */
final class GeminiProvider extends ChatCompletionsProvider
{
    protected const ID = 'gemini';
}
