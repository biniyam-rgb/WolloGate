<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Student extends Model
{
    protected $fillable = [
        'student_number',
        'full_name',
        'email',
        'phone',
        'department',
        'faculty_college',
        'program',
        'year_batch',
        'academic_status_id',
        'academic_status',
        'photo_path',
        'is_temporary',
        'data_source',
        'last_synced_at',
        'reconciled_at',
        'created_by',
        'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'is_temporary' => 'boolean',
            'last_synced_at' => 'datetime',
            'reconciled_at' => 'datetime',
        ];
    }

    public function statusDefinition(): BelongsTo
    {
        return $this->belongsTo(AcademicStatus::class, 'academic_status_id');
    }

    public function statusHistory(): HasMany
    {
        return $this->hasMany(StudentStatusHistory::class)->orderByDesc('changed_at');
    }

    public function computers(): HasMany
    {
        return $this->hasMany(Computer::class);
    }

    public function verifications(): HasMany
    {
        return $this->hasMany(StudentVerification::class)->orderByDesc('verified_at');
    }
}
