<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\AdminAlert;
use App\Models\Checkpoint;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CurfewLateEntryTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Accept' => 'application/json',
        'Referer' => 'http://localhost:5173',
        'Origin' => 'http://localhost:5173',
    ];

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_curfew_allows_under_limit_notifies_admin_tracks_repeats_and_blocks_over_limit(): void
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

        $gate = Checkpoint::create([
            'code' => 'MG-01',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);

        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();
        $student = Student::create([
            'student_number' => 'WU/4001/16',
            'full_name' => 'Abebe Kebede',
            'department' => 'Software Engineering',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
            'is_temporary' => false,
            'data_source' => 'excel_import',
        ]);

        // 1. Normal hour (20:59 EAT): allowed, not late, no alert.
        Carbon::setTestNow(Carbon::create(2026, 12, 24, 20, 59, 0, 'Africa/Addis_Ababa'));
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $gate->id,
            'query' => 'WU/4001/16',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('is_eligible', true)
            ->assertJsonPath('curfew.status', 'normal');

        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $gate->id,
            'scanned_value' => 'WU/4001/16',
            'student_id' => $student->id,
            'method' => 'barcode',
            'decision' => 'allow',
        ])
            ->assertCreated()
            ->assertJsonPath('verification.is_late_entry', false);
        $this->assertSame(0, AdminAlert::count());

        // 2. First late entry (21:30 EAT = 30 min late < 120 min limit): allowed + warning alert.
        Carbon::setTestNow(Carbon::create(2026, 12, 24, 21, 30, 0, 'Africa/Addis_Ababa'));
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $gate->id,
            'query' => 'WU/4001/16',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('is_eligible', true)
            ->assertJsonPath('curfew.status', 'late_allowed')
            ->assertJsonPath('curfew.minutes_late', 30)
            ->assertJsonPath('curfew.offense_number', 1)
            ->assertJsonPath('curfew.is_repeated_offender', false);

        $firstLateId = $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $gate->id,
            'scanned_value' => 'WU/4001/16',
            'student_id' => $student->id,
            'method' => 'barcode',
            'decision' => 'allow',
            'late_reason' => 'Transport delay',
        ])
            ->assertCreated()
            ->assertJsonPath('verification.is_late_entry', true)
            ->assertJsonPath('verification.minutes_late', 30)
            ->assertJsonPath('verification.late_offense_number', 1)
            ->assertJsonPath('verification.late_penalty_status', 'pending_review')
            ->json('verification.id');

        $this->assertDatabaseHas('admin_alerts', [
            'type' => 'late_entry',
            'severity' => 'warning',
            'student_verification_id' => $firstLateId,
        ]);

        // 3. Second late entry (next night 22:45 EAT = 105 min late): flagged as repeatedly late!
        Carbon::setTestNow(Carbon::create(2026, 12, 25, 22, 45, 0, 'Africa/Addis_Ababa'));
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $gate->id,
            'query' => 'WU/4001/16',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('curfew.offense_number', 2)
            ->assertJsonPath('curfew.is_repeated_offender', true);

        $secondLateId = $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $gate->id,
            'scanned_value' => 'WU/4001/16',
            'student_id' => $student->id,
            'method' => 'barcode',
            'decision' => 'allow',
            'late_reason' => 'Library / Study',
        ])
            ->assertCreated()
            ->assertJsonPath('verification.late_offense_number', 2)
            ->json('verification.id');

        $this->assertDatabaseHas('admin_alerts', [
            'type' => 'repeated_late_entry',
            'severity' => 'danger',
            'student_verification_id' => $secondLateId,
        ]);

        // 4. Hard block at exactly 2 hours late (23:00 EAT = 120 min late): Allow rejected with 422!
        Carbon::setTestNow(Carbon::create(2026, 12, 26, 23, 0, 0, 'Africa/Addis_Ababa'));
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $gate->id,
            'query' => 'WU/4001/16',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('is_eligible', false)
            ->assertJsonPath('curfew_blocked', true)
            ->assertJsonPath('eligibility', 'curfew_blocked')
            ->assertJsonPath('curfew.status', 'late_blocked')
            ->assertJsonPath('curfew.minutes_late', 120);

        $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $gate->id,
            'scanned_value' => 'WU/4001/16',
            'student_id' => $student->id,
            'method' => 'barcode',
            'decision' => 'allow',
        ])->assertUnprocessable();

        $blockedId = $this->postJson('/api/checkpoint/student-verifications', [
            'checkpoint_id' => $gate->id,
            'scanned_value' => 'WU/4001/16',
            'student_id' => $student->id,
            'method' => 'barcode',
            'decision' => 'reject',
        ])
            ->assertCreated()
            ->assertJsonPath('verification.is_curfew_blocked', true)
            ->assertJsonPath('verification.late_penalty_status', 'blocked_denied')
            ->json('verification.id');

        $this->assertDatabaseHas('admin_alerts', [
            'type' => 'curfew_blocked',
            'severity' => 'danger',
            'student_verification_id' => $blockedId,
        ]);

        // 5. Overnight (02:15 EAT = 315 min late): still hard-blocked!
        Carbon::setTestNow(Carbon::create(2026, 12, 27, 2, 15, 0, 'Africa/Addis_Ababa'));
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $gate->id,
            'query' => 'WU/4001/16',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('curfew_blocked', true)
            ->assertJsonPath('curfew.minutes_late', 315);

        // 6. Morning reset (06:00 EAT): normal entry resumes.
        Carbon::setTestNow(Carbon::create(2026, 12, 27, 6, 0, 0, 'Africa/Addis_Ababa'));
        $this->postJson('/api/checkpoint/student-verifications/lookup', [
            'checkpoint_id' => $gate->id,
            'query' => 'WU/4001/16',
            'method' => 'barcode',
        ])
            ->assertOk()
            ->assertJsonPath('is_eligible', true)
            ->assertJsonPath('curfew.status', 'normal');

        // 7. IT Officer cannot access admin alerts or late-entry reports.
        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);
        $this->getJson('/api/admin-alerts')->assertForbidden();
        $this->getJson('/api/reports/late-entries')->assertForbidden();

        // 8. Admin sees alerts, marks all read, reviews late entry, filters & exports CSV, updates settings.
        $this->app['auth']->forgetGuards();
        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        $this->getJson('/api/admin-alerts')
            ->assertOk()
            ->assertJsonPath('unread_count', 3)
            ->assertJsonCount(3, 'alerts');

        $this->postJson('/api/admin-alerts/mark-all-read')
            ->assertOk()
            ->assertJsonPath('unread_count', 0);

        $this->getJson('/api/reports/late-entries')
            ->assertOk()
            ->assertJsonPath('summary.total', 3)
            ->assertJsonPath('summary.pending_review', 2)
            ->assertJsonPath('summary.hard_blocked', 1)
            ->assertJsonPath('summary.repeat_offenders', 2);

        $this->patchJson("/api/reports/late-entries/{$firstLateId}/review", [
            'late_penalty_status' => 'warning_issued',
            'late_review_note' => 'Verbal warning given by proctor.',
        ])
            ->assertOk()
            ->assertJsonPath('late_penalty_status', 'warning_issued');

        $this->get('/api/reports/export?report=late_entries&format=csv')->assertOk();

        // Invalid curfew settings rejected.
        $this->putJson('/api/settings', [
            'settings' => [['key' => 'curfew_start_time', 'value' => '25:99']],
        ])->assertUnprocessable();

        $this->putJson('/api/settings', [
            'settings' => [['key' => 'curfew_max_late_minutes', 'value' => '0']],
        ])->assertUnprocessable();

        // Admin updates curfew limit to 3 hours (180 min) cleanly.
        $this->putJson('/api/settings', [
            'settings' => [['key' => 'curfew_max_late_minutes', 'value' => '180']],
        ])
            ->assertOk()
            ->assertJsonPath('changed_count', 1);

        $this->getJson('/api/checkpoint/options')
            ->assertOk()
            ->assertJsonPath('curfew.max_late_minutes', 180);
    }
}
