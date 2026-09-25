<?php

namespace App\Support;

use Illuminate\Bus\UniqueLock;
use Illuminate\Contracts\Cache\Repository;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Support\Facades\Bus;

/**
 * Dispatches unique jobs with an honest result.
 *
 * Laravel's `Job::dispatch()` returns a PendingDispatch that silently drops the
 * job when the unique lock is held (it only fires UniqueJobSkipped). That made
 * the API report success while nothing was queued. This helper acquires the
 * lock first, then pushes through the bus, returning false when an identical
 * job is already queued.
 */
final class UniqueJobDispatcher
{
    public static function dispatch(ShouldBeUnique $job): bool
    {
        $locks = new UniqueLock(app(Repository::class));

        if (! $locks->acquire($job)) {
            return false;
        }

        try {
            Bus::dispatch($job);
        } catch (\Throwable $e) {
            // Never leak the lock if the queue push itself failed.
            $locks->release($job);

            throw $e;
        }

        return true;
    }
}
