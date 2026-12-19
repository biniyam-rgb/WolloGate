<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StudentVerification extends Model
{
    protected $fillable = [
        'student_id',
        'scanned_value',
        'extracted_student_number',
        'verification_type',
        'direction',
        'checkpoint_id',
        'checkpoint_device_id',
        'officer_id',
        'verified_at',
        'result',
        'method',
        'denial_or_warning_reason',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'verified_at' => 'datetime',
        ];
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class);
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
}
