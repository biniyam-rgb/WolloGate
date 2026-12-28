<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AdminAlert;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AdminAlertController extends Controller
{
    public function index(): JsonResponse
    {
        $unreadCount = AdminAlert::where('is_read', false)->count();

        $alerts = AdminAlert::query()
            ->with([
                'student:id,student_number,full_name',
                'checkpoint:id,code,name',
            ])
            ->orderBy('is_read')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(20)
            ->get()
            ->map(fn (AdminAlert $alert) => $this->formatAlert($alert));

        return response()->json([
            'unread_count' => $unreadCount,
            'alerts' => $alerts,
        ]);
    }

    public function markRead(Request $request, AdminAlert $adminAlert): JsonResponse
    {
        if (! $adminAlert->is_read) {
            $adminAlert->forceFill([
                'is_read' => true,
                'read_by' => $request->user()->id,
                'read_at' => now(),
            ])->save();
        }

        return response()->json([
            'message' => 'Alert marked as read.',
            'unread_count' => AdminAlert::where('is_read', false)->count(),
            'alert' => $this->formatAlert($adminAlert->load(['student:id,student_number,full_name', 'checkpoint:id,code,name'])),
        ]);
    }

    public function markAllRead(Request $request): JsonResponse
    {
        AdminAlert::where('is_read', false)->update([
            'is_read' => true,
            'read_by' => $request->user()->id,
            'read_at' => now(),
        ]);

        return response()->json([
            'message' => 'All alerts marked as read.',
            'unread_count' => 0,
        ]);
    }

    private function formatAlert(AdminAlert $alert): array
    {
        return [
            'id' => $alert->id,
            'type' => $alert->type,
            'severity' => $alert->severity,
            'title' => $alert->title,
            'message' => $alert->message,
            'is_read' => (bool) $alert->is_read,
            'read_at' => $alert->read_at?->toIso8601String(),
            'created_at' => $alert->created_at?->toIso8601String(),
            'student_verification_id' => $alert->student_verification_id,
            'student' => $alert->student ? [
                'id' => $alert->student->id,
                'student_number' => $alert->student->student_number,
                'full_name' => $alert->student->full_name,
            ] : null,
            'checkpoint' => $alert->checkpoint ? [
                'id' => $alert->checkpoint->id,
                'code' => $alert->checkpoint->code,
                'name' => $alert->checkpoint->name,
            ] : null,
        ];
    }
}
