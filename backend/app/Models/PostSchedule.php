<?php

namespace App\Models;

use App\Services\Notifications\Notifier;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * When to write posts automatically, about what, and with which tags and images.
 */
class PostSchedule extends Model
{
    protected $fillable = [
        'name', 'is_enabled', 'days', 'run_at', 'timezone', 'posts_per_run',
        'refresh_first', 'plan_posts', 'category_id', 'technology_id', 'format', 'tone',
        'angle', 'hashtags',
    ];

    protected $attributes = [
        'is_enabled' => true,
        'timezone' => 'UTC',
        'posts_per_run' => 1,
        'refresh_first' => true,
        'plan_posts' => true,
        'tone' => 'technical',
    ];

    protected function casts(): array
    {
        return [
            'is_enabled' => 'boolean',
            'refresh_first' => 'boolean',
            'plan_posts' => 'boolean',
            'days' => 'array',
            'hashtags' => 'array',
            'posts_per_run' => 'integer',
            'next_run_at' => 'datetime',
            'last_run_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::saving(function (self $schedule): void {
            if ($schedule->isDirty(['days', 'run_at', 'timezone', 'is_enabled'])) {
                $schedule->next_run_at = $schedule->is_enabled ? $schedule->nextRunAfter(now()) : null;
            }
        });
    }

    /**
     * The next matching weekday and local time strictly after the given moment.
     * Worked out in the schedule's own time zone so 08:00 stays 08:00 when the
     * clocks change.
     */
    public function nextRunAfter(CarbonInterface $after): Carbon
    {
        $local = Carbon::instance($after)->setTimezone($this->timezone);

        for ($offset = 0; $offset <= 7; $offset++) {
            $candidate = $local->copy()->startOfDay()->addDays($offset)->setTimeFromTimeString($this->run_at);

            if (in_array($candidate->dayOfWeekIso, $this->days, true) && $candidate->greaterThan($after)) {
                return $candidate->utc();
            }
        }

        throw new \LogicException("Schedule [{$this->name}] has no days selected.");
    }

    /** Shows the reason in Automation and tells the author. */
    public function recordFailure(string $reason): void
    {
        $this->forceFill(['last_error' => $reason])->save();

        Notifier::send(Notice::SCHEDULE_FAILED, "{$this->name} could not write a post", $reason, '/jobs');
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function technology(): BelongsTo
    {
        return $this->belongsTo(Technology::class);
    }

    public function images(): HasMany
    {
        return $this->hasMany(ScheduleImage::class);
    }

    public function posts(): HasMany
    {
        return $this->hasMany(ContentPost::class);
    }
}
