<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\UnreadablePage;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreIdeaRequest;
use App\Jobs\GeneratePostJob;
use App\Services\AI\PostSpec;
use App\Services\IdeaService;
use App\Services\NightlyPostSelector;
use App\Support\UniqueJobDispatcher;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;

class IdeaController extends Controller
{
    public function store(StoreIdeaRequest $request, IdeaService $ideas, NightlyPostSelector $selector): JsonResponse
    {
        try {
            $trend = $ideas->create($request->validated('text'), $request->validated('url'));
        } catch (UnreadablePage $e) {
            throw ValidationException::withMessages(['url' => $e->getMessage()]);
        }

        UniqueJobDispatcher::dispatch(new GeneratePostJob($trend->id, new PostSpec(
            format: $selector->resolveFormat($trend->load('technologies'), $request->validated('format'))->value,
            tone: $request->validated('tone') ?? 'technical',
        )));

        return response()->json([
            'message' => 'Writing started. The post appears in Studio when it is done.',
            'trend_id' => $trend->id,
        ], 202);
    }
}
