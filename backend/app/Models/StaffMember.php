<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class StaffMember extends Model
{
    protected $fillable = [
        'staff_number',
        'full_name',
        'email',
        'phone',
        'department',
        'job_title',
        'photo_path',
        'is_temporary',
        'data_source',
        'last_synced_at',
        'reconciled_at',
        'is_active',
        'created_by',
        'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'is_temporary' => 'boolean',
            'is_active' => 'boolean',
            'last_synced_at' => 'datetime',
            'reconciled_at' => 'datetime',
        ];
    }

    public function computers(): HasMany
    {
        return $this->hasMany(Computer::class);
    }
}
