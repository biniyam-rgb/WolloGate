<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\StudentVerification;
use App\Services\AuditLogger;
use App\Services\CurfewPolicyService;
use App\Support\ValidationRules;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\CSV\Writer as CsvWriter;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class ReportController extends Controller
{
    public function studentEntries(Request $request): JsonResponse
    {
        $request->validate([
            'checkpoint_id' => ['nullable', 'integer', 'exists:checkpoints,id'],
            'result' => ['nullable', 'string', Rule::in(['entry_allowed', 'entry_denied'])],
            'method' => ['nullable', 'string', Rule::in(['barcode', 'manual_search'])],
            'search' => ['nullable', 'string', 'max:120'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date', 'after_or_equal:date_from'],
        ], ValidationRules::messages());

        $query = $this->buildStudentEntriesQuery($request);

        $total = (clone $query)->count();
        $allowedCount = (clone $query)->where('result', 'entry_allowed')->count();
        $deniedCount = (clone $query)->where('result', 'entry_denied')->count();

        $rows = $query
            ->orderByDesc('verified_at')
            ->orderByDesc('id')
            ->limit(150)
            ->get()
            ->map(fn (StudentVerification $v) => [
                'id' => $v->id,
                'verified_at' => $v->verified_at?->toIso8601String(),
                'student_number' => $v->student?->student_number ?? $v->extracted_student_number ?? $v->scanned_value,
                'student_name' => $v->student?->full_name ?? 'Unrecognized',
                'checkpoint' => $v->checkpoint ? [
                    'id' => $v->checkpoint->id,
                    'code' => $v->checkpoint->code,
                    'name' => $v->checkpoint->name,
                ] : null,
                'method' => $v->method,
                'direction' => $v->direction,
                'result' => $v->result,
                'is_late_entry' => (bool) $v->is_late_entry,
                'is_curfew_blocked' => (bool) $v->is_curfew_blocked,
                'minutes_late' => $v->minutes_late,
                'late_offense_number' => $v->late_offense_number,
                'late_penalty_status' => $v->late_penalty_status,
                'reason' => $v->denial_or_warning_reason,
                'notes' => $v->notes,
            ]);

        return response()->json([
            'rows' => $rows,
            'summary' => [
                'total' => $total,
                'allowed' => $allowedCount,
                'denied' => $deniedCount,
            ],
            'checkpoints' => $this->checkpointFilterOptions(),
        ]);
    }

    public function lateEntries(Request $request, CurfewPolicyService $curfewPolicy): JsonResponse
    {
        $request->validate([
            'checkpoint_id' => ['nullable', 'integer', 'exists:checkpoints,id'],
            'status' => ['nullable', 'string', Rule::in(['pending_review', 'warning_issued', 'excused', 'action_taken', 'blocked_denied'])],
            'filter' => ['nullable', 'string', Rule::in(['late_allowed', 'curfew_blocked', 'repeat_offenders'])],
            'search' => ['nullable', 'string', 'max:120'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date', 'after_or_equal:date_from'],
        ], ValidationRules::messages());

        $policy = $curfewPolicy->getPolicy();
        $threshold = (int) $policy['repeat_alert_threshold'];
        $query = $this->buildLateEntriesQuery($request, $threshold);

        $baseQuery = StudentVerification::query()->where(function ($q): void {
            $q->where('is_late_entry', true)
                ->orWhere('is_curfew_blocked', true);
        });

        $total = (clone $query)->count();
        $pendingReview = (clone $baseQuery)->where('is_late_entry', true)->where('late_penalty_status', 'pending_review')->count();
        $hardBlocked = (clone $baseQuery)->where('is_curfew_blocked', true)->count();
        $repeatOffenders = (clone $baseQuery)->where('late_offense_number', '>=', $threshold)->count();

        $rows = $query
            ->orderByDesc('verified_at')
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->map(fn (StudentVerification $v) => [
                'id' => $v->id,
                'verified_at' => $v->verified_at?->toIso8601String(),
                'student_id' => $v->student_id,
                'student_number' => $v->student?->student_number ?? $v->extracted_student_number ?? $v->scanned_value,
                'student_name' => $v->student?->full_name ?? 'Unknown',
                'department' => $v->student?->department,
                'checkpoint' => $v->checkpoint ? [
                    'id' => $v->checkpoint->id,
                    'code' => $v->checkpoint->code,
                    'name' => $v->checkpoint->name,
                ] : null,
                'result' => $v->result,
                'is_late_entry' => (bool) $v->is_late_entry,
                'is_curfew_blocked' => (bool) $v->is_curfew_blocked,
                'minutes_late' => (int) ($v->minutes_late ?? 0),
                'minutes_late_label' => $curfewPolicy->formatDuration((int) ($v->minutes_late ?? 0)),
                'late_reason' => $v->late_reason,
                'late_offense_number' => (int) ($v->late_offense_number ?? 1),
                'is_repeated_offender' => (int) ($v->late_offense_number ?? 0) >= $threshold,
                'late_penalty_status' => $v->late_penalty_status ?? ($v->is_curfew_blocked ? 'blocked_denied' : 'pending_review'),
                'late_review_note' => $v->late_review_note,
                'reviewed_by' => $v->lateReviewer ? [
                    'id' => $v->lateReviewer->id,
                    'name' => $v->lateReviewer->name,
                ] : null,
                'late_reviewed_at' => $v->late_reviewed_at?->toIso8601String(),
                'denial_or_warning_reason' => $v->denial_or_warning_reason,
                'notes' => $v->notes,
            ]);

        return response()->json([
            'rows' => $rows,
            'summary' => [
                'total' => $total,
                'pending_review' => $pendingReview,
                'hard_blocked' => $hardBlocked,
                'repeat_offenders' => $repeatOffenders,
            ],
            'policy' => $policy,
            'checkpoints' => $this->checkpointFilterOptions(),
        ]);
    }

    public function reviewLateEntry(Request $request, StudentVerification $verification): JsonResponse
    {
        if (! $verification->is_late_entry && ! $verification->is_curfew_blocked) {
            return response()->json([
                'message' => 'This verification record is not flagged as a late or curfew-blocked entry.',
            ], 422);
        }

        $validated = $request->validate([
            'late_penalty_status' => [
                'required',
                Rule::in(['pending_review', 'warning_issued', 'excused', 'action_taken', 'blocked_denied']),
            ],
            'late_review_note' => ['nullable', 'string', 'max:1000'],
        ]);

        $oldValues = [
            'late_penalty_status' => $verification->late_penalty_status,
            'late_review_note' => $verification->late_review_note,
        ];

        $actor = $request->user();
        $verification->forceFill([
            'late_penalty_status' => $validated['late_penalty_status'],
            'late_review_note' => isset($validated['late_review_note']) ? trim((string) $validated['late_review_note']) ?: null : null,
            'late_reviewed_by' => $actor->id,
            'late_reviewed_at' => now(),
        ])->save();

        AuditLogger::log(
            action: 'late_entry.reviewed',
            request: $request,
            userId: $actor->id,
            checkpointId: $verification->checkpoint_id,
            auditable: $verification,
            oldValues: $oldValues,
            newValues: [
                'late_penalty_status' => $verification->late_penalty_status,
                'late_review_note' => $verification->late_review_note,
            ],
        );

        return response()->json([
            'message' => 'Late entry review saved successfully.',
            'late_penalty_status' => $verification->late_penalty_status,
            'late_review_note' => $verification->late_review_note,
            'late_reviewed_at' => $verification->late_reviewed_at?->toIso8601String(),
        ]);
    }

    public function computerMovements(Request $request): JsonResponse
    {
        $request->validate([
            'checkpoint_id' => ['nullable', 'integer', 'exists:checkpoints,id'],
            'verification_result' => ['nullable', 'string', Rule::in(ComputerController::ALLOWED_VERIFICATION_RESULTS)],
            'search' => ['nullable', 'string', 'max:120'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date', 'after_or_equal:date_from'],
        ], ValidationRules::messages());

        $query = $this->buildComputerMovementsQuery($request);

        $total = (clone $query)->count();
        $exitCount = (clone $query)->where('is_valid_movement', true)->count();
        $flaggedCount = (clone $query)->where('is_valid_movement', false)->count();

        $rows = $query
            ->orderByDesc('movement_time')
            ->orderByDesc('id')
            ->limit(150)
            ->get()
            ->map(fn (ComputerMovement $m) => [
                'id' => $m->id,
                'movement_time' => $m->movement_time?->toIso8601String(),
                'registration_code' => $m->computer?->registration_code ?? '—',
                'scanned_serial' => $m->scanned_serial,
                'brand_model' => $m->computer ? trim("{$m->computer->brand} {$m->computer->model}") : '—',
                'owner_name' => $m->owner_type === 'staff' ? $m->staffMember?->full_name : $m->student?->full_name,
                'owner_identifier' => $m->owner_type === 'staff' ? $m->staffMember?->staff_number : $m->student?->student_number,
                'checkpoint' => $m->checkpoint ? [
                    'id' => $m->checkpoint->id,
                    'code' => $m->checkpoint->code,
                    'name' => $m->checkpoint->name,
                ] : null,
                'officer' => $m->officer?->name ?? 'System',
                'movement_type' => $m->movement_type,
                'verification_result' => $m->verification_result,
                'is_valid_movement' => $m->is_valid_movement,
                'notes' => $m->notes,
            ]);

        return response()->json([
            'rows' => $rows,
            'summary' => [
                'total' => $total,
                'exits' => $exitCount,
                'flagged' => $flaggedCount,
            ],
            'checkpoints' => $this->checkpointFilterOptions(),
        ]);
    }

    public function computerRegistrations(Request $request): JsonResponse
    {
        $request->validate([
            'status' => ['nullable', 'string', Rule::in(['active', 'inactive'])],
            'owner_type' => ['nullable', 'string', Rule::in(['student', 'staff'])],
            'search' => ['nullable', 'string', 'max:120'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date', 'after_or_equal:date_from'],
        ], ValidationRules::messages());

        $query = $this->buildComputerRegistrationsQuery($request);

        $total = (clone $query)->count();
        $activeCount = (clone $query)->where('status', 'active')->count();
        $inactiveCount = (clone $query)->where('status', 'inactive')->count();

        $rows = $query
            ->orderByDesc('registered_at')
            ->orderByDesc('id')
            ->limit(150)
            ->get()
            ->map(function (Computer $c): array {
                $owner = $c->owner_type === 'staff' ? $c->staffMember : $c->student;

                return [
                    'id' => $c->id,
                    'registration_code' => $c->registration_code,
                    'serial_number' => $c->serial_number,
                    'brand' => $c->brand,
                    'model' => $c->model,
                    'computer_type' => $c->computer_type,
                    'owner_type' => $c->owner_type,
                    'owner_name' => $owner?->full_name ?? '—',
                    'owner_identifier' => $c->owner_type === 'staff'
                        ? ($owner?->staff_number ?? '—')
                        : ($owner?->student_number ?? '—'),
                    'status' => $c->status,
                    'current_movement_state' => $c->currentMovementState(),
                    'registered_by' => $c->registeredByUser?->name ?? '—',
                    'registered_at' => $c->registered_at?->toIso8601String(),
                ];
            });

        return response()->json([
            'rows' => $rows,
            'summary' => [
                'total' => $total,
                'active' => $activeCount,
                'inactive' => $inactiveCount,
            ],
        ]);
    }

    public function export(Request $request): BinaryFileResponse|JsonResponse
    {
        $validated = $request->validate([
            'report' => ['required', Rule::in(['student_entries', 'late_entries', 'computer_movements', 'computer_registrations'])],
            'format' => ['sometimes', Rule::in(['xlsx', 'csv'])],
            'checkpoint_id' => ['nullable', 'integer', 'exists:checkpoints,id'],
            'result' => ['nullable', 'string', Rule::in(['entry_allowed', 'entry_denied'])],
            'method' => ['nullable', 'string', Rule::in(['barcode', 'manual_search'])],
            'filter' => ['nullable', 'string', Rule::in(['late_allowed', 'curfew_blocked', 'repeat_offenders'])],
            'status' => ['nullable', 'string', Rule::in(['pending_review', 'warning_issued', 'excused', 'action_taken', 'blocked_denied', 'active', 'inactive'])],
            'verification_result' => ['nullable', 'string', Rule::in(ComputerController::ALLOWED_VERIFICATION_RESULTS)],
            'owner_type' => ['nullable', 'string', Rule::in(['student', 'staff'])],
            'search' => ['nullable', 'string', 'max:120'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date', 'after_or_equal:date_from'],
        ], ValidationRules::messages());

        $report = $validated['report'];
        $format = $validated['format'] ?? 'xlsx';

        if (in_array($report, ['student_entries', 'late_entries'], true) && ! $request->user()->hasPermission('reports.view_all')) {
            return response()->json([
                'message' => 'You do not have permission to export student entry reports.',
            ], 403);
        }

        [$headers, $dataRows, $filePrefix] = $this->prepareExportDataset($report, $request);

        $tempDir = storage_path('app/private/exports');
        if (! is_dir($tempDir)) {
            mkdir($tempDir, 0755, true);
        }

        $fileName = "{$filePrefix}_".now()->format('Ymd_His').".{$format}";
        $filePath = "{$tempDir}/{$fileName}";

        $writer = $format === 'csv' ? new CsvWriter() : new XlsxWriter();
        $writer->openToFile($filePath);
        $writer->addRow(Row::fromValues($headers));
        foreach ($dataRows as $values) {
            $writer->addRow(Row::fromValues($values));
        }
        $writer->close();

        return response()->download($filePath, $fileName)->deleteFileAfterSend(true);
    }

    private function prepareExportDataset(string $report, Request $request): array
    {
        if ($report === 'student_entries') {
            $records = $this->buildStudentEntriesQuery($request)
                ->orderByDesc('verified_at')
                ->limit(1000)
                ->get();

            $headers = ['ID', 'Verified At', 'Student Number', 'Student Name', 'Checkpoint', 'Method', 'Direction', 'Result', 'Reason'];
            $rows = $records->map(fn (StudentVerification $v) => [
                $v->id,
                $v->verified_at?->toDateTimeString() ?? '',
                $v->student?->student_number ?? $v->extracted_student_number ?? $v->scanned_value,
                $v->student?->full_name ?? 'Unrecognized',
                $v->checkpoint ? "{$v->checkpoint->name} ({$v->checkpoint->code})" : '',
                $v->method,
                $v->direction,
                $v->result,
                $v->denial_or_warning_reason ?? '',
            ])->all();

            return [$headers, $rows, 'wologate_student_entries'];
        }

        if ($report === 'late_entries') {
            $threshold = (int) app(CurfewPolicyService::class)->getPolicy()['repeat_alert_threshold'];
            $records = $this->buildLateEntriesQuery($request, $threshold)
                ->orderByDesc('verified_at')
                ->limit(1000)
                ->get();

            $headers = ['ID', 'Verified At', 'Student Number', 'Student Name', 'Checkpoint', 'Outcome', 'Minutes Late', 'Offense #', 'Late Reason', 'Review Status', 'Admin Note'];
            $rows = $records->map(fn (StudentVerification $v) => [
                $v->id,
                $v->verified_at?->toDateTimeString() ?? '',
                $v->student?->student_number ?? $v->extracted_student_number ?? $v->scanned_value,
                $v->student?->full_name ?? 'Unknown',
                $v->checkpoint ? "{$v->checkpoint->name} ({$v->checkpoint->code})" : '',
                $v->is_curfew_blocked ? 'Hard-Blocked' : 'Late Entry Allowed',
                $v->minutes_late ?? 0,
                $v->late_offense_number ?? 1,
                $v->late_reason ?? '',
                $v->late_penalty_status ?? '',
                $v->late_review_note ?? '',
            ])->all();

            return [$headers, $rows, 'wologate_late_entries'];
        }

        if ($report === 'computer_movements') {
            $records = $this->buildComputerMovementsQuery($request)
                ->orderByDesc('movement_time')
                ->limit(1000)
                ->get();

            $headers = ['ID', 'Movement Time', 'Registration Code', 'Serial Number', 'Owner', 'Owner ID', 'Checkpoint', 'Officer', 'Type', 'Result', 'Notes'];
            $rows = $records->map(fn (ComputerMovement $m) => [
                $m->id,
                $m->movement_time?->toDateTimeString() ?? '',
                $m->computer?->registration_code ?? '',
                $m->scanned_serial,
                ($m->owner_type === 'staff' ? $m->staffMember?->full_name : $m->student?->full_name) ?? '',
                ($m->owner_type === 'staff' ? $m->staffMember?->staff_number : $m->student?->student_number) ?? '',
                $m->checkpoint ? "{$m->checkpoint->name} ({$m->checkpoint->code})" : '',
                $m->officer?->name ?? '',
                $m->movement_type,
                $m->verification_result,
                $m->notes ?? '',
            ])->all();

            return [$headers, $rows, 'wologate_computer_movements'];
        }

        $records = $this->buildComputerRegistrationsQuery($request)
            ->orderByDesc('registered_at')
            ->limit(1000)
            ->get();

        $headers = ['ID', 'Registration Code', 'Serial Number', 'Brand', 'Model', 'Type', 'Owner Type', 'Owner Name', 'Owner ID', 'Status', 'Campus State', 'Registered By', 'Registered At'];
        $rows = $records->map(function (Computer $c): array {
            $owner = $c->owner_type === 'staff' ? $c->staffMember : $c->student;

            return [
                $c->id,
                $c->registration_code,
                $c->serial_number,
                $c->brand,
                $c->model,
                $c->computer_type,
                $c->owner_type,
                $owner?->full_name ?? '',
                $c->owner_type === 'staff' ? ($owner?->staff_number ?? '') : ($owner?->student_number ?? ''),
                $c->status,
                $c->currentMovementState(),
                $c->registeredByUser?->name ?? '',
                $c->registered_at?->toDateTimeString() ?? '',
            ];
        })->all();

        return [$headers, $rows, 'wologate_computer_registrations'];
    }

    private function buildStudentEntriesQuery(Request $request): Builder
    {
        $query = StudentVerification::query()
            ->with(['student:id,student_number,full_name', 'checkpoint:id,code,name']);

        if ($request->filled('checkpoint_id')) {
            $query->where('checkpoint_id', (int) $request->query('checkpoint_id'));
        }
        if ($result = trim((string) $request->query('result', ''))) {
            $query->where('result', $result);
        }
        if ($method = trim((string) $request->query('method', ''))) {
            $query->where('method', $method);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('scanned_value', 'like', "%{$search}%")
                    ->orWhere('extracted_student_number', 'like', "%{$search}%")
                    ->orWhereHas('student', function ($sq) use ($search): void {
                        $sq->where('student_number', 'like', "%{$search}%")
                            ->orWhere('full_name', 'like', "%{$search}%");
                    });
            });
        }
        $this->applyDateRange($query, 'verified_at', $request);

        return $query;
    }

    private function buildLateEntriesQuery(Request $request, int $repeatThreshold): Builder
    {
        $query = StudentVerification::query()
            ->with([
                'student:id,student_number,full_name,department',
                'checkpoint:id,code,name',
                'lateReviewer:id,name',
            ])
            ->where(function ($q): void {
                $q->where('is_late_entry', true)
                    ->orWhere('is_curfew_blocked', true);
            });

        if ($request->filled('checkpoint_id')) {
            $query->where('checkpoint_id', (int) $request->query('checkpoint_id'));
        }
        if ($status = trim((string) $request->query('status', ''))) {
            $query->where('late_penalty_status', $status);
        }
        if ($filter = trim((string) $request->query('filter', ''))) {
            if ($filter === 'late_allowed') {
                $query->where('is_late_entry', true);
            } elseif ($filter === 'curfew_blocked') {
                $query->where('is_curfew_blocked', true);
            } elseif ($filter === 'repeat_offenders') {
                $query->where('late_offense_number', '>=', $repeatThreshold);
            }
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('scanned_value', 'like', "%{$search}%")
                    ->orWhere('extracted_student_number', 'like', "%{$search}%")
                    ->orWhere('late_reason', 'like', "%{$search}%")
                    ->orWhereHas('student', function ($sq) use ($search): void {
                        $sq->where('student_number', 'like', "%{$search}%")
                            ->orWhere('full_name', 'like', "%{$search}%");
                    });
            });
        }
        $this->applyDateRange($query, 'verified_at', $request);

        return $query;
    }

    private function buildComputerMovementsQuery(Request $request): Builder
    {
        $query = ComputerMovement::query()
            ->where('movement_type', 'exit')
            ->with([
                'computer:id,registration_code,serial_number,brand,model',
                'student:id,student_number,full_name',
                'staffMember:id,staff_number,full_name',
                'checkpoint:id,code,name',
                'officer:id,name,username',
            ]);

        if ($request->filled('checkpoint_id')) {
            $query->where('checkpoint_id', (int) $request->query('checkpoint_id'));
        }
        if ($result = trim((string) $request->query('verification_result', ''))) {
            $query->where('verification_result', $result);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $normalized = strtoupper($search);
            $query->where(function ($q) use ($search, $normalized): void {
                $q->where('scanned_serial', 'like', "%{$normalized}%")
                    ->orWhereHas('computer', fn ($cq) => $cq->where('registration_code', 'like', "%{$normalized}%"))
                    ->orWhereHas('student', fn ($sq) => $sq->where('full_name', 'like', "%{$search}%")->orWhere('student_number', 'like', "%{$search}%"))
                    ->orWhereHas('staffMember', fn ($mq) => $mq->where('full_name', 'like', "%{$search}%")->orWhere('staff_number', 'like', "%{$search}%"));
            });
        }
        $this->applyDateRange($query, 'movement_time', $request);

        return $query;
    }

    private function buildComputerRegistrationsQuery(Request $request): Builder
    {
        $query = Computer::query()
            ->with([
                'student:id,student_number,full_name',
                'staffMember:id,staff_number,full_name',
                'registeredByUser:id,name,username',
                'latestValidMovement',
            ]);

        if ($status = trim((string) $request->query('status', ''))) {
            $query->where('status', $status);
        }
        if ($ownerType = trim((string) $request->query('owner_type', ''))) {
            $query->where('owner_type', $ownerType);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $normalized = strtoupper($search);
            $query->where(function ($q) use ($search, $normalized): void {
                $q->where('serial_number', 'like', "%{$normalized}%")
                    ->orWhere('registration_code', 'like', "%{$normalized}%")
                    ->orWhere('brand', 'like', "%{$search}%")
                    ->orWhere('model', 'like', "%{$search}%");
            });
        }
        $this->applyDateRange($query, 'registered_at', $request);

        return $query;
    }

    private function applyDateRange(Builder $query, string $column, Request $request): void
    {
        if ($from = trim((string) $request->query('date_from', ''))) {
            try {
                $query->where($column, '>=', Carbon::parse($from)->startOfDay());
            } catch (\Throwable) {
                // Ignore invalid date filter silently.
            }
        }
        if ($to = trim((string) $request->query('date_to', ''))) {
            try {
                $query->where($column, '<=', Carbon::parse($to)->endOfDay());
            } catch (\Throwable) {
                // Ignore invalid date filter silently.
            }
        }
    }

    private function checkpointFilterOptions(): array
    {
        return Checkpoint::query()
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_active'])
            ->map(fn (Checkpoint $cp) => [
                'id' => $cp->id,
                'code' => $cp->code,
                'name' => $cp->name,
                'is_active' => $cp->is_active,
            ])
            ->values()
            ->all();
    }
}
