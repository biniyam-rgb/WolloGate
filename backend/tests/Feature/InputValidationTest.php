<?php

namespace Tests\Feature;

use App\Models\AcademicStatus;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class InputValidationTest extends TestCase
{
    use RefreshDatabase;

    private array $spaHeaders = [
        'Accept' => 'application/json',
        'Referer' => 'http://localhost:5173',
        'Origin' => 'http://localhost:5173',
    ];

    public function test_query_parameters_and_formats_are_strictly_validated(): void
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

        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();
        $student = Student::create([
            'student_number' => 'WU/9001/16',
            'full_name' => 'Test Student',
            'email' => 'student@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        // IT Officer validation checks
        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);

        $this->getJson('/api/dashboard?range=yearly')->assertUnprocessable()->assertJsonValidationErrors('range');
        $this->getJson('/api/dashboard?checkpoint_id=abc')->assertUnprocessable()->assertJsonValidationErrors('checkpoint_id');
        $this->getJson('/api/computers?status=bogus')->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->getJson('/api/computers?per_page=999')->assertUnprocessable()->assertJsonValidationErrors('per_page');
        $this->getJson('/api/reports/computer-movements?date_from=2026-12-20&date_to=2026-12-10')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('date_to');
        $this->getJson('/api/reports/computer-registrations?status=deleted')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('status');
        $this->getJson('/api/audit-logs?date_from=not-a-date')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('date_from');
        $this->getJson('/api/notifications?status=unknown')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('status');

        $this->postJson('/api/computers', [
            'student_id' => $student->id,
            'owner_email' => 'student@wollo.edu.et',
            'owner_phone' => 'abc-not-a-phone',
            'serial_number' => '$$$',
            'brand' => 'A',
            'model' => 'B',
        ])->assertUnprocessable()->assertJsonValidationErrors([
            'owner_phone',
            'serial_number',
            'brand',
            'model',
        ]);

        // Admin validation checks
        $this->app['auth']->forgetGuards();
        $this->actingAs($admin)->withHeaders($this->spaHeaders);

        $this->putJson('/api/profile', [
            'name' => 'A',
            'phone' => '123',
        ])->assertUnprocessable()->assertJsonValidationErrors(['name', 'phone']);

        $this->getJson('/api/checkpoints?is_active=maybe')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('is_active');

        $this->getJson('/api/users?role=ghost')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('role');

        $this->getJson('/api/students?academic_status=invalid_code')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('academic_status');

        $this->getJson('/api/reports/student-entries?result=maybe')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('result');

        $this->putJson('/api/settings', [
            'settings' => [
                ['key' => 'calendar_mode', 'value' => 'gregorian'],
                ['key' => 'calendar_mode', 'value' => 'ethiopian'],
            ],
        ])->assertUnprocessable()->assertJsonValidationErrors('settings.0.key');
    }
}
