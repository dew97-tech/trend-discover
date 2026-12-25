<?php

namespace App\Services\Web;

use App\Exceptions\UnreadablePage;
use Closure;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Opens web addresses that people type in. The server must never be talked
 * into reaching its own network, so every address, including each redirect, is
 * resolved and checked first, and the connection is pinned to what was checked.
 */
class SafeHttp
{
    private const MAX_REDIRECTS = 4;

    private const MAX_BYTES = 3 * 1024 * 1024;

    /** @param  (Closure(string): list<string>)|null  $resolver  host name to IP addresses */
    public function __construct(private readonly ?Closure $resolver = null) {}

    /**
     * @return array{url: string, response: Response} the address after redirects, and its page
     *
     * @throws UnreadablePage
     */
    public function get(string $url, int $timeout = 12): array
    {
        for ($hop = 0; $hop <= self::MAX_REDIRECTS; $hop++) {
            $options = $this->check($url);
            $response = $this->fetch($url, $options, $timeout);

            if (! $response->redirect()) {
                if ($response->failed()) {
                    throw new UnreadablePage("That site answered with an error ({$response->status()}).");
                }

                return ['url' => $url, 'response' => $response];
            }

            $url = (string) UriResolver::resolve(new Uri($url), new Uri($response->header('Location')));
        }

        throw new UnreadablePage('That address redirects too many times.');
    }

    private function fetch(string $url, array $options, int $timeout): Response
    {
        $tooLarge = false;

        try {
            $response = Http::timeout($timeout)
                ->withUserAgent('Mozilla/5.0 (compatible; TrendDiscover/1.0)')
                ->withOptions([
                    ...$options,
                    'allow_redirects' => false,
                    // Uncompressed, so the size limit counts what is really read.
                    'decode_content' => false,
                    'progress' => function ($total, $received) use (&$tooLarge): void {
                        if ($received > self::MAX_BYTES) {
                            $tooLarge = true;

                            throw new UnreadablePage('That page is too large to read.');
                        }
                    },
                ])
                ->get($url);
        } catch (UnreadablePage $e) {
            throw $e;
        } catch (\Throwable $e) {
            if ($tooLarge) {
                throw new UnreadablePage('That page is too large to read.');
            }

            if ($e instanceof ConnectionException) {
                throw new UnreadablePage('That site did not answer. Check the address and try again.');
            }

            throw $e;
        }

        return $response;
    }

    /**
     * @return array<string, mixed> connection options that pin the checked addresses
     */
    private function check(string $url): array
    {
        $parts = parse_url($url);
        $scheme = strtolower($parts['scheme'] ?? '');
        $host = strtolower(trim($parts['host'] ?? '', '[]'));
        $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);

        if (! in_array($scheme, ['http', 'https'], true) || $host === '') {
            throw new UnreadablePage('Enter a full web address that starts with https://.');
        }

        if (isset($parts['user']) || ! in_array($port, [80, 443], true)) {
            throw new UnreadablePage('That kind of address is not supported.');
        }

        $isAddress = filter_var($host, FILTER_VALIDATE_IP) !== false;
        $addresses = $isAddress ? [$host] : $this->resolve($host);

        if ($addresses === []) {
            // Behind a proxy the machine may have no DNS of its own. The proxy
            // looks the name up and decides what can be reached.
            if ($this->usesProxy() && str_contains($host, '.')) {
                return [];
            }

            throw new UnreadablePage('That site could not be found. Check the address.');
        }

        foreach ($addresses as $address) {
            if (! self::isPublic($address)) {
                throw new UnreadablePage('That address is on a private network, so it cannot be opened.');
            }
        }

        return $isAddress ? [] : ['curl' => [
            CURLOPT_RESOLVE => ["{$host}:{$port}:".implode(',', $addresses)],
        ]];
    }

    public static function isPublic(string $address): bool
    {
        $packed = inet_pton($address);

        // 6to4 and Teredo tunnel IPv4 addresses and are no longer in real use.
        if ($packed !== false && strlen($packed) === 16 && in_array(substr($packed, 0, 4), ["\x20\x01\0\0"], true)
            || ($packed !== false && strlen($packed) === 16 && str_starts_with($packed, "\x20\x02"))) {
            return false;
        }

        // IPv4 written inside IPv6 (mapped or NAT64) must pass as IPv4.
        if ($packed !== false && strlen($packed) === 16) {
            $prefix = substr($packed, 0, 12);

            if ($prefix === "\0\0\0\0\0\0\0\0\0\0\xff\xff" || $prefix === "\x00\x64\xff\x9b\0\0\0\0\0\0\0\0" || $prefix === str_repeat("\0", 12)) {
                $address = (string) inet_ntop(substr($packed, 12));
            }
        }

        return filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE) !== false
            && ! str_starts_with($address, '224.') && ! preg_match('/^(22[4-9]|23\d)\./', $address)
            && ! str_starts_with(strtolower($address), 'ff');
    }

    /** @return list<string> */
    private function resolve(string $host): array
    {
        if ($this->resolver !== null) {
            return ($this->resolver)($host);
        }

        $addresses = gethostbynamel($host) ?: [];

        foreach (@dns_get_record($host, DNS_AAAA) ?: [] as $record) {
            $addresses[] = $record['ipv6'];
        }

        return $addresses;
    }

    private function usesProxy(): bool
    {
        foreach (['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'] as $name) {
            if (getenv($name)) {
                return true;
            }
        }

        return false;
    }
}
