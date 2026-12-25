<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Technology;
use App\Support\FocusTopics;
use App\Models\SystemSetting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;

/** The technologies that stories are matched against. */
class TechnologyController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:40', 'regex:/[\p{L}\p{N}]/u'],
            'aliases' => ['nullable', 'array', 'max:8'],
            'aliases.*' => ['string', 'max:40', 'regex:/[\p{L}\p{N}]/u'],
        ]);

        $name = trim($validated['name']);
        // Str::slug drops symbols, which would make C, C++ and C# the same.
        $slug = str(str_replace(['#', '+'], [' sharp', ' plus'], $name))->slug()->toString();
        $technology = Technology::query()->firstOrNew(['slug' => $slug]);

        if ($slug === '' || ($technology->exists && $technology->is_active)) {
            throw ValidationException::withMessages(['name' => "{$name} is already on the list."]);
        }

        $technology->fill([
            'name' => $name,
            // Adding one back keeps the other names it had.
            'aliases' => isset($validated['aliases'])
                ? array_values(array_unique(array_map('trim', $validated['aliases'])))
                : ($technology->aliases ?? []),
            'is_active' => true,
        ])->save();

        $this->refresh();

        return response()->json([
            'message' => "{$name} added. Existing trends are being matched against it.",
            'data' => $technology->only(['id', 'name', 'slug', 'category_id']),
        ], 201);
    }

    public function destroy(Technology $technology): JsonResponse
    {
        $technology->update(['is_active' => false]);

        $focus = FocusTopics::get();

        if (in_array($technology->slug, $focus['technology_slugs'], true)) {
            $focus['technology_slugs'] = array_values(array_diff($focus['technology_slugs'], [$technology->slug]));
            SystemSetting::put(FocusTopics::SETTING, $focus, group: 'scoring');
        }

        $this->refresh();

        return response()->json(['message' => "{$technology->name} removed."]);
    }

    private function refresh(): void
    {
        Cache::forget('taxonomy:categories-technologies');
        Artisan::queue('trends:reclassify');
    }
}
