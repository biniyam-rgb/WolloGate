<?php

namespace Tests\Feature;

use App\Models\Checkpoint;
use App\Models\CheckpointDevice;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CheckpointDeviceAuthTest extends TestCase
{
    use RefreshDatabase;

    public function test_checkpoint_device_authentication_resolves_checkpoint_and_isolates_routes(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'location' => 'Main Campus Entrance',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $plainToken = 'wg_dev_main_gate_token_12345';
        $device = CheckpointDevice::create([
            'device_code' => 'DEVICE-001',
            'name' => 'Main Gate Terminal 1',
            'checkpoint_id' => $checkpoint->id,
            'token_hash' => CheckpointDevice::hashToken($plainToken),
            'is_active' => true,
            'registered_by' => $admin->id,
        ]);

        // Missing or wrong token is rejected.
        $this->getJson('/api/checkpoint/status')->assertUnauthorized();
        $this->withHeader('X-Device-Token', 'wrong-token')
            ->getJson('/api/checkpoint/status')
            ->assertUnauthorized();

        // Valid device token resolves the assigned checkpoint automatically.
        $this->withHeader('X-Device-Token', $plainToken)
            ->getJson('/api/checkpoint/status')
            ->assertOk()
            ->assertJsonPath('device.device_code', 'DEVICE-001')
            ->assertJsonPath('checkpoint.code', 'MAIN-GATE')
            ->assertJsonPath('checkpoint.name', 'Main Gate')
            ->assertJsonMissingPath('device.token_hash');

        // Device token must NEVER grant access to staff or admin endpoints.
        $this->withHeader('X-Device-Token', $plainToken)
            ->getJson('/api/user')
            ->assertUnauthorized();

        $this->withHeader('X-Device-Token', $plainToken)
            ->getJson('/api/users')
            ->assertUnauthorized();

        // Deactivated device is rejected.
        $device->update(['is_active' => false, 'deactivated_at' => now()]);
        $this->withHeader('X-Device-Token', $plainToken)
            ->getJson('/api/checkpoint/status')
            ->assertForbidden();

        // Reactivated device under an inactive checkpoint is also rejected.
        $device->update(['is_active' => true, 'deactivated_at' => null]);
        $checkpoint->update(['is_active' => false, 'deactivated_at' => now()]);
        $this->withHeader('X-Device-Token', $plainToken)
            ->getJson('/api/checkpoint/status')
            ->assertForbidden();
    }
}
