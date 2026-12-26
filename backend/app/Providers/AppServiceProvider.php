<?php

namespace App\Providers;

use App\Support\Heartbeat;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\DevCommands;
use Illuminate\Http\Request;
use Illuminate\Console\Events\CommandStarting;
use Illuminate\Queue\Events\Looping;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->bind(
            \App\Repositories\Contracts\SourceItemRepositoryInterface::class,
            \App\Repositories\Eloquent\SourceItemRepository::class,
        );

        $this->app->bind(
            \App\Repositories\Contracts\TrendRepositoryInterface::class,
            \App\Repositories\Eloquent\TrendRepository::class,
        );

        $this->app->bind(
            \App\Repositories\Contracts\ContentPostRepositoryInterface::class,
            \App\Repositories\Eloquent\ContentPostRepository::class,
        );

        $this->app->bind(
            \App\Repositories\Contracts\JobRunRepositoryInterface::class,
            \App\Repositories\Eloquent\JobRunRepository::class,
        );
    }

    public function boot(): void
    {
        // The scheduler first acts on the next full minute. Without this, a fresh
        // start would look like it was not running until then.
        Event::listen(function (CommandStarting $event): void {
            if ($event->command === 'schedule:work') {
                Heartbeat::beat(Heartbeat::SCHEDULER);
            }
        });

        Event::listen(Looping::class, fn () => Heartbeat::beat(Heartbeat::WORKER));

        // `php artisan dev` starts everything the app needs in one terminal.
        if ($this->app->runningInConsole()) {
            DevCommands::withoutDefaultCommands();
            DevCommands::artisan('serve', 'api');
            DevCommands::artisan('schedule:work', 'scheduler');
            DevCommands::artisan('queue:work --sleep=1', 'worker');
            DevCommands::register('npm --prefix ../frontend run dev', 'app');
        }

        RateLimiter::for('auth', function (Request $request) {
            // Normalised like the user lookup: MySQL matches emails without
            // regard to case, so raw input would give each casing its own bucket.
            $email = $request->input('email');
            $email = is_string($email) ? mb_strtolower(trim($email)) : '';

            return [
                Limit::perMinute(5)->by('account|'.$email.'|'.$request->ip()),
                Limit::perMinute(20)->by('ip|'.$request->ip()),
            ];
        });

        // Endpoints that queue paid AI calls or pipeline work.
        RateLimiter::for('ai', fn (Request $request) => Limit::perMinute(20)
            ->by('ai|'.($request->user()?->getAuthIdentifier() ?? $request->ip())));
    }
}
