<?php

namespace Tests\Feature;

use App\Models\Checkpoint;
use App\Models\CheckpointDevice;
use App\Models\Computer;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;
use Tests\TestCase;

class StudentAndImportTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Origin' => 'http://localhost:5173',
        'Referer' => 'http://localhost:5173/',
        'Accept' => 'application/json',
    ];

    public function test_admin_and_it_officer_can_manage_students_staff_members_and_protected_photos(): void
    {
        Storage::fake('local');
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);

        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);

        // Create temporary student record (allowed for IT Officer).
        $createStudent = $this->postJson('/api/students', [
            'student_number' => 'WU/TEMP/001',
            'full_name' => 'Hanna Bekele',
            'email' => 'hanna@wollo.edu.et',
            'department' => 'Software Engineering',
            'is_temporary' => true,
        ])
            ->assertCreated()
            ->assertJsonPath('student.is_temporary', true)
            ->assertJsonPath('student.academic_status', 'pending_verification');

        $studentId = $createStudent->json('student.id');

        // Upload protected photo (tiny valid 1x1 PNG).
        $pngBytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        );
        $photoFile = UploadedFile::fake()->createWithContent('student.png', $pngBytes);

        $this->post('/api/students/'.$studentId.'/photo', ['photo' => $photoFile])
            ->assertOk()
            ->assertJsonPath('student.has_photo', true)
            ->assertJsonPath('student.photo_url', "/api/students/{$studentId}/photo");

        // Authenticated IT Officer can fetch the photo.
        $this->get("/api/students/{$studentId}/photo")
            ->assertOk();

        // Update status and verify StudentStatusHistory is recorded.
        $this->putJson("/api/students/{$studentId}", [
            'academic_status' => 'suspended',
            'reason' => 'Disciplinary review',
        ])
            ->assertOk()
            ->assertJsonPath('student.academic_status', 'suspended');

        $this->getJson("/api/students/{$studentId}/history")
            ->assertOk()
            ->assertJsonCount(2, 'status_history')
            ->assertJsonPath('status_history.0.new_status', 'suspended');

        // Staff owner record creation + photo upload.
        $staffCreate = $this->postJson('/api/staff-members', [
            'staff_number' => 'STF-100',
            'full_name' => 'Dr. Solomon Tadesse',
            'email' => 'solomon@wollo.edu.et',
            'department' => 'Computer Science',
            'job_title' => 'Lecturer',
        ])->assertCreated();

        $staffMemberId = $staffCreate->json('staff_member.id');
        $staffPhoto = UploadedFile::fake()->createWithContent('staff.png', $pngBytes);

        $this->post("/api/staff-members/{$staffMemberId}/photo", ['photo' => $staffPhoto])
            ->assertOk()
            ->assertJsonPath('staff_member.has_photo', true);

        $this->get("/api/staff-members/{$staffMemberId}/photo")->assertOk();

        // Unauthenticated requests & checkpoint devices cannot access staff-only student photo endpoints.
        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);
        $token = 'wg_dev_test_photo_block_001';
        CheckpointDevice::create([
            'device_code' => 'DEVICE-001',
            'name' => 'Main Gate Kiosk',
            'checkpoint_id' => $checkpoint->id,
            'token_hash' => CheckpointDevice::hashToken($token),
            'is_active' => true,
        ]);

        $this->app['auth']->forgetGuards();
        $this->withHeader('X-Device-Token', $token)
            ->getJson("/api/students/{$studentId}/photo")
            ->assertUnauthorized();
    }

    public function test_admin_can_preview_confirm_xlsx_import_reconcile_temporary_students_and_log_errors(): void
    {
        Storage::fake('local');
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        // IT Officer without assigned import permission cannot import.
        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/imports/students')
            ->assertForbidden();

        // Create a temporary student with a registered laptop to verify reconciliation keeps computer linked.
        $tempStudent = Student::create([
            'student_number' => 'WU/1002/16',
            'full_name' => 'Temporary Name',
            'email' => 'temp1002@wollo.edu.et',
            'academic_status' => 'pending_verification',
            'is_temporary' => true,
            'data_source' => 'manual_temporary',
        ]);

        $computer = Computer::create([
            'registration_code' => 'WG-PC-9001',
            'serial_number' => 'SN-RECON-001',
            'brand' => 'HP',
            'model' => 'ProBook 450',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $tempStudent->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => now(),
            'status' => 'active',
        ]);

        // Build a real .xlsx file containing valid, duplicate, invalid-email, and unknown-status rows.
        $xlsxPath = sys_get_temp_dir().'/wologate_test_import_'.uniqid('', true).'.xlsx';
        $writer = new Writer();
        $writer->openToFile($xlsxPath);
        $writer->addRow(Row::fromValues([
            'student_id',
            'full_name',
            'email',
            'department',
            'college',
            'program',
            'academic_year',
            'academic_status',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/1001/16',
            'Abebe Kebede',
            'abebe@wollo.edu.et',
            'Computer Science',
            'Informatics',
            'BSc',
            '3rd Year',
            'Active',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/1002/16',
            'Mekdes Girma',
            '',
            'Information Systems',
            'Informatics',
            'BSc',
            '2nd Year',
            'Active',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/1001/16',
            'Duplicate Row',
            'dup@wollo.edu.et',
            'CS',
            'Informatics',
            'BSc',
            '3rd Year',
            'Active',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/1003/16',
            'Bad Email User',
            'not-an-email',
            'CS',
            'Informatics',
            'BSc',
            '1st Year',
            'Active',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/1004/16',
            'Unknown Status User',
            'unknown@wollo.edu.et',
            'CS',
            'Informatics',
            'BSc',
            '1st Year',
            'Expelled_Unknown',
        ]));
        $writer->close();

        $uploadedXlsx = new UploadedFile(
            $xlsxPath,
            'students.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            null,
            true
        );

        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        $previewResponse = $this->post('/api/imports/students/preview', [
            'file' => $uploadedXlsx,
        ])->assertOk();

        $importId = $previewResponse->json('import.id');
        $previewResponse
            ->assertJsonPath('summary.total_rows', 5)
            ->assertJsonPath('summary.valid_rows', 2)
            ->assertJsonPath('summary.new_count', 1)
            ->assertJsonPath('summary.reconcile_count', 1)
            ->assertJsonPath('summary.error_count', 3);

        // Confirm import commits valid rows and reconciles the temporary student.
        $this->postJson("/api/imports/students/{$importId}/confirm")
            ->assertOk()
            ->assertJsonPath('import.status', 'completed_with_errors')
            ->assertJsonPath('import.created_count', 1)
            ->assertJsonPath('import.updated_count', 1)
            ->assertJsonPath('reconciled_count', 1);

        // Confirming twice is blocked.
        $this->postJson("/api/imports/students/{$importId}/confirm")->assertUnprocessable();

        $reconciled = $tempStudent->fresh();
        $this->assertFalse($reconciled->is_temporary);
        $this->assertSame('Mekdes Girma', $reconciled->full_name);
        // Existing email preserved when import cell was blank.
        $this->assertSame('temp1002@wollo.edu.et', $reconciled->email);
        $this->assertSame('active', $reconciled->academic_status);
        $this->assertSame($reconciled->id, $computer->fresh()->student_id);

        $this->assertDatabaseHas('data_reconciliation_logs', [
            'data_import_id' => $importId,
            'official_student_id' => $reconciled->id,
            'match_status' => 'matched_auto',
        ]);

        $this->getJson("/api/imports/students/{$importId}/errors")
            ->assertOk()
            ->assertJsonPath('error_count', 3);

        @unlink($xlsxPath);
    }

    public function test_manual_reconciliation_merges_temporary_student_and_moves_computers(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $temp = Student::create([
            'student_number' => 'TEMP-WU-99',
            'full_name' => 'Yohannes Temp',
            'email' => 'yohannes@wollo.edu.et',
            'academic_status' => 'pending_verification',
            'is_temporary' => true,
            'data_source' => 'manual_temporary',
        ]);

        $official = Student::create([
            'student_number' => 'WU/5050/16',
            'full_name' => 'Yohannes Tesfaye',
            'academic_status' => 'active',
            'is_temporary' => false,
            'data_source' => 'excel_import',
        ]);

        $computer = Computer::create([
            'registration_code' => 'WG-PC-9901',
            'serial_number' => 'SN-MERGE-01',
            'brand' => 'Lenovo',
            'model' => 'ThinkPad E14',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $temp->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => now(),
            'status' => 'active',
        ]);

        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->postJson('/api/reconciliation/review', [
                'record_type' => 'student',
                'action' => 'merge',
                'temporary_id' => $temp->id,
                'official_id' => $official->id,
                'notes' => 'Matched student card to official record.',
            ])
            ->assertOk();

        $this->assertSame($official->id, $computer->fresh()->student_id);
        $this->assertSame('yohannes@wollo.edu.et', $official->fresh()->email);
        $this->assertFalse($temp->fresh()->is_temporary);
        $this->assertDatabaseHas('data_reconciliation_logs', [
            'temporary_student_id' => $temp->id,
            'official_student_id' => $official->id,
            'match_status' => 'resolved_manual',
        ]);
    }
}
