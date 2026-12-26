<?php

namespace App\Support;

use App\Models\SystemSetting;

/** The author's focus: topics that rank higher. Set in Settings, with config defaults. */
final class FocusTopics
{
    public const SETTING = 'trending.focus';

    /** @return array{technology_slugs: list<string>, category_slugs: list<string>} */
    public static function get(): array
    {
        $saved = SystemSetting::get(self::SETTING);
        $source = is_array($saved) ? $saved : (array) config('trending.focus', []);

        return [
            'technology_slugs' => array_values($source['technology_slugs'] ?? []),
            'category_slugs' => array_values($source['category_slugs'] ?? []),
        ];
    }

    /** @return list<string> */
    public static function technologies(): array
    {
        return self::get()['technology_slugs'];
    }

    /** @return list<string> */
    public static function categories(): array
    {
        return self::get()['category_slugs'];
    }
}
