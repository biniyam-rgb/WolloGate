<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Checkpoint;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class AuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $canViewAll = $user->hasPermission('audit_logs.view_all');

        $query = AuditLog::query()
            ->with(['user:id,name,username', 'checkpoint:id,code,name'])
            ->orderByDesc('occurred_at')
            ->orderByDesc('id');

        if (! $canViewAll) {
            $query->where('user_id', $user->id);
        } elseif ($request->filled('user_id')) {
            $query->where('user_id', (int) $request->query('user_id'));
        }

        if ($action = trim((string) $request->query('action', ''))) {
            $query->where('action', 'like', "%{$action}%");
        }

        if ($request->filled('checkpoint_id')) {
            $query->where('checkpoint_id', (int) $request->query('checkpoint_id'));
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('action', 'like', "%{$search}%")
                    ->orWhere('reason', 'like', "%{$search}%")
                    ->orWhere('auditable_type', 'like', "%{$search}%")
                    ->orWhere('ip_address', 'like', "%{$search}%");
            });
        }

        if ($from = trim((string) $request->query('date_from', ''))) {
            try {
                $query->where('occurred_at', '>=', Carbon::parse($from)->startOfDay());
            } catch (\Throwable) {
                // Ignore invalid date.
            }
        }
        if ($to = trim((string) $request->query('date_to', ''))) {
            try {
                $query->where('occurred_at', '<=', Carbon::parse($to)->endOfDay());
            } catch (\Throwable) {
                // Ignore invalid date.
            }
        }

        $logs = $query->limit(100)->get()->map(fn (AuditLog $log) => [
            'id' => $log->id,
            'action' => $log->action,
            'auditable_type' => $log->auditable_type ? class_basename($log->auditable_type) : null,
            'auditable_id' => $log->auditable_id,
            'old_values' => $log->old_values,
            'new_values' => $log->new_values,
            'reason' => $log->reason,
            'ip_address' => $log->ip_address,
            'occurred_at' => $log->occurred_at?->toIso8601String(),
            'user' => $log->user ? [
                'id' => $log->user->id,
                'name' => $log->user->name,
                'username' => $log->user->username,
            ] : null,
            'checkpoint' => $log->checkpoint ? [
                'id' => $log->checkpoint->id,
                'code' => $log->checkpoint->code,
                'name' => $log->checkpoint->name,
            ] : null,
        ]);

        return response()->json([
            'scope' => $canViewAll ? 'all' : 'own',
            'logs' => $logs,
            'checkpoints' => Checkpoint::orderBy('name')->get(['id', 'code', 'name']),
        ]);
    }
}
