<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CheckpointManagementTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Accept' => 'application/json',
        'Referer' => 'http://localhost:5173',
        'Origin' => 'http://localhost:5173',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::create(2026, 12, 24, 14, 0, 0, 'Africa/Addis_Ababa'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_admin_can_create_edit_deactivate_and_reactivate_checkpoints(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);

        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        // Create Main Gate and North Gate checkpoints.
        $mainResponse = $this->postJson('/api/checkpoints', [
            'code' => 'main-gate',
            'name' => 'Main Gate',
            'location' => 'Main Campus Entrance',
            'type' => 'main_gate',
        ])
            ->assertCreated()
            ->assertJsonPath('checkpoint.code', 'MAIN-GATE')
            ->assertJsonPath('checkpoint.is_active', true);

        $northResponse = $this->postJson('/api/checkpoints', [
            'code' => 'NORTH-GATE',
            'name' => 'North Gate',
            'location' => 'North Campus Entrance',
            'type' => 'pedestrian_gate',
        ])->assertCreated();

        $mainId = $mainResponse->json('checkpoint.id');
        $northId = $northResponse->json('checkpoint.id');

        // Edit checkpoint details.
        $this->putJson("/api/checkpoints/{$northId}", [
            'name' => 'North Pedestrian Gate',
            'location' => 'North Dormitory Road',
        ])
            ->assertOk()
            ->assertJsonPath('checkpoint.name', 'North Pedestrian Gate');

        // Public selector lists both active checkpoints.
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/checkpoint/options')
            ->assertOk()
            ->assertJsonCount(2, 'checkpoints');

        // Admin deactivates North Gate; selector hides it while admin list retains it.
        $this->actingAs($admin)->withHeaders($this->spaHeaders);
        $this->patchJson("/api/checkpoints/{$northId}/deactivate")
            ->assertOk()
            ->assertJsonPath('checkpoint.is_active', false);

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/checkpoint/options')
            ->assertOk()
            ->assertJsonCount(1, 'checkpoints')
            ->assertJsonPath('checkpoints.0.id', $mainId);

        // Admin reactivates North Gate; selector shows it again.
        $this->actingAs($admin)->withHeaders($this->spaHeaders);
        $this->patchJson("/api/checkpoints/{$northId}/reactivate")
            ->assertOk()
            ->assertJsonPath('checkpoint.is_active', true);

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/checkpoint/options')
            ->assertOk()
            ->assertJsonCount(2, 'checkpoints');
    }

    public function test_non_admin_and_unauthenticated_users_cannot_manage_checkpoints(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'SOUTH-GATE',
            'name' => 'South Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        // Unauthenticated requests are rejected.
        $this->getJson('/api/checkpoints')->assertUnauthorized();
        $this->postJson('/api/checkpoints', [
            'code' => 'NEW-GATE',
            'name' => 'New Gate',
            'type' => 'main_gate',
        ])->assertUnauthorized();

        // IT Officer cannot access admin checkpoint management.
        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/checkpoints')
            ->assertForbidden();

        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->patchJson("/api/checkpoints/{$checkpoint->id}/deactivate")
            ->assertForbidden();
    }

    public function test_deactivating_checkpoint_preserves_historical_student_entries(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();

        $checkpoint = Checkpoint::create([
            'code' => 'WEST-GATE',
            'name' => 'West Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $student = Student::create([
            'student_number' => 'WU/3001/16',
            'full_name' => 'Selamawit Bekele',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
            'is_temporary' => false,
        ]);

        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_value' => 'WU/3001/16',
            'extracted_student_number' => 'WU/3001/16',
            'student_id' => $student->id,
            'method' => 'barcode',
            'decision' => 'allow',
        ])->assertCreated();

        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->patchJson("/api/checkpoints/{$checkpoint->id}/deactivate")
            ->assertOk();

        // Historical entry record remains untouched in database.
        $this->assertDatabaseHas('student_verifications', [
            'student_id' => $student->id,
            'checkpoint_id' => $checkpoint->id,
            'result' => 'entry_allowed',
            'direction' => 'entry',
        ]);
    }
}
