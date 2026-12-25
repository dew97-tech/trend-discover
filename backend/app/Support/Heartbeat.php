<?php

namespace App\Support;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Tells whether the scheduler and queue worker are running. Both leave a
 * timestamp behind as they work; without them nothing is fetched or written.
 */
final class Heartbeat
{
    public const SCHEDULER = 'scheduler';

    public const WORKER = 'worker';

    /** The scheduler ticks every minute, so allow for one late tick. */
    private const SILENT_AFTER_SECONDS = 150;

    private const WRITE_EVERY_SECONDS = 20;

    /** @var array<string, int> */
    private static array $lastWrite = [];

    public static function beat(string $process): void
    {
        $now = now()->getTimestamp();

        // Workers loop every second or so; there is no need to write each time.
        if ($now - (self::$lastWrite[$process] ?? 0) < self::WRITE_EVERY_SECONDS) {
            return;
        }

        self::$lastWrite[$process] = $now;
        Cache::forever(self::key($process), $now);
    }

    /**
     * @return array{running: bool, last_seen_at: ?string}
     */
    public static function status(string $process): array
    {
        $last = Cache::get(self::key($process));
        $recent = $last !== null && now()->getTimestamp() - $last <= self::SILENT_AFTER_SECONDS;

        return [
            'running' => $recent || ($process === self::WORKER && self::workerIsBusy()),
            'last_seen_at' => $last === null ? null : Carbon::createFromTimestamp($last)->toIso8601String(),
        ];
    }

    /** Jobs that are ready to run but that nobody has picked up. */
    public static function waitingJobs(): int
    {
        if (config('queue.default') !== 'database') {
            return 0;
        }

        return DB::table('jobs')
            ->whereNull('reserved_at')
            ->where('available_at', '<=', now()->getTimestamp())
            ->count();
    }

    /** A worker on a long job goes quiet, but still holds that job. */
    private static function workerIsBusy(): bool
    {
        return config('queue.default') === 'sync' || (
            config('queue.default') === 'database' && DB::table('jobs')
                ->where('reserved_at', '>', now()->getTimestamp() - (int) config('queue.connections.database.retry_after'))
                ->exists()
        );
    }

    private static function key(string $process): string
    {
        return "heartbeat:{$process}";
    }
}
