<?php

namespace App\Support;

/**
 * Browsers still report some retired time zone names that PHP installs without
 * legacy tzdata cannot load. Maps those to the current name.
 */
final class TimeZones
{
    private const RENAMED = [
        'Africa/Asmera' => 'Africa/Asmara',
        'America/Buenos_Aires' => 'America/Argentina/Buenos_Aires',
        'America/Catamarca' => 'America/Argentina/Catamarca',
        'America/Cordoba' => 'America/Argentina/Cordoba',
        'America/Godthab' => 'America/Nuuk',
        'America/Indianapolis' => 'America/Indiana/Indianapolis',
        'America/Jujuy' => 'America/Argentina/Jujuy',
        'America/Louisville' => 'America/Kentucky/Louisville',
        'America/Mendoza' => 'America/Argentina/Mendoza',
        'Asia/Calcutta' => 'Asia/Kolkata',
        'Asia/Katmandu' => 'Asia/Kathmandu',
        'Asia/Rangoon' => 'Asia/Yangon',
        'Asia/Saigon' => 'Asia/Ho_Chi_Minh',
        'Atlantic/Faeroe' => 'Atlantic/Faroe',
        'Europe/Kiev' => 'Europe/Kyiv',
        'Pacific/Enderbury' => 'Pacific/Kanton',
        'Pacific/Ponape' => 'Pacific/Pohnpei',
        'Pacific/Truk' => 'Pacific/Chuuk',
    ];

    public static function current(string $name): string
    {
        return self::RENAMED[$name] ?? $name;
    }

    /** Whether schedules can be calculated in this zone on this machine. */
    public static function usable(string $name): bool
    {
        try {
            new \DateTimeZone($name);
        } catch (\Exception) {
            return false;
        }

        // Offsets such as "+06:00" load too, but ignore clock changes.
        return $name === 'UTC' || str_contains($name, '/');
    }
}
