<?php

namespace App\Services\Notifications;

use App\Exceptions\DeliveryFailed;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Telegram puts the bot token in the address, and HTTP errors quote the
 * address. Every failure is therefore replaced with a message of our own.
 */
class Telegram
{
    /**
     * Checks the token and finds the chat that last wrote to the bot.
     *
     * @return array{bot: string, chat_id: string}
     */
    public function connect(string $token): array
    {
        $bot = $this->call($token, 'getMe')->json('result.username');

        $chat = collect($this->call($token, 'getUpdates', ['limit' => 100])->json('result', []))
            ->map(fn (array $update) => $update['message']['chat']['id'] ?? $update['my_chat_member']['chat']['id'] ?? null)
            ->filter()
            ->last();

        if ($chat === null) {
            throw new DeliveryFailed("Open @{$bot} in Telegram, send it any message, then press Connect again.");
        }

        return ['bot' => (string) $bot, 'chat_id' => (string) $chat];
    }

    public function send(string $token, string $chatId, string $text): void
    {
        $this->call($token, 'sendMessage', ['chat_id' => $chatId, 'text' => mb_substr($text, 0, 4000)]);
    }

    private function call(string $token, string $method, array $body = []): Response
    {
        try {
            $response = Http::timeout(12)->asJson()->post("https://api.telegram.org/bot{$token}/{$method}", $body);
        } catch (\Throwable) {
            throw new DeliveryFailed('Telegram could not be reached.');
        }

        if ($response->failed()) {
            throw new DeliveryFailed(match ($response->status()) {
                401, 404 => 'Telegram does not recognise that bot token.',
                403 => 'The bot was blocked in Telegram. Unblock it, then try again.',
                default => "Telegram refused the message ({$response->status()}).",
            });
        }

        return $response;
    }
}
