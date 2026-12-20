<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Checkpoint extends Model
{
    protected $fillable = [
        'code',
        'name',
        'location',
        'type',
        'is_active',
        'notes',
        'deactivated_at',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'deactivated_at' => 'datetime',
        ];
    }

    public function studentVerifications(): HasMany
    {
        return $this->hasMany(StudentVerification::class);
    }
}
