<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Visitor extends Model
{
    protected $fillable = [
        'full_name',
        'contact',
        'id_type',
        'id_reference',
        'notes',
    ];

    public function visits(): HasMany
    {
        return $this->hasMany(VisitorVisit::class)->orderByDesc('check_in_at');
    }
}
