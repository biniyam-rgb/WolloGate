<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Computer extends Model
{
    protected $fillable = [
        'registration_code',
        'serial_number',
        'brand',
        'model',
        'computer_type',
        'owner_type',
        'student_id',
        'staff_member_id',
        'owner_email',
        'owner_phone',
        'registered_by',
        'registered_at',
        'status',
        'deactivated_by',
        'deactivated_at',
        'deactivation_reason',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'registered_at' => 'datetime',
            'deactivated_at' => 'datetime',
        ];
    }

    protected function serialNumber(): Attribute
    {
        return Attribute::make(
            set: fn (?string $value) => $value === null ? null : strtoupper(trim($value)),
        );
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class);
    }

    public function staffMember(): BelongsTo
    {
        return $this->belongsTo(StaffMember::class);
    }

    public function registeredByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'registered_by');
    }

    public function deactivatedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'deactivated_by');
    }

    public function movements(): HasMany
    {
        return $this->hasMany(ComputerMovement::class)->orderByDesc('movement_time');
    }

    public function latestValidMovement(): HasOne
    {
        return $this->hasOne(ComputerMovement::class)
            ->where('is_valid_movement', true)
            ->latestOfMany('movement_time');
    }

    public function owner(): Student|StaffMember|null
    {
        return $this->owner_type === 'staff' ? $this->staffMember : $this->student;
    }

    /**
     * Derive current campus state from the latest valid movement event (Section 8.2 Rule 8).
     */
    public function currentMovementState(): string
    {
        $latest = $this->latestValidMovement;

        if (! $latest || $latest->movement_type !== 'exit') {
            return 'no_recorded_exit';
        }

        return 'recorded_outside';
    }
}
