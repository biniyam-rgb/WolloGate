<?php

namespace App\Services;

use App\Jobs\SendComputerExitNotification;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\NotificationLog;
use App\Models\SystemSetting;
use App\Models\User;
use Throwable;

class ComputerExitNotificationService
{
    public function queueExitNotification(
        ComputerMovement $movement,
        Computer $computer,
        ?User $actor = null,
    ): ?NotificationLog {
        if ($movement->movement_type !== 'exit' || ! $movement->is_valid_movement) {
            return null;
        }

        $computer->loadMissing(['student', 'staffMember']);
        $movement->loadMissing(['checkpoint', 'officer']);

        $owner = $computer->owner();
        $recipientEmail = $computer->owner_email && trim((string) $computer->owner_email) !== ''
            ? trim((string) $computer->owner_email)
            : ($owner?->email ? trim((string) $owner->email) : '');

        $timezone = SystemSetting::campusTimezone();
        $formattedTime = $movement->movement_time
            ? $movement->movement_time->copy()->timezone($timezone)->format('d M Y, h:i A')
            : now($timezone)->format('d M Y, h:i A');

        $payload = [
            'owner_name' => $owner?->full_name ?? 'Owner',
            'owner_identifier' => $computer->owner_type === 'staff'
                ? ($owner?->staff_number ?? "STF-{$computer->staff_member_id}")
                : ($owner?->student_number ?? ''),
            'registration_code' => $computer->registration_code,
            'serial_number' => $computer->serial_number,
            'brand_model' => trim("{$computer->brand} {$computer->model}"),
            'checkpoint_name' => $movement->checkpoint
                ? "{$movement->checkpoint->name} ({$movement->checkpoint->code})"
                : 'Campus Checkpoint',
            'officer_name' => $movement->officer?->name ?? $actor?->name ?? 'IT Officer',
            'movement_time_formatted' => $formattedTime,
            'timezone' => $timezone,
        ];

        $subject = "WolloGate Notice: Personal Computer Exit Recorded ({$computer->registration_code})";

        $notificationsEnabled = SystemSetting::where('key', 'email_notifications_enabled')->value('value');
        $isEnabled = $notificationsEnabled === null || ! in_array(strtolower((string) $notificationsEnabled), ['0', 'false', 'off', 'no'], true);

        if (! $isEnabled) {
            return NotificationLog::create([
                'computer_movement_id' => $movement->id,
                'computer_id' => $computer->id,
                'triggered_by_user_id' => $actor?->id,
                'channel' => 'email',
                'recipient_type' => $computer->owner_type,
                'recipient_email' => $recipientEmail !== '' ? $recipientEmail : 'none',
                'subject' => $subject,
                'payload' => $payload,
                'status' => 'skipped',
                'attempts' => 0,
                'error_message' => 'Email notifications are disabled in system settings.',
            ]);
        }

        if ($recipientEmail === '') {
            return NotificationLog::create([
                'computer_movement_id' => $movement->id,
                'computer_id' => $computer->id,
                'triggered_by_user_id' => $actor?->id,
                'channel' => 'email',
                'recipient_type' => $computer->owner_type,
                'recipient_email' => 'missing',
                'subject' => $subject,
                'payload' => $payload,
                'status' => 'failed',
                'attempts' => 0,
                'error_message' => 'Registered owner email is missing.',
            ]);
        }

        $log = NotificationLog::create([
            'computer_movement_id' => $movement->id,
            'computer_id' => $computer->id,
            'triggered_by_user_id' => $actor?->id,
            'channel' => 'email',
            'recipient_type' => $computer->owner_type,
            'recipient_email' => $recipientEmail,
            'subject' => $subject,
            'payload' => $payload,
            'status' => 'pending',
            'attempts' => 0,
        ]);

        return $this->dispatchNotification($log);
    }

    public function retry(NotificationLog $log): NotificationLog
    {
        $log->forceFill([
            'status' => 'pending',
            'error_message' => null,
        ])->save();

        return $this->dispatchNotification($log);
    }

    /**
     * Dispatch the email job without letting mail/queue failures block exit recording.
     */
    private function dispatchNotification(NotificationLog $log): NotificationLog
    {
        try {
            SendComputerExitNotification::dispatch($log->id);
        } catch (Throwable $e) {
            $log->refresh();
            if ($log->status !== 'sent') {
                $log->forceFill([
                    'status' => 'failed',
                    'error_message' => mb_substr($e->getMessage(), 0, 1000),
                ])->save();
            }
        }

        return $log->fresh();
    }
}
