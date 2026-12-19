<?php

namespace Tests\Feature;

use App\Models\Checkpoint;
use App\Models\CheckpointDevice;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CheckpointAndDeviceManagementTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Origin' => 'http://localhost:5173',
        'Referer' => 'http://localhost:5173/',
        'Accept' => 'application/json',
    ];

    public function test_admin_can_manage_checkpoints_and_checkpoint_devices_end_to_end(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();

        $admin = User::factory()->create([
            'role_id' => $adminRole->id,
            'username' => 'gate_admin',
            'is_active' => true,
        ]);

        // 1. Create two checkpoints (verify lowercase code normalizes to uppercase).
        $mainResponse = $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/checkpoints', [
                'code' => 'main-gate',
                'name' => 'Main Gate',
                'location' => 'Main Campus Entrance',
                'type' => 'main_gate',
            ])
            ->assertCreated()
            ->assertJsonPath('checkpoint.code', 'MAIN-GATE')
            ->assertJsonPath('checkpoint.is_active', true);

        $mainCheckpointId = $mainResponse->json('checkpoint.id');

        // Duplicate code (case-insensitive) is rejected.
        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/checkpoints', [
                'code' => 'MAIN-GATE',
                'name' => 'Duplicate Main Gate',
                'type' => 'main_gate',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['code']);

        $northResponse = $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/checkpoints', [
                'code' => 'NORTH-GATE',
                'name' => 'North Gate',
                'location' => 'North Entrance',
                'type' => 'pedestrian_gate',
            ])
            ->assertCreated();

        $northCheckpointId = $northResponse->json('checkpoint.id');

        // 2. Register a checkpoint device on Main Gate; raw token returned once.
        $deviceResponse = $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/checkpoint-devices', [
                'device_code' => 'device-001',
                'name' => 'Main Gate Kiosk 1',
                'checkpoint_id' => $mainCheckpointId,
                'notes' => 'Primary barcode station',
            ])
            ->assertCreated()
            ->assertJsonPath('device.device_code', 'DEVICE-001')
            ->assertJsonPath('device.checkpoint.code', 'MAIN-GATE')
            ->assertJsonMissingPath('device.token_hash');

        $deviceId = $deviceResponse->json('device.id');
        $firstToken = $deviceResponse->json('plain_token');
        $this->assertNotEmpty($firstToken);
        $this->assertStringStartsWith('wg_dev_', $firstToken);

        // Listing never exposes token_hash or plain_token.
        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/checkpoint-devices')
            ->assertOk()
            ->assertJsonCount(1, 'devices')
            ->assertJsonMissingPath('devices.0.token_hash')
            ->assertJsonMissingPath('devices.0.plain_token');

        // 3. Paired device authenticates and resolves Main Gate + server_time.
        $this->withHeader('X-Device-Token', $firstToken)
            ->getJson('/api/checkpoint/status')
            ->assertOk()
            ->assertJsonPath('device.device_code', 'DEVICE-001')
            ->assertJsonPath('checkpoint.code', 'MAIN-GATE')
            ->assertJsonStructure(['server_time', 'timezone']);

        // 4. Reassign device to North Gate and verify terminal immediately reflects North Gate.
        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->putJson("/api/checkpoint-devices/{$deviceId}", [
                'name' => 'North Gate Kiosk 1',
                'checkpoint_id' => $northCheckpointId,
            ])
            ->assertOk()
            ->assertJsonPath('device.checkpoint.code', 'NORTH-GATE');

        $this->withHeader('X-Device-Token', $firstToken)
            ->getJson('/api/checkpoint/status')
            ->assertOk()
            ->assertJsonPath('checkpoint.code', 'NORTH-GATE')
            ->assertJsonPath('device.name', 'North Gate Kiosk 1');

        // 5. Rotate credential: old token fails immediately, new token succeeds.
        $rotateResponse = $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson("/api/checkpoint-devices/{$deviceId}/rotate-token", [
                'reason' => 'Scheduled credential rotation',
            ])
            ->assertOk();

        $rotatedToken = $rotateResponse->json('plain_token');
        $this->assertNotEmpty($rotatedToken);
        $this->assertNotSame($firstToken, $rotatedToken);

        $this->withHeader('X-Device-Token', $firstToken)
            ->getJson('/api/checkpoint/status')
            ->assertUnauthorized();

        $this->withHeader('X-Device-Token', $rotatedToken)
            ->getJson('/api/checkpoint/status')
            ->assertOk()
            ->assertJsonPath('checkpoint.code', 'NORTH-GATE');

        // 6. Deactivating device blocks terminal immediately; reactivating restores it.
        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->patchJson("/api/checkpoint-devices/{$deviceId}/deactivate", [
                'reason' => 'Hardware maintenance',
            ])
            ->assertOk()
            ->assertJsonPath('device.is_active', false);

        $this->withHeader('X-Device-Token', $rotatedToken)
            ->getJson('/api/checkpoint/status')
            ->assertForbidden();

        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->patchJson("/api/checkpoint-devices/{$deviceId}/reactivate")
            ->assertOk()
            ->assertJsonPath('device.is_active', true);

        $this->withHeader('X-Device-Token', $rotatedToken)
            ->getJson('/api/checkpoint/status')
            ->assertOk();

        // 7. Deactivating the assigned checkpoint blocks its active devices and prevents new assignments.
        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->patchJson("/api/checkpoints/{$northCheckpointId}/deactivate")
            ->assertOk()
            ->assertJsonPath('checkpoint.is_active', false);

        $this->withHeader('X-Device-Token', $rotatedToken)
            ->getJson('/api/checkpoint/status')
            ->assertForbidden();

        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/checkpoint-devices', [
                'device_code' => 'DEVICE-002',
                'name' => 'North Gate Kiosk 2',
                'checkpoint_id' => $northCheckpointId,
            ])
            ->assertUnprocessable();

        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->patchJson("/api/checkpoints/{$northCheckpointId}/reactivate")
            ->assertOk()
            ->assertJsonPath('checkpoint.is_active', true);

        $this->withHeader('X-Device-Token', $rotatedToken)
            ->getJson('/api/checkpoint/status')
            ->assertOk();

        // Audit logs recorded the lifecycle without leaking any plain token.
        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $admin->id,
            'action' => 'checkpoint.created',
            'checkpoint_id' => $mainCheckpointId,
        ]);
        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $admin->id,
            'action' => 'checkpoint_device.token_rotated',
            'checkpoint_device_id' => $deviceId,
        ]);
    }

    public function test_it_officer_cannot_manage_checkpoints_or_devices(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        // IT Officer does not have checkpoints.manage or checkpoint_devices.manage.
        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/checkpoints')
            ->assertForbidden();

        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/checkpoints', [
                'code' => 'IT-GATE',
                'name' => 'IT Gate',
            ])
            ->assertForbidden();

        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/checkpoint-devices')
            ->assertForbidden();
    }

    public function test_device_token_cannot_access_admin_checkpoint_or_device_routes(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'WEST-GATE',
            'name' => 'West Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $deviceToken = 'wg_dev_isolated_device_secret_001';
        CheckpointDevice::create([
            'device_code' => 'DEVICE-010',
            'name' => 'West Gate Terminal',
            'checkpoint_id' => $checkpoint->id,
            'token_hash' => CheckpointDevice::hashToken($deviceToken),
            'is_active' => true,
            'registered_by' => $admin->id,
        ]);

        // Device token must NEVER access admin checkpoint or device management endpoints.
        $this->withHeader('X-Device-Token', $deviceToken)
            ->getJson('/api/checkpoints')
            ->assertUnauthorized();

        $this->withHeader('X-Device-Token', $deviceToken)
            ->getJson('/api/checkpoint-devices')
            ->assertUnauthorized();

        $this->withHeader('X-Device-Token', $deviceToken)
            ->postJson('/api/checkpoints', [
                'code' => 'ROGUE-GATE',
                'name' => 'Rogue Gate',
            ])
            ->assertUnauthorized();

        $this->assertNotNull(CheckpointDevice::findActiveByPlainToken($deviceToken));
    }

    public function test_admin_can_update_show_and_filter_checkpoints_and_reject_duplicate_device_codes(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);

        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        $cp = $this->postJson('/api/checkpoints', [
            'code' => 'SOUTH-GATE',
            'name' => 'South Gate',
            'location' => 'South Campus',
            'type' => 'pedestrian_gate',
        ])->assertCreated()->json('checkpoint');

        $this->putJson("/api/checkpoints/{$cp['id']}", [
            'name' => 'South Pedestrian Gate',
            'location' => 'South Dormitory Entrance',
            'type' => 'pedestrian_gate',
        ])
            ->assertOk()
            ->assertJsonPath('checkpoint.name', 'South Pedestrian Gate');

        $firstDeviceId = $this->postJson('/api/checkpoint-devices', [
            'device_code' => 'DEVICE-003',
            'name' => 'South Kiosk 1',
            'checkpoint_id' => $cp['id'],
        ])->assertCreated()->json('device.id');

        // Duplicate device_code (even lowercase) is rejected.
        $this->postJson('/api/checkpoint-devices', [
            'device_code' => 'device-003',
            'name' => 'Duplicate South Kiosk',
            'checkpoint_id' => $cp['id'],
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['device_code']);

        // Second active device on the same checkpoint is rejected (1 active device per checkpoint).
        $this->postJson('/api/checkpoint-devices', [
            'device_code' => 'DEVICE-004',
            'name' => 'Second South Kiosk',
            'checkpoint_id' => $cp['id'],
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['checkpoint_id']);

        // Once the first device is deactivated, a replacement device can be registered cleanly.
        $this->patchJson("/api/checkpoint-devices/{$firstDeviceId}/deactivate")->assertOk();

        $this->postJson('/api/checkpoint-devices', [
            'device_code' => 'DEVICE-004',
            'name' => 'Replacement South Kiosk',
            'checkpoint_id' => $cp['id'],
        ])->assertCreated();

        // Reactivating the old device while the replacement is active is blocked.
        $this->patchJson("/api/checkpoint-devices/{$firstDeviceId}/reactivate")
            ->assertUnprocessable();

        $this->getJson("/api/checkpoints/{$cp['id']}")
            ->assertOk()
            ->assertJsonPath('checkpoint.devices.0.device_code', 'DEVICE-003')
            ->assertJsonPath('checkpoint.devices.1.device_code', 'DEVICE-004')
            ->assertJsonMissingPath('checkpoint.devices.0.token_hash');

        $this->getJson('/api/checkpoints?search=South&is_active=true')
            ->assertOk()
            ->assertJsonCount(1, 'checkpoints');

        $this->getJson("/api/checkpoint-devices?checkpoint_id={$cp['id']}&is_active=true")
            ->assertOk()
            ->assertJsonCount(1, 'devices');
    }
}
