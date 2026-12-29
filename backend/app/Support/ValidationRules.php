<?php

namespace App\Support;

use Illuminate\Validation\Rules\Password;

class ValidationRules
{
    public const PHONE_REGEX = '/^\+?[0-9][0-9\s\-()]{6,19}$/';

    public const SERIAL_REGEX = '/^[A-Za-z0-9][A-Za-z0-9\-_\/\. ]{1,119}$/';

    /**
     * @return array<int, string>
     */
    public static function phone(): array
    {
        return ['nullable', 'string', 'max:25', 'regex:'.self::PHONE_REGEX];
    }

    /**
     * @return array<int, string>
     */
    public static function serialNumber(): array
    {
        return ['required', 'string', 'min:2', 'max:120', 'regex:'.self::SERIAL_REGEX];
    }

    /**
     * Strong offline-safe password policy enforced whenever passwords are created, changed, or reset.
     *
     * @return array<int, mixed>
     */
    public static function strongPassword(): array
    {
        return [
            'required',
            'string',
            'confirmed',
            'max:128',
            Password::min(8)
                ->mixedCase()
                ->letters()
                ->numbers()
                ->symbols(),
        ];
    }

    /**
     * @return array<string, string>
     */
    public static function messages(): array
    {
        return [
            'phone.regex' => 'Enter a valid phone number (7–20 digits, e.g. +251911223344 or 0911223344).',
            'owner_phone.regex' => 'Enter a valid phone number (7–20 digits, e.g. +251911223344 or 0911223344).',
            'serial_number.regex' => 'Serial number may only contain letters, numbers, spaces, dashes, underscores, slashes, and dots.',
            'username.alpha_dash' => 'Username may only contain letters, numbers, dashes (-), and underscores (_).',
            'code.alpha_dash' => 'Checkpoint code may only contain letters, numbers, dashes (-), and underscores (_).',
            'date_to.after_or_equal' => 'End date must be on or after the start date.',
        ];
    }
}
