<?php

namespace App\Services;

use App\Models\ContentPost;
use App\Support\Hashtags;
use Illuminate\Support\Facades\Storage;

/**
 * Saves a post to storage/app/private/daily-posts as Markdown (with context)
 * and as plain text ready to paste into LinkedIn.
 */
final class PostExporter
{
    /**
     * @return array{0: string, 1: string} Markdown path, text path
     */
    public function export(ContentPost $post): array
    {
        $date = now()->toDateString();
        $slug = str((string) $post->title)->slug()->limit(60, '')->toString() ?: 'post';
        // The id keeps two posts with the same title on one day apart.
        $base = "daily-posts/{$date}-{$slug}-{$post->id}";

        $body = $this->fullText($post);
        $tags = Hashtags::toText($post->hashtags ?? []);

        $markdown = implode("\n", array_filter([
            "# {$post->title}",
            '',
            "> Generated {$date} · trend #{$post->trend_id} · format `{$post->format}` · quality {$post->quality_score}",
            '',
            $body,
            '',
            $tags !== '' ? $tags : null,
            '',
            '---',
            '',
            '**Source trend:** '.$post->trend?->title,
            '',
            '**Copy-ready:** paste everything above the separator into LinkedIn.',
        ], fn (?string $line) => $line !== null));

        Storage::disk('local')->put("{$base}.md", $markdown."\n");
        Storage::disk('local')->put("{$base}.txt", $body.($tags !== '' ? "\n\n".$tags : '')."\n");

        return [$base.'.md', $base.'.txt'];
    }

    /** The post as published: hook and body are stored separately. */
    public function fullText(ContentPost $post): string
    {
        return trim(trim((string) $post->hook)."\n\n".trim((string) $post->body));
    }
}
