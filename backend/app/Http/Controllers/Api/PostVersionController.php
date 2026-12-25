<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\PostResource;
use App\Models\ContentPost;
use App\Models\ContentVersion;
use App\Repositories\Contracts\ContentPostRepositoryInterface;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class PostVersionController extends Controller
{
    private const LIMIT = 50;

    public function __construct(private readonly ContentPostRepositoryInterface $posts) {}

    public function index(ContentPost $post): JsonResponse
    {
        return response()->json([
            'data' => $post->versions()->limit(self::LIMIT)->get()->map(fn (ContentVersion $version) => [
                'id' => $version->id,
                'version' => $version->version,
                'title' => $version->title,
                'hook' => $version->hook,
                'body' => $version->body,
                'created_by' => $version->created_by,
                'restored_from' => $version->meta['restored_from'] ?? null,
                'created_at' => $version->created_at?->toIso8601String(),
            ]),
        ]);
    }

    /** Restoring adds a new version, so it can be undone the same way. */
    public function restore(ContentPost $post, ContentVersion $version): JsonResponse
    {
        abort_unless($version->content_post_id === $post->id, 404);

        DB::transaction(function () use ($post, $version): void {
            $post->forceFill([
                'title' => $version->title,
                'hook' => $version->hook,
                'body' => $version->body,
                'word_count' => str_word_count((string) $version->body),
            ])->save();

            $this->posts->saveNewVersion($post->fresh(), 'user')
                ->forceFill(['meta' => ['restored_from' => $version->version]])
                ->save();
        });

        return response()->json([
            'message' => "Version {$version->version} restored.",
            'data' => new PostResource($post->fresh(['trend:id,title,origin,source_url'])->loadCount('versions')),
        ]);
    }
}
