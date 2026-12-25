<?php

use App\Support\Heartbeat;
use Illuminate\Support\Facades\Schedule;

/*
|--------------------------------------------------------------------------
| One workflow, two processes
|--------------------------------------------------------------------------
| `pipeline:run` fetches every enabled source in parallel, then finds/groups
| new trends, scores them, and cleans up stale trends — so `schedule:work`
| and `queue:work` are the only processes needed. Each step keeps its own
| per-job log; manual commands (trends:collect / trends:detect / trends:score)
| still work for testing.
*/

Schedule::command('pipeline:run')->dailyAt('01:00')->withoutOverlapping();

// Nightly full re-score keeps decayed scores honest (touched trends were
// already scored by the pipeline).
Schedule::command('trends:score')->dailyAt('02:00');

// Lets the app warn when the scheduler is not running.
Schedule::call(fn () => Heartbeat::beat(Heartbeat::SCHEDULER))->everyMinute()->name('heartbeat');

// Automatic posts. Their days and times are set in Automation, so this only
// checks which ones are due.
Schedule::command('posts:run-schedules')->everyMinute()->withoutOverlapping(10);

// Gateway rotates its model roster; refresh cheap/fast fallbacks daily.
Schedule::command('ai:refresh-models')->dailyAt('03:20');

// Old notices.
Schedule::command('model:prune', ['--model' => [\App\Models\Notice::class]])->daily();

// Expired bearer tokens are useless; drop them instead of hoarding hashes.
Schedule::command('sanctum:prune-expired --hours=24')->daily();

// Lying "running" rows (worker killed mid-job) break monitoring trust.
Schedule::command('jobs:reconcile-stale')->everyFifteenMinutes();
