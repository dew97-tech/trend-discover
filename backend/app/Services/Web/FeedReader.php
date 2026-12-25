<?php

namespace App\Services\Web;

use SimpleXMLElement;

/** Reads RSS and Atom. Returns null for anything that is not a feed. */
final class FeedReader
{
    public static function parse(string $body): ?SimpleXMLElement
    {
        $previous = libxml_use_internal_errors(true);
        $xml = simplexml_load_string(trim($body), options: LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        if ($xml === false || ! in_array(strtolower($xml->getName()), ['rss', 'feed', 'rdf'], true)) {
            return null;
        }

        return $xml;
    }

    /** @return list<SimpleXMLElement> */
    public static function entries(SimpleXMLElement $xml): array
    {
        // RSS 2.0, then RSS 1.0 (items beside the channel), then Atom.
        foreach ([$xml->channel->item ?? null, $xml->item ?? null, $xml->entry ?? null] as $items) {
            if ($items !== null && count($items) > 0) {
                return iterator_to_array($items, false);
            }
        }

        return [];
    }

    public static function title(SimpleXMLElement $xml): string
    {
        return trim((string) ($xml->channel->title ?? '')) ?: trim((string) ($xml->title ?? ''));
    }
}
