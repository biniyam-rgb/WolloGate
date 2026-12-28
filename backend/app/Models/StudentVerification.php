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
        'officer_id',
        'verified_at',
        'result',
        'method',
        'is_late_entry',
        'is_curfew_blocked',
        'minutes_late',
        'late_reason',
        'late_offense_number',
        'late_penalty_status',
        'late_review_note',
        'late_reviewed_by',
        'late_reviewed_at',
        'denial_or_warning_reason',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'verified_at' => 'datetime',
            'is_late_entry' => 'boolean',
            'is_curfew_blocked' => 'boolean',
            'minutes_late' => 'integer',
            'late_offense_number' => 'integer',
            'late_reviewed_at' => 'datetime',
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

    public function officer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'officer_id');
    }

    public function lateReviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'late_reviewed_by');
    }
}
