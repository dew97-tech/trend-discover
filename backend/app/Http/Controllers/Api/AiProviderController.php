<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\AiUnavailable;
use App\Http\Controllers\Controller;
use App\Services\AI\AIManager;
use App\Services\AI\ChatCompletionsProvider;
use App\Support\AiProviders;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Choosing who writes: OpenCode Go, OpenAI or Gemini. */
class AiProviderController extends Controller
{
    public function __construct(private readonly AIManager $manager) {}

    public function index(): JsonResponse
    {
        return response()->json([
            'active' => AiProviders::active(),
            'connected' => AiProviders::connected(),
            'providers' => array_map(fn (string $id) => [
                'id' => $id,
                'label' => AiProviders::label($id),
                'key_page' => config("ai.providers.{$id}.key_page"),
                'key_source' => AiProviders::keySource($id),
                'model' => AiProviders::model($id),
                // OpenCode Go has its own model settings, with backups.
                'pick_model' => $id !== AiProviders::OPENCODE,
            ], AiProviders::ids()),
        ]);
    }

    /** Saves a key once the provider has accepted it. */
    public function saveKey(Request $request, string $provider): JsonResponse
    {
        $this->known($provider);
        $key = trim((string) $request->input('key'));
        $request->merge(['key' => $key])->validate(
            ['key' => ['required', 'string', 'max:300', 'regex:/^[\x21-\x7E]+$/']],
            ['key.required' => 'Paste the API key first.', 'key.regex' => 'That is not one key. Copy it again without spaces or line breaks.'],
        );

        $driver = $this->manager->make($provider);

        if ($driver instanceof ChatCompletionsProvider) {
            try {
                $driver->models($key);
            } catch (AiUnavailable $e) {
                return response()->json(['message' => $e->getMessage()], 422);
            }
        }

        AiProviders::saveKey($provider, $key);

        return $this->index();
    }

    public function forgetKey(string $provider): JsonResponse
    {
        $this->known($provider);
        AiProviders::saveKey($provider, null);

        return $this->index();
    }

    public function models(string $provider): JsonResponse
    {
        $this->known($provider);
        $driver = $this->manager->make($provider);
        abort_unless($driver instanceof ChatCompletionsProvider && AiProviders::key($provider) !== null, 422, 'Add an API key first.');

        try {
            $models = $driver->models();
        } catch (AiUnavailable $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['models' => $models, 'suggested' => $driver->suggested($models)]);
    }

    /** Switches only after the provider has answered a small question. */
    public function activate(Request $request, string $provider): JsonResponse
    {
        $this->known($provider);
        $picksModel = $provider !== AiProviders::OPENCODE;
        $validated = $request->validate([
            'model' => [$picksModel ? 'required' : 'prohibited', 'string', 'max:120', 'regex:#^[\w.:/-]+$#'],
        ], ['model.required' => 'Choose a model first.']);
        $label = AiProviders::label($provider);

        abort_if(AiProviders::key($provider) === null, 422, "Add your {$label} key first.");

        try {
            $this->manager->make($provider, $validated['model'] ?? null, forTest: true)
                ->complete('You answer only in JSON.', 'Return exactly this JSON: {"ok": true}');
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        if ($picksModel) {
            AiProviders::saveModel($provider, $validated['model']);
        }

        AiProviders::activate($provider);

        return $this->index();
    }

    private function known(string $provider): void
    {
        abort_unless(in_array($provider, AiProviders::ids(), true), 404);
    }
}
