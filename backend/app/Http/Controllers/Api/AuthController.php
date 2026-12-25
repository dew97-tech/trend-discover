<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Middleware\EnforceSessionExpiry;
use App\Http\Requests\LoginRequest;
use App\Http\Requests\RegisterRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Services\AuthService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Laravel\Sanctum\PersonalAccessToken;

class AuthController extends Controller
{
    public function __construct(private readonly AuthService $auth) {}

    public function register(RegisterRequest $request): JsonResponse
    {
        $user = $this->auth->register(
            $request->string('name')->toString(),
            $request->string('email')->toString(),
            $request->string('password')->toString(),
        );

        return $this->startSession($request, $user, 201);
    }

    public function login(LoginRequest $request): JsonResponse
    {
        $user = $this->auth->attempt(
            $request->string('email')->toString(),
            $request->string('password')->toString(),
        );

        if ($user === null) {
            return response()->json([
                'message' => 'The provided credentials are incorrect.',
            ], 422);
        }

        return $this->startSession($request, $user);
    }

    public function registration(): JsonResponse
    {
        return response()->json(['open' => $this->auth->registrationOpen()]);
    }

    public function logout(Request $request): JsonResponse
    {
        $token = $request->user()->currentAccessToken();

        if ($token instanceof PersonalAccessToken) {
            $token->delete();
        }

        if ($request->hasSession()) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json(['message' => 'Logged out.']);
    }

    public function me(Request $request): UserResource
    {
        $token = $request->user()->currentAccessToken();

        $expiresAt = match (true) {
            $token instanceof PersonalAccessToken => $token->expires_at,
            $request->hasSession() => Carbon::createFromTimestamp(
                (int) $request->session()->get(EnforceSessionExpiry::KEY),
            ),
            default => null,
        };

        return (new UserResource($request->user()))
            ->additional(['expires_at' => $expiresAt?->toIso8601String()]);
    }

    /**
     * Browser clients get an HttpOnly session cookie and never see a token;
     * everything else gets a short-lived bearer token.
     */
    private function startSession(Request $request, User $user, int $status = 200): JsonResponse
    {
        if (! $request->hasSession()) {
            return response()->json($this->auth->issueToken($user), $status);
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate();

        $expiresAt = now()->addMinutes(AuthService::TOKEN_TTL_MINUTES);
        $request->session()->put(EnforceSessionExpiry::KEY, $expiresAt->getTimestamp());

        return response()->json([
            'user' => new UserResource($user),
            'expires_at' => $expiresAt->toIso8601String(),
        ], $status);
    }
}
