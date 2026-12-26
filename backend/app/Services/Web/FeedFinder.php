<?php

namespace App\Services\Web;

use App\Exceptions\UnreadablePage;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;

/**
 * Finds the feed behind whatever address someone pastes: the feed itself, a
 * blog's home page, or a YouTube channel.
 */
class FeedFinder
{
    private const COMMON_PATHS = ['/feed', '/rss.xml', '/feed.xml', '/atom.xml', '/rss'];

    public function __construct(private readonly SafeHttp $http) {}

    /**
     * @return array{url: string, name: string, is_youtube: bool, latest: ?string}
     *
     * @throws UnreadablePage
     */
    public function find(string $url): array
    {
        $url = trim($url);

        if (! preg_match('#^[a-z][a-z0-9+.-]*://#i', $url)) {
            $url = 'https://'.$url;
        }

        $isYoutube = (bool) preg_match('#^https?://((www|m)\.)?(youtube\.com|youtu\.be)(/|$)#i', $url);

        if ($isYoutube) {
            $url = $this->youtubeFeed($url);
        }

        ['url' => $finalUrl, 'response' => $response] = $this->http->get($url);

        if ($feed = $this->describe($finalUrl, $response->body(), $isYoutube)) {
            return $feed;
        }

        foreach ($this->advertised($finalUrl, $response->body()) as $candidate) {
            if ($feed = $this->tryFeed($candidate)) {
                return $feed;
            }
        }

        throw new UnreadablePage('No feed was found on that site. Look for an RSS link there and paste it here.');
    }

    private function youtubeFeed(string $url): string
    {
        $feed = 'https://www.youtube.com/feeds/videos.xml?channel_id=';

        if (preg_match('#[/=](UC[\w-]{22})(?![\w-])#', $url, $match)) {
            return $feed.$match[1];
        }

        // Handles such as /@name only show the channel id inside the page.
        $body = $this->http->get($url)['response']->body();

        if (preg_match('#(?:channel_id=|"(?:externalId|channelId)":"|/channel/)(UC[\w-]{22})#', $body, $match)) {
            return $feed.$match[1];
        }

        throw new UnreadablePage('That YouTube channel was not recognised. Paste the address of the channel page.');
    }

    /** @return list<string> addresses the page names as feeds, then common ones */
    private function advertised(string $pageUrl, string $html): array
    {
        $found = [];
        $links = ArticleReader::parse($html)->query('//link[contains(@rel, "alternate")][contains(@type, "rss") or contains(@type, "atom")]/@href');

        foreach ($links ?: [] as $href) {
            $found[] = (string) UriResolver::resolve(new Uri($pageUrl), new Uri(trim($href->textContent)));
        }

        $root = new Uri($pageUrl);

        foreach (self::COMMON_PATHS as $path) {
            $found[] = (string) $root->withPath($path)->withQuery('')->withFragment('');
        }

        return array_slice(array_values(array_unique($found)), 0, 7);
    }

    private function tryFeed(string $url): ?array
    {
        try {
            ['url' => $finalUrl, 'response' => $response] = $this->http->get($url, timeout: 6);

            return $this->describe($finalUrl, $response->body(), false);
        } catch (UnreadablePage) {
            return null;
        }
    }

    private function describe(string $url, string $body, bool $isYoutube): ?array
    {
        $xml = FeedReader::parse($body);

        if ($xml === null) {
            return null;
        }

        $latest = FeedReader::entries($xml)[0] ?? null;

        return [
            'url' => $url,
            'name' => mb_substr(FeedReader::title($xml) ?: (string) parse_url($url, PHP_URL_HOST), 0, 80),
            'is_youtube' => $isYoutube,
            'latest' => $latest === null ? null : trim((string) $latest->title),
        ];
    }
}
