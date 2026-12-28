<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AcademicStatus;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\DataReconciliationLog;
use App\Models\Student;
use App\Models\StudentStatusHistory;
use App\Models\StudentVerification;
use App\Services\AuditLogger;
use App\Support\ValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class StudentController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'academic_status' => ['nullable', 'string', 'exists:academic_statuses,code'],
            'is_temporary' => ['nullable', 'in:0,1,true,false'],
            'data_source' => ['nullable', 'string', 'max:64'],
            'data_import_id' => ['nullable', 'integer', 'exists:data_imports,id'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $canViewEntries = (bool) $request->user()?->hasPermission('reports.view_all');

        $query = Student::query()
            ->with('statusDefinition:id,code,name,allows_campus_entry')
            ->withCount($canViewEntries ? ['computers', 'verifications'] : ['computers'])
            ->orderBy('full_name');

        if ($search = trim((string) ($validated['search'] ?? ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('student_number', 'like', "%{$search}%")
                    ->orWhere('full_name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('department', 'like', "%{$search}%")
                    ->orWhere('faculty_college', 'like', "%{$search}%");
            });
        }

        if ($status = trim((string) ($validated['academic_status'] ?? ''))) {
            $query->where('academic_status', $status);
        }

        if (array_key_exists('is_temporary', $validated) && $validated['is_temporary'] !== null && $validated['is_temporary'] !== '') {
            $query->where('is_temporary', filter_var($validated['is_temporary'], FILTER_VALIDATE_BOOLEAN));
        }

        if ($dataSource = trim((string) ($validated['data_source'] ?? ''))) {
            $query->where('data_source', $dataSource);
        }

        if (! empty($validated['data_import_id'])) {
            $importIdInt = (int) $validated['data_import_id'];
            $query->whereHas('statusHistory', fn ($q) => $q->where('data_import_id', $importIdInt));
        }

        $perPage = (int) ($validated['per_page'] ?? 25);
        $paginated = $query->paginate($perPage);

        $statuses = AcademicStatus::query()
            ->where('is_active', true)
            ->orderBy('id')
            ->get(['id', 'code', 'name', 'allows_campus_entry']);

        return response()->json([
            'students' => collect($paginated->items())->map(fn (Student $s) => $this->formatStudent($s, $canViewEntries))->values(),
            'meta' => [
                'current_page' => $paginated->currentPage(),
                'last_page' => $paginated->lastPage(),
                'per_page' => $paginated->perPage(),
                'total' => $paginated->total(),
            ],
            'academic_statuses' => $statuses,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'student_number' => ['required', 'string', 'min:2', 'max:64', 'unique:students,student_number'],
            'full_name' => ['required', 'string', 'min:2', 'max:255'],
            'email' => ['nullable', 'email', 'max:255'],
            'phone' => ValidationRules::phone(),
            'department' => ['nullable', 'string', 'max:255'],
            'faculty_college' => ['nullable', 'string', 'max:255'],
            'program' => ['nullable', 'string', 'max:255'],
            'year_batch' => ['nullable', 'string', 'max:64'],
            'academic_status' => ['sometimes', 'string', 'exists:academic_statuses,code'],
            'is_temporary' => ['sometimes', 'boolean'],
            'reason' => ['nullable', 'string', 'max:500'],
        ], ValidationRules::messages());

        $isTemporary = (bool) ($validated['is_temporary'] ?? false);
        if ($isTemporary) {
            return response()->json([
                'message' => 'Temporary student records are disabled. Import official student records via Excel.',
                'errors' => ['is_temporary' => ['Temporary student records are not allowed in WolloGate.']],
            ], 422);
        }

        $statusCode = $validated['academic_status'] ?? 'active';

        $statusDef = AcademicStatus::where('code', $statusCode)->firstOrFail();

        $student = DB::transaction(function () use ($validated, $request, $isTemporary, $statusDef) {
            $actorId = $request->user()->id;

            $student = Student::create([
                'student_number' => trim($validated['student_number']),
                'full_name' => trim($validated['full_name']),
                'email' => isset($validated['email']) ? strtolower(trim((string) $validated['email'])) ?: null : null,
                'phone' => isset($validated['phone']) ? trim((string) $validated['phone']) ?: null : null,
                'department' => isset($validated['department']) ? trim((string) $validated['department']) ?: null : null,
                'faculty_college' => isset($validated['faculty_college']) ? trim((string) $validated['faculty_college']) ?: null : null,
                'program' => isset($validated['program']) ? trim((string) $validated['program']) ?: null : null,
                'year_batch' => isset($validated['year_batch']) ? trim((string) $validated['year_batch']) ?: null : null,
                'academic_status_id' => $statusDef->id,
                'academic_status' => $statusDef->code,
                'is_temporary' => $isTemporary,
                'data_source' => $isTemporary ? 'manual_temporary' : 'manual',
                'last_synced_at' => $isTemporary ? null : now(),
                'created_by' => $actorId,
                'updated_by' => $actorId,
            ]);

            StudentStatusHistory::create([
                'student_id' => $student->id,
                'previous_status' => null,
                'new_status' => $statusDef->code,
                'changed_by' => $actorId,
                'reason' => $validated['reason'] ?? ($isTemporary ? 'Created temporary student record' : 'Created student record'),
                'changed_at' => now(),
            ]);

            AuditLogger::log(
                action: 'student.created',
                request: $request,
                userId: $actorId,
                auditable: $student,
                newValues: [
                    'student_number' => $student->student_number,
                    'full_name' => $student->full_name,
                    'academic_status' => $student->academic_status,
                    'is_temporary' => $student->is_temporary,
                ],
            );

            return $student;
        });

        $student->load('statusDefinition:id,code,name,allows_campus_entry')
            ->loadCount(['computers', 'verifications']);

        return response()->json([
            'message' => $isTemporary
                ? 'Temporary student record created successfully.'
                : 'Student record created successfully.',
            'student' => $this->formatStudent($student),
        ], 201);
    }

    public function show(Request $request, Student $student): JsonResponse
    {
        $canViewEntries = (bool) $request->user()?->hasPermission('reports.view_all');

        $relations = [
            'statusDefinition:id,code,name,allows_campus_entry',
            'computers' => fn ($q) => $q->with('latestValidMovement')->orderByDesc('registered_at'),
            'statusHistory' => fn ($q) => $q->with(['changedByUser:id,name,username', 'dataImport:id,file_name'])->limit(20),
        ];
        if ($canViewEntries) {
            $relations['verifications'] = fn ($q) => $q->with('checkpoint:id,code,name')->limit(15);
        }

        $student->load($relations)->loadCount($canViewEntries ? ['computers', 'verifications'] : ['computers']);

        return response()->json([
            'student' => $this->formatStudent($student, $canViewEntries),
            'computers' => $student->computers->map(fn (Computer $computer) => [
                'id' => $computer->id,
                'registration_code' => $computer->registration_code,
                'serial_number' => $computer->serial_number,
                'brand' => $computer->brand,
                'model' => $computer->model,
                'computer_type' => $computer->computer_type,
                'status' => $computer->status,
                'current_movement_state' => $computer->currentMovementState(),
                'registered_at' => $computer->registered_at?->toIso8601String(),
            ])->values(),
            'recent_verifications' => $canViewEntries
                ? $student->verifications->map(fn (StudentVerification $item) => [
                    'id' => $item->id,
                    'scanned_value' => $item->scanned_value,
                    'method' => $item->method,
                    'result' => $item->result,
                    'reason' => $item->denial_or_warning_reason,
                    'verified_at' => $item->verified_at?->toIso8601String(),
                    'checkpoint' => $item->checkpoint ? [
                        'id' => $item->checkpoint->id,
                        'code' => $item->checkpoint->code,
                        'name' => $item->checkpoint->name,
                    ] : null,
                ])->values()
                : [],
            'status_history' => $student->statusHistory->map(fn (StudentStatusHistory $item) => [
                'id' => $item->id,
                'previous_status' => $item->previous_status,
                'new_status' => $item->new_status,
                'reason' => $item->reason,
                'changed_at' => $item->changed_at?->toIso8601String(),
                'changed_by' => $item->changedByUser ? [
                    'id' => $item->changedByUser->id,
                    'name' => $item->changedByUser->name,
                    'username' => $item->changedByUser->username,
                ] : null,
                'data_import' => $item->dataImport ? [
                    'id' => $item->dataImport->id,
                    'file_name' => $item->dataImport->file_name,
                ] : null,
            ])->values(),
        ]);
    }

    public function update(Request $request, Student $student): JsonResponse
    {
        if ($request->user()?->role?->slug === 'admin') {
            return response()->json([
                'message' => 'Student records are received via Excel import from the main university system and cannot be edited by an Administrator.',
            ], 403);
        }

        $validated = $request->validate([
            'student_number' => ['sometimes', 'required', 'string', 'min:2', 'max:64', Rule::unique('students', 'student_number')->ignore($student->id)],
            'full_name' => ['sometimes', 'required', 'string', 'min:2', 'max:255'],
            'email' => ['nullable', 'email', 'max:255'],
            'phone' => ValidationRules::phone(),
            'department' => ['nullable', 'string', 'max:255'],
            'faculty_college' => ['nullable', 'string', 'max:255'],
            'program' => ['nullable', 'string', 'max:255'],
            'year_batch' => ['nullable', 'string', 'max:64'],
            'academic_status' => ['sometimes', 'required', 'string', 'exists:academic_statuses,code'],
            'reason' => ['nullable', 'string', 'max:500'],
        ], ValidationRules::messages());

        $actorId = $request->user()->id;
        $previousStatus = $student->academic_status;
        $oldSnapshot = [
            'student_number' => $student->student_number,
            'full_name' => $student->full_name,
            'email' => $student->email,
            'academic_status' => $student->academic_status,
        ];

        DB::transaction(function () use ($validated, $student, $actorId, $previousStatus, $oldSnapshot, $request): void {
            $statusDef = isset($validated['academic_status'])
                ? AcademicStatus::where('code', $validated['academic_status'])->firstOrFail()
                : null;

            $student->fill([
                'student_number' => isset($validated['student_number']) ? trim($validated['student_number']) : $student->student_number,
                'full_name' => isset($validated['full_name']) ? trim($validated['full_name']) : $student->full_name,
                'email' => array_key_exists('email', $validated)
                    ? (strtolower(trim((string) $validated['email'])) ?: null)
                    : $student->email,
                'phone' => array_key_exists('phone', $validated)
                    ? (trim((string) $validated['phone']) ?: null)
                    : $student->phone,
                'department' => array_key_exists('department', $validated)
                    ? (trim((string) $validated['department']) ?: null)
                    : $student->department,
                'faculty_college' => array_key_exists('faculty_college', $validated)
                    ? (trim((string) $validated['faculty_college']) ?: null)
                    : $student->faculty_college,
                'program' => array_key_exists('program', $validated)
                    ? (trim((string) $validated['program']) ?: null)
                    : $student->program,
                'year_batch' => array_key_exists('year_batch', $validated)
                    ? (trim((string) $validated['year_batch']) ?: null)
                    : $student->year_batch,
                'academic_status_id' => $statusDef ? $statusDef->id : $student->academic_status_id,
                'academic_status' => $statusDef ? $statusDef->code : $student->academic_status,
                'updated_by' => $actorId,
            ])->save();

            if ($statusDef && $statusDef->code !== $previousStatus) {
                StudentStatusHistory::create([
                    'student_id' => $student->id,
                    'previous_status' => $previousStatus,
                    'new_status' => $statusDef->code,
                    'changed_by' => $actorId,
                    'reason' => $validated['reason'] ?? 'Updated academic status manually',
                    'changed_at' => now(),
                ]);
            }

            AuditLogger::log(
                action: $statusDef && $statusDef->code !== $previousStatus ? 'student.status_changed' : 'student.updated',
                request: $request,
                userId: $actorId,
                auditable: $student,
                oldValues: $oldSnapshot,
                newValues: [
                    'student_number' => $student->student_number,
                    'full_name' => $student->full_name,
                    'email' => $student->email,
                    'academic_status' => $student->academic_status,
                ],
                reason: $validated['reason'] ?? null,
            );
        });

        $student->load('statusDefinition:id,code,name,allows_campus_entry')
            ->loadCount(['computers', 'verifications']);

        return response()->json([
            'message' => 'Student record updated successfully.',
            'student' => $this->formatStudent($student),
        ]);
    }

    public function history(Student $student): JsonResponse
    {
        $history = $student->statusHistory()
            ->with([
                'changedByUser:id,name,username',
                'dataImport:id,file_name,import_type',
            ])
            ->get()
            ->map(fn (StudentStatusHistory $item) => [
                'id' => $item->id,
                'previous_status' => $item->previous_status,
                'new_status' => $item->new_status,
                'reason' => $item->reason,
                'changed_at' => $item->changed_at?->toIso8601String(),
                'changed_by' => $item->changedByUser ? [
                    'id' => $item->changedByUser->id,
                    'name' => $item->changedByUser->name,
                    'username' => $item->changedByUser->username,
                ] : null,
                'data_import' => $item->dataImport ? [
                    'id' => $item->dataImport->id,
                    'file_name' => $item->dataImport->file_name,
                ] : null,
            ]);

        return response()->json([
            'student_id' => $student->id,
            'student_number' => $student->student_number,
            'status_history' => $history,
        ]);
    }

    public function uploadPhoto(Request $request, Student $student): JsonResponse
    {
        if ($request->user()?->role?->slug === 'admin') {
            return response()->json([
                'message' => 'Student photos are received via Excel import from the main university system and cannot be changed by an Administrator.',
            ], 403);
        }

        $request->validate([
            'photo' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $previousPath = $student->photo_path;
        $storedPath = Storage::disk('local')->putFile('photos/students', $request->file('photo'));

        $student->forceFill([
            'photo_path' => $storedPath,
            'updated_by' => $request->user()->id,
        ])->save();

        if ($previousPath && $previousPath !== $storedPath && Storage::disk('local')->exists($previousPath)) {
            Storage::disk('local')->delete($previousPath);
        }

        AuditLogger::log(
            action: 'student.photo_updated',
            request: $request,
            userId: $request->user()->id,
            auditable: $student,
        );

        $student->load('statusDefinition:id,code,name,allows_campus_entry')
            ->loadCount(['computers', 'verifications']);

        return response()->json([
            'message' => 'Student photo uploaded to protected private storage.',
            'student' => $this->formatStudent($student),
        ]);
    }

    public function destroy(Request $request, Student $student): JsonResponse
    {
        return response()->json([
            'message' => 'Student records are received via Excel import from the main university system and cannot be deleted.',
        ], 403);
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

    private function formatStudent(Student $student, bool $includeVerificationsCount = true): array
    {
        $hasPhoto = (bool) ($student->photo_path && Storage::disk('local')->exists($student->photo_path));

        return [
            'id' => $student->id,
            'student_number' => $student->student_number,
            'full_name' => $student->full_name,
            'email' => $student->email,
            'phone' => $student->phone,
            'department' => $student->department,
            'faculty_college' => $student->faculty_college,
            'program' => $student->program,
            'year_batch' => $student->year_batch,
            'academic_status' => $student->academic_status,
            'status_definition' => $student->statusDefinition ? [
                'id' => $student->statusDefinition->id,
                'code' => $student->statusDefinition->code,
                'name' => $student->statusDefinition->name,
                'allows_campus_entry' => $student->statusDefinition->allows_campus_entry,
            ] : null,
            'is_temporary' => $student->is_temporary,
            'data_source' => $student->data_source,
            'last_synced_at' => $student->last_synced_at?->toIso8601String(),
            'reconciled_at' => $student->reconciled_at?->toIso8601String(),
            'has_photo' => $hasPhoto,
            'photo_url' => $hasPhoto ? "/api/students/{$student->id}/photo" : null,
            'computers_count' => $student->computers_count ?? 0,
            'verifications_count' => $includeVerificationsCount ? ($student->verifications_count ?? 0) : 0,
            'created_at' => $student->created_at?->toIso8601String(),
            'updated_at' => $student->updated_at?->toIso8601String(),
        ];
    }
}
