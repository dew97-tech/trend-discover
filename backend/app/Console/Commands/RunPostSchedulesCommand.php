<?php

namespace App\Console\Commands;

use App\Services\Scheduling\ScheduleRunner;
use Illuminate\Console\Command;

class RunPostSchedulesCommand extends Command
{
    protected $signature = 'posts:run-schedules';

    protected $description = 'Start every post schedule that is due';

    public function handle(ScheduleRunner $runner): int
    {
        $started = $runner->runDue();

        if ($started > 0) {
            $this->info("{$started} schedule(s) started. Watch them in Automation.");
        }

        return self::SUCCESS;
    }
}
