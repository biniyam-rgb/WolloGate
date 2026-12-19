<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ComputerMovement extends Model
{
    protected $fillable = [
        'computer_id',
        'scanned_serial',
        'owner_type',
        'student_id',
        'staff_member_id',
        'verification_type',
        'movement_type',
        'verification_result',
        'checkpoint_id',
        'checkpoint_device_id',
        'officer_id',
        'movement_time',
        'is_valid_movement',
        'manual_procedure_used',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'movement_time' => 'datetime',
            'is_valid_movement' => 'boolean',
            'manual_procedure_used' => 'boolean',
        ];
    }

    public function computer(): BelongsTo
    {
        return $this->belongsTo(Computer::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class);
    }

    public function staffMember(): BelongsTo
    {
        return $this->belongsTo(StaffMember::class);
    }

    public function checkpoint(): BelongsTo
    {
        return $this->belongsTo(Checkpoint::class);
    }

    public function checkpointDevice(): BelongsTo
    {
        return $this->belongsTo(CheckpointDevice::class);
    }

    public function officer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'officer_id');
    }

    public function notifications(): HasMany
    {
        return $this->hasMany(NotificationLog::class, 'computer_movement_id');
    }
}
