<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class StaffAuthAndManagementTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Origin' => 'http://localhost:5173',
        'Referer' => 'http://localhost:5173/',
        'Accept' => 'application/json',
    ];

    public function test_admin_and_it_officer_can_login_via_spa_session_and_change_password(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();

        $itUser = User::factory()->create([
            'role_id' => $itRole->id,
            'username' => 'it_officer_1',
            'email' => 'it1@wollogate.edu.et',
            'password' => Hash::make('SecretPass123!'),
            'is_active' => true,
        ]);

        // Obtain CSRF cookie like the React SPA does.
        $this->withHeaders($this->spaHeaders)->get('/sanctum/csrf-cookie')->assertNoContent();

        $loginResponse = $this->withHeaders($this->spaHeaders)->postJson('/api/login', [
            'login' => 'it_officer_1',
            'password' => 'SecretPass123!',
        ]);

        $loginResponse
            ->assertOk()
            ->assertJsonPath('user.username', 'it_officer_1')
            ->assertJsonPath('user.role.slug', 'it_officer');

        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $itUser->id,
            'action' => 'auth.login',
        ]);

        $this->withHeaders($this->spaHeaders)
            ->getJson('/api/user')
            ->assertOk()
            ->assertJsonPath('user.email', 'it1@wollogate.edu.et');

        // IT Officer cannot manage staff accounts.
        $this->withHeaders($this->spaHeaders)
            ->getJson('/api/users')
            ->assertForbidden();

        // Change own password.
        $this->withHeaders($this->spaHeaders)
            ->postJson('/api/password/change', [
                'current_password' => 'SecretPass123!',
                'password' => 'NewSecretPass123!',
                'password_confirmation' => 'NewSecretPass123!',
            ])
            ->assertOk();

        $this->assertTrue(Hash::check('NewSecretPass123!', $itUser->fresh()->password));

        $this->withHeaders($this->spaHeaders)
            ->postJson('/api/logout')
            ->assertOk();

        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $itUser->id,
            'action' => 'auth.logout',
        ]);
    }

    public function test_security_officer_and_inactive_users_cannot_log_in_interactively(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $securityRole = Role::where('slug', 'security_officer')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();

        User::factory()->create([
            'role_id' => $securityRole->id,
            'username' => 'gate_guard',
            'password' => Hash::make('GuardPass123!'),
            'is_active' => true,
        ]);

        User::factory()->inactive()->create([
            'role_id' => $itRole->id,
            'username' => 'disabled_it',
            'password' => Hash::make('ItPass123!'),
        ]);

        $this->withHeaders($this->spaHeaders)
            ->postJson('/api/login', [
                'login' => 'gate_guard',
                'password' => 'GuardPass123!',
            ])
            ->assertForbidden();

        $this->withHeaders($this->spaHeaders)
            ->postJson('/api/login', [
                'login' => 'disabled_it',
                'password' => 'ItPass123!',
            ])
            ->assertForbidden();
    }

    public function test_admin_can_manage_staff_and_deactivation_immediately_revokes_access(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $securityRole = Role::where('slug', 'security_officer')->firstOrFail();

        $admin = User::factory()->create([
            'role_id' => $adminRole->id,
            'username' => 'sysadmin',
            'password' => Hash::make('AdminPass123!'),
        ]);

        $this->actingAs($admin);

        // Creating a security_officer interactive login is rejected.
        $this->postJson('/api/users', [
            'name' => 'Gate Person',
            'username' => 'gate_person',
            'email' => 'gate@wollogate.edu.et',
            'role_id' => $securityRole->id,
            'password' => 'Password123!',
            'password_confirmation' => 'Password123!',
        ])->assertStatus(422);

        // Creating an IT Officer succeeds.
        $createResponse = $this->postJson('/api/users', [
            'name' => 'Dawit IT',
            'username' => 'dawit_it',
            'employee_code' => 'EMP-102',
            'email' => 'dawit.it@wollogate.edu.et',
            'role_id' => $itRole->id,
            'password' => 'Password123!',
            'password_confirmation' => 'Password123!',
        ])->assertCreated();

        $staffId = $createResponse->json('user.id');

        // Self-deactivation is blocked.
        $this->patchJson("/api/users/{$admin->id}/deactivate")->assertStatus(422);

        // Deactivate IT Officer and verify DB session rows are cleared.
        DB::table('sessions')->insert([
            'id' => 'fake-session-id-123',
            'user_id' => $staffId,
            'ip_address' => '127.0.0.1',
            'user_agent' => 'TestAgent',
            'payload' => base64_encode('test'),
            'last_activity' => time(),
        ]);

        $this->patchJson("/api/users/{$staffId}/deactivate", [
            'reason' => 'Left university IT team',
        ])
            ->assertOk()
            ->assertJsonPath('user.is_active', false);

        $this->assertDatabaseMissing('sessions', ['id' => 'fake-session-id-123']);

        // Even if an existing session was still open, EnsureStaffIsActive rejects it immediately.
        $staffUser = User::findOrFail($staffId);
        $this->actingAs($staffUser);
        $this->getJson('/api/user')->assertForbidden();

        // Reactivate and reset password as admin.
        $this->actingAs($admin);
        $this->patchJson("/api/users/{$staffId}/reactivate")
            ->assertOk()
            ->assertJsonPath('user.is_active', true);

        $this->postJson("/api/users/{$staffId}/reset-password", [
            'password' => 'ResetPass999!',
            'password_confirmation' => 'ResetPass999!',
        ])->assertOk();

        $this->assertTrue(Hash::check('ResetPass999!', $staffUser->fresh()->password));
    }

    public function test_admin_and_it_officer_can_manage_their_own_profile_and_protected_photo(): void
    {
        Storage::fake('local');
        $this->seed(RolePermissionSeeder::class);

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $securityRole = Role::where('slug', 'security_officer')->firstOrFail();

        $itOfficer = User::factory()->create([
            'role_id' => $itRole->id,
            'name' => 'Initial IT Officer',
            'email' => 'it.profile@wollo.edu.et',
            'phone' => '0911000001',
        ]);

        // Unauthenticated requests cannot access profile routes.
        $this->getJson('/api/profile/photo')->assertUnauthorized();
        $this->putJson('/api/profile', ['name' => 'Nope'])->assertUnauthorized();

        // Security officer cannot use interactive staff profile routes.
        $security = User::factory()->create(['role_id' => $securityRole->id]);
        $this->actingAs($security)->withHeaders($this->spaHeaders);
        $this->putJson('/api/profile', ['name' => 'Blocked'])->assertForbidden();

        // IT Officer can update own name and phone, but cannot change role_id or email via /api/profile.
        $this->app['auth']->forgetGuards();
        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);
        $this->putJson('/api/profile', [
            'name' => 'Dawit IT Officer',
            'phone' => '+251911223344',
            'role_id' => $adminRole->id,
            'email' => 'hacked@wollo.edu.et',
        ])
            ->assertOk()
            ->assertJsonPath('user.name', 'Dawit IT Officer')
            ->assertJsonPath('user.phone', '+251911223344')
            ->assertJsonPath('user.email', 'it.profile@wollo.edu.et')
            ->assertJsonPath('user.role.slug', 'it_officer');

        // Upload protected profile photo.
        $pngBytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        );
        $photo = UploadedFile::fake()->createWithContent('avatar.png', $pngBytes);

        $upload = $this->post('/api/profile/photo', ['photo' => $photo])
            ->assertOk()
            ->assertJsonPath('user.has_photo', true);

        $this->assertStringStartsWith('/api/profile/photo?v=', (string) $upload->json('user.photo_url'));
        $savedPath = $itOfficer->fresh()->photo_path;
        $this->assertNotNull($savedPath);
        Storage::disk('local')->assertExists($savedPath);

        // Streamed photo uses private browser caching (not public, not no-store).
        $photoResponse = $this->get('/api/profile/photo')->assertOk();
        $cacheControl = (string) $photoResponse->headers->get('Cache-Control');
        $this->assertStringContainsString('private', $cacheControl);
        $this->assertStringContainsString('max-age=300', $cacheControl);

        // Remove profile photo cleans up file and resets has_photo.
        $this->deleteJson('/api/profile/photo')
            ->assertOk()
            ->assertJsonPath('user.has_photo', false)
            ->assertJsonPath('user.photo_url', null);

        $this->assertNull($itOfficer->fresh()->photo_path);
        Storage::disk('local')->assertMissing($savedPath);
        $this->getJson('/api/profile/photo')->assertNotFound();
    }
}
