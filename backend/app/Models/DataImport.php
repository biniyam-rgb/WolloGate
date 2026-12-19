<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DataImport extends Model
{
    protected $fillable = [
        'import_type',
        'file_name',
        'file_path',
        'uploaded_by',
        'status',
        'total_rows',
        'created_count',
        'updated_count',
        'skipped_count',
        'error_count',
        'errors_summary',
        'started_at',
        'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'errors_summary' => 'array',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
        ];
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    public function reconciliationLogs(): HasMany
    {
        return $this->hasMany(DataReconciliationLog::class);
    }
}
