<?php

namespace App\Services\Notifications;

use App\Models\Notice;
use App\Models\SystemSetting;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;

/** What to send and where. The Telegram token is stored encrypted and never returned. */
final class NotificationSettings
{
    private const SETTING = 'notifications';

    private const DEFAULTS = [
        Notice::POST_READY => true,
        Notice::SCHEDULE_FAILED => true,
        'email_enabled' => false,
        'email' => null,
        'telegram_enabled' => false,
        'telegram_token' => null,
        'telegram_chat_id' => null,
        'telegram_bot' => null,
    ];

    /** @return array<string, mixed> */
    private static function all(): array
    {
        return array_merge(self::DEFAULTS, (array) SystemSetting::get(self::SETTING, []));
    }

    /** @param  array<string, mixed>  $changes */
    public static function update(array $changes): void
    {
        if (isset($changes['telegram_token'])) {
            $changes['telegram_token'] = Crypt::encryptString($changes['telegram_token']);
        }

        SystemSetting::put(self::SETTING, array_merge(self::all(), array_intersect_key($changes, self::DEFAULTS)), group: 'notifications');
    }

    public static function wants(string $type): bool
    {
        return (bool) (self::all()[$type] ?? false);
    }

    public static function email(): ?string
    {
        $settings = self::all();

        return $settings['email_enabled'] ? $settings['email'] : null;
    }

    /** @return array{token: string, chat_id: string}|null */
    public static function telegram(): ?array
    {
        $settings = self::all();

        if (! $settings['telegram_enabled'] || ! $settings['telegram_token'] || ! $settings['telegram_chat_id']) {
            return null;
        }

        try {
            return ['token' => Crypt::decryptString($settings['telegram_token']), 'chat_id' => (string) $settings['telegram_chat_id']];
        } catch (DecryptException) {
            // The app key changed since it was saved.
            return null;
        }
    }

    /** Safe to send to the browser. */
    public static function forDisplay(): array
    {
        $settings = self::all();

        return [
            Notice::POST_READY => $settings[Notice::POST_READY],
            Notice::SCHEDULE_FAILED => $settings[Notice::SCHEDULE_FAILED],
            'email_enabled' => $settings['email_enabled'],
            'email' => $settings['email'],
            // The default mailer only writes to a log file.
            'email_ready' => ! in_array(config('mail.default'), ['log', 'array', null], true),
            'telegram_enabled' => $settings['telegram_enabled'],
            'telegram_bot' => $settings['telegram_token'] && $settings['telegram_chat_id'] ? $settings['telegram_bot'] : null,
        ];
    }
}
