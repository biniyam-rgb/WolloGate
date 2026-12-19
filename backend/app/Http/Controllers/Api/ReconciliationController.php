<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AcademicStatus;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\DataReconciliationLog;
use App\Models\StaffMember;
use App\Models\Student;
use App\Models\StudentStatusHistory;
use App\Models\StudentVerification;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ReconciliationController extends Controller
{
    public function index(): JsonResponse
    {
        $temporaryStudents = Student::query()
            ->where('is_temporary', true)
            ->withCount(['computers', 'verifications'])
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (Student $s) => [
                'id' => $s->id,
                'student_number' => $s->student_number,
                'full_name' => $s->full_name,
                'email' => $s->email,
                'academic_status' => $s->academic_status,
                'computers_count' => $s->computers_count,
                'verifications_count' => $s->verifications_count,
                'created_at' => $s->created_at?->toIso8601String(),
            ]);

        $temporaryStaff = StaffMember::query()
            ->where('is_temporary', true)
            ->withCount('computers')
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (StaffMember $m) => [
                'id' => $m->id,
                'staff_number' => $m->staff_number,
                'full_name' => $m->full_name,
                'email' => $m->email,
                'department' => $m->department,
                'computers_count' => $m->computers_count,
                'created_at' => $m->created_at?->toIso8601String(),
            ]);

        $logs = DataReconciliationLog::query()
            ->with([
                'reviewer:id,name,username',
                'officialStudent:id,student_number,full_name',
                'officialStaffMember:id,staff_number,full_name',
            ])
            ->orderByDesc('created_at')
            ->limit(50)
            ->get()
            ->map(fn (DataReconciliationLog $log) => [
                'id' => $log->id,
                'record_type' => $log->record_type,
                'match_identifier' => $log->match_identifier,
                'match_status' => $log->match_status,
                'notes' => $log->notes,
                'reviewed_at' => $log->reviewed_at?->toIso8601String(),
                'reviewer' => $log->reviewer ? [
                    'id' => $log->reviewer->id,
                    'name' => $log->reviewer->name,
                    'username' => $log->reviewer->username,
                ] : null,
                'official_student' => $log->officialStudent ? [
                    'id' => $log->officialStudent->id,
                    'student_number' => $log->officialStudent->student_number,
                    'full_name' => $log->officialStudent->full_name,
                ] : null,
                'official_staff_member' => $log->officialStaffMember ? [
                    'id' => $log->officialStaffMember->id,
                    'staff_number' => $log->officialStaffMember->staff_number,
                    'full_name' => $log->officialStaffMember->full_name,
                ] : null,
            ]);

        return response()->json([
            'temporary_students' => $temporaryStudents,
            'temporary_staff_members' => $temporaryStaff,
            'reconciliation_logs' => $logs,
        ]);
    }

    public function review(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'record_type' => ['required', Rule::in(['student', 'staff_member'])],
            'action' => ['required', Rule::in(['promote', 'merge'])],
            'temporary_id' => ['required', 'integer'],
            'official_id' => ['required_if:action,merge', 'nullable', 'integer'],
            'official_identifier' => ['nullable', 'string', 'max:64'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $actorId = $request->user()->id;

        if ($validated['record_type'] === 'student') {
            return $this->reconcileStudent($validated, $actorId, $request);
        }

        return $this->reconcileStaffMember($validated, $actorId, $request);
    }

    private function reconcileStudent(array $validated, int $actorId, Request $request): JsonResponse
    {
        $temporary = Student::findOrFail($validated['temporary_id']);
        if (! $temporary->is_temporary) {
            return response()->json(['message' => 'Selected student record is already official.'], 422);
        }

        if ($validated['action'] === 'promote') {
            $newNumber = trim((string) ($validated['official_identifier'] ?? $temporary->student_number));
            if ($newNumber !== $temporary->student_number && Student::where('student_number', $newNumber)->exists()) {
                return response()->json([
                    'message' => 'Another student already uses that university ID.',
                ], 422);
            }

            DB::transaction(function () use ($temporary, $newNumber, $actorId, $validated, $request): void {
                $activeDef = AcademicStatus::where('code', 'active')->first();
                $previousStatus = $temporary->academic_status;

                $temporary->forceFill([
                    'student_number' => $newNumber,
                    'is_temporary' => false,
                    'data_source' => 'manual_reconciled',
                    'academic_status_id' => $activeDef?->id ?? $temporary->academic_status_id,
                    'academic_status' => $activeDef?->code ?? $temporary->academic_status,
                    'reconciled_at' => now(),
                    'updated_by' => $actorId,
                ])->save();

                if ($previousStatus !== $temporary->academic_status) {
                    StudentStatusHistory::create([
                        'student_id' => $temporary->id,
                        'previous_status' => $previousStatus,
                        'new_status' => $temporary->academic_status,
                        'changed_by' => $actorId,
                        'reason' => $validated['notes'] ?? 'Temporary student promoted to official record',
                        'changed_at' => now(),
                    ]);
                }

                DataReconciliationLog::create([
                    'record_type' => 'student',
                    'temporary_student_id' => $temporary->id,
                    'official_student_id' => $temporary->id,
                    'match_identifier' => $temporary->student_number,
                    'match_status' => 'resolved_manual',
                    'reviewed_by' => $actorId,
                    'reviewed_at' => now(),
                    'notes' => $validated['notes'] ?? 'Promoted temporary student record to official.',
                ]);

                AuditLogger::log(
                    action: 'reconciliation.student_promoted',
                    request: $request,
                    userId: $actorId,
                    auditable: $temporary,
                    newValues: ['student_number' => $temporary->student_number],
                );
            });

            return response()->json([
                'message' => 'Temporary student record promoted to official.',
            ]);
        }

        $official = Student::findOrFail($validated['official_id']);
        if ($official->id === $temporary->id || $official->is_temporary) {
            return response()->json([
                'message' => 'Target official student must be a separate official record.',
            ], 422);
        }

        DB::transaction(function () use ($temporary, $official, $actorId, $validated, $request): void {
            Computer::where('student_id', $temporary->id)->update(['student_id' => $official->id]);
            ComputerMovement::where('student_id', $temporary->id)->update(['student_id' => $official->id]);
            StudentVerification::where('student_id', $temporary->id)->update(['student_id' => $official->id]);

            if (! $official->email && $temporary->email) {
                $official->forceFill(['email' => $temporary->email, 'updated_by' => $actorId])->save();
            }

            $temporary->forceFill([
                'is_temporary' => false,
                'data_source' => "merged_into:{$official->id}",
                'reconciled_at' => now(),
                'updated_by' => $actorId,
            ])->save();

            DataReconciliationLog::create([
                'record_type' => 'student',
                'temporary_student_id' => $temporary->id,
                'official_student_id' => $official->id,
                'match_identifier' => $official->student_number,
                'match_status' => 'resolved_manual',
                'reviewed_by' => $actorId,
                'reviewed_at' => now(),
                'notes' => $validated['notes'] ?? 'Manually merged temporary student into official record; linked computers and history moved.',
            ]);

            AuditLogger::log(
                action: 'reconciliation.student_merged',
                request: $request,
                userId: $actorId,
                auditable: $official,
                newValues: [
                    'temporary_student_id' => $temporary->id,
                    'official_student_id' => $official->id,
                ],
            );
        });

        return response()->json([
            'message' => 'Temporary student merged into official record while preserving all computers and history.',
        ]);
    }

    private function reconcileStaffMember(array $validated, int $actorId, Request $request): JsonResponse
    {
        $temporary = StaffMember::findOrFail($validated['temporary_id']);
        if (! $temporary->is_temporary) {
            return response()->json(['message' => 'Selected staff record is already official.'], 422);
        }

        if ($validated['action'] === 'promote') {
            $newNumber = trim((string) ($validated['official_identifier'] ?? $temporary->staff_number ?? ''));
            if ($newNumber !== '' && $newNumber !== $temporary->staff_number && StaffMember::where('staff_number', $newNumber)->exists()) {
                return response()->json(['message' => 'Another staff member already uses that staff ID.'], 422);
            }

            DB::transaction(function () use ($temporary, $newNumber, $actorId, $validated, $request): void {
                $temporary->forceFill([
                    'staff_number' => $newNumber !== '' ? $newNumber : $temporary->staff_number,
                    'is_temporary' => false,
                    'data_source' => 'manual_reconciled',
                    'reconciled_at' => now(),
                    'updated_by' => $actorId,
                ])->save();

                DataReconciliationLog::create([
                    'record_type' => 'staff_member',
                    'temporary_staff_member_id' => $temporary->id,
                    'official_staff_member_id' => $temporary->id,
                    'match_identifier' => $temporary->staff_number,
                    'match_status' => 'resolved_manual',
                    'reviewed_by' => $actorId,
                    'reviewed_at' => now(),
                    'notes' => $validated['notes'] ?? 'Promoted temporary staff record to official.',
                ]);

                AuditLogger::log(
                    action: 'reconciliation.staff_promoted',
                    request: $request,
                    userId: $actorId,
                    auditable: $temporary,
                );
            });

            return response()->json([
                'message' => 'Temporary staff record promoted to official.',
            ]);
        }

        $official = StaffMember::findOrFail($validated['official_id']);
        if ($official->id === $temporary->id || $official->is_temporary) {
            return response()->json([
                'message' => 'Target official staff member must be a separate official record.',
            ], 422);
        }

        DB::transaction(function () use ($temporary, $official, $actorId, $validated, $request): void {
            Computer::where('staff_member_id', $temporary->id)->update(['staff_member_id' => $official->id]);
            ComputerMovement::where('staff_member_id', $temporary->id)->update(['staff_member_id' => $official->id]);

            if (! $official->email && $temporary->email) {
                $official->forceFill(['email' => $temporary->email, 'updated_by' => $actorId])->save();
            }

            $temporary->forceFill([
                'is_temporary' => false,
                'is_active' => false,
                'data_source' => "merged_into:{$official->id}",
                'reconciled_at' => now(),
                'updated_by' => $actorId,
            ])->save();

            DataReconciliationLog::create([
                'record_type' => 'staff_member',
                'temporary_staff_member_id' => $temporary->id,
                'official_staff_member_id' => $official->id,
                'match_identifier' => $official->staff_number,
                'match_status' => 'resolved_manual',
                'reviewed_by' => $actorId,
                'reviewed_at' => now(),
                'notes' => $validated['notes'] ?? 'Manually merged temporary staff record into official record.',
            ]);

            AuditLogger::log(
                action: 'reconciliation.staff_merged',
                request: $request,
                userId: $actorId,
                auditable: $official,
                newValues: [
                    'temporary_staff_member_id' => $temporary->id,
                    'official_staff_member_id' => $official->id,
                ],
            );
        });

        return response()->json([
            'message' => 'Temporary staff record merged into official record.',
        ]);
    }
}
