<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class NotificationLog extends Model
{
    protected $table = 'notifications';

    protected $fillable = [
        'computer_movement_id',
        'computer_id',
        'triggered_by_user_id',
        'channel',
        'recipient_type',
        'recipient_email',
        'subject',
        'payload',
        'status',
        'attempts',
        'error_message',
        'last_attempted_at',
        'sent_at',
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'last_attempted_at' => 'datetime',
            'sent_at' => 'datetime',
        ];
    }

    public function computerMovement(): BelongsTo
    {
        return $this->belongsTo(ComputerMovement::class);
    }

    public function computer(): BelongsTo
    {
        return $this->belongsTo(Computer::class);
    }

    public function triggeredByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'triggered_by_user_id');
    }
}
