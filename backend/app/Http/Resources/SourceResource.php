<?php

namespace App\Http\Resources;

use App\Domain\Trending\Collectors\RssCollector;
use App\Enums\SourceType;
use App\Models\Source;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class SourceResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'type' => $this->type->value,
            'is_enabled' => $this->is_enabled,
            'last_collected_at' => $this->last_collected_at?->toIso8601String(),
            'consecutive_failures' => $this->consecutive_failures,
            'items_count' => $this->whenCounted('items'),
            'feeds' => $this->feeds(),
            'config_summary' => $this->configSummary(),
        ];
    }

    /** @return list<array{name: string, url: string, problem: ?string}>|null null when the source has no feeds to manage */
    private function feeds(): ?array
    {
        if ($this->type !== SourceType::Rss) {
            return null;
        }

        $problems = RssCollector::problems($this->resource);

        return array_map(fn (array $feed) => [
            'name' => $feed['name'],
            'url' => $feed['url'],
            'problem' => $problems[$feed['url']] ?? null,
        ], $this->resource->config['feeds'] ?? []);
    }

    private function configSummary(): array
    {
        $config = $this->resource->config ?? [];

        return [
            'subreddits' => $config['subreddits'] ?? null,
            'tags' => $config['tags'] ?? null,
            'watched_topics' => $config['watched_topics'] ?? null,
            'feeds' => array_column($config['feeds'] ?? [], 'name') ?: null,
            'min_points' => $config['min_points'] ?? null,
            'min_stars' => $config['min_stars'] ?? null,
            'min_upvotes' => $config['min_upvotes'] ?? null,
            'min_reactions' => $config['min_reactions'] ?? null,
        ];
    }
}
