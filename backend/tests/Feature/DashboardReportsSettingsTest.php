<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\Role;
use App\Models\Student;
use App\Models\StudentVerification;
use App\Models\User;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class DashboardReportsSettingsTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Accept' => 'application/json',
        'Referer' => 'http://localhost:5173',
        'Origin' => 'http://localhost:5173',
    ];

    public function test_dashboard_reports_exports_audit_logs_and_settings_enforce_roles_and_live_data(): void
    {
        Mail::fake();
        $this->seed([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();

        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();
        $suspendedStatus = AcademicStatus::where('code', 'suspended')->firstOrFail();

        $activeStudent = Student::create([
            'student_number' => 'WU/1001/15',
            'full_name' => 'Abebe Kebede',
            'email' => 'abebe@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        $suspendedStudent = Student::create([
            'student_number' => 'WU/2002/15',
            'full_name' => 'Hanna Tesfaye',
            'academic_status_id' => $suspendedStatus->id,
            'academic_status' => 'suspended',
        ]);

        // Record 1 allowed student entry and 1 denied student entry via shared checkpoint route.
        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_value' => 'WU/1001/15',
            'student_id' => $activeStudent->id,
            'method' => 'barcode',
            'decision' => 'allow',
        ])->assertCreated();

        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_value' => 'WU/2002/15',
            'student_id' => $suspendedStudent->id,
            'method' => 'manual_search',
            'decision' => 'reject',
        ])->assertCreated();

        // IT Officer registers a computer and verifies an exit (computer stays outside campus).
        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);
        $computerId = $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $activeStudent->id,
            'serial_number' => 'SN-REP-001',
            'brand' => 'Lenovo',
            'model' => 'ThinkPad E14',
        ])->assertCreated()->json('computer.id');

        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-REP-001',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])->assertCreated();

        // IT Officer dashboard works; reports restricted to registration/movement (not student_entries, not settings).
        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('kpis.entries_allowed_today', 1)
            ->assertJsonPath('kpis.entries_denied_today', 1)
            ->assertJsonPath('kpis.computers_outside', 1);

        $this->getJson('/api/reports/computer-movements')
            ->assertOk()
            ->assertJsonPath('summary.total', 1)
            ->assertJsonPath('summary.exits', 1);

        $this->getJson('/api/reports/computer-registrations')
            ->assertOk()
            ->assertJsonPath('summary.total', 1);

        $this->getJson('/api/reports/student-entries')->assertForbidden();
        $this->getJson('/api/reports/export?report=student_entries&format=csv')->assertForbidden();
        $this->getJson('/api/settings')->assertForbidden();

        // IT Officer audit logs show only their own scope (no admin or unowned gate logs).
        $itAudit = $this->getJson('/api/audit-logs')
            ->assertOk()
            ->assertJsonPath('scope', 'own');
        $this->assertTrue(collect($itAudit->json('logs'))->every(fn ($l) => ($l['user']['id'] ?? null) === $itOfficer->id));

        // Admin views full reports, exports XLSX/CSV, sees all audit logs, and updates settings safely.
        $this->app['auth']->forgetGuards();
        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        $this->getJson('/api/reports/student-entries?checkpoint_id='.$checkpoint->id)
            ->assertOk()
            ->assertJsonPath('summary.total', 2)
            ->assertJsonPath('summary.allowed', 1)
            ->assertJsonPath('summary.denied', 1)
            ->assertJsonCount(2, 'rows');

        $this->get('/api/reports/export?report=student_entries&format=xlsx')
            ->assertOk();

        $this->get('/api/reports/export?report=computer_movements&format=csv')
            ->assertOk();

        $this->getJson('/api/audit-logs')
            ->assertOk()
            ->assertJsonPath('scope', 'all');

        // Reject invalid timezone or invalid calendar mode.
        $this->putJson('/api/settings', [
            'settings' => [
                ['key' => 'timezone', 'value' => 'Invalid/Zone'],
            ],
        ])->assertUnprocessable();

        $this->putJson('/api/settings', [
            'settings' => [
                ['key' => 'calendar_mode', 'value' => 'lunar'],
            ],
        ])->assertUnprocessable();

        // Valid update succeeds and creates audit log.
        $this->putJson('/api/settings', [
            'settings' => [
                ['key' => 'calendar_mode', 'value' => 'ethiopian'],
                ['key' => 'max_computers_per_owner', 'value' => '2'],
                ['key' => 'email_notifications_enabled', 'value' => '0'],
            ],
        ])
            ->assertOk()
            ->assertJsonPath('changed_count', 3);

        $this->getJson('/api/display-preferences')
            ->assertOk()
            ->assertJsonPath('timezone', 'Africa/Addis_Ababa')
            ->assertJsonPath('calendar_mode', 'ethiopian');

        $this->assertDatabaseHas('system_settings', [
            'key' => 'max_computers_per_owner',
            'value' => '2',
        ]);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'system_setting.updated',
            'user_id' => $admin->id,
        ]);
    }

    public function test_dashboard_analytics_supports_ranges_checkpoint_filter_and_breakdowns(): void
    {
        $this->seed([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $mainGate = Checkpoint::create([
            'code' => 'MG-01',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);
        $northGate = Checkpoint::create([
            'code' => 'NG-02',
            'name' => 'North Gate',
            'type' => 'pedestrian_gate',
            'is_active' => true,
        ]);

        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();
        $student = Student::create([
            'student_number' => 'WU/3001/16',
            'full_name' => 'Selamawit Bekele',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        // Today: 2 allowed at Main Gate, 1 denied at North Gate
        $now = now();
        StudentVerification::create([
            'student_id' => $student->id,
            'scanned_value' => 'WU/3001/16',
            'extracted_student_number' => 'WU/3001/16',
            'checkpoint_id' => $mainGate->id,
            'verified_at' => $now->copy()->subMinutes(5),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);
        StudentVerification::create([
            'student_id' => $student->id,
            'scanned_value' => 'WU/3001/16',
            'extracted_student_number' => 'WU/3001/16',
            'checkpoint_id' => $mainGate->id,
            'verified_at' => $now->copy()->subMinutes(3),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);
        StudentVerification::create([
            'student_id' => $student->id,
            'scanned_value' => 'WU/3001/16',
            'extracted_student_number' => 'WU/3001/16',
            'checkpoint_id' => $northGate->id,
            'verified_at' => $now->copy()->subMinutes(2),
            'result' => 'entry_denied',
            'method' => 'manual_search',
        ]);

        // 3 days ago: 1 allowed at North Gate
        StudentVerification::create([
            'student_id' => $student->id,
            'scanned_value' => 'WU/3001/16',
            'extracted_student_number' => 'WU/3001/16',
            'checkpoint_id' => $northGate->id,
            'verified_at' => $now->copy()->subDays(3),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);

        // 15 days ago: 1 allowed at Main Gate
        StudentVerification::create([
            'student_id' => $student->id,
            'scanned_value' => 'WU/3001/16',
            'extracted_student_number' => 'WU/3001/16',
            'checkpoint_id' => $mainGate->id,
            'verified_at' => $now->copy()->subDays(15),
            'result' => 'entry_allowed',
            'method' => 'barcode',
        ]);

        // Computers: 1 inside, 1 outside, 1 deactivated (inactive)
        $pcInside = Computer::create([
            'registration_code' => 'WG-PC-1',
            'serial_number' => 'SN-IN-1',
            'brand' => 'Dell',
            'model' => 'Latitude',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => $now->copy()->subDays(10),
            'status' => 'active',
        ]);
        $pcOutside = Computer::create([
            'registration_code' => 'WG-PC-2',
            'serial_number' => 'SN-OUT-2',
            'brand' => 'HP',
            'model' => 'ProBook',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => $now->copy()->subDays(10),
            'status' => 'active',
        ]);
        Computer::create([
            'registration_code' => 'WG-PC-3',
            'serial_number' => 'SN-DEC-3',
            'brand' => 'Lenovo',
            'model' => 'IdeaPad',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'registered_by' => $itOfficer->id,
            'registered_at' => $now->copy()->subDays(10),
            'status' => 'deactivated',
        ]);

        // Computer movements: 1 exit + 1 return on pcInside (inside); 1 exit today on pcOutside at North Gate (outside)
        ComputerMovement::create([
            'computer_id' => $pcInside->id,
            'scanned_serial' => 'SN-IN-1',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
            'checkpoint_id' => $mainGate->id,
            'officer_id' => $itOfficer->id,
            'movement_time' => $now->copy()->subDays(2),
            'is_valid_movement' => true,
        ]);
        ComputerMovement::create([
            'computer_id' => $pcInside->id,
            'scanned_serial' => 'SN-IN-1',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'movement_type' => 'return',
            'verification_result' => 'verified',
            'checkpoint_id' => $mainGate->id,
            'officer_id' => $itOfficer->id,
            'movement_time' => $now->copy()->subDays(1),
            'is_valid_movement' => true,
        ]);
        ComputerMovement::create([
            'computer_id' => $pcOutside->id,
            'scanned_serial' => 'SN-OUT-2',
            'owner_type' => 'student',
            'student_id' => $student->id,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
            'checkpoint_id' => $northGate->id,
            'officer_id' => $itOfficer->id,
            'movement_time' => $now->copy()->subMinute(),
            'is_valid_movement' => true,
        ]);

        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        $this->getJson('/api/dashboard?range=today')
            ->assertOk()
            ->assertJsonPath('kpis.allowed.value', 2)
            ->assertJsonPath('kpis.denied.value', 1)
            ->assertJsonPath('kpis.computer_movements.value', 1)
            ->assertJsonPath('kpis.computer_movements.exits', 1)
            ->assertJsonPath('computer_breakdown.total', 3)
            ->assertJsonPath('computer_breakdown.inside_campus', 1)
            ->assertJsonPath('computer_breakdown.outside_campus', 1)
            ->assertJsonPath('computer_breakdown.inactive', 1)
            ->assertJsonCount(7, 'computer_movements_7d')
            ->assertJsonCount(4, 'system_health');

        $this->getJson('/api/dashboard?range=7d')
            ->assertOk()
            ->assertJsonPath('kpis.allowed.value', 3)
            ->assertJsonPath('kpis.denied.value', 1)
            ->assertJsonPath('kpis.computer_movements.value', 3)
            ->assertJsonCount(7, 'entries_series');

        $this->getJson('/api/dashboard?range=30d')
            ->assertOk()
            ->assertJsonPath('kpis.allowed.value', 4)
            ->assertJsonCount(30, 'entries_series');

        // Filtering by North Gate scopes allowed/denied/movements and checkpoint activity to North Gate only.
        $this->getJson("/api/dashboard?range=7d&checkpoint_id={$northGate->id}")
            ->assertOk()
            ->assertJsonPath('kpis.allowed.value', 1)
            ->assertJsonPath('kpis.denied.value', 1)
            ->assertJsonPath('kpis.computer_movements.value', 1)
            ->assertJsonCount(1, 'checkpoint_activity')
            ->assertJsonPath('checkpoint_activity.0.code', 'NG-02')
            ->assertJsonPath('checkpoint_activity.0.count', 3);
    }
}
