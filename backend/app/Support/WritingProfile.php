<?php

namespace App\Support;

use App\Models\SystemSetting;

/**
 * How the author writes: who they are, posts they wrote themselves, and what
 * to avoid. Added to the prompts that write or rewrite posts.
 */
final class WritingProfile
{
    public const SETTING = 'writing.profile';

    public const FIELDS = ['about', 'samples', 'avoid'];

    /**
     * @return array{about: string, samples: string, avoid: string}
     */
    public static function get(): array
    {
        $saved = (array) SystemSetting::get(self::SETTING, []);

        return collect(self::FIELDS)
            ->mapWithKeys(fn (string $field) => [$field => trim((string) ($saved[$field] ?? ''))])
            ->all();
    }

    /** Prompt text for the profile, or an empty string when none is set. */
    public static function prompt(): string
    {
        ['about' => $about, 'samples' => $samples, 'avoid' => $avoid] = self::get();

        $parts = array_filter([
            $about !== '' ? "Who is writing: {$about}" : null,
            $samples !== '' ? "Posts the author wrote. Match their sentence length, vocabulary, "
                ."openings and rhythm. Never reuse their sentences, stories, facts or numbers:\n"
                ."<samples>\n{$samples}\n</samples>" : null,
            $avoid !== '' ? "Never use: {$avoid}" : null,
        ]);

        return $parts === [] ? '' : "\n\nAUTHOR'S VOICE\n".implode("\n\n", $parts);
    }
}
