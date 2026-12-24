<?php

namespace Tests\Feature;

use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\DataImport;
use App\Models\Role;
use App\Models\Student;
use App\Models\StudentVerification;
use App\Models\User;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;
use Tests\TestCase;
use ZipArchive;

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

        // Temporary student records are disabled.
        $this->postJson('/api/students', [
            'student_number' => 'WU/TEMP/001',
            'full_name' => 'Blocked Temp Student',
            'is_temporary' => true,
        ])->assertUnprocessable();

        // Create official student record (allowed for IT Officer tests; Excel import is primary flow).
        $createStudent = $this->postJson('/api/students', [
            'student_number' => 'WU/OFF/001',
            'full_name' => 'Hanna Bekele',
            'email' => 'hanna@wollo.edu.et',
            'department' => 'Software Engineering',
            'is_temporary' => false,
        ])
            ->assertCreated()
            ->assertJsonPath('student.is_temporary', false)
            ->assertJsonPath('student.academic_status', 'active');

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

        // Staff laptop owner endpoints are removed (system focuses on students only).
        $this->getJson('/api/staff-members')->assertNotFound();
        $this->postJson('/api/staff-members', [
            'staff_number' => 'STF-100',
            'full_name' => 'Dr. Solomon Tadesse',
            'email' => 'solomon@wollo.edu.et',
        ])->assertNotFound();

        // Staff-owned computers cannot be registered.
        $this->postJson('/api/computers', [
            'owner_type' => 'staff',
            'serial_number' => 'SN-STAFF-BLOCK',
            'brand' => 'Dell',
            'model' => 'Latitude',
        ])->assertUnprocessable();

        // Unauthenticated requests cannot access staff-only student photo endpoints.
        $this->app['auth']->forgetGuards();
        $this->getJson("/api/students/{$studentId}/photo")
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

    public function test_reconciliation_endpoints_are_removed(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/reconciliation')
            ->assertNotFound();

        $this->postJson('/api/reconciliation/review', [
            'record_type' => 'student',
            'action' => 'merge',
            'temporary_id' => 1,
            'official_id' => 2,
        ])->assertNotFound();
    }

    public function test_excel_import_extracts_embedded_student_photos_barcodes_and_all_fields(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);
        Storage::fake('local');

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $securityRole = Role::where('slug', 'security_officer')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $security = User::factory()->create(['role_id' => $securityRole->id]);

        $barcodePng = $this->makeTestPng(4, 4, [15, 23, 42]);
        $studentPhotoPng = $this->makeTestPng(6, 8, [34, 139, 34]);

        $xlsxPath = sys_get_temp_dir().'/wologate_embedded_import_'.uniqid().'.xlsx';
        $writer = new Writer();
        $writer->openToFile($xlsxPath);
        $writer->addRow(Row::fromValues([
            'Student ID',
            'Full Name',
            'Email',
            'Phone',
            'Department',
            'College',
            'Program',
            'Year',
            'Status',
            'Barcode',
            'Barcode Value',
            'Student Photo',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/8801/16',
            'Abebe Kebede',
            'abebe.8801@wollo.edu.et',
            '+251911001122',
            'Software Engineering',
            'College of Informatics',
            'BSc',
            '2',
            'Active',
            '',
            'WU/8801/16',
            '',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/8802/16',
            'Mismatch Barcode Student',
            'mismatch@wollo.edu.et',
            '+251911001133',
            'Computer Science',
            'College of Informatics',
            'BSc',
            '3',
            'Active',
            '',
            'WRONG-ID-999',
            '',
        ]));
        $writer->close();

        // Inject embedded images into Col 9 (Barcode, rId1) and Col 11 (Student Photo, rId2) on Row 2 (0-based row 1).
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($xlsxPath) === true);
        $zip->addFromString('xl/media/barcode1.png', $barcodePng);
        $zip->addFromString('xl/media/photo1.png', $studentPhotoPng);
        $zip->addFromString('xl/drawings/drawing1.xml', <<<'XML'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:to><xdr:col>9</xdr:col><xdr:colOff>100000</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>100000</xdr:rowOff></xdr:to>
    <xdr:pic>
      <xdr:nvPicPr><xdr:cNvPr id="1" name="Barcode"/><xdr:cNvPicPr/></xdr:nvPicPr>
      <xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
      <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100000" cy="100000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from><xdr:col>11</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:to><xdr:col>11</xdr:col><xdr:colOff>100000</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>100000</xdr:rowOff></xdr:to>
    <xdr:pic>
      <xdr:nvPicPr><xdr:cNvPr id="2" name="StudentPhoto"/><xdr:cNvPicPr/></xdr:nvPicPr>
      <xdr:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
      <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100000" cy="100000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>
XML);
        $zip->addFromString('xl/drawings/_rels/drawing1.xml.rels', <<<'XML'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/barcode1.png"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/photo1.png"/>
</Relationships>
XML);
        $sheetRels = $zip->getFromName('xl/worksheets/_rels/sheet1.xml.rels')
            ?: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
        $sheetRels = str_replace(
            '</Relationships>',
            '<Relationship Id="rIdDrawing1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>',
            $sheetRels
        );
        $zip->addFromString('xl/worksheets/_rels/sheet1.xml.rels', $sheetRels);
        $sheetXml = (string) $zip->getFromName('xl/worksheets/sheet1.xml');
        $sheetXml = str_contains($sheetXml, '<legacyDrawing')
            ? str_replace('<legacyDrawing', '<drawing r:id="rIdDrawing1"/><legacyDrawing', $sheetXml)
            : str_replace('</worksheet>', '<drawing r:id="rIdDrawing1"/></worksheet>', $sheetXml);
        $zip->addFromString('xl/worksheets/sheet1.xml', $sheetXml);
        $zip->close();

        $file = new UploadedFile(
            $xlsxPath,
            'embedded_students.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            null,
            true,
        );

        $preview = $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->post('/api/imports/students/preview', ['file' => $file])
            ->assertOk()
            ->assertJsonPath('summary.total_rows', 2)
            ->assertJsonPath('summary.valid_rows', 1)
            ->assertJsonPath('summary.error_count', 1)
            ->assertJsonPath('preview_rows.0.student_number', 'WU/8801/16')
            ->assertJsonPath('preview_rows.0.phone', '+251911001122')
            ->assertJsonPath('preview_rows.0.department', 'Software Engineering')
            ->assertJsonPath('preview_rows.0.faculty_college', 'College of Informatics')
            ->assertJsonPath('preview_rows.0.program', 'BSc')
            ->assertJsonPath('preview_rows.0.year_batch', '2')
            ->assertJsonPath('preview_rows.0.barcode_value', 'WU/8801/16')
            ->assertJsonPath('preview_rows.0.has_barcode_image', true)
            ->assertJsonPath('preview_rows.0.has_photo', true)
            ->assertJsonPath('preview_rows.0.photo_source', 'embedded_excel');

        $this->assertStringContainsString('does not match Student ID', $preview->json('errors.0.error'));
        $importId = $preview->json('import.id');

        $this->get("/api/imports/students/{$importId}/preview-photo/2")->assertOk();

        $this->actingAs($security)
            ->withHeaders($this->spaHeaders)
            ->get("/api/imports/students/{$importId}/preview-photo/2")
            ->assertForbidden();

        $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->postJson("/api/imports/students/{$importId}/confirm")
            ->assertOk()
            ->assertJsonPath('import.created_count', 1)
            ->assertJsonPath('photos_imported_count', 1);

        $student = Student::where('student_number', 'WU/8801/16')->firstOrFail();
        $this->assertSame('+251911001122', $student->phone);
        $this->assertSame('College of Informatics', $student->faculty_college);
        $this->assertSame('BSc', $student->program);
        $this->assertSame('2', $student->year_batch);
        $this->assertNotNull($student->photo_path);
        Storage::disk('local')->assertExists($student->photo_path);

        // Verify the saved photo is the 6x8 student portrait, NOT the 4x4 barcode image.
        $savedInfo = getimagesizefromstring(Storage::disk('local')->get($student->photo_path));
        $this->assertIsArray($savedInfo);
        $this->assertSame(6, $savedInfo[0]);
        $this->assertSame(8, $savedInfo[1]);

        $this->get("/api/students/{$student->id}/photo")->assertOk();
        $this->assertEmpty(Storage::disk('local')->files("imports/previews/{$importId}"));

        @unlink($xlsxPath);
    }

    public function test_admin_can_view_imported_students_but_cannot_edit_delete_or_change_student_photos(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);
        Storage::fake('local');

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'MG-DEL',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $xlsxPath = sys_get_temp_dir().'/wologate_delete_test_'.uniqid().'.xlsx';
        $writer = new Writer();
        $writer->openToFile($xlsxPath);
        $writer->addRow(Row::fromValues(['student_id', 'full_name', 'department', 'academic_status']));
        $writer->addRow(Row::fromValues(['WU/9101/16', 'Scanned Imported Student', 'Computer Science', 'Active']));
        $writer->addRow(Row::fromValues(['WU/9102/16', 'Unused Imported Student', 'Software Engineering', 'Active']));
        $writer->close();

        $file = new UploadedFile(
            $xlsxPath,
            'cleanup_students.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            null,
            true,
        );

        $preview = $this->actingAs($admin)
            ->withHeaders($this->spaHeaders)
            ->post('/api/imports/students/preview', ['file' => $file])
            ->assertOk();

        $importId = $preview->json('import.id');
        $this->postJson("/api/imports/students/{$importId}/confirm")
            ->assertOk()
            ->assertJsonPath('import.created_count', 2);

        $scannedStudent = Student::where('student_number', 'WU/9101/16')->firstOrFail();
        $unusedStudent = Student::where('student_number', 'WU/9102/16')->firstOrFail();

        // Filter /students by data_source & data_import_id, and fetch per-import student list.
        $this->getJson("/api/students?data_source=excel_import&data_import_id={$importId}")
            ->assertOk()
            ->assertJsonCount(2, 'students');

        $this->getJson("/api/imports/students/{$importId}/students")
            ->assertOk()
            ->assertJsonCount(2, 'students')
            ->assertJsonPath('students.0.import_action', 'created');

        // Give WU/9101/16 a campus verification scan.
        StudentVerification::create([
            'student_id' => $scannedStudent->id,
            'scanned_value' => 'WU/9101/16',
            'extracted_student_number' => 'WU/9101/16',
            'checkpoint_id' => $checkpoint->id,
            'verified_at' => now(),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);

        // IT Officer cannot delete students or import batches.
        $this->app['auth']->forgetGuards();
        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);
        $this->deleteJson("/api/students/{$unusedStudent->id}")->assertForbidden();
        $this->deleteJson("/api/imports/students/{$importId}")->assertForbidden();

        // Admin can view full student details, but cannot edit, change photo, or delete student records.
        $this->app['auth']->forgetGuards();
        $this->actingAs($admin)->withHeaders($this->spaHeaders);
        $this->getJson("/api/students/{$scannedStudent->id}")
            ->assertOk()
            ->assertJsonPath('student.student_number', 'WU/9101/16')
            ->assertJsonCount(1, 'recent_verifications')
            ->assertJsonCount(1, 'status_history')
            ->assertJsonPath('status_history.0.data_import.id', $importId)
            ->assertJsonCount(0, 'computers');

        $this->putJson("/api/students/{$unusedStudent->id}", [
            'full_name' => 'Tampered Name',
        ])->assertForbidden();
        $this->assertSame('Unused Imported Student', $unusedStudent->fresh()->full_name);

        $photoFile = UploadedFile::fake()->createWithContent(
            'photo.png',
            $this->makeTestPng(4, 4, [20, 40, 80])
        );
        $this->post("/api/students/{$unusedStudent->id}/photo", ['photo' => $photoFile])
            ->assertForbidden();
        $this->assertNull($unusedStudent->fresh()->photo_path);

        $this->deleteJson("/api/students/{$scannedStudent->id}")->assertForbidden();
        $this->deleteJson("/api/students/{$unusedStudent->id}")->assertForbidden();
        $this->assertDatabaseHas('students', ['id' => $unusedStudent->id]);

        // Deleting an import batch with delete_students=1 is forbidden so student records cannot be removed.
        $this->deleteJson("/api/imports/students/{$importId}?delete_students=1")->assertForbidden();
        $this->assertDatabaseHas('students', ['id' => $unusedStudent->id]);
        $this->assertDatabaseHas('data_imports', ['id' => $importId]);

        // Admin can still remove the batch history record while preserving all student records.
        $this->deleteJson("/api/imports/students/{$importId}")
            ->assertOk()
            ->assertJsonPath('deleted_students_count', 0);

        $this->assertNull(DataImport::find($importId));
        $this->assertDatabaseHas('students', ['student_number' => 'WU/9101/16']);
        $this->assertDatabaseHas('students', ['student_number' => 'WU/9102/16']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'import.students_deleted', 'user_id' => $admin->id]);

        @unlink($xlsxPath);
    }

    public function test_student_import_progress_tracking_and_access_control(): void
    {
        Storage::fake('local');
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        // Unprivileged staff cannot inspect import progress.
        $this->actingAs($itOfficer)
            ->withHeaders($this->spaHeaders)
            ->getJson('/api/imports/students/progress/imp_test_12345')
            ->assertForbidden();

        // Admin gets 422 for invalid progress key and 404 for unknown key.
        $this->actingAs($admin)->withHeaders($this->spaHeaders);
        $this->getJson('/api/imports/students/progress/bad')->assertUnprocessable();
        $this->getJson('/api/imports/students/progress/imp_unknown_12345')->assertNotFound();

        $xlsxPath = sys_get_temp_dir().'/wologate_progress_'.uniqid('', true).'.xlsx';
        $writer = new Writer();
        $writer->openToFile($xlsxPath);
        $writer->addRow(Row::fromValues(['student_id', 'full_name', 'department', 'academic_status']));
        $writer->addRow(Row::fromValues(['WU/9201/16', 'Progress Student One', 'Computer Science', 'Active']));
        $writer->addRow(Row::fromValues(['WU/9202/16', 'Progress Student Two', 'Software Engineering', 'Active']));
        $writer->close();

        $file = new UploadedFile(
            $xlsxPath,
            'progress.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            null,
            true,
        );

        $previewKey = 'imp_preview_progress_01';
        $previewRes = $this->post('/api/imports/students/preview', [
            'file' => $file,
            'progress_key' => $previewKey,
        ])->assertOk();

        $this->getJson("/api/imports/students/progress/{$previewKey}")
            ->assertOk()
            ->assertJsonPath('progress.step', 'validated')
            ->assertJsonPath('progress.status', 'completed')
            ->assertJsonPath('progress.processed', 2)
            ->assertJsonPath('progress.total', 2)
            ->assertJsonPath('progress.percent', 100);

        $importId = $previewRes->json('import.id');
        $confirmKey = 'imp_confirm_progress_01';
        $this->postJson("/api/imports/students/{$importId}/confirm", [
            'progress_key' => $confirmKey,
        ])->assertOk();

        $this->getJson("/api/imports/students/progress/{$confirmKey}")
            ->assertOk()
            ->assertJsonPath('progress.step', 'completed')
            ->assertJsonPath('progress.status', 'completed')
            ->assertJsonPath('progress.processed', 2)
            ->assertJsonPath('progress.total', 2)
            ->assertJsonPath('progress.percent', 100)
            ->assertJsonPath('progress.message', 'Imported 2 of 2 rows');

        @unlink($xlsxPath);
    }

    private function makeTestPng(int $width, int $height, array $rgb): string
    {
        $pixel = pack('C3', $rgb[0], $rgb[1], $rgb[2]);
        $row = "\x00".str_repeat($pixel, $width);
        $raw = str_repeat($row, $height);
        $ihdr = pack('N2C5', $width, $height, 8, 2, 0, 0, 0);
        $idat = gzcompress($raw, 6);

        $chunk = static fn (string $type, string $data): string => pack('N', strlen($data))
            .$type
            .$data
            .pack('N', crc32($type.$data));

        return "\x89PNG\r\n\x1a\n"
            .$chunk('IHDR', $ihdr)
            .$chunk('IDAT', $idat)
            .$chunk('IEND', '');
    }
}
