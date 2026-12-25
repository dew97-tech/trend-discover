<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DeliveryFailed;
use App\Http\Controllers\Controller;
use App\Models\Notice;
use App\Services\Notifications\NotificationSettings;
use App\Services\Notifications\Notifier;
use App\Services\Notifications\Telegram;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class NotificationController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'unread' => Notice::query()->whereNull('read_at')->count(),
            'data' => Notice::query()->orderByDesc('id')->limit(20)->get()->map(fn (Notice $notice) => [
                'id' => $notice->id,
                'type' => $notice->type,
                'title' => $notice->title,
                'body' => $notice->body,
                'path' => $notice->path,
                'read' => $notice->read_at !== null,
                'created_at' => $notice->created_at?->toIso8601String(),
            ]),
        ]);
    }

    /** Only up to the newest one the person has seen, so later ones stay unread. */
    public function markRead(Request $request): JsonResponse
    {
        $validated = $request->validate(['up_to' => ['required', 'integer']]);

        Notice::query()->whereNull('read_at')->where('id', '<=', $validated['up_to'])->update(['read_at' => now()]);

        return response()->json(['unread' => Notice::query()->whereNull('read_at')->count()]);
    }

    public function settings(): JsonResponse
    {
        return response()->json(NotificationSettings::forDisplay());
    }

    public function updateSettings(Request $request): JsonResponse
    {
        NotificationSettings::update($request->validate([
            Notice::POST_READY => ['sometimes', 'boolean'],
            Notice::SCHEDULE_FAILED => ['sometimes', 'boolean'],
            'email_enabled' => ['sometimes', 'boolean'],
            'email' => ['sometimes', 'nullable', 'required_if_accepted:email_enabled', 'string', 'email', 'max:255'],
            'telegram_enabled' => ['sometimes', 'boolean'],
        ]));

        return $this->settings();
    }

    public function connectTelegram(Request $request, Telegram $telegram): JsonResponse
    {
        $validated = $request->validate(['token' => ['required', 'string', 'regex:/^\d{5,20}:[\w-]{20,80}$/']], [
            'token.regex' => 'That does not look like a bot token. Copy the whole line that BotFather sent you.',
        ]);

        try {
            ['bot' => $bot, 'chat_id' => $chatId] = $telegram->connect($validated['token']);
        } catch (DeliveryFailed $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        NotificationSettings::update([
            'telegram_enabled' => true,
            'telegram_token' => $validated['token'],
            'telegram_chat_id' => $chatId,
            'telegram_bot' => $bot,
        ]);

        return $this->settings();
    }

    public function disconnectTelegram(): JsonResponse
    {
        NotificationSettings::update([
            'telegram_enabled' => false, 'telegram_token' => null, 'telegram_chat_id' => null, 'telegram_bot' => null,
        ]);

        return $this->settings();
    }

    public function test(Request $request, Notifier $notifier): JsonResponse
    {
        $validated = $request->validate(['channel' => ['required', Rule::in(Notifier::CHANNELS)]]);

        try {
            $notifier->deliver($validated['channel'], 'Trend Discover is connected', 'This is a test. You will hear from me when a post is ready.', '/');
        } catch (DeliveryFailed $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['message' => 'Test sent.']);
    }
}
