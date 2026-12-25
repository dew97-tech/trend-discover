<?php

namespace App\Models;

use App\Enums\PostStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class ContentPost extends Model
{
    /** Cached overview payload. It shows posts, so any post change clears it. */
    public const OVERVIEW_CACHE_KEY = 'dashboard:overview';

    protected static function booted(): void
    {
        $forget = static fn () => DB::afterCommit(static fn () => Cache::forget(self::OVERVIEW_CACHE_KEY));

        static::saved($forget);
        static::deleted($forget);
    }

    protected $fillable = [
        'trend_id', 'post_schedule_id', 'title', 'hook', 'body', 'hashtags', 'format', 'tone', 'angle',
        'status', 'quality_score', 'quality_breakdown', 'word_count',
        'generated_at', 'published_at', 'published_channel', 'planned_for',
    ];

    protected function casts(): array
    {
        return [
            'status' => PostStatus::class,
            'quality_breakdown' => 'array',
            'hashtags' => 'array',
            'generated_at' => 'datetime',
            'published_at' => 'datetime',
            'planned_for' => 'date:Y-m-d',
        ];
    }

    public function trend(): BelongsTo
    {
        return $this->belongsTo(Trend::class);
    }

    public function versions(): HasMany
    {
        return $this->hasMany(ContentVersion::class)->latest('version');
    }

    public function images(): HasMany
    {
        return $this->hasMany(ContentImage::class);
    }

    public function revisions(): HasMany
    {
        return $this->hasMany(PostRevision::class);
    }

    public function scopeInLibrary(Builder $query): Builder
    {
        return $query->whereIn('status', [
            PostStatus::Draft,
            PostStatus::Review,
            PostStatus::Ready,
            PostStatus::Published,
        ]);
    }
}
