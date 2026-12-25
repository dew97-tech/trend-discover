<?php

namespace App\Http\Requests;

use App\Services\AuthService;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;

class RegisterRequest extends FormRequest
{
    /** Checked before validation, so a closed workspace never reveals which emails exist. */
    public function authorize(AuthService $auth): bool
    {
        return $auth->registrationOpen();
    }

    protected function failedAuthorization(): never
    {
        throw new AuthorizationException(AuthService::REGISTRATION_CLOSED);
    }

    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'string', 'confirmed', \Illuminate\Validation\Rules\Password::defaults()],
        ];
    }
}
