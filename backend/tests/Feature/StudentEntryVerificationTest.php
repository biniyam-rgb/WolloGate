<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\Student;
use Carbon\Carbon;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class StudentEntryVerificationTest extends TestCase
{
    use RefreshDatabase;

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

    public function test_checkpoint_selection_supports_barcode_or_manual_lookup_photo_and_allow_or_reject(): void
    {
        Storage::fake('local');
        $this->seed([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $mainGate = Checkpoint::create([
            'code' => 'MG-01',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $northGate = Checkpoint::create([
            'code' => 'NG-01',
            'name' => 'North Gate',
            'type' => 'pedestrian_gate',
            'is_active' => true,
        ]);

        $pngBytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        );
        Storage::disk('local')->put('photos/students/abebe.png', $pngBytes);

        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();
        $suspendedStatus = AcademicStatus::where('code', 'suspended')->firstOrFail();

        $activeStudent = Student::create([
            'student_number' => 'WU/1001/15',
            'full_name' => 'Abebe Kebede',
            'department' => 'Computer Science',
            'faculty_college' => 'Technology',
            'program' => 'BSc',
            'year_batch' => '3rd Year',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
            'photo_path' => 'photos/students/abebe.png',
            'is_temporary' => false,
            'data_source' => 'excel_import',
        ]);

        $suspendedStudent = Student::create([
            'student_number' => 'WU/2210/14',
            'full_name' => 'Kebede Alemu',
            'department' => 'Civil Engineering',
            'academic_status_id' => $suspendedStatus->id,
            'academic_status' => 'suspended',
            'is_temporary' => false,
            'data_source' => 'excel_import',
        ]);

        // 1. Barcode scan matches student ID directly, indicates eligible + photo URL.
        $lookupBarcode = $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $mainGate->id,
            'query' => 'WU/1001/15',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('found', true)
            ->assertJsonPath('is_eligible', true)
            ->assertJsonPath('has_photo', true)
            ->assertJsonPath('student.student_number', 'WU/1001/15')
            ->assertJsonPath('checkpoint.code', 'MG-01');

        $photoUrl = $lookupBarcode->json('student.photo_url');
        $this->get($photoUrl)->assertOk();

        // 2. Manual search applies the exact same eligibility rules for suspended student.
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $mainGate->id,
            'query' => 'wu/2210/14',
            'method' => 'manual_search',
        ])
            ->assertOk()
            ->assertJsonPath('found', true)
            ->assertJsonPath('is_eligible', false)
            ->assertJsonPath('eligibility', 'suspended')
            ->assertJsonPath('student.id', $suspendedStudent->id);

        // 3. Unknown student does not auto-create a student record.
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $mainGate->id,
            'query' => 'WU/9999/99',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('found', false)
            ->assertJsonPath('eligibility', 'not_found');

        $this->assertDatabaseCount('students', 2);

        // 4. Record Allow Entry — server strictly enforces entry-only student verification.
        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $mainGate->id,
            'scanned_value' => 'WU-ID:WU/1001/15',
            'extracted_student_number' => 'WU/1001/15',
            'student_id' => $activeStudent->id,
            'method' => 'barcode',
            'decision' => 'allow',
            'direction' => 'exit',
            'verification_type' => 'computer',
        ])
            ->assertCreated()
            ->assertJsonPath('verification.result', 'entry_allowed')
            ->assertJsonPath('verification.direction', 'entry')
            ->assertJsonPath('verification.verification_type', 'student')
            ->assertJsonPath('verification.checkpoint.code', 'MG-01');

        // 5. Authorization rules block Allow Entry for suspended or not-found students.
        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $northGate->id,
            'scanned_value' => 'WU/2210/14',
            'extracted_student_number' => 'WU/2210/14',
            'student_id' => $suspendedStudent->id,
            'method' => 'manual_search',
            'decision' => 'allow',
        ])->assertUnprocessable();

        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $northGate->id,
            'scanned_value' => 'WU/9999/99',
            'extracted_student_number' => 'WU/9999/99',
            'student_id' => null,
            'method' => 'barcode',
            'decision' => 'allow',
        ])->assertUnprocessable();

        // Reject Entry records cleanly on North Gate.
        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $northGate->id,
            'scanned_value' => 'WU/2210/14',
            'extracted_student_number' => 'WU/2210/14',
            'student_id' => $suspendedStudent->id,
            'method' => 'manual_search',
            'decision' => 'reject',
            'reason' => 'Suspended student attempted campus entry.',
        ])
            ->assertCreated()
            ->assertJsonPath('verification.result', 'entry_denied')
            ->assertJsonPath('verification.method', 'manual_search')
            ->assertJsonPath('verification.checkpoint.code', 'NG-01');

        $this->assertDatabaseHas('student_verifications', [
            'student_id' => $activeStudent->id,
            'checkpoint_id' => $mainGate->id,
            'officer_id' => null,
            'verification_type' => 'student',
            'direction' => 'entry',
            'method' => 'barcode',
            'result' => 'entry_allowed',
        ]);

        // 6. Recent history is scoped to the requested selected checkpoint.
        $this->getJson("/api/checkpoint/student-verifications/recent?checkpoint_id={$mainGate->id}")
            ->assertOk()
            ->assertJsonCount(1, 'verifications')
            ->assertJsonPath('verifications.0.student_number', 'WU/1001/15');

        $this->getJson("/api/checkpoint/student-verifications/recent?checkpoint_id={$northGate->id}")
            ->assertOk()
            ->assertJsonCount(1, 'verifications')
            ->assertJsonPath('verifications.0.student_number', 'WU/2210/14');
    }

    public function test_verification_requires_active_checkpoint_selection_and_remains_isolated_from_staff_routes(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);

        $inactiveGate = Checkpoint::create([
            'code' => 'OLD-GATE',
            'name' => 'Old Gate',
            'type' => 'main_gate',
            'is_active' => false,
            'deactivated_at' => now(),
        ]);

        // Missing checkpoint selection is rejected.
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'query' => 'WU/1001/15',
            'method' => 'barcode',
        ])->assertUnprocessable();

        $this->postJson('/api/checkpoint/student-verifications', [
            'scanned_value' => 'WU/1001/15',
            'method' => 'barcode',
            'decision' => 'reject',
        ])->assertUnprocessable();

        $this->getJson('/api/checkpoint/student-verifications/recent')
            ->assertUnprocessable();

        // Inactive checkpoint is also rejected.
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $inactiveGate->id,
            'query' => 'WU/1001/15',
            'method' => 'barcode',
        ])->assertUnprocessable();

        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $inactiveGate->id,
            'scanned_value' => 'WU/1001/15',
            'method' => 'barcode',
            'decision' => 'reject',
        ])->assertUnprocessable();

        $this->getJson("/api/checkpoint/student-verifications/recent?checkpoint_id={$inactiveGate->id}")
            ->assertUnprocessable();

        // Checkpoint operations never grant access to staff/admin routes.
        $this->getJson('/api/user')->assertUnauthorized();
        $this->getJson('/api/users')->assertUnauthorized();
        $this->getJson('/api/students')->assertUnauthorized();
        $this->getJson('/api/checkpoints')->assertUnauthorized();
    }
}
