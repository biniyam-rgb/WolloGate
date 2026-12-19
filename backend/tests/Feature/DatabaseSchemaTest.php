<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\CheckpointDevice;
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
use Tests\TestCase;

class DatabaseSchemaTest extends TestCase
{
    use RefreshDatabase;

    public function test_core_seeders_populate_roles_permissions_statuses_and_settings(): void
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
        $this->assertTrue($adminUser->hasPermission('checkpoint_devices.manage'));
        $this->assertTrue($itUser->hasPermission('computers.manage'));
        $this->assertFalse($itUser->hasPermission('checkpoint_devices.manage'));

        $this->assertTrue(AcademicStatus::where('code', 'active')->value('allows_campus_entry'));
        $this->assertFalse(AcademicStatus::where('code', 'suspended')->value('allows_campus_entry'));
        $this->assertSame('Africa/Addis_Ababa', SystemSetting::where('key', 'timezone')->value('value'));
    }

    public function test_checkpoint_device_identifies_checkpoint_and_records_shared_operations(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $plainToken = 'wg_dev_test_secret_001';
        $device = CheckpointDevice::create([
            'device_code' => 'DEVICE-001',
            'name' => 'Main Gate Kiosk 1',
            'checkpoint_id' => $checkpoint->id,
            'token_hash' => CheckpointDevice::hashToken($plainToken),
            'is_active' => true,
            'registered_by' => $admin->id,
        ]);

        $this->assertArrayNotHasKey('token_hash', $device->toArray());

        $resolved = CheckpointDevice::findActiveByPlainToken($plainToken);
        $this->assertNotNull($resolved);
        $this->assertSame($checkpoint->id, $resolved->checkpoint_id);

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
            'checkpoint_id' => $resolved->checkpoint_id,
            'checkpoint_device_id' => $resolved->id,
            'officer_id' => null,
            'verified_at' => now(),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);

        $this->assertNull($verification->officer_id);
        $this->assertSame($device->id, $verification->checkpoint_device_id);
        $this->assertSame('student', $verification->verification_type);
        $this->assertSame('entry', $verification->direction);

        // Shared checkpoint terminal records visitor check-in without officer_id.
        $visitor = Visitor::create([
            'full_name' => 'Dawit Tesfaye',
            'contact' => '0911000000',
        ]);

        $visit = VisitorVisit::create([
            'visitor_id' => $visitor->id,
            'purpose' => 'Registrar Inquiry',
            'host_or_department' => 'Registrar Office',
            'status' => 'checked_in',
            'check_in_checkpoint_id' => $resolved->checkpoint_id,
            'check_in_device_id' => $resolved->id,
            'check_in_officer_id' => null,
            'check_in_at' => now(),
        ]);

        $this->assertNull($visit->check_in_officer_id);
        $this->assertSame($device->id, $visit->check_in_device_id);

        // Deactivating device immediately blocks token lookup.
        $device->update(['is_active' => false, 'deactivated_at' => now()]);
        $this->assertNull(CheckpointDevice::findActiveByPlainToken($plainToken));

        // Reactivating device but deactivating checkpoint also blocks lookup.
        $device->update(['is_active' => true, 'deactivated_at' => null]);
        $checkpoint->update(['is_active' => false, 'deactivated_at' => now()]);
        $this->assertNull(CheckpointDevice::findActiveByPlainToken($plainToken));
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

        $device = CheckpointDevice::create([
            'device_code' => 'DEVICE-002',
            'name' => 'North Gate Kiosk 1',
            'checkpoint_id' => $checkpoint->id,
            'token_hash' => CheckpointDevice::hashToken('wg_dev_test_secret_002'),
            'is_active' => true,
            'registered_by' => $itOfficer->id,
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
            'checkpoint_device_id' => $device->id,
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
            'checkpoint_device_id' => $device->id,
            'officer_id' => null,
            'movement_time' => now(),
            'is_valid_movement' => true,
        ]);

        $this->assertSame('recorded_returned', $second->fresh()->currentMovementState());
    }
}
