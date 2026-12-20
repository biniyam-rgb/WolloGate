<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ComputerVerificationTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Accept' => 'application/json',
        'Referer' => 'http://localhost:5173',
        'Origin' => 'http://localhost:5173',
    ];

    public function test_it_officer_can_register_computers_and_verify_exit_and_return(): void
    {
        Storage::fake('local');
        $this->seed([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();

        $studentWithoutEmail = Student::create([
            'student_number' => 'WU/1002/15',
            'full_name' => 'Meron Tadesse',
            'email' => null,
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        $pngBytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        );
        $photoPath = Storage::disk('local')->putFile(
            'photos/students',
            UploadedFile::fake()->createWithContent('abebe.png', $pngBytes),
        );

        $studentWithEmail = Student::create([
            'student_number' => 'WU/1001/15',
            'full_name' => 'Abebe Kebede',
            'email' => 'abebe@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
            'photo_path' => $photoPath,
        ]);

        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);

        // Email is required before registering a personal computer.
        $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $studentWithoutEmail->id,
            'serial_number' => 'SN-NOEMAIL-01',
            'brand' => 'HP',
            'model' => 'ProBook',
        ])->assertUnprocessable();

        // Register a personal computer for Abebe.
        $createRes = $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $studentWithEmail->id,
            'serial_number' => 'sn-dell-7788',
            'brand' => 'Dell',
            'model' => 'Latitude 5420',
            'computer_type' => 'laptop',
        ])
            ->assertCreated()
            ->assertJsonPath('computer.serial_number', 'SN-DELL-7788')
            ->assertJsonPath('computer.current_movement_state', 'no_recorded_exit');

        $computerId = $createRes->json('computer.id');

        // Active duplicate serial number must be rejected.
        $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $studentWithEmail->id,
            'serial_number' => 'SN-DELL-7788',
            'brand' => 'Dell',
            'model' => 'Latitude 5420',
        ])->assertUnprocessable();

        // IT Officer looks up serial for verification and gets owner photo URL.
        $this->postJson('/api/computer-verifications/lookup', [
            'query' => 'sn-dell-7788',
        ])
            ->assertOk()
            ->assertJsonPath('found', true)
            ->assertJsonPath('computer.id', $computerId)
            ->assertJsonPath('computer.owner.has_photo', true)
            ->assertJsonPath('computer.owner.photo_url', "/api/students/{$studentWithEmail->id}/photo");

        // IT Officer verifies exit at Main Gate -> officer_id recorded cleanly.
        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-DELL-7788',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])
            ->assertCreated()
            ->assertJsonPath('movement.is_valid_movement', true)
            ->assertJsonPath('movement.officer.id', $itOfficer->id);

        // Lookup reflects outside state before return, then returned after return.
        $this->postJson('/api/computer-verifications/lookup', [
            'query' => 'SN-DELL-7788',
        ])
            ->assertOk()
            ->assertJsonPath('computer.current_movement_state', 'recorded_outside');

        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-DELL-7788',
            'computer_id' => $computerId,
            'movement_type' => 'return',
            'verification_result' => 'verified',
        ])->assertCreated();

        $this->postJson('/api/computer-verifications/lookup', [
            'query' => 'SN-DELL-7788',
        ])
            ->assertOk()
            ->assertJsonPath('computer.current_movement_state', 'recorded_returned');

        // Deactivate computer and verify same serial can be re-registered while history remains.
        $this->patchJson("/api/computers/{$computerId}/deactivate", [
            'reason' => 'Graduated',
        ])
            ->assertOk()
            ->assertJsonPath('computer.status', 'inactive');

        $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $studentWithEmail->id,
            'serial_number' => 'SN-DELL-7788',
            'brand' => 'Dell',
            'model' => 'Latitude 5420',
        ])->assertCreated();

        $this->getJson("/api/computers/{$computerId}/movements")
            ->assertOk()
            ->assertJsonCount(2, 'movements');
    }

    public function test_unauthenticated_users_cannot_access_it_computer_verification_routes(): void
    {
        $this->getJson('/api/computers')->assertUnauthorized();
        $this->postJson('/api/computer-verifications/lookup', [
            'query' => 'SN-TEST-01',
        ])->assertUnauthorized();
        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => 1,
            'scanned_serial' => 'SN-TEST-01',
            'movement_type' => 'exit',
            'verification_result' => 'not_registered',
        ])->assertUnauthorized();
    }
}
