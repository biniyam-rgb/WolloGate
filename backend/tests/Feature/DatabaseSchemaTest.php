<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\Role;
use App\Models\Student;
use App\Models\StudentVerification;
use App\Models\SystemSetting;
use App\Models\User;
use App\Models\Visitor;
use App\Models\VisitorVisit;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class DatabaseSchemaTest extends TestCase
{
    use RefreshDatabase;

    public function test_core_seeders_and_version_one_schema_tables_are_aligned(): void
    {
        $this->seed([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $admin = Role::where('slug', 'admin')->first();
        $security = Role::where('slug', 'security_officer')->first();
        $itOfficer = Role::where('slug', 'it_officer')->first();

        $this->assertNotNull($admin);
        $this->assertNotNull($security);
        $this->assertNotNull($itOfficer);

        $adminUser = User::factory()->create(['role_id' => $admin->id]);
        $itUser = User::factory()->create(['role_id' => $itOfficer->id]);

        $this->assertTrue($adminUser->hasRole('admin'));
        $this->assertTrue($adminUser->hasPermission('checkpoints.manage'));
        $this->assertFalse($adminUser->hasPermission('checkpoint_devices.manage'));
        $this->assertTrue($itUser->hasPermission('computers.manage'));
        $this->assertTrue($itUser->hasPermission('computers.exit_return'));
        $this->assertFalse($itUser->hasPermission('checkpoints.manage'));
        $this->assertFalse($security->permissions()->whereIn('slug', ['visitors.manage', 'computers.exit_return'])->exists());

        $this->assertFalse(Schema::hasTable('checkpoint_devices'));
        $this->assertFalse(Schema::hasTable('checkpoint_device_assignments'));
        $this->assertFalse(Schema::hasColumn('student_verifications', 'checkpoint_device_id'));

        $this->assertTrue(AcademicStatus::where('code', 'active')->value('allows_campus_entry'));
        $this->assertFalse(AcademicStatus::where('code', 'suspended')->value('allows_campus_entry'));
        $this->assertSame('Africa/Addis_Ababa', SystemSetting::where('key', 'timezone')->value('value'));
    }

    public function test_shared_checkpoint_records_operations_without_officer_login(): void
    {
        $this->seed(RolePermissionSeeder::class);

        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $student = Student::create([
            'student_number' => 'WU/2001/16',
            'full_name' => 'Tigist Alemu',
            'email' => 'tigist@wollo.edu.et',
            'academic_status' => 'active',
        ]);

        // Shared checkpoint terminal records student entry without officer_id.
        $verification = StudentVerification::create([
            'student_id' => $student->id,
            'scanned_value' => 'WU/2001/16',
            'extracted_student_number' => 'WU/2001/16',
            'verification_type' => 'student',
            'direction' => 'entry',
            'checkpoint_id' => $checkpoint->id,
            'officer_id' => null,
            'verified_at' => now(),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);

        $this->assertNull($verification->officer_id);
        $this->assertSame($checkpoint->id, $verification->checkpoint_id);
        $this->assertSame('student', $verification->verification_type);
        $this->assertSame('entry', $verification->direction);

        // Shared checkpoint records visitor check-in without officer_id.
        $visitor = Visitor::create([
            'full_name' => 'Dawit Tesfaye',
            'contact' => '0911000000',
        ]);

        $visit = VisitorVisit::create([
            'visitor_id' => $visitor->id,
            'purpose' => 'Registrar Inquiry',
            'host_or_department' => 'Registrar Office',
            'status' => 'checked_in',
            'check_in_checkpoint_id' => $checkpoint->id,
            'check_in_officer_id' => null,
            'check_in_at' => now(),
        ]);

        $this->assertNull($visit->check_in_officer_id);
        $this->assertSame($checkpoint->id, $visit->check_in_checkpoint_id);
    }

    public function test_computer_enforces_active_only_serial_uniqueness_and_derives_movement_state(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'NORTH-GATE',
            'name' => 'North Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $student = Student::create([
            'student_number' => 'WU/1001/15',
            'full_name' => 'Abebe Kebede',
            'email' => 'abebe@wollo.edu.et',
            'academic_status' => 'active',
        ]);

        $first = Computer::create([
            'registration_code' => 'WG-PC-0001',
            'serial_number' => 'sn-abc-123',
            'brand' => 'Dell',
            'model' => 'Latitude 5420',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => now(),
            'status' => 'active',
        ]);

        $this->assertSame('SN-ABC-123', $first->serial_number);
        $this->assertSame('no_recorded_exit', $first->currentMovementState());

        // Duplicate active serial must be rejected at DB level.
        $duplicateBlocked = false;
        try {
            Computer::create([
                'registration_code' => 'WG-PC-0002',
                'serial_number' => 'SN-ABC-123',
                'brand' => 'Dell',
                'model' => 'Latitude 5420',
                'computer_type' => 'laptop',
                'owner_type' => 'student',
                'student_id' => $student->id,
                'registered_by' => $itOfficer->id,
                'registered_at' => now(),
                'status' => 'active',
            ]);
        } catch (QueryException) {
            $duplicateBlocked = true;
        }

        $this->assertTrue($duplicateBlocked, 'Duplicate active serial number should be blocked.');

        // Deactivate first computer, then re-register same serial while keeping history.
        $first->update([
            'status' => 'inactive',
            'deactivated_by' => $itOfficer->id,
            'deactivated_at' => now(),
        ]);

        $second = Computer::create([
            'registration_code' => 'WG-PC-0003',
            'serial_number' => 'SN-ABC-123',
            'brand' => 'Dell',
            'model' => 'Latitude 5420',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => now(),
            'status' => 'active',
        ]);

        $this->assertDatabaseCount('computers', 2);

        ComputerMovement::create([
            'computer_id' => $second->id,
            'scanned_serial' => $second->serial_number,
            'owner_type' => 'student',
            'student_id' => $student->id,
            'verification_type' => 'computer',
            'movement_type' => 'exit',
            'verification_result' => 'verified',
            'checkpoint_id' => $checkpoint->id,
            'officer_id' => null,
            'movement_time' => now()->subMinutes(10),
            'is_valid_movement' => true,
        ]);

        $this->assertSame('recorded_outside', $second->fresh()->currentMovementState());

        ComputerMovement::create([
            'computer_id' => $second->id,
            'scanned_serial' => $second->serial_number,
            'owner_type' => 'student',
            'student_id' => $student->id,
            'verification_type' => 'computer',
            'movement_type' => 'return',
            'verification_result' => 'verified',
            'checkpoint_id' => $checkpoint->id,
            'officer_id' => null,
            'movement_time' => now(),
            'is_valid_movement' => true,
        ]);

        $this->assertSame('recorded_returned', $second->fresh()->currentMovementState());
    }
}
