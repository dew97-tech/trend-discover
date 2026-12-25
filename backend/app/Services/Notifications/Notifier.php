<?php

namespace App\Services\Notifications;

use App\Exceptions\DeliveryFailed;
use App\Jobs\DeliverNoticeJob;
use App\Models\Notice;
use Illuminate\Support\Facades\Mail;

class Notifier
{
    public const CHANNELS = ['email', 'telegram'];

    public function __construct(private readonly Telegram $telegram) {}

    /** Shows a notice in the app and queues it for every connected channel. */
    public static function send(string $type, string $title, ?string $body = null, ?string $path = null): void
    {
        if (! NotificationSettings::wants($type)) {
            return;
        }

        $notice = Notice::query()->create([
            'type' => $type,
            'title' => mb_substr($title, 0, 250),
            'body' => $body,
            'path' => $path,
        ]);

        // One job each, so a channel that is down does not repeat the other.
        foreach (self::CHANNELS as $channel) {
            if (self::isConnected($channel)) {
                DeliverNoticeJob::dispatch($notice->id, $channel);
            }
        }
    }

    /** @throws DeliveryFailed */
    public function deliver(string $channel, string $title, ?string $body, ?string $path): void
    {
        $link = $path === null ? null : rtrim((string) config('app.frontend_url'), '/').$path;
        $text = implode("\n\n", array_filter([$body, $link]));

        if ($channel === 'telegram') {
            $target = NotificationSettings::telegram() ?? throw new DeliveryFailed('Telegram is not connected.');
            $this->telegram->send($target['token'], $target['chat_id'], $title."\n\n".$text);

            return;
        }

        $address = NotificationSettings::email() ?? throw new DeliveryFailed('No email address is set.');

        try {
            Mail::raw($text, fn ($mail) => $mail->to($address)->subject($title));
        } catch (\Throwable $e) {
            report($e);

            throw new DeliveryFailed('The email could not be sent. Check the MAIL settings in backend/.env.');
        }
    }

    private static function isConnected(string $channel): bool
    {
        return $channel === 'telegram' ? NotificationSettings::telegram() !== null : NotificationSettings::email() !== null;
    }
}
