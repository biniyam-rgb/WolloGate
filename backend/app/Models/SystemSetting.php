<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SystemSetting extends Model
{
    protected $fillable = [
        'key',
        'value',
        'value_type',
        'group',
        'description',
        'updated_by',
    ];

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    public static function campusTimezone(): string
    {
        $configured = trim((string) static::where('key', 'timezone')->value('value'));
        if ($configured !== '' && in_array($configured, timezone_identifiers_list(), true)) {
            return $configured;
        }

        return (string) config('app.timezone', 'Africa/Addis_Ababa');
    }

    public static function calendarMode(): string
    {
        $configured = trim((string) static::where('key', 'calendar_mode')->value('value'));
        if (in_array($configured, ['gregorian', 'ethiopian', 'both'], true)) {
            return $configured;
        }

        return 'gregorian';
    }
}
