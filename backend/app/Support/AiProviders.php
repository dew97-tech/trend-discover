<?php

namespace App\Support;

use App\Models\SystemSetting;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;

/**
 * Which AI service writes, with which key and model. Choices made in Settings
 * win over backend/.env. Saved keys are encrypted and never sent back.
 */
final class AiProviders
{
    public const OPENCODE = 'opencode_go';

    private const ACTIVE = 'ai.provider';

    private const KEYS = 'ai.keys';

    private const MODELS = 'ai.models';

    /** @return list<string> */
    public static function ids(): array
    {
        return array_keys(config('ai.providers'));
    }

    public static function active(): string
    {
        $chosen = SystemSetting::get(self::ACTIVE);

        return in_array($chosen, self::ids(), true) ? $chosen : (string) config('ai.default_provider', self::OPENCODE);
    }

    public static function activate(string $id): void
    {
        SystemSetting::put(self::ACTIVE, $id, group: 'ai');
    }

    /** False means posts are placeholders from the built-in writer. */
    public static function connected(): bool
    {
        return self::key(self::active()) !== null;
    }

    public static function key(string $id): ?string
    {
        return self::savedKey($id) ?? (trim((string) config("ai.providers.{$id}.api_key")) ?: null);
    }

    /** @return 'settings'|'env'|null */
    public static function keySource(string $id): ?string
    {
        return match (true) {
            self::savedKey($id) !== null => 'settings',
            self::key($id) !== null => 'env',
            default => null,
        };
    }

    public static function saveKey(string $id, ?string $key): void
    {
        $keys = (array) SystemSetting::get(self::KEYS, []);
        unset($keys[$id]);

        if ($key !== null) {
            $keys[$id] = Crypt::encryptString($key);
        }

        SystemSetting::put(self::KEYS, $keys, group: 'ai');

        if ($id === self::OPENCODE) {
            // Read without a key, or with the old one.
            Cache::forget('ai.gateway_roster');
        }
    }

    private static function savedKey(string $id): ?string
    {
        $saved = ((array) SystemSetting::get(self::KEYS, []))[$id] ?? null;

        if ($saved === null) {
            return null;
        }

        try {
            return Crypt::decryptString($saved);
        } catch (DecryptException) {
            // APP_KEY changed since it was saved.
            return null;
        }
    }

    public static function model(string $id): ?string
    {
        // OpenCode Go had its own setting before there were other providers.
        return $id === self::OPENCODE
            ? SystemSetting::get('ai.model', config('ai.providers.opencode_go.model'))
            : (((array) SystemSetting::get(self::MODELS, []))[$id] ?? (config("ai.providers.{$id}.model") ?: null));
    }

    public static function saveModel(string $id, string $model): void
    {
        SystemSetting::put(self::MODELS, [...(array) SystemSetting::get(self::MODELS, []), $id => $model], group: 'ai');
    }

    public static function label(string $id): string
    {
        return (string) config("ai.providers.{$id}.label", $id);
    }
}
