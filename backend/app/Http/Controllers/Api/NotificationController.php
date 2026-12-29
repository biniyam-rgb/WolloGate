<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\NotificationLog;
use App\Services\AuditLogger;
use App\Services\ComputerExitNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class NotificationController extends Controller
{
    public function __construct(
        private readonly ComputerExitNotificationService $notificationService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['nullable', 'string', Rule::in(['pending', 'processing', 'sent', 'skipped', 'failed'])],
            'search' => ['nullable', 'string', 'max:120'],
        ]);

        $query = NotificationLog::query()
            ->with([
                'computer:id,registration_code,serial_number,brand,model',
                'computerMovement:id,movement_type,movement_time,checkpoint_id',
                'computerMovement.checkpoint:id,code,name',
                'triggeredByUser:id,name,username',
            ])
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        if ($status = trim((string) ($validated['status'] ?? ''))) {
            $query->where('status', $status);
        }

        if ($search = trim((string) ($validated['search'] ?? ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('recipient_email', 'like', "%{$search}%")
                    ->orWhere('subject', 'like', "%{$search}%")
                    ->orWhereHas('computer', function ($cq) use ($search): void {
                        $cq->where('serial_number', 'like', "%{$search}%")
                            ->orWhere('registration_code', 'like', "%{$search}%");
                    });
            });
        }

        $items = $query->limit(100)->get()->map(fn (NotificationLog $log) => $this->formatNotification($log));
        $statusCounts = NotificationLog::query()
            ->selectRaw('status, COUNT(*) as aggregate')
            ->groupBy('status')
            ->pluck('aggregate', 'status');

        return response()->json([
            'notifications' => $items,
            'summary' => [
                'total' => (int) $statusCounts->sum(),
                'sent' => (int) ($statusCounts['sent'] ?? 0),
                'pending' => (int) ($statusCounts['pending'] ?? 0),
                'processing' => (int) ($statusCounts['processing'] ?? 0),
                'skipped' => (int) ($statusCounts['skipped'] ?? 0),
                'failed' => (int) ($statusCounts['failed'] ?? 0),
            ],
        ]);
    }

    public function retry(Request $request, NotificationLog $notificationLog): JsonResponse
    {
        if ($notificationLog->status === 'sent') {
            return response()->json([
                'message' => 'This email notification has already been sent.',
            ], 422);
        }

        if ($notificationLog->status === 'skipped') {
            return response()->json([
                'message' => 'Skipped notifications cannot be retried.',
            ], 422);
        }

        if ($notificationLog->status === 'processing') {
            return response()->json([
                'message' => 'This email notification is already being processed.',
            ], 409);
        }

        if (! filter_var($notificationLog->recipient_email, FILTER_VALIDATE_EMAIL)) {
            return response()->json([
                'message' => 'Cannot retry notification without a valid recipient email address.',
            ], 422);
        }

        $updated = $this->notificationService->retry($notificationLog);
        if (! $updated) {
            return response()->json([
                'message' => 'This email notification is already being processed by another retry request.',
            ], 409);
        }

        $updated->load([
            'computer:id,registration_code,serial_number,brand,model',
            'computerMovement:id,movement_type,movement_time,checkpoint_id',
            'computerMovement.checkpoint:id,code,name',
            'triggeredByUser:id,name,username',
        ]);

        AuditLogger::log(
            action: 'notification.retried',
            request: $request,
            userId: $request->user()->id,
            auditable: $updated,
            newValues: [
                'status' => $updated->status,
                'attempts' => $updated->attempts,
                'recipient_email' => $updated->recipient_email,
            ],
        );

        return response()->json([
            'message' => $updated->status === 'sent'
                ? 'Notification sent successfully.'
                : 'Notification queued for retry.',
            'notification' => $this->formatNotification($updated),
        ]);
    }

    private function formatNotification(NotificationLog $log): array
    {
        return [
            'id' => $log->id,
            'channel' => $log->channel,
            'recipient_type' => $log->recipient_type,
            'recipient_email' => $log->recipient_email,
            'subject' => $log->subject,
            'status' => $log->status,
            'attempts' => $log->attempts,
            'error_message' => $log->error_message,
            'last_attempted_at' => $log->last_attempted_at?->toIso8601String(),
            'sent_at' => $log->sent_at?->toIso8601String(),
            'created_at' => $log->created_at?->toIso8601String(),
            'computer' => $log->computer ? [
                'id' => $log->computer->id,
                'registration_code' => $log->computer->registration_code,
                'serial_number' => $log->computer->serial_number,
                'brand' => $log->computer->brand,
                'model' => $log->computer->model,
            ] : null,
            'checkpoint_name' => $log->computerMovement?->checkpoint?->name
                ?? ($log->payload['checkpoint_name'] ?? null),
            'triggered_by' => $log->triggeredByUser ? [
                'id' => $log->triggeredByUser->id,
                'name' => $log->triggeredByUser->name,
                'username' => $log->triggeredByUser->username,
            ] : null,
        ];
    }
}
