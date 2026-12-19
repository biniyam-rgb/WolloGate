<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class AcademicStatus extends Model
{
    protected $fillable = [
        'code',
        'name',
        'allows_campus_entry',
        'description',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'allows_campus_entry' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    public function students(): HasMany
    {
        return $this->hasMany(Student::class);
    }
}
