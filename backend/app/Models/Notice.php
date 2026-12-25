<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\MassPrunable;
use Illuminate\Database\Eloquent\Model;

/** Something worth telling the author, shown in the app and sent to their channels. */
class Notice extends Model
{
    use MassPrunable;

    public const POST_READY = 'post_ready';

    public const SCHEDULE_FAILED = 'schedule_failed';

    private const KEEP_DAYS = 60;

    protected $fillable = ['type', 'title', 'body', 'path', 'read_at'];

    protected function casts(): array
    {
        return ['read_at' => 'datetime'];
    }

    public function prunable(): Builder
    {
        return static::query()->where('created_at', '<', now()->subDays(self::KEEP_DAYS));
    }
}
