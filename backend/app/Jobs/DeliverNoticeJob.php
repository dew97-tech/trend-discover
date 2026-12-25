<?php

namespace App\Jobs;

use App\Models\Notice;
use App\Services\Notifications\Notifier;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;

class DeliverNoticeJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public array $backoff = [30, 300];

    public int $timeout = 30;

    public function __construct(public readonly int $noticeId, public readonly string $channel) {}

    public function handle(Notifier $notifier): void
    {
        $notice = Notice::query()->find($this->noticeId);

        if ($notice !== null) {
            $notifier->deliver($this->channel, $notice->title, $notice->body, $notice->path);
        }
    }

    public function failed(?\Throwable $e): void
    {
        Log::warning("Notification by {$this->channel} failed", ['notice' => $this->noticeId, 'reason' => $e?->getMessage()]);
    }
}
