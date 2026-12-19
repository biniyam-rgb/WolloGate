<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CheckpointDevice extends Model
{
    protected $fillable = [
        'device_code',
        'name',
        'checkpoint_id',
        'token_hash',
        'is_active',
        'last_seen_at',
        'registered_by',
        'deactivated_by',
        'deactivated_at',
        'notes',
    ];

    protected $hidden = [
        'token_hash',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'last_seen_at' => 'datetime',
            'deactivated_at' => 'datetime',
        ];
    }

    public static function hashToken(string $plainToken): string
    {
        return hash('sha256', trim($plainToken));
    }

    public static function findActiveByPlainToken(string $plainToken): ?self
    {
        if (trim($plainToken) === '') {
            return null;
        }

        return static::query()
            ->with('checkpoint')
            ->where('token_hash', static::hashToken($plainToken))
            ->where('is_active', true)
            ->whereHas('checkpoint', fn ($query) => $query->where('is_active', true))
            ->first();
    }

    public function checkpoint(): BelongsTo
    {
        return $this->belongsTo(Checkpoint::class);
    }

    public function registeredByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'registered_by');
    }

    public function deactivatedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'deactivated_by');
    }

    public function studentVerifications(): HasMany
    {
        return $this->hasMany(StudentVerification::class);
    }

    public function computerMovements(): HasMany
    {
        return $this->hasMany(ComputerMovement::class);
    }
}
