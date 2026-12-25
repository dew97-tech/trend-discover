<?php

namespace App\Services;

use App\Models\User;
use App\Http\Resources\UserResource;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;

class AuthService
{
    public const TOKEN_NAME = 'trend-discover';

    public const TOKEN_TTL_MINUTES = 60;

    public const REGISTRATION_CLOSED = 'Registration is closed on this workspace.';

    /**
     * Every account shares one workspace, so registration stays open only until
     * the owner exists, unless AUTH_ALLOW_REGISTRATION opts in to more.
     */
    public function registrationOpen(): bool
    {
        return (bool) config('auth.allow_registration') || User::query()->doesntExist();
    }

    /**
     * The lock stops two simultaneous sign-ups from both becoming the first.
     */
    public function register(string $name, string $email, string $password): User
    {
        return Cache::lock('auth:register', 10)->block(5, function () use ($name, $email, $password): User {
            if (! $this->registrationOpen()) {
                throw new AuthorizationException(self::REGISTRATION_CLOSED);
            }

            return User::query()->create([
                'name' => $name,
                'email' => $email,
                'password' => $password,
            ]);
        });
    }

    public function attempt(string $email, string $password): ?User
    {
        $user = User::query()->where('email', mb_strtolower(trim($email)))->first();

        if ($user === null) {
            // Spend the same time as a real check so response timing does not
            // reveal which emails have an account.
            Hash::make($password);

            return null;
        }

        return Hash::check($password, $user->password) ? $user : null;
    }

    /**
     * @return array{user: UserResource, token: string, expires_at: string}
     */
    public function issueToken(User $user): array
    {
        $expiresAt = now()->addMinutes(self::TOKEN_TTL_MINUTES);

        $token = $user->createToken(self::TOKEN_NAME, ['*'], $expiresAt);

        return [
            'user' => new UserResource($user),
            'token' => $token->plainTextToken,
            'expires_at' => $expiresAt->toIso8601String(),
        ];
    }
}
