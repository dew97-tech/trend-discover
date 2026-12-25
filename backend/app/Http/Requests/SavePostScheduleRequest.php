<?php

namespace App\Http\Requests;

use App\Enums\ContentFormat;
use App\Support\Hashtags;
use App\Support\TimeZones;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Creates need every required field; updates may send only what changed. */
class SavePostScheduleRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('timezone'))) {
            $this->merge(['timezone' => TimeZones::current($this->input('timezone'))]);
        }
    }

    public function rules(): array
    {
        $required = $this->isMethod('POST') ? 'required' : 'sometimes';

        return [
            'name' => [$required, 'string', 'max:80'],
            'is_enabled' => ['sometimes', 'boolean'],
            'days' => [$required, 'array', 'min:1', 'max:7'],
            'days.*' => ['integer', 'between:1,7', 'distinct'],
            'run_at' => [$required, 'date_format:H:i'],
            'timezone' => [$required, 'string', 'max:64', function (string $attribute, mixed $value, Closure $fail): void {
                if (! is_string($value) || ! TimeZones::usable($value)) {
                    $fail('Choose a time zone from the list.');
                }
            }],
            'posts_per_run' => ['sometimes', 'integer', 'between:1,5'],
            'refresh_first' => ['sometimes', 'boolean'],
            'plan_posts' => ['sometimes', 'boolean'],
            'category_id' => ['sometimes', 'nullable', 'integer', 'exists:categories,id'],
            'technology_id' => ['sometimes', 'nullable', 'integer', 'exists:technologies,id'],
            'format' => ['sometimes', 'nullable', 'string', Rule::enum(ContentFormat::class)],
            'tone' => ['sometimes', 'string', 'in:technical,conversational,storytelling,contrarian'],
            'angle' => ['sometimes', 'nullable', 'string', 'max:500'],
            'hashtags' => ['sometimes', 'nullable', 'array', 'max:'.Hashtags::MAX_TAGS],
            'hashtags.*' => ['string', 'max:'.Hashtags::MAX_LENGTH],
        ];
    }

    public function messages(): array
    {
        return ['days.min' => 'Choose at least one day.', 'days.required' => 'Choose at least one day.'];
    }

    public function attributesToSave(): array
    {
        $data = $this->validated();

        if (isset($data['days'])) {
            $data['days'] = collect($data['days'])->map(fn ($day) => (int) $day)->sort()->values()->all();
        }

        if (array_key_exists('hashtags', $data)) {
            $data['hashtags'] = Hashtags::sanitize($data['hashtags'] ?? []) ?: null;
        }

        return $data;
    }
}
