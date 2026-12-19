<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class VisitorVisit extends Model
{
    protected $fillable = [
        'visitor_id',
        'purpose',
        'host_or_department',
        'status',
        'check_in_checkpoint_id',
        'check_in_device_id',
        'check_in_officer_id',
        'check_in_at',
        'check_out_checkpoint_id',
        'check_out_device_id',
        'check_out_officer_id',
        'check_out_at',
        'badge_number',
        'escort_required',
        'manual_procedure_used',
        'denial_reason',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'check_in_at' => 'datetime',
            'check_out_at' => 'datetime',
            'escort_required' => 'boolean',
            'manual_procedure_used' => 'boolean',
        ];
    }

    public function visitor(): BelongsTo
    {
        return $this->belongsTo(Visitor::class);
    }

    public function checkInCheckpoint(): BelongsTo
    {
        return $this->belongsTo(Checkpoint::class, 'check_in_checkpoint_id');
    }

    public function checkInDevice(): BelongsTo
    {
        return $this->belongsTo(CheckpointDevice::class, 'check_in_device_id');
    }

    public function checkInOfficer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'check_in_officer_id');
    }

    public function checkOutCheckpoint(): BelongsTo
    {
        return $this->belongsTo(Checkpoint::class, 'check_out_checkpoint_id');
    }

    public function checkOutDevice(): BelongsTo
    {
        return $this->belongsTo(CheckpointDevice::class, 'check_out_device_id');
    }

    public function checkOutOfficer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'check_out_officer_id');
    }
}
