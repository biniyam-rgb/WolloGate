<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\StudentVerification;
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

    public function computerMovements(Request $request): JsonResponse
    {
        $query = $this->buildComputerMovementsQuery($request);

        $total = (clone $query)->count();
        $exitCount = (clone $query)->where('movement_type', 'exit')->where('is_valid_movement', true)->count();
        $returnCount = (clone $query)->where('movement_type', 'return')->where('is_valid_movement', true)->count();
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
                'returns' => $returnCount,
                'flagged' => $flaggedCount,
            ],
            'checkpoints' => $this->checkpointFilterOptions(),
        ]);
    }

    public function computerRegistrations(Request $request): JsonResponse
    {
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
            'report' => ['required', Rule::in(['student_entries', 'computer_movements', 'computer_registrations'])],
            'format' => ['sometimes', Rule::in(['xlsx', 'csv'])],
        ]);

        $report = $validated['report'];
        $format = $validated['format'] ?? 'xlsx';

        if ($report === 'student_entries' && ! $request->user()->hasPermission('reports.view_all')) {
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

    private function buildComputerMovementsQuery(Request $request): Builder
    {
        $query = ComputerMovement::query()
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
        if ($type = trim((string) $request->query('movement_type', ''))) {
            $query->where('movement_type', $type);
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
