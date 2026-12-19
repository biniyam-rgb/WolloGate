<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DataReconciliationLog extends Model
{
    protected $fillable = [
        'data_import_id',
        'record_type',
        'temporary_student_id',
        'official_student_id',
        'temporary_staff_member_id',
        'official_staff_member_id',
        'match_identifier',
        'match_status',
        'reviewed_by',
        'reviewed_at',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'reviewed_at' => 'datetime',
        ];
    }

    public function dataImport(): BelongsTo
    {
        return $this->belongsTo(DataImport::class);
    }

    public function temporaryStudent(): BelongsTo
    {
        return $this->belongsTo(Student::class, 'temporary_student_id');
    }

    public function officialStudent(): BelongsTo
    {
        return $this->belongsTo(Student::class, 'official_student_id');
    }

    public function temporaryStaffMember(): BelongsTo
    {
        return $this->belongsTo(StaffMember::class, 'temporary_staff_member_id');
    }

    public function officialStaffMember(): BelongsTo
    {
        return $this->belongsTo(StaffMember::class, 'official_staff_member_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }
}
