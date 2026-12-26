<?php

namespace App\Http\Resources;

use App\Models\ContentPost;
use App\Models\ScheduleImage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class PostScheduleResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'is_enabled' => $this->is_enabled,
            'days' => $this->days,
            'run_at' => $this->run_at,
            'timezone' => $this->timezone,
            'posts_per_run' => $this->posts_per_run,
            'refresh_first' => $this->refresh_first,
            'plan_posts' => $this->plan_posts,
            'category' => $this->category?->only(['id', 'name']),
            'technology' => $this->technology?->only(['id', 'name']),
            'format' => $this->format,
            'tone' => $this->tone,
            'angle' => $this->angle,
            'hashtags' => $this->hashtags ?? [],
            'next_run_at' => $this->next_run_at?->toIso8601String(),
            'last_run_at' => $this->last_run_at?->toIso8601String(),
            'last_error' => $this->last_error,
            'images' => $this->images->map(fn (ScheduleImage $image) => [
                'id' => $image->id,
                'name' => $image->original_name,
                'url' => asset('storage/'.$image->file_path),
                'last_used_at' => $image->last_used_at?->toIso8601String(),
            ]),
            'recent_posts' => $this->posts->map(fn (ContentPost $post) => [
                'id' => $post->id,
                'title' => $post->hook ?: $post->title,
                'status' => $post->status->value,
                'generated_at' => $post->generated_at?->toIso8601String(),
            ]),
        ];
    }
}
