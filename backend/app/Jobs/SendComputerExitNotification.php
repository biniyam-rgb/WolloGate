<?php

namespace App\Jobs;

use App\Mail\ComputerExitAlertMail;
use App\Models\NotificationLog;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Mail;
use Throwable;

class SendComputerExitNotification implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /**
     * @var array<int, int>
     */
    public array $backoff = [10, 60];

    public function __construct(public readonly int $notificationLogId) {}

    public function handle(): void
    {
        $log = NotificationLog::find($this->notificationLogId);
        if (! $log || $log->status === 'sent' || $log->status === 'skipped') {
            return;
        }

        $log->forceFill([
            'attempts' => ((int) $log->attempts) + 1,
            'last_attempted_at' => now(),
        ])->save();

        try {
            Mail::to($log->recipient_email)->send(new ComputerExitAlertMail($log));

            $log->forceFill([
                'status' => 'sent',
                'sent_at' => now(),
                'error_message' => null,
            ])->save();
        } catch (Throwable $e) {
            $log->forceFill([
                'status' => 'failed',
                'error_message' => mb_substr($e->getMessage(), 0, 1000),
            ])->save();

            throw $e;
        }
    }

    public function failed(Throwable $exception): void
    {
        $log = NotificationLog::find($this->notificationLogId);
        if (! $log) {
            return;
        }

        $log->forceFill([
            'status' => 'failed',
            'error_message' => mb_substr($exception->getMessage(), 0, 1000),
        ])->save();
    }
}
