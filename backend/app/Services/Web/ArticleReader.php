<?php

namespace App\Services\Web;

use App\Exceptions\UnreadablePage;
use DOMDocument;
use DOMElement;
use DOMXPath;

/** Turns a web page into a title and readable text. */
class ArticleReader
{
    private const MIN_CHARACTERS = 300;

    private const MAX_CHARACTERS = 12_000;

    public function __construct(private readonly SafeHttp $http) {}

    /**
     * @return array{url: string, title: string, text: string}
     *
     * @throws UnreadablePage
     */
    public function read(string $url): array
    {
        ['url' => $finalUrl, 'response' => $response] = $this->http->get($url);

        $type = strtolower($response->header('Content-Type'));

        if ($type !== '' && ! str_contains($type, 'html')) {
            throw new UnreadablePage('That link is not an article. Paste the main points into your idea instead.');
        }

        $page = self::parse($response->body());
        $title = $this->title($page);
        $text = $this->text($page);

        if (mb_strlen($text) < self::MIN_CHARACTERS) {
            throw new UnreadablePage('No article text was found there. The page may need sign-in. Paste the main points into your idea instead.');
        }

        return ['url' => $finalUrl, 'title' => $title, 'text' => mb_substr($text, 0, self::MAX_CHARACTERS)];
    }

    public static function parse(string $html): DOMXPath
    {
        $document = new DOMDocument;
        $previous = libxml_use_internal_errors(true);

        // Without a declared encoding libxml assumes Latin-1.
        $document->loadHTML(
            '<?xml encoding="UTF-8">'.mb_convert_encoding($html === '' ? '<p></p>' : $html, 'UTF-8', 'UTF-8'),
            LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING,
        );

        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        return new DOMXPath($document);
    }

    private function title(DOMXPath $page): string
    {
        foreach (['//meta[@property="og:title"]/@content', '//h1', '//title'] as $query) {
            $found = $page->query($query);
            $title = trim((string) preg_replace('/\s+/u', ' ', (string) ($found ? $found->item(0)?->textContent : '')));

            if ($title !== '') {
                return $title;
            }
        }

        return 'Untitled page';
    }

    private function text(DOMXPath $page): string
    {
        foreach (iterator_to_array($page->query('//script|//style|//noscript|//nav|//header|//footer|//aside|//form|//svg') ?: []) as $node) {
            $node->parentNode?->removeChild($node);
        }

        // The longest candidate wins: some sites wrap teasers in <article> too.
        $best = '';

        foreach (['//article', '//main', '//body'] as $query) {
            foreach ($page->query($query) ?: [] as $node) {
                $text = $node instanceof DOMElement ? $this->blocks($page, $node) : '';

                if (mb_strlen($text) > mb_strlen($best)) {
                    $best = $text;
                }
            }

            if (mb_strlen($best) >= self::MIN_CHARACTERS) {
                break;
            }
        }

        return $best;
    }

    private function blocks(DOMXPath $page, DOMElement $root): string
    {
        $lines = [];

        foreach ($page->query('.//p|.//h2|.//h3|.//li[not(.//p)]|.//pre|.//blockquote[not(.//p)]', $root) ?: [] as $node) {
            $line = $node->nodeName === 'pre'
                ? trim($node->textContent)
                : trim((string) preg_replace('/\s+/u', ' ', $node->textContent));

            if ($line !== '') {
                $lines[] = $line;
            }
        }

        return implode("\n\n", $lines);
    }
}
