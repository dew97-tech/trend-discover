<?php

namespace App\Http\Controllers\Api;

use App\Enums\SourceType;
use App\Exceptions\UnreadablePage;
use App\Http\Controllers\Controller;
use App\Http\Resources\SourceResource;
use App\Jobs\CollectSourceItemsJob;
use App\Models\Source;
use App\Services\Web\FeedFinder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** The blogs and YouTube channels that stories are collected from. */
class FeedController extends Controller
{
    private const RSS_SOURCE = 'engineering-rss';

    private const YOUTUBE_SOURCE = 'youtube';

    private const MAX_FEEDS = 60;

    public function store(Request $request, FeedFinder $finder): JsonResponse
    {
        $validated = $request->validate([
            'url' => ['required', 'string', 'max:2000'],
            'name' => ['nullable', 'string', 'max:80'],
        ]);

        try {
            $feed = $finder->find($validated['url']);
        } catch (UnreadablePage $e) {
            throw ValidationException::withMessages(['url' => $e->getMessage()]);
        }

        $name = trim($validated['name'] ?? '') ?: $feed['name'];
        $sourceName = $feed['is_youtube'] ? self::YOUTUBE_SOURCE : self::RSS_SOURCE;

        $source = DB::transaction(function () use ($sourceName, $feed, $name): Source {
            $source = Source::query()->lockForUpdate()->firstOrCreate(
                ['name' => $sourceName],
                ['type' => SourceType::Rss, 'is_enabled' => true, 'config' => ['feeds' => []]],
            );
            $feeds = collect($source->config['feeds'] ?? []);

            if ($feeds->contains(fn (array $known) => $this->same($known['url'], $feed['url']))) {
                throw ValidationException::withMessages(['url' => 'You already follow that feed.']);
            }

            if ($feeds->count() >= self::MAX_FEEDS) {
                throw ValidationException::withMessages(['url' => 'You follow '.self::MAX_FEEDS.' feeds, which is the limit. Remove one first.']);
            }

            // Stories are identified by feed name, so two feeds cannot share one.
            $unique = $name;
            for ($n = 2; $feeds->contains('name', $unique); $n++) {
                $unique = "{$name} {$n}";
            }

            $source->update(['config' => [
                ...($source->config ?? []),
                'feeds' => [...$feeds->all(), ['name' => $unique, 'url' => $feed['url']]],
            ]]);

            return $source;
        });

        if ($source->is_enabled) {
            CollectSourceItemsJob::dispatch($source);
        }

        return response()->json([
            'message' => "Following {$name}.".($feed['latest'] ? " Latest: {$feed['latest']}" : ''),
            'data' => new SourceResource($source->loadCount('items')),
        ], 201);
    }

    public function destroy(Request $request, Source $source): JsonResponse
    {
        $validated = $request->validate(['url' => ['required', 'string', 'max:2000']]);

        DB::transaction(function () use (&$source, $validated): void {
            $source = Source::query()->lockForUpdate()->findOrFail($source->id);
            $feeds = collect($source->config['feeds'] ?? []);
            $kept = $feeds->reject(fn (array $feed) => $feed['url'] === $validated['url'])->values();

            abort_if($kept->count() === $feeds->count(), 404);
            $source->update(['config' => [...$source->config, 'feeds' => $kept->all()]]);
        });

        return response()->json([
            'message' => 'Feed removed. Stories already collected stay.',
            'data' => new SourceResource($source->loadCount('items')),
        ]);
    }

    private function same(string $a, string $b): bool
    {
        $plain = fn (string $url) => rtrim((string) preg_replace('#^https?://(www\.)?#i', '', $url), '/');

        return strcasecmp($plain($a), $plain($b)) === 0;
    }
}
