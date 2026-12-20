<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\StaffMember;
use App\Models\Student;
use App\Models\SystemSetting;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class ComputerController extends Controller
{
    public const ALLOWED_TYPES = ['laptop', 'desktop', 'notebook', 'other'];

    public const ALLOWED_VERIFICATION_RESULTS = [
        'verified',
        'serial_mismatch',
        'not_registered',
        'manual_review',
    ];

    public function index(Request $request): JsonResponse
    {
        $query = Computer::query()
            ->with([
                'student:id,student_number,full_name,email,department,photo_path,is_temporary',
                'staffMember:id,staff_number,full_name,email,department,photo_path,is_temporary',
                'registeredByUser:id,name,username',
                'latestValidMovement.checkpoint:id,code,name',
            ])
            ->orderByDesc('registered_at')
            ->orderByDesc('id');

        if ($search = trim((string) $request->query('search', ''))) {
            $normalized = strtoupper($search);
            $query->where(function ($q) use ($search, $normalized): void {
                $q->where('serial_number', 'like', "%{$normalized}%")
                    ->orWhere('registration_code', 'like', "%{$normalized}%")
                    ->orWhere('brand', 'like', "%{$search}%")
                    ->orWhere('model', 'like', "%{$search}%")
                    ->orWhereHas('student', function ($sq) use ($search): void {
                        $sq->where('student_number', 'like', "%{$search}%")
                            ->orWhere('full_name', 'like', "%{$search}%");
                    })
                    ->orWhereHas('staffMember', function ($mq) use ($search): void {
                        $mq->where('staff_number', 'like', "%{$search}%")
                            ->orWhere('full_name', 'like', "%{$search}%");
                    });
            });
        }

        if ($status = trim((string) $request->query('status', ''))) {
            $query->where('status', $status);
        }

        if ($ownerType = trim((string) $request->query('owner_type', ''))) {
            $query->where('owner_type', $ownerType);
        }

        $computers = $query->limit(100)->get()->map(fn (Computer $computer) => $this->formatComputer($computer));

        return response()->json([
            'computers' => $computers,
            'allowed_types' => self::ALLOWED_TYPES,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'serial_number' => ['required', 'string', 'max:120'],
            'brand' => ['required', 'string', 'max:120'],
            'model' => ['required', 'string', 'max:120'],
            'computer_type' => ['sometimes', 'string', Rule::in(self::ALLOWED_TYPES)],
            'owner_type' => ['required', Rule::in(['student', 'staff'])],
            'student_id' => ['nullable', 'integer', 'exists:students,id'],
            'staff_member_id' => ['nullable', 'integer', 'exists:staff_members,id'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $normalizedSerial = strtoupper(trim($validated['serial_number']));
        if ($normalizedSerial === '') {
            return response()->json([
                'message' => 'Serial number is required.',
                'errors' => ['serial_number' => ['Serial number cannot be blank.']],
            ], 422);
        }

        if ($validated['owner_type'] === 'student') {
            if (empty($validated['student_id'])) {
                return response()->json([
                    'message' => 'Please select a student owner.',
                    'errors' => ['student_id' => ['Student owner selection is required.']],
                ], 422);
            }
            $owner = Student::findOrFail($validated['student_id']);
        } else {
            if (empty($validated['staff_member_id'])) {
                return response()->json([
                    'message' => 'Please select a staff owner.',
                    'errors' => ['staff_member_id' => ['Staff owner selection is required.']],
                ], 422);
            }
            $owner = StaffMember::findOrFail($validated['staff_member_id']);
        }

        if (! $owner->email || trim((string) $owner->email) === '') {
            return response()->json([
                'message' => 'Owner email is required before registering a personal computer. Update the owner profile first.',
                'errors' => ['owner_type' => ['An owner email address is required for computer registration.']],
            ], 422);
        }

        if (Computer::where('status', 'active')->where('serial_number', $normalizedSerial)->exists()) {
            return response()->json([
                'message' => "Serial number {$normalizedSerial} already has an active registration.",
                'errors' => ['serial_number' => ["Serial number {$normalizedSerial} is already registered and active."]],
            ], 422);
        }

        $maxPerOwner = (int) SystemSetting::where('key', 'max_computers_per_owner')->value('value');
        if ($maxPerOwner > 0) {
            $activeOwnedCount = Computer::where('status', 'active')
                ->where($validated['owner_type'] === 'student' ? 'student_id' : 'staff_member_id', $owner->id)
                ->count();

            if ($activeOwnedCount >= $maxPerOwner) {
                return response()->json([
                    'message' => "This owner already has the maximum of {$maxPerOwner} active registered computer(s).",
                    'errors' => ['owner_type' => ["Maximum active computers per owner ({$maxPerOwner}) reached."]],
                ], 422);
            }
        }

        $actorId = $request->user()->id;

        $computer = DB::transaction(function () use ($validated, $normalizedSerial, $owner, $actorId, $request): Computer {
            $computer = Computer::create([
                'registration_code' => $this->generateUniqueRegistrationCode(),
                'serial_number' => $normalizedSerial,
                'brand' => trim($validated['brand']),
                'model' => trim($validated['model']),
                'computer_type' => $validated['computer_type'] ?? 'laptop',
                'owner_type' => $validated['owner_type'],
                'student_id' => $validated['owner_type'] === 'student' ? $owner->id : null,
                'staff_member_id' => $validated['owner_type'] === 'staff' ? $owner->id : null,
                'registered_by' => $actorId,
                'registered_at' => now(),
                'status' => 'active',
                'notes' => isset($validated['notes']) ? trim((string) $validated['notes']) ?: null : null,
            ]);

            AuditLogger::log(
                action: 'computer.registered',
                request: $request,
                userId: $actorId,
                auditable: $computer,
                newValues: [
                    'registration_code' => $computer->registration_code,
                    'serial_number' => $computer->serial_number,
                    'owner_type' => $computer->owner_type,
                    'student_id' => $computer->student_id,
                    'staff_member_id' => $computer->staff_member_id,
                ],
            );

            return $computer;
        });

        $computer->load([
            'student:id,student_number,full_name,email,department,photo_path,is_temporary',
            'staffMember:id,staff_number,full_name,email,department,photo_path,is_temporary',
            'registeredByUser:id,name,username',
            'latestValidMovement.checkpoint:id,code,name',
        ]);

        return response()->json([
            'message' => "Computer {$computer->registration_code} registered successfully.",
            'computer' => $this->formatComputer($computer),
        ], 201);
    }

    public function update(Request $request, Computer $computer): JsonResponse
    {
        $user = $request->user();
        $allowAnyOfficer = SystemSetting::where('key', 'it_officer_can_update_any_computer')->value('value');
        $restrictToOwnerOfficer = $allowAnyOfficer === '0';

        if ($restrictToOwnerOfficer && ! $user->hasRole('admin') && $computer->registered_by !== $user->id) {
            return response()->json([
                'message' => 'Policy restricts updates to the registering IT Officer or System Administrator.',
            ], 403);
        }

        $validated = $request->validate([
            'brand' => ['sometimes', 'required', 'string', 'max:120'],
            'model' => ['sometimes', 'required', 'string', 'max:120'],
            'computer_type' => ['sometimes', 'required', 'string', Rule::in(self::ALLOWED_TYPES)],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $oldSnapshot = [
            'brand' => $computer->brand,
            'model' => $computer->model,
            'computer_type' => $computer->computer_type,
            'notes' => $computer->notes,
        ];

        $computer->fill([
            'brand' => isset($validated['brand']) ? trim($validated['brand']) : $computer->brand,
            'model' => isset($validated['model']) ? trim($validated['model']) : $computer->model,
            'computer_type' => $validated['computer_type'] ?? $computer->computer_type,
            'notes' => array_key_exists('notes', $validated)
                ? (trim((string) $validated['notes']) ?: null)
                : $computer->notes,
        ])->save();

        AuditLogger::log(
            action: 'computer.updated',
            request: $request,
            userId: $user->id,
            auditable: $computer,
            oldValues: $oldSnapshot,
            newValues: [
                'brand' => $computer->brand,
                'model' => $computer->model,
                'computer_type' => $computer->computer_type,
                'notes' => $computer->notes,
            ],
        );

        $computer->load([
            'student:id,student_number,full_name,email,department,photo_path,is_temporary',
            'staffMember:id,staff_number,full_name,email,department,photo_path,is_temporary',
            'registeredByUser:id,name,username',
            'latestValidMovement.checkpoint:id,code,name',
        ]);

        return response()->json([
            'message' => 'Computer details updated successfully.',
            'computer' => $this->formatComputer($computer),
        ]);
    }

    public function deactivate(Request $request, Computer $computer): JsonResponse
    {
        if ($computer->status === 'inactive') {
            return response()->json([
                'message' => 'This computer registration is already inactive.',
            ], 422);
        }

        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $reason = isset($validated['reason']) ? trim((string) $validated['reason']) ?: null : null;

        $computer->forceFill([
            'status' => 'inactive',
            'deactivated_by' => $request->user()->id,
            'deactivated_at' => now(),
            'deactivation_reason' => $reason ?? 'Deactivated by IT / Admin staff',
        ])->save();

        AuditLogger::log(
            action: 'computer.deactivated',
            request: $request,
            userId: $request->user()->id,
            auditable: $computer,
            oldValues: ['status' => 'active'],
            newValues: ['status' => 'inactive'],
            reason: $computer->deactivation_reason,
        );

        $computer->load([
            'student:id,student_number,full_name,email,department,photo_path,is_temporary',
            'staffMember:id,staff_number,full_name,email,department,photo_path,is_temporary',
            'registeredByUser:id,name,username',
            'latestValidMovement.checkpoint:id,code,name',
        ]);

        return response()->json([
            'message' => 'Computer registration deactivated. Its movement history is preserved.',
            'computer' => $this->formatComputer($computer),
        ]);
    }

    public function movements(Computer $computer): JsonResponse
    {
        $items = $computer->movements()
            ->with(['checkpoint:id,code,name', 'officer:id,name,username'])
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(fn (ComputerMovement $movement) => $this->formatMovement($movement));

        return response()->json([
            'computer_id' => $computer->id,
            'registration_code' => $computer->registration_code,
            'serial_number' => $computer->serial_number,
            'movements' => $items,
        ]);
    }

    public function lookup(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'query' => ['required', 'string', 'max:255'],
        ]);

        $rawQuery = trim(preg_replace('/[\r\n\t]+/', '', $validated['query']) ?? '');
        $normalized = strtoupper($rawQuery);

        $activeComputer = Computer::query()
            ->with([
                'student:id,student_number,full_name,email,department,photo_path,is_temporary',
                'staffMember:id,staff_number,full_name,email,department,photo_path,is_temporary',
                'registeredByUser:id,name,username',
                'latestValidMovement.checkpoint:id,code,name',
            ])
            ->where('status', 'active')
            ->where(function ($q) use ($normalized): void {
                $q->where('serial_number', $normalized)
                    ->orWhere('registration_code', $normalized);
            })
            ->first();

        if (! $activeComputer) {
            $inactiveExists = Computer::query()
                ->where('status', 'inactive')
                ->where(function ($q) use ($normalized): void {
                    $q->where('serial_number', $normalized)
                        ->orWhere('registration_code', $normalized);
                })
                ->exists();

            return response()->json([
                'found' => false,
                'has_inactive_history' => $inactiveExists,
                'scanned_serial' => $normalized,
                'warning' => $inactiveExists
                    ? 'Only a deactivated computer registration matches this serial number. Re-register or inspect carefully before allowing movement.'
                    : 'No active computer registration matches this serial number. Follow campus verification procedure.',
                'computer' => null,
                'recent_movements' => [],
            ]);
        }

        $recentMovements = $activeComputer->movements()
            ->with(['checkpoint:id,code,name', 'officer:id,name,username'])
            ->orderByDesc('id')
            ->limit(5)
            ->get()
            ->map(fn (ComputerMovement $movement) => $this->formatMovement($movement));

        return response()->json([
            'found' => true,
            'has_inactive_history' => false,
            'scanned_serial' => $activeComputer->serial_number,
            'warning' => null,
            'computer' => $this->formatComputer($activeComputer),
            'recent_movements' => $recentMovements,
        ]);
    }

    public function recordMovement(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'checkpoint_id' => ['required', 'integer', 'exists:checkpoints,id'],
            'scanned_serial' => ['required', 'string', 'max:255'],
            'computer_id' => ['nullable', 'integer', 'exists:computers,id'],
            'movement_type' => ['required', Rule::in(['exit', 'return'])],
            'verification_result' => ['required', Rule::in(self::ALLOWED_VERIFICATION_RESULTS)],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $checkpoint = Checkpoint::find($validated['checkpoint_id']);
        if (! $checkpoint || ! $checkpoint->is_active) {
            return response()->json([
                'message' => 'The selected checkpoint is inactive. Select an active checkpoint first.',
                'errors' => ['checkpoint_id' => ['Selected checkpoint must be active.']],
            ], 422);
        }

        $computer = isset($validated['computer_id']) ? Computer::find($validated['computer_id']) : null;
        if ($validated['verification_result'] === 'verified' && (! $computer || $computer->status !== 'active')) {
            return response()->json([
                'message' => 'Only an active registered computer can be recorded as verified.',
                'errors' => ['verification_result' => ['Active registered computer required for verified movement.']],
            ], 422);
        }

        $actorId = $request->user()->id;
        $isValidMovement = $computer !== null
            && $computer->status === 'active'
            && $validated['verification_result'] === 'verified';

        $movement = ComputerMovement::create([
            'computer_id' => $computer?->id,
            'scanned_serial' => strtoupper(trim($validated['scanned_serial'])),
            'owner_type' => $computer?->owner_type,
            'student_id' => $computer?->student_id,
            'staff_member_id' => $computer?->staff_member_id,
            'verification_type' => 'computer',
            'movement_type' => $validated['movement_type'],
            'verification_result' => $validated['verification_result'],
            'checkpoint_id' => $checkpoint->id,
            'officer_id' => $actorId,
            'movement_time' => now(),
            'is_valid_movement' => $isValidMovement,
            'manual_procedure_used' => ! $isValidMovement,
            'notes' => isset($validated['notes']) ? trim((string) $validated['notes']) ?: null : null,
        ]);

        AuditLogger::log(
            action: "computer_movement.{$validated['movement_type']}",
            request: $request,
            userId: $actorId,
            checkpointId: $checkpoint->id,
            auditable: $movement,
            newValues: [
                'computer_id' => $computer?->id,
                'scanned_serial' => $movement->scanned_serial,
                'movement_type' => $movement->movement_type,
                'verification_result' => $movement->verification_result,
                'is_valid_movement' => $movement->is_valid_movement,
            ],
            reason: $movement->notes,
        );

        $movement->load([
            'computer:id,registration_code,serial_number,brand,model',
            'student:id,student_number,full_name',
            'staffMember:id,staff_number,full_name',
            'checkpoint:id,code,name',
            'officer:id,name,username',
        ]);

        return response()->json([
            'message' => $isValidMovement
                ? 'Computer '.($movement->movement_type === 'exit' ? 'exit' : 'return').' verified and recorded.'
                : 'Computer verification warning logged.',
            'movement' => $this->formatMovement($movement),
        ], 201);
    }

    public function recentMovements(): JsonResponse
    {
        $items = ComputerMovement::query()
            ->with([
                'computer:id,registration_code,serial_number,brand,model',
                'student:id,student_number,full_name',
                'staffMember:id,staff_number,full_name',
                'checkpoint:id,code,name',
                'officer:id,name,username',
            ])
            ->orderByDesc('movement_time')
            ->orderByDesc('id')
            ->limit(15)
            ->get()
            ->map(fn (ComputerMovement $movement) => $this->formatMovement($movement));

        return response()->json([
            'movements' => $items,
        ]);
    }

    private function generateUniqueRegistrationCode(): string
    {
        $nextNumber = ((int) Computer::max('id')) + 1;

        do {
            $candidate = sprintf('WG-PC-%04d', $nextNumber);
            $nextNumber++;
        } while (Computer::where('registration_code', $candidate)->exists());

        return $candidate;
    }

    private function formatComputer(Computer $computer): array
    {
        $owner = $computer->owner_type === 'staff' ? $computer->staffMember : $computer->student;
        $hasPhoto = (bool) ($owner?->photo_path && Storage::disk('local')->exists($owner->photo_path));
        $photoUrl = null;
        if ($hasPhoto && $owner) {
            $photoUrl = $computer->owner_type === 'staff'
                ? "/api/staff-members/{$owner->id}/photo"
                : "/api/students/{$owner->id}/photo";
        }

        return [
            'id' => $computer->id,
            'registration_code' => $computer->registration_code,
            'serial_number' => $computer->serial_number,
            'brand' => $computer->brand,
            'model' => $computer->model,
            'computer_type' => $computer->computer_type,
            'owner_type' => $computer->owner_type,
            'status' => $computer->status,
            'current_movement_state' => $computer->currentMovementState(),
            'registered_at' => $computer->registered_at?->toIso8601String(),
            'deactivated_at' => $computer->deactivated_at?->toIso8601String(),
            'deactivation_reason' => $computer->deactivation_reason,
            'notes' => $computer->notes,
            'registered_by' => $computer->registeredByUser ? [
                'id' => $computer->registeredByUser->id,
                'name' => $computer->registeredByUser->name,
                'username' => $computer->registeredByUser->username,
            ] : null,
            'owner' => $owner ? [
                'id' => $owner->id,
                'type' => $computer->owner_type,
                'identifier' => $computer->owner_type === 'staff'
                    ? ($owner->staff_number ?: "STF-{$owner->id}")
                    : $owner->student_number,
                'full_name' => $owner->full_name,
                'email' => $owner->email,
                'department' => $owner->department,
                'is_temporary' => (bool) $owner->is_temporary,
                'has_photo' => $hasPhoto,
                'photo_url' => $photoUrl,
            ] : null,
            'latest_movement' => $computer->latestValidMovement ? [
                'movement_type' => $computer->latestValidMovement->movement_type,
                'movement_time' => $computer->latestValidMovement->movement_time?->toIso8601String(),
                'checkpoint' => $computer->latestValidMovement->checkpoint ? [
                    'id' => $computer->latestValidMovement->checkpoint->id,
                    'code' => $computer->latestValidMovement->checkpoint->code,
                    'name' => $computer->latestValidMovement->checkpoint->name,
                ] : null,
            ] : null,
        ];
    }

    private function formatMovement(ComputerMovement $movement): array
    {
        $ownerName = $movement->owner_type === 'staff'
            ? $movement->staffMember?->full_name
            : $movement->student?->full_name;
        $ownerIdentifier = $movement->owner_type === 'staff'
            ? $movement->staffMember?->staff_number
            : $movement->student?->student_number;

        return [
            'id' => $movement->id,
            'computer_id' => $movement->computer_id,
            'registration_code' => $movement->computer?->registration_code,
            'scanned_serial' => $movement->scanned_serial,
            'brand' => $movement->computer?->brand,
            'model' => $movement->computer?->model,
            'owner_type' => $movement->owner_type,
            'owner_name' => $ownerName,
            'owner_identifier' => $ownerIdentifier,
            'movement_type' => $movement->movement_type,
            'verification_result' => $movement->verification_result,
            'is_valid_movement' => $movement->is_valid_movement,
            'movement_time' => $movement->movement_time?->toIso8601String(),
            'notes' => $movement->notes,
            'checkpoint' => $movement->checkpoint ? [
                'id' => $movement->checkpoint->id,
                'code' => $movement->checkpoint->code,
                'name' => $movement->checkpoint->name,
            ] : null,
            'officer' => $movement->officer ? [
                'id' => $movement->officer->id,
                'name' => $movement->officer->name,
                'username' => $movement->officer->username,
            ] : null,
        ];
    }
}
