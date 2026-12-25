<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An uploaded image that a schedule attaches to the posts it writes. */
class ScheduleImage extends Model
{
    protected $fillable = [
        'post_schedule_id', 'file_path', 'original_name', 'width', 'height', 'last_used_at',
    ];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime'];
    }

    public function schedule(): BelongsTo
    {
        return $this->belongsTo(PostSchedule::class, 'post_schedule_id');
    }
}
