<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Services\AuditLogger;
use App\Services\CurfewPolicyService;
use App\Support\ValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class CheckpointController extends Controller
{
    public const ALLOWED_TYPES = [
        'main_gate',
        'pedestrian_gate',
        'vehicle_gate',
        'building_gate',
        'other',
    ];

    public function activeOptions(CurfewPolicyService $curfewPolicy): JsonResponse
    {
        $checkpoints = Checkpoint::query()
            ->where('is_active', true)
            ->orderBy('name')
            ->get()
            ->map(fn (Checkpoint $cp) => [
                'id' => $cp->id,
                'code' => $cp->code,
                'name' => $cp->name,
                'location' => $cp->location,
                'type' => $cp->type,
            ]);

        return response()->json([
            'checkpoints' => $checkpoints,
            'curfew' => $curfewPolicy->evaluate(now(), null),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'is_active' => ['nullable', 'in:0,1,true,false'],
        ]);

        $query = Checkpoint::query()
            ->orderBy('name');

        if ($search = trim((string) ($validated['search'] ?? ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('code', 'like', "%{$search}%")
                    ->orWhere('name', 'like', "%{$search}%")
                    ->orWhere('location', 'like', "%{$search}%");
            });
        }

        if (array_key_exists('is_active', $validated) && $validated['is_active'] !== null && $validated['is_active'] !== '') {
            $query->where('is_active', filter_var($validated['is_active'], FILTER_VALIDATE_BOOLEAN));
        }

        $checkpoints = $query->get()->map(fn (Checkpoint $cp) => $this->formatCheckpoint($cp));

        return response()->json([
            'checkpoints' => $checkpoints,
            'allowed_types' => self::ALLOWED_TYPES,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $this->validateCheckpoint($request);

        $checkpoint = Checkpoint::create([
            'code' => $validated['code'],
            'name' => trim($validated['name']),
            'location' => isset($validated['location']) ? trim((string) $validated['location']) ?: null : null,
            'type' => $validated['type'] ?? 'main_gate',
            'is_active' => true,
            'notes' => isset($validated['notes']) ? trim((string) $validated['notes']) ?: null : null,
        ]);

        AuditLogger::log(
            action: 'checkpoint.created',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpoint->id,
            auditable: $checkpoint,
            newValues: [
                'code' => $checkpoint->code,
                'name' => $checkpoint->name,
                'location' => $checkpoint->location,
                'type' => $checkpoint->type,
            ],
        );

        return response()->json([
            'message' => 'Checkpoint created successfully.',
            'checkpoint' => $this->formatCheckpoint($checkpoint),
        ], 201);
    }

    public function show(Checkpoint $checkpoint): JsonResponse
    {
        return response()->json([
            'checkpoint' => $this->formatCheckpoint($checkpoint),
        ]);
    }

    public function update(Request $request, Checkpoint $checkpoint): JsonResponse
    {
        $validated = $this->validateCheckpoint($request, $checkpoint);

        $oldSnapshot = [
            'code' => $checkpoint->code,
            'name' => $checkpoint->name,
            'location' => $checkpoint->location,
            'type' => $checkpoint->type,
            'notes' => $checkpoint->notes,
        ];

        $checkpoint->fill([
            'code' => $validated['code'] ?? $checkpoint->code,
            'name' => isset($validated['name']) ? trim($validated['name']) : $checkpoint->name,
            'location' => array_key_exists('location', $validated)
                ? (trim((string) $validated['location']) ?: null)
                : $checkpoint->location,
            'type' => $validated['type'] ?? $checkpoint->type,
            'notes' => array_key_exists('notes', $validated)
                ? (trim((string) $validated['notes']) ?: null)
                : $checkpoint->notes,
        ])->save();

        AuditLogger::log(
            action: 'checkpoint.updated',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpoint->id,
            auditable: $checkpoint,
            oldValues: $oldSnapshot,
            newValues: [
                'code' => $checkpoint->code,
                'name' => $checkpoint->name,
                'location' => $checkpoint->location,
                'type' => $checkpoint->type,
                'notes' => $checkpoint->notes,
            ],
        );

        return response()->json([
            'message' => 'Checkpoint updated successfully.',
            'checkpoint' => $this->formatCheckpoint($checkpoint),
        ]);
    }

    public function deactivate(Request $request, Checkpoint $checkpoint): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $checkpoint->forceFill([
            'is_active' => false,
            'deactivated_at' => now(),
        ])->save();

        AuditLogger::log(
            action: 'checkpoint.deactivated',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpoint->id,
            auditable: $checkpoint,
            oldValues: ['is_active' => true],
            newValues: ['is_active' => false],
            reason: $validated['reason'] ?? 'Checkpoint deactivated by administrator',
        );

        return response()->json([
            'message' => 'Checkpoint deactivated. It can no longer be selected for new gate verifications.',
            'checkpoint' => $this->formatCheckpoint($checkpoint),
        ]);
    }

    public function reactivate(Request $request, Checkpoint $checkpoint): JsonResponse
    {
        $checkpoint->forceFill([
            'is_active' => true,
            'deactivated_at' => null,
        ])->save();

        AuditLogger::log(
            action: 'checkpoint.reactivated',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpoint->id,
            auditable: $checkpoint,
            oldValues: ['is_active' => false],
            newValues: ['is_active' => true],
        );

        return response()->json([
            'message' => 'Checkpoint reactivated successfully.',
            'checkpoint' => $this->formatCheckpoint($checkpoint),
        ]);
    }

    private function validateCheckpoint(Request $request, ?Checkpoint $checkpoint = null): array
    {
        $input = $request->all();
        if (array_key_exists('code', $input) && is_string($input['code'])) {
            $input['code'] = strtoupper(trim($input['code']));
        }

        $codePresence = $checkpoint ? 'sometimes' : 'required';
        $namePresence = $checkpoint ? 'sometimes' : 'required';

        $uniqueRule = Rule::unique('checkpoints', 'code');
        if ($checkpoint) {
            $uniqueRule = $uniqueRule->ignore($checkpoint->id);
        }

        return Validator::make($input, [
            'code' => [$codePresence, 'required', 'string', 'min:2', 'max:64', 'alpha_dash', $uniqueRule],
            'name' => [$namePresence, 'required', 'string', 'min:2', 'max:255'],
            'location' => ['nullable', 'string', 'max:255'],
            'type' => ['sometimes', 'required', 'string', Rule::in(self::ALLOWED_TYPES)],
            'notes' => ['nullable', 'string', 'max:1000'],
        ], ValidationRules::messages())->validate();
    }

    private function formatCheckpoint(Checkpoint $checkpoint): array
    {
        return [
            'id' => $checkpoint->id,
            'code' => $checkpoint->code,
            'name' => $checkpoint->name,
            'location' => $checkpoint->location,
            'type' => $checkpoint->type,
            'is_active' => $checkpoint->is_active,
            'notes' => $checkpoint->notes,
            'deactivated_at' => $checkpoint->deactivated_at?->toIso8601String(),
            'created_at' => $checkpoint->created_at?->toIso8601String(),
        ];
    }
}
