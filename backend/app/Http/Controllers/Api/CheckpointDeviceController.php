<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Models\CheckpointDevice;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class CheckpointDeviceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = CheckpointDevice::query()
            ->with([
                'checkpoint:id,code,name,location,type,is_active',
                'registeredByUser:id,name,username',
                'deactivatedByUser:id,name,username',
            ])
            ->orderBy('device_code');

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('device_code', 'like', "%{$search}%")
                    ->orWhere('name', 'like', "%{$search}%")
                    ->orWhereHas('checkpoint', function ($cq) use ($search): void {
                        $cq->where('code', 'like', "%{$search}%")
                            ->orWhere('name', 'like', "%{$search}%");
                    });
            });
        }

        if ($request->filled('checkpoint_id')) {
            $query->where('checkpoint_id', (int) $request->query('checkpoint_id'));
        }

        if ($request->filled('is_active')) {
            $query->where('is_active', filter_var($request->query('is_active'), FILTER_VALIDATE_BOOLEAN));
        }

        $devices = $query->get()->map(fn (CheckpointDevice $device) => $this->formatDevice($device));

        $checkpoints = Checkpoint::query()
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'location', 'type', 'is_active']);

        return response()->json([
            'devices' => $devices,
            'checkpoints' => $checkpoints,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $this->validateDevice($request);
        $checkpoint = Checkpoint::findOrFail($validated['checkpoint_id']);

        if (! $checkpoint->is_active) {
            return response()->json([
                'message' => 'Cannot register a device on an inactive checkpoint.',
                'errors' => [
                    'checkpoint_id' => ['Selected checkpoint is deactivated. Reactivate it before pairing a device.'],
                ],
            ], 422);
        }

        if ($checkpoint->activeDevices()->exists()) {
            return response()->json([
                'message' => 'This checkpoint already has an active registered device.',
                'errors' => [
                    'checkpoint_id' => ['Each checkpoint supports one active registered device. Deactivate or reassign the existing device first.'],
                ],
            ], 422);
        }

        $plainToken = $this->generatePlainToken();

        $device = CheckpointDevice::create([
            'device_code' => $validated['device_code'],
            'name' => trim($validated['name']),
            'checkpoint_id' => $checkpoint->id,
            'token_hash' => CheckpointDevice::hashToken($plainToken),
            'is_active' => true,
            'registered_by' => $request->user()->id,
            'notes' => isset($validated['notes']) ? trim((string) $validated['notes']) ?: null : null,
        ]);

        $device->load([
            'checkpoint:id,code,name,location,type,is_active',
            'registeredByUser:id,name,username',
            'deactivatedByUser:id,name,username',
        ]);

        AuditLogger::log(
            action: 'checkpoint_device.registered',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpoint->id,
            checkpointDeviceId: $device->id,
            auditable: $device,
            newValues: [
                'device_code' => $device->device_code,
                'name' => $device->name,
                'checkpoint_id' => $checkpoint->id,
                'checkpoint_code' => $checkpoint->code,
            ],
        );

        return response()->json([
            'message' => 'Checkpoint device registered. Copy the device credential now — it will only be shown once.',
            'device' => $this->formatDevice($device),
            'plain_token' => $plainToken,
        ], 201);
    }

    public function show(CheckpointDevice $checkpointDevice): JsonResponse
    {
        $checkpointDevice->load([
            'checkpoint:id,code,name,location,type,is_active',
            'registeredByUser:id,name,username',
            'deactivatedByUser:id,name,username',
        ]);

        return response()->json([
            'device' => $this->formatDevice($checkpointDevice),
        ]);
    }

    public function update(Request $request, CheckpointDevice $checkpointDevice): JsonResponse
    {
        $validated = $this->validateDevice($request, $checkpointDevice);

        $targetCheckpointId = $validated['checkpoint_id'] ?? $checkpointDevice->checkpoint_id;
        if ((int) $targetCheckpointId !== $checkpointDevice->checkpoint_id) {
            $targetCheckpoint = Checkpoint::findOrFail($targetCheckpointId);
            if (! $targetCheckpoint->is_active) {
                return response()->json([
                    'message' => 'Cannot reassign a device to an inactive checkpoint.',
                    'errors' => [
                        'checkpoint_id' => ['Target checkpoint is deactivated. Reactivate it first.'],
                    ],
                ], 422);
            }

            if (
                $checkpointDevice->is_active &&
                $targetCheckpoint->activeDevices()->where('id', '!=', $checkpointDevice->id)->exists()
            ) {
                return response()->json([
                    'message' => 'Target checkpoint already has an active registered device.',
                    'errors' => [
                        'checkpoint_id' => ['Target checkpoint already has an active device. Deactivate or reassign it first.'],
                    ],
                ], 422);
            }
        }

        $oldSnapshot = [
            'device_code' => $checkpointDevice->device_code,
            'name' => $checkpointDevice->name,
            'checkpoint_id' => $checkpointDevice->checkpoint_id,
            'notes' => $checkpointDevice->notes,
        ];

        $checkpointDevice->fill([
            'device_code' => $validated['device_code'] ?? $checkpointDevice->device_code,
            'name' => isset($validated['name']) ? trim($validated['name']) : $checkpointDevice->name,
            'checkpoint_id' => $targetCheckpointId,
            'notes' => array_key_exists('notes', $validated)
                ? (trim((string) $validated['notes']) ?: null)
                : $checkpointDevice->notes,
        ])->save();

        $checkpointDevice->load([
            'checkpoint:id,code,name,location,type,is_active',
            'registeredByUser:id,name,username',
            'deactivatedByUser:id,name,username',
        ]);

        AuditLogger::log(
            action: 'checkpoint_device.updated',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpointDevice->checkpoint_id,
            checkpointDeviceId: $checkpointDevice->id,
            auditable: $checkpointDevice,
            oldValues: $oldSnapshot,
            newValues: [
                'device_code' => $checkpointDevice->device_code,
                'name' => $checkpointDevice->name,
                'checkpoint_id' => $checkpointDevice->checkpoint_id,
                'notes' => $checkpointDevice->notes,
            ],
        );

        return response()->json([
            'message' => 'Checkpoint device updated successfully.',
            'device' => $this->formatDevice($checkpointDevice),
        ]);
    }

    public function rotateToken(Request $request, CheckpointDevice $checkpointDevice): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $plainToken = $this->generatePlainToken();

        $checkpointDevice->forceFill([
            'token_hash' => CheckpointDevice::hashToken($plainToken),
        ])->save();

        $checkpointDevice->load([
            'checkpoint:id,code,name,location,type,is_active',
            'registeredByUser:id,name,username',
            'deactivatedByUser:id,name,username',
        ]);

        AuditLogger::log(
            action: 'checkpoint_device.token_rotated',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpointDevice->checkpoint_id,
            checkpointDeviceId: $checkpointDevice->id,
            auditable: $checkpointDevice,
            reason: $validated['reason'] ?? 'Device credential rotated by administrator',
        );

        return response()->json([
            'message' => 'Device credential rotated. The previous credential is now invalid.',
            'device' => $this->formatDevice($checkpointDevice),
            'plain_token' => $plainToken,
        ]);
    }

    public function deactivate(Request $request, CheckpointDevice $checkpointDevice): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $actor = $request->user();

        $checkpointDevice->forceFill([
            'is_active' => false,
            'deactivated_at' => now(),
            'deactivated_by' => $actor->id,
        ])->save();

        $checkpointDevice->load([
            'checkpoint:id,code,name,location,type,is_active',
            'registeredByUser:id,name,username',
            'deactivatedByUser:id,name,username',
        ]);

        AuditLogger::log(
            action: 'checkpoint_device.deactivated',
            request: $request,
            userId: $actor->id,
            checkpointId: $checkpointDevice->checkpoint_id,
            checkpointDeviceId: $checkpointDevice->id,
            auditable: $checkpointDevice,
            oldValues: ['is_active' => true],
            newValues: ['is_active' => false],
            reason: $validated['reason'] ?? 'Device deactivated by administrator',
        );

        return response()->json([
            'message' => 'Checkpoint device deactivated and access revoked immediately.',
            'device' => $this->formatDevice($checkpointDevice),
        ]);
    }

    public function reactivate(Request $request, CheckpointDevice $checkpointDevice): JsonResponse
    {
        $hasOtherActiveDevice = CheckpointDevice::query()
            ->where('checkpoint_id', $checkpointDevice->checkpoint_id)
            ->where('is_active', true)
            ->where('id', '!=', $checkpointDevice->id)
            ->exists();

        if ($hasOtherActiveDevice) {
            return response()->json([
                'message' => 'Cannot reactivate this device because its assigned checkpoint already has another active device.',
            ], 422);
        }

        $checkpointDevice->forceFill([
            'is_active' => true,
            'deactivated_at' => null,
            'deactivated_by' => null,
        ])->save();

        $checkpointDevice->load([
            'checkpoint:id,code,name,location,type,is_active',
            'registeredByUser:id,name,username',
            'deactivatedByUser:id,name,username',
        ]);

        AuditLogger::log(
            action: 'checkpoint_device.reactivated',
            request: $request,
            userId: $request->user()->id,
            checkpointId: $checkpointDevice->checkpoint_id,
            checkpointDeviceId: $checkpointDevice->id,
            auditable: $checkpointDevice,
            oldValues: ['is_active' => false],
            newValues: ['is_active' => true],
        );

        return response()->json([
            'message' => 'Checkpoint device reactivated successfully.',
            'device' => $this->formatDevice($checkpointDevice),
        ]);
    }

    private function validateDevice(Request $request, ?CheckpointDevice $device = null): array
    {
        $input = $request->all();
        if (array_key_exists('device_code', $input) && is_string($input['device_code'])) {
            $input['device_code'] = strtoupper(trim($input['device_code']));
        }

        $presence = $device ? 'sometimes' : 'required';

        $uniqueRule = Rule::unique('checkpoint_devices', 'device_code');
        if ($device) {
            $uniqueRule = $uniqueRule->ignore($device->id);
        }

        return Validator::make($input, [
            'device_code' => [$presence, 'required', 'string', 'max:64', 'alpha_dash', $uniqueRule],
            'name' => [$presence, 'required', 'string', 'max:255'],
            'checkpoint_id' => [$presence, 'required', 'integer', 'exists:checkpoints,id'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ])->validate();
    }

    private function generatePlainToken(): string
    {
        return 'wg_dev_'.bin2hex(random_bytes(24));
    }

    private function formatDevice(CheckpointDevice $device): array
    {
        return [
            'id' => $device->id,
            'device_code' => $device->device_code,
            'name' => $device->name,
            'checkpoint_id' => $device->checkpoint_id,
            'is_active' => $device->is_active,
            'last_seen_at' => $device->last_seen_at?->toIso8601String(),
            'deactivated_at' => $device->deactivated_at?->toIso8601String(),
            'notes' => $device->notes,
            'created_at' => $device->created_at?->toIso8601String(),
            'checkpoint' => $device->checkpoint ? [
                'id' => $device->checkpoint->id,
                'code' => $device->checkpoint->code,
                'name' => $device->checkpoint->name,
                'location' => $device->checkpoint->location,
                'type' => $device->checkpoint->type,
                'is_active' => $device->checkpoint->is_active,
            ] : null,
            'registered_by' => $device->registeredByUser ? [
                'id' => $device->registeredByUser->id,
                'name' => $device->registeredByUser->name,
                'username' => $device->registeredByUser->username,
            ] : null,
            'deactivated_by' => $device->deactivatedByUser ? [
                'id' => $device->deactivatedByUser->id,
                'name' => $device->deactivatedByUser->name,
                'username' => $device->deactivatedByUser->username,
            ] : null,
        ];
    }
}
