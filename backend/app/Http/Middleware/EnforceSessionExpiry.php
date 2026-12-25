<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Browser sessions end a fixed time after sign-in, active or not, matching
 * the bearer-token lifetime. Laravel's own session lifetime only covers idling.
 */
class EnforceSessionExpiry
{
    public const KEY = 'auth.expires_at';

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->hasSession() && Auth::guard('web')->check()
            && now()->getTimestamp() >= (int) $request->session()->get(self::KEY, 0)) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();

            throw new AuthenticationException;
        }

        return $next($request);
    }
}
