<?php

namespace App\Services\AI;

/** Models often wrap JSON in Markdown fences or put a sentence before it. */
final class JsonAnswer
{
    public static function decode(string $raw): ?array
    {
        $candidates = [$raw];

        if (preg_match('/```(?:json)?\s*(.+?)\s*```/s', $raw, $fence)) {
            $candidates[] = $fence[1];
        }

        $start = strpos($raw, '{');
        $end = strrpos($raw, '}');

        if ($start !== false && $end !== false && $end > $start) {
            $candidates[] = substr($raw, $start, $end - $start + 1);
        }

        foreach ($candidates as $candidate) {
            $decoded = json_decode($candidate, true);

            if (is_array($decoded)) {
                return $decoded;
            }
        }

        return null;
    }
}
