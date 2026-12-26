<?php

namespace App\Http\Requests;

use App\Enums\ContentFormat;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreIdeaRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'text' => ['nullable', 'required_without:url', 'string', 'min:20', 'max:6000'],
            'url' => ['nullable', 'required_without:text', 'string', 'max:2000'],
            'format' => ['nullable', 'string', Rule::enum(ContentFormat::class)],
            'tone' => ['nullable', 'string', 'in:technical,conversational,storytelling,contrarian'],
        ];
    }

    public function messages(): array
    {
        return [
            'text.required_without' => 'Write your idea or add a link.',
            'url.required_without' => 'Write your idea or add a link.',
            'text.min' => 'Add a little more detail, at least one full sentence.',
        ];
    }
}
