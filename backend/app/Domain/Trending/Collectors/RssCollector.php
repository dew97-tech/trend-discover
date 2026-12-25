<?php

namespace App\Domain\Trending\Collectors;

use App\Exceptions\UnreadablePage;
use App\Models\Source;
use App\Services\Web\FeedReader;
use App\Services\Web\SafeHttp;
use Carbon\Exceptions\InvalidFormatException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use SimpleXMLElement;

final class RssCollector implements CollectorInterface
{
    public function __construct(private readonly SafeHttp $http) {}

    public function collect(Source $source): Collection
    {
        $feeds = $source->config['feeds'] ?? [];
        $itemsPerFeed = (int) ($source->config['items_per_feed'] ?? 25);

        if ($feeds === []) {
            return collect();
        }

        $problems = [];

        $items = collect($feeds)
            ->flatMap(function (array $feed) use ($itemsPerFeed, &$problems) {
                try {
                    return $this->fetchFeed($feed['url'])
                        ->take($itemsPerFeed)
                        ->map(fn (SimpleXMLElement $entry) => $this->toRawItem($feed['name'], $entry));
                } catch (UnreadablePage $e) {
                    // One dead feed must not stop the others.
                    $problems[$feed['url']] = $e->getMessage();

                    return collect();
                }
            });

        Cache::forever(self::problemsKey($source), $problems);

        if (count($problems) === count($feeds)) {
            throw new ConnectionException('None of the feeds could be read. First problem: '.reset($problems));
        }

        return $items;
    }

    /** @return array<string, string> feed address to what went wrong last time */
    public static function problems(Source $source): array
    {
        return Cache::get(self::problemsKey($source), []);
    }

    private static function problemsKey(Source $source): string
    {
        return "feed-problems:{$source->id}";
    }

    /**
     * @return Collection<int, SimpleXMLElement>
     *
     * @throws UnreadablePage
     */
    public function fetchFeed(string $url): Collection
    {
        $xml = FeedReader::parse($this->http->get($url)['response']->body());

        if ($xml === null) {
            throw new UnreadablePage('That address no longer returns a feed.');
        }

        // Field values are read directly from the nodes by toRawItem():
        // json_encode() turns CDATA content into empty arrays and loses data.
        return collect(FeedReader::entries($xml));
    }

    private function toRawItem(string $feedName, SimpleXMLElement $entry): RawItem
    {
        // Register Media RSS so xpath('media:…') never throws "undefined
        // namespace prefix" on feeds that don't declare it (regular blogs).
        $entry->registerXPathNamespace('media', 'http://search.yahoo.com/mrss/');

        $title = self::text($entry->title) ?: 'Untitled';

        $link = self::text($entry->link);

        if ($link === '') {
            foreach ($entry->link as $variant) {
                $href = (string) ($variant['href'] ?? '');

                if (str_starts_with($href, 'http')) {
                    $link = $href;
                    break;
                }
            }
        }

        // Media RSS (YouTube) values need xpath — chained namespaced property
        // access ($group->community->statistics) silently returns empty.
        $summary = self::text($entry->description)
            ?: self::text($entry->summary)
            ?: self::text($entry->content)
            ?: self::xpathText($entry, 'media:group/media:description');

        $author = self::text($entry->children('dc', true)->creator)
            ?: self::xpathText($entry, 'author/name')
            ?: self::text($entry->author);

        $publishedRaw = self::text($entry->pubDate)
            ?: self::text($entry->published)
            ?: self::text($entry->updated);
        $publishedAt = self::date($publishedRaw);

        $guid = self::text($entry->guid) ?: self::text($entry->id) ?: $link;

        // YouTube channel feeds expose per-video view counts via media:statistics;
        // real engagement beats a zero-metric RSS article in momentum scoring.
        $statistics = $entry->xpath('media:group/media:community/media:statistics');
        $views = (int) ($statistics !== false ? ($statistics[0]['views'] ?? 0) : 0);
        $metrics = $views > 0 ? ['views' => $views] : [];

        return new RawItem(
            externalId: md5($feedName.'|'.$guid),
            url: $link !== '' ? $link : $guid,
            title: sprintf('[%s] %s', $feedName, $title),
            summary: $summary !== '' ? $summary : null,
            author: $author,
            metrics: $metrics,
            metadata: ['kind' => 'rss_article', 'feed' => $feedName],
            publishedAt: $publishedAt,
        );
    }

    private static function text(?SimpleXMLElement $node): string
    {
        return trim((string) $node);
    }

    /** One unparseable date must not discard every other item in the source. */
    private static function date(string $raw): ?Carbon
    {
        try {
            return $raw !== '' ? Carbon::parse($raw) : null;
        } catch (InvalidFormatException) {
            return null;
        }
    }

    private static function xpathText(SimpleXMLElement $entry, string $path): string
    {
        $found = $entry->xpath($path);

        return ($found !== false && isset($found[0])) ? trim((string) $found[0]) : '';
    }
}
