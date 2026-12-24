<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class PostFilterRequest extends FormRequest
{
    private const KEYS = ['status', 'format', 'trend_id', 'search'];

    public function authorize(): bool
    {
        return true;
    }

    /**
     * The documented API shape is filter[status], filter[format], …;
     * top-level keys are still accepted for backwards compatibility.
     */
    protected function prepareForValidation(): void
    {
        $nested = $this->input('filter');

        $this->merge([
            'filter' => array_merge(
                is_array($nested) ? $nested : [],
                $this->only(self::KEYS),
            ),
        ]);
    }

    public function rules(): array
    {
        return [
            'filter' => ['array'],
            'filter.status' => ['nullable', 'string', 'max:100'],
            'filter.format' => ['nullable', 'string', 'max:64'],
            'filter.trend_id' => ['nullable', 'integer'],
            'filter.search' => ['nullable', 'string', 'max:255'],
            'per_page' => ['nullable', 'integer'],
        ];
    }

    public function filters(): array
    {
        return array_intersect_key(
            (array) $this->validated('filter', []),
            array_flip(self::KEYS),
        );
    }
}
