<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AdminAlert;
use App\Models\Checkpoint;
use App\Models\Student;
use App\Models\StudentVerification;
use App\Services\AuditLogger;
use App\Services\CurfewPolicyService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class StudentVerificationController extends Controller
{
    public function __construct(
        private readonly CurfewPolicyService $curfewPolicy,
    ) {}

    public function lookup(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'checkpoint_id' => ['required', 'integer', 'exists:checkpoints,id'],
            'query' => ['required', 'string', 'max:255'],
            'method' => ['required', Rule::in(['barcode', 'manual_search'])],
        ]);

        $checkpoint = $this->resolveActiveCheckpoint((int) $validated['checkpoint_id']);

        $rawQuery = preg_replace('/[\r\n\t]+/', '', trim($validated['query'])) ?? '';
        if ($rawQuery === '') {
            return response()->json([
                'message' => 'Please scan a barcode or enter a student university ID.',
                'errors' => ['query' => ['Student ID or barcode value cannot be empty.']],
            ], 422);
        }

        $extractedNumber = $this->extractStudentNumber($rawQuery);

        $student = Student::query()
            ->with('statusDefinition:id,code,name,allows_campus_entry')
            ->whereRaw('LOWER(student_number) = ?', [strtolower($extractedNumber)])
            ->first();

        if (! $student && $extractedNumber !== $rawQuery) {
            $student = Student::query()
                ->with('statusDefinition:id,code,name,allows_campus_entry')
                ->whereRaw('LOWER(student_number) = ?', [strtolower($rawQuery)])
                ->first();
        }

        if (! $student) {
            $curfew = $this->curfewPolicy->evaluate(now(), null);

            return response()->json([
                'found' => false,
                'method' => $validated['method'],
                'scanned_value' => $rawQuery,
                'extracted_student_number' => $extractedNumber,
                'eligibility' => 'not_found',
                'is_eligible' => false,
                'curfew_blocked' => false,
                'has_photo' => false,
                'warning' => 'Student record not found in WolloGate. Entry cannot be allowed without an active student record.',
                'curfew' => $curfew,
                'checkpoint' => [
                    'id' => $checkpoint->id,
                    'code' => $checkpoint->code,
                    'name' => $checkpoint->name,
                ],
                'student' => null,
            ]);
        }

        $hasPhoto = (bool) ($student->photo_path && Storage::disk('local')->exists($student->photo_path));
        $allowsEntry = (bool) ($student->statusDefinition?->allows_campus_entry ?? ($student->academic_status === 'active'));
        $curfew = $this->curfewPolicy->evaluate(now(), $student);
        $curfewBlocked = false;

        $eligibility = 'eligible';
        $warning = null;

        if ($student->is_temporary) {
            $eligibility = 'temporary_unverified';
            $allowsEntry = false;
            $warning = 'Temporary unverified student record. Confirm official university ID status before allowing entry.';
        } elseif (! $allowsEntry) {
            $eligibility = $student->academic_status;
            $statusLabel = $student->statusDefinition?->name ?? ucfirst(str_replace('_', ' ', $student->academic_status));
            $warning = "Academic status is {$statusLabel}. Campus entry is restricted unless authorized.";
        } elseif ($curfew['is_blocked']) {
            $eligibility = 'curfew_blocked';
            $allowsEntry = false;
            $curfewBlocked = true;
            $warning = $curfew['message'];
        } elseif (! $hasPhoto) {
            $eligibility = 'photo_unavailable';
            $warning = 'Official photo is not available. Follow approved manual identity check before allowing entry.';
        }

        return response()->json([
            'found' => true,
            'method' => $validated['method'],
            'scanned_value' => $rawQuery,
            'extracted_student_number' => $student->student_number,
            'eligibility' => $eligibility,
            'is_eligible' => $allowsEntry,
            'curfew_blocked' => $curfewBlocked,
            'has_photo' => $hasPhoto,
            'warning' => $warning,
            'curfew' => $curfew,
            'checkpoint' => [
                'id' => $checkpoint->id,
                'code' => $checkpoint->code,
                'name' => $checkpoint->name,
            ],
            'student' => [
                'id' => $student->id,
                'student_number' => $student->student_number,
                'full_name' => $student->full_name,
                'department' => $student->department,
                'faculty_college' => $student->faculty_college,
                'program' => $student->program,
                'year_batch' => $student->year_batch,
                'academic_status' => $student->academic_status,
                'academic_status_name' => $student->statusDefinition?->name ?? ucfirst(str_replace('_', ' ', $student->academic_status)),
                'is_temporary' => $student->is_temporary,
                'data_source' => $student->data_source,
                'last_synced_at' => $student->last_synced_at?->toIso8601String(),
                'has_photo' => $hasPhoto,
                'photo_url' => $hasPhoto ? "/api/checkpoint/students/{$student->id}/photo" : null,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'checkpoint_id' => ['required', 'integer', 'exists:checkpoints,id'],
            'scanned_value' => ['required', 'string', 'max:255'],
            'extracted_student_number' => ['nullable', 'string', 'max:64'],
            'student_id' => ['nullable', 'integer', 'exists:students,id'],
            'method' => ['required', Rule::in(['barcode', 'manual_search'])],
            'decision' => ['required', Rule::in(['allow', 'reject'])],
            'late_reason' => ['nullable', 'string', 'max:255'],
            'reason' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $checkpoint = $this->resolveActiveCheckpoint((int) $validated['checkpoint_id']);

        $student = isset($validated['student_id'])
            ? Student::with('statusDefinition:id,code,name,allows_campus_entry')->find($validated['student_id'])
            : null;

        $result = $validated['decision'] === 'allow' ? 'entry_allowed' : 'entry_denied';
        $verifiedAt = now();
        $curfew = $this->curfewPolicy->evaluate($verifiedAt, $student);

        $isAuthorizedByStatus = $student !== null
            && ! $student->is_temporary
            && (bool) ($student->statusDefinition?->allows_campus_entry ?? ($student->academic_status === 'active'));

        if ($validated['decision'] === 'allow' && ! $isAuthorizedByStatus) {
            $statusLabel = $student
                ? ($student->statusDefinition?->name ?? ucfirst(str_replace('_', ' ', $student->academic_status)))
                : 'Unregistered / Not Found';

            return response()->json([
                'message' => "Entry cannot be allowed: student status ({$statusLabel}) is not authorized for campus entry.",
                'errors' => [
                    'decision' => ["Authorization rules block allowing entry for {$statusLabel}."],
                ],
            ], 422);
        }

        if ($validated['decision'] === 'allow' && $curfew['is_blocked']) {
            $lateLabel = $this->curfewPolicy->formatDuration((int) $curfew['minutes_late']);
            $limitLabel = $this->curfewPolicy->formatDuration((int) $curfew['max_late_minutes']);

            return response()->json([
                'message' => "Entry is blocked: student arrived {$lateLabel} after curfew (limit is {$limitLabel}). Security Officers cannot allow entry.",
                'errors' => [
                    'decision' => ["Curfew hard-block prevents entry {$lateLabel} after curfew (max allowed: {$limitLabel})."],
                ],
            ], 422);
        }

        $isLateEntry = $student !== null && $isAuthorizedByStatus && $curfew['is_late'] && ! $curfew['is_blocked'] && $result === 'entry_allowed';
        $isCurfewBlocked = $student !== null && $isAuthorizedByStatus && $curfew['is_blocked'];
        $lateReason = isset($validated['late_reason']) ? trim((string) $validated['late_reason']) ?: null : null;

        $reason = isset($validated['reason']) ? trim((string) $validated['reason']) ?: null : null;
        if ($reason === null && $validated['decision'] === 'reject') {
            if (! $student) {
                $reason = 'Student record not found; entry rejected at checkpoint.';
            } elseif (! $isAuthorizedByStatus) {
                $statusLabel = $student->statusDefinition?->name ?? $student->academic_status;
                $reason = "Entry rejected (status: {$statusLabel}).";
            } elseif ($isCurfewBlocked) {
                $lateLabel = $this->curfewPolicy->formatDuration((int) $curfew['minutes_late']);
                $limitLabel = $this->curfewPolicy->formatDuration((int) $curfew['max_late_minutes']);
                $reason = "Blocked by curfew rule ({$lateLabel} after curfew; limit is {$limitLabel}).";
            } else {
                $reason = 'Entry rejected by Security Officer at checkpoint.';
            }
        }

        $latePenaltyStatus = null;
        if ($isCurfewBlocked) {
            $latePenaltyStatus = 'blocked_denied';
        } elseif ($isLateEntry) {
            $latePenaltyStatus = 'pending_review';
        }

        // Version 1 records student ENTRY only with the officer-selected active checkpoint.
        $verification = StudentVerification::create([
            'student_id' => $student?->id,
            'scanned_value' => trim($validated['scanned_value']),
            'extracted_student_number' => $student?->student_number
                ?? (isset($validated['extracted_student_number']) ? trim((string) $validated['extracted_student_number']) ?: null : null),
            'verification_type' => 'student',
            'direction' => 'entry',
            'checkpoint_id' => $checkpoint->id,
            'officer_id' => null,
            'verified_at' => $verifiedAt,
            'result' => $result,
            'method' => $validated['method'],
            'is_late_entry' => $isLateEntry,
            'is_curfew_blocked' => $isCurfewBlocked,
            'minutes_late' => ($isLateEntry || $isCurfewBlocked) ? (int) $curfew['minutes_late'] : null,
            'late_reason' => ($isLateEntry || $isCurfewBlocked) ? $lateReason : null,
            'late_offense_number' => ($isLateEntry || $isCurfewBlocked) ? (int) $curfew['offense_number'] : null,
            'late_penalty_status' => $latePenaltyStatus,
            'denial_or_warning_reason' => $reason,
            'notes' => isset($validated['notes']) ? trim((string) $validated['notes']) ?: null : null,
        ]);

        if ($isLateEntry || $isCurfewBlocked) {
            $lateLabel = $this->curfewPolicy->formatDuration((int) $curfew['minutes_late']);
            $offenseNum = (int) $curfew['offense_number'];
            $isRepeated = (bool) $curfew['is_repeated_offender'];

            if ($isCurfewBlocked) {
                $alertType = 'curfew_blocked';
                $alertSeverity = 'danger';
                $alertTitle = "Entry blocked (too late): {$student->full_name}";
                $alertMessage = "{$student->student_number} was blocked at {$checkpoint->name} ({$lateLabel} past curfew; offense #{$offenseNum} in {$curfew['repeat_window_days']} days).";
            } elseif ($isRepeated) {
                $alertType = 'repeated_late_entry';
                $alertSeverity = 'danger';
                $alertTitle = "Repeatedly late (#{$offenseNum}): {$student->full_name}";
                $alertMessage = "{$student->student_number} entered late at {$checkpoint->name} ({$lateLabel} past curfew; {$offenseNum} times in {$curfew['repeat_window_days']} days).".($lateReason ? " Reason: {$lateReason}." : '');
            } else {
                $alertType = 'late_entry';
                $alertSeverity = 'warning';
                $alertTitle = "Late entry: {$student->full_name}";
                $alertMessage = "{$student->student_number} entered late at {$checkpoint->name} ({$lateLabel} past curfew).".($lateReason ? " Reason: {$lateReason}." : '');
            }

            AdminAlert::create([
                'type' => $alertType,
                'severity' => $alertSeverity,
                'title' => $alertTitle,
                'message' => $alertMessage,
                'student_id' => $student->id,
                'student_verification_id' => $verification->id,
                'checkpoint_id' => $checkpoint->id,
            ]);
        }

        AuditLogger::log(
            action: $result === 'entry_allowed'
                ? ($isLateEntry ? 'student_verification.late_allowed' : 'student_verification.allowed')
                : ($isCurfewBlocked ? 'student_verification.curfew_blocked' : 'student_verification.denied'),
            request: $request,
            userId: null,
            checkpointId: $checkpoint->id,
            auditable: $verification,
            newValues: [
                'student_id' => $student?->id,
                'student_number' => $verification->extracted_student_number,
                'method' => $verification->method,
                'result' => $verification->result,
                'direction' => 'entry',
                'is_late_entry' => $isLateEntry,
                'is_curfew_blocked' => $isCurfewBlocked,
                'minutes_late' => $verification->minutes_late,
                'late_offense_number' => $verification->late_offense_number,
                'late_reason' => $lateReason,
            ],
            reason: $reason,
        );

        $verification->load(['student:id,student_number,full_name', 'checkpoint:id,code,name']);

        $message = $result === 'entry_allowed'
            ? ($isLateEntry ? 'Late student entry allowed, recorded, and Admin notified.' : 'Student entry allowed and recorded.')
            : ($isCurfewBlocked ? 'Curfew hard-block recorded and Admin notified.' : 'Student entry rejected and recorded.');

        return response()->json([
            'message' => $message,
            'verification' => $this->formatVerification($verification),
        ], 201);
    }

    public function recent(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'checkpoint_id' => ['required', 'integer', 'exists:checkpoints,id'],
        ]);

        $checkpoint = $this->resolveActiveCheckpoint((int) $validated['checkpoint_id']);

        $verifications = StudentVerification::query()
            ->with(['student:id,student_number,full_name', 'checkpoint:id,code,name'])
            ->where('checkpoint_id', $checkpoint->id)
            ->orderByDesc('verified_at')
            ->orderByDesc('id')
            ->limit(10)
            ->get()
            ->map(fn (StudentVerification $v) => $this->formatVerification($v));

        return response()->json([
            'verifications' => $verifications,
        ]);
    }

    public function showPhoto(Student $student): StreamedResponse|JsonResponse
    {
        if (! $student->photo_path || ! Storage::disk('local')->exists($student->photo_path)) {
            return response()->json(['message' => 'Photo not available.'], 404);
        }

        return Storage::disk('local')->response($student->photo_path, null, [
            'Cache-Control' => 'private, max-age=300',
        ]);
    }

    private function resolveActiveCheckpoint(int $checkpointId): Checkpoint
    {
        $checkpoint = Checkpoint::find($checkpointId);

        if (! $checkpoint || ! $checkpoint->is_active) {
            throw ValidationException::withMessages([
                'checkpoint_id' => ['The selected checkpoint is inactive or unavailable. Please select an active checkpoint.'],
            ]);
        }

        return $checkpoint;
    }

    private function extractStudentNumber(string $rawValue): string
    {
        return trim($rawValue);
    }

    private function formatVerification(StudentVerification $verification): array
    {
        return [
            'id' => $verification->id,
            'student_id' => $verification->student_id,
            'student_number' => $verification->student?->student_number ?? $verification->extracted_student_number,
            'student_name' => $verification->student?->full_name,
            'scanned_value' => $verification->scanned_value,
            'verification_type' => $verification->verification_type,
            'direction' => $verification->direction,
            'method' => $verification->method,
            'result' => $verification->result,
            'is_late_entry' => (bool) $verification->is_late_entry,
            'is_curfew_blocked' => (bool) $verification->is_curfew_blocked,
            'minutes_late' => $verification->minutes_late,
            'late_reason' => $verification->late_reason,
            'late_offense_number' => $verification->late_offense_number,
            'late_penalty_status' => $verification->late_penalty_status,
            'reason' => $verification->denial_or_warning_reason,
            'notes' => $verification->notes,
            'verified_at' => $verification->verified_at?->toIso8601String(),
            'checkpoint' => $verification->checkpoint ? [
                'id' => $verification->checkpoint->id,
                'code' => $verification->checkpoint->code,
                'name' => $verification->checkpoint->name,
            ] : null,
        ];
    }
}
