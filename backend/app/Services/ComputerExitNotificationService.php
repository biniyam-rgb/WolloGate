<?php

namespace App\Services;

use App\Jobs\SendComputerExitNotification;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\NotificationLog;
use App\Models\SystemSetting;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Cache;
use Throwable;

class ComputerExitNotificationService
{
    private const DUPLICATE_EXIT_WINDOW_SECONDS = 60;

    public function queueExitNotification(
        ComputerMovement $movement,
        Computer $computer,
        ?User $actor = null,
    ): ?NotificationLog {
        if ($movement->movement_type !== 'exit' || ! $movement->is_valid_movement) {
            return null;
        }

        // Application-level duplicate check for the exact movement record.
        $existingForMovement = NotificationLog::query()
            ->where('computer_movement_id', $movement->id)
            ->first();
        if ($existingForMovement) {
            return $existingForMovement;
        }

        // Resolve owner strictly from the computer's own ownership relationship.
        $computer->loadMissing(['student', 'staffMember']);
        $movement->loadMissing(['checkpoint', 'officer']);

        $owner = null;
        $ownerIdentifier = '';
        if ($computer->owner_type === 'staff' && $computer->staff_member_id) {
            $candidate = $computer->staffMember;
            if ($candidate && (int) $candidate->id === (int) $computer->staff_member_id) {
                $owner = $candidate;
                $ownerIdentifier = (string) ($candidate->staff_number ?? "STF-{$computer->staff_member_id}");
            }
        } elseif ($computer->owner_type === 'student' && $computer->student_id) {
            $candidate = $computer->student;
            if ($candidate && (int) $candidate->id === (int) $computer->student_id) {
                $owner = $candidate;
                $ownerIdentifier = (string) ($candidate->student_number ?? '');
            }
        }

        $configuredOwnerEmail = trim((string) ($computer->owner_email ?? ''));
        $linkedOwnerEmail = $owner?->email ? trim((string) $owner->email) : '';
        $recipientEmail = $configuredOwnerEmail !== '' ? $configuredOwnerEmail : $linkedOwnerEmail;

        $timezone = SystemSetting::campusTimezone();
        $formattedTime = $movement->movement_time
            ? $movement->movement_time->copy()->timezone($timezone)->format('d M Y, h:i A')
            : now($timezone)->format('d M Y, h:i A');

        $payload = [
            'owner_name' => $owner?->full_name ?? 'Owner',
            'owner_identifier' => $ownerIdentifier,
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
            return $this->createNotificationLog([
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

        if ($owner === null && $configuredOwnerEmail === '') {
            return $this->createNotificationLog([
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
                'error_message' => 'Registered computer owner record could not be verified.',
            ]);
        }

        if ($recipientEmail === '') {
            return $this->createNotificationLog([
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

        if (! filter_var($recipientEmail, FILTER_VALIDATE_EMAIL)) {
            return $this->createNotificationLog([
                'computer_movement_id' => $movement->id,
                'computer_id' => $computer->id,
                'triggered_by_user_id' => $actor?->id,
                'channel' => 'email',
                'recipient_type' => $computer->owner_type,
                'recipient_email' => $recipientEmail,
                'subject' => $subject,
                'payload' => $payload,
                'status' => 'failed',
                'attempts' => 0,
                'error_message' => 'Registered owner email address is invalid.',
            ]);
        }

        // Prevent duplicate emails when the same computer exit is submitted multiple times quickly.
        $recentDuplicate = NotificationLog::query()
            ->where('computer_id', $computer->id)
            ->where('recipient_email', $recipientEmail)
            ->whereIn('status', ['pending', 'processing', 'sent'])
            ->where('created_at', '>=', now()->subSeconds(self::DUPLICATE_EXIT_WINDOW_SECONDS))
            ->whereHas('computerMovement', function ($q) use ($movement): void {
                $q->where('checkpoint_id', $movement->checkpoint_id)
                    ->where('movement_type', 'exit')
                    ->where('is_valid_movement', true);
            })
            ->latest('id')
            ->first();

        if ($recentDuplicate) {
            return $recentDuplicate;
        }

        $log = $this->createNotificationLog([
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

        if (! $log->wasRecentlyCreated) {
            return $log;
        }

        return $this->dispatchNotification($log);
    }

    /**
     * Atomically claim and retry a notification without allowing concurrent duplicate sends.
     */
    public function retry(NotificationLog $log): ?NotificationLog
    {
        $lock = Cache::lock(self::lockKey($log->id), 30);
        if (! $lock->get()) {
            return null;
        }

        try {
            $claimed = NotificationLog::query()
                ->whereKey($log->id)
                ->whereIn('status', ['pending', 'failed'])
                ->update([
                    'status' => 'processing',
                    'error_message' => null,
                    'last_attempted_at' => now(),
                ]);
        } finally {
            $lock->release();
        }

        if ($claimed === 0) {
            return null;
        }

        return $this->dispatchNotification($log->fresh());
    }

    public static function lockKey(int $notificationId): string
    {
        return "notification_send:{$notificationId}";
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function createNotificationLog(array $attributes): NotificationLog
    {
        try {
            return NotificationLog::create($attributes);
        } catch (UniqueConstraintViolationException|QueryException $e) {
            $movementId = $attributes['computer_movement_id'] ?? null;
            if ($movementId) {
                $existing = NotificationLog::where('computer_movement_id', $movementId)->first();
                if ($existing) {
                    return $existing;
                }
            }

            throw $e;
        }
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
