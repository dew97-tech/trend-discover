<?php

namespace App\Support;

use Illuminate\Contracts\Database\Query\Builder;

/**
 * Matches rows containing every word, in any order and as part of a word, so
 * results narrow while typing. MySQL's full-text index only matches whole
 * words of three letters or more, which misses "postg", "Go" and "C#".
 */
final class WordSearch
{
    /**
     * @param  list<string>  $columns  trusted column names, never user input
     */
    public static function apply(Builder $query, array $columns, string $search): void
    {
        foreach (preg_split('/\s+/', trim($search), flags: PREG_SPLIT_NO_EMPTY) ?: [] as $word) {
            // An explicit escape character, because SQLite has no default one.
            $pattern = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $word).'%';

            $query->where(function (Builder $query) use ($columns, $pattern): void {
                foreach ($columns as $column) {
                    $query->orWhereRaw("{$column} like ? escape '!'", [$pattern]);
                }
            });
        }
    }
}
