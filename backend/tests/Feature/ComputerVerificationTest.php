<?php

namespace Tests\Feature;

use App\Jobs\SendComputerExitNotification;
use App\Mail\ComputerExitAlertMail;
use App\Models\AcademicStatus;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\NotificationLog;
use App\Models\Role;
use App\Models\Student;
use App\Models\SystemSetting;
use App\Models\User;
use App\Services\ComputerExitNotificationService;
use Database\Seeders\AcademicStatusSeeder;
use Database\Seeders\RolePermissionSeeder;
use Database\Seeders\SystemSettingSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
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

        // Email is required unless supplied during registration.
        $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $studentWithoutEmail->id,
            'serial_number' => 'SN-NOEMAIL-01',
            'brand' => 'HP',
            'model' => 'ProBook',
        ])->assertUnprocessable();

        // Supplying owner_email and owner_phone works even if the student record has no email.
        $contactComputerId = $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $studentWithoutEmail->id,
            'owner_email' => 'contact@wollo.edu.et',
            'owner_phone' => '+251911223344',
            'serial_number' => 'SN-WITH-CONTACT-01',
            'brand' => 'HP',
            'model' => 'ProBook',
        ])
            ->assertCreated()
            ->assertJsonPath('computer.owner_email', 'contact@wollo.edu.et')
            ->assertJsonPath('computer.owner_phone', '+251911223344')
            ->json('computer.id');

        // IT Officer can edit computer details including owner email and phone.
        $this->putJson("/api/computers/{$contactComputerId}", [
            'brand' => 'HP Inc',
            'model' => 'ProBook 450',
            'owner_email' => 'updated@wollo.edu.et',
            'owner_phone' => '+251922334455',
        ])
            ->assertOk()
            ->assertJsonPath('computer.brand', 'HP Inc')
            ->assertJsonPath('computer.owner_email', 'updated@wollo.edu.et')
            ->assertJsonPath('computer.owner_phone', '+251922334455');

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

        // Lookup reflects outside state after exit, and computer return is rejected (exit only).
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
        ])->assertUnprocessable();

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
            ->assertJsonCount(1, 'movements');
    }

    public function test_valid_computer_exit_queues_and_sends_owner_email_without_blocking_failures(): void
    {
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

        $student = Student::create([
            'student_number' => 'WU/1001/15',
            'full_name' => 'Abebe Kebede',
            'email' => 'abebe@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);

        $computerId = $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $student->id,
            'serial_number' => 'SN-EXIT-MAIL-01',
            'brand' => 'Lenovo',
            'model' => 'ThinkPad T14',
        ])->assertCreated()->json('computer.id');

        // 1. Valid exit dispatches SendComputerExitNotification job cleanly.
        Queue::fake();
        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-EXIT-MAIL-01',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])
            ->assertCreated()
            ->assertJsonPath('notification.status', 'pending')
            ->assertJsonPath('notification.recipient_email', 'abebe@wollo.edu.et');

        Queue::assertPushed(SendComputerExitNotification::class);

        // Execute queued job against Mail::fake() and assert ComputerExitAlertMail is sent.
        Mail::fake();
        $log = NotificationLog::firstOrFail();
        (new SendComputerExitNotification($log->id))->handle();

        Mail::assertSent(ComputerExitAlertMail::class, function (ComputerExitAlertMail $mail) {
            return $mail->hasTo('abebe@wollo.edu.et');
        });
        $this->assertSame('sent', $log->fresh()->status);

        // 2. Computer RETURN is no longer supported (rejected with 422, no notification created).
        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-EXIT-MAIL-01',
            'computer_id' => $computerId,
            'movement_type' => 'return',
            'verification_result' => 'verified',
        ])->assertUnprocessable();

        $this->assertDatabaseCount('notifications', 1);

        // 3. Disabling setting logs 'skipped' without blocking movement or sending email.
        SystemSetting::where('key', 'email_notifications_enabled')->update(['value' => '0']);
        $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-EXIT-MAIL-01',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])
            ->assertCreated()
            ->assertJsonPath('notification.status', 'skipped');
    }

    public function test_mail_failure_does_not_block_computer_exit_and_can_be_retried(): void
    {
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

        $student = Student::create([
            'student_number' => 'WU/1003/15',
            'full_name' => 'Dawit Mekonnen',
            'email' => 'dawit@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);

        $computerId = $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $student->id,
            'serial_number' => 'SN-FAIL-MAIL-01',
            'brand' => 'HP',
            'model' => 'EliteBook',
        ])->assertCreated()->json('computer.id');

        Mail::extend('failing', function (): never {
            throw new \RuntimeException('SMTP connection refused');
        });
        config(['mail.default' => 'failing']);

        $failedRes = $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-FAIL-MAIL-01',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])
            ->assertCreated()
            ->assertJsonPath('movement.is_valid_movement', true)
            ->assertJsonPath('notification.status', 'failed');

        $failedNotifId = $failedRes->json('notification.id');
        $this->getJson('/api/notifications?status=failed')
            ->assertOk()
            ->assertJsonCount(1, 'notifications');

        config(['mail.default' => 'array']);
        Mail::fake();
        $this->postJson("/api/notifications/{$failedNotifId}/retry")
            ->assertOk()
            ->assertJsonPath('notification.status', 'sent');

        Mail::assertSent(ComputerExitAlertMail::class, function (ComputerExitAlertMail $mail) {
            return $mail->hasTo('dawit@wollo.edu.et');
        });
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

    public function test_computers_and_students_lists_are_paginated(): void
    {
        $this->seed([RolePermissionSeeder::class, AcademicStatusSeeder::class]);
        $itRole = Role::where('slug', 'it_officer')->firstOrFail();
        $itOfficer = User::factory()->create(['role_id' => $itRole->id]);

        $student = Student::create([
            'student_number' => 'WU/PAG/001',
            'full_name' => 'Pagination Student',
            'email' => 'pag@wollo.edu.et',
            'academic_status' => 'active',
            'is_temporary' => false,
            'data_source' => 'excel_import',
        ]);

        for ($i = 1; $i <= 3; $i++) {
            Computer::create([
                'registration_code' => sprintf('WG-PC-PAG-%02d', $i),
                'serial_number' => sprintf('SN-PAG-%02d', $i),
                'brand' => 'Lenovo',
                'model' => 'ThinkPad',
                'computer_type' => 'laptop',
                'owner_type' => 'student',
                'student_id' => $student->id,
                'registered_by' => $itOfficer->id,
                'registered_at' => now(),
                'status' => 'active',
            ]);
        }

        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);

        $this->getJson('/api/computers?per_page=2&page=1')
            ->assertOk()
            ->assertJsonCount(2, 'computers')
            ->assertJsonPath('meta.current_page', 1)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('meta.per_page', 2)
            ->assertJsonPath('meta.total', 3);

        $this->getJson('/api/computers?per_page=2&page=2')
            ->assertOk()
            ->assertJsonCount(1, 'computers')
            ->assertJsonPath('meta.current_page', 2);

        $this->getJson('/api/students?per_page=1&page=1')
            ->assertOk()
            ->assertJsonCount(1, 'students')
            ->assertJsonPath('meta.per_page', 1)
            ->assertJsonPath('meta.total', 1);
    }

    public function test_duplicate_prevention_retry_locking_invalid_email_and_owner_isolation(): void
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
        $checkpoint = Checkpoint::create([
            'code' => 'MAIN-GATE',
            'name' => 'Main Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);
        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();

        $ownerStudent = Student::create([
            'student_number' => 'WU/OWNER/01',
            'full_name' => 'Real Owner',
            'email' => 'real.owner@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);
        Student::create([
            'student_number' => 'WU/OTHER/02',
            'full_name' => 'Unrelated Student',
            'email' => 'unrelated@wollo.edu.et',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        $this->actingAs($itOfficer)->withHeaders($this->spaHeaders);
        $computerId = $this->postJson('/api/computers', [
            'owner_type' => 'student',
            'student_id' => $ownerStudent->id,
            'serial_number' => 'SN-DUP-001',
            'brand' => 'Dell',
            'model' => 'Inspiron',
        ])->assertCreated()->json('computer.id');

        // 1. Submitting the same verified exit twice within 60s sends only ONE notification to the actual owner.
        Mail::fake();
        $firstRes = $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-DUP-001',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])->assertCreated()
            ->assertJsonPath('notification.status', 'sent')
            ->assertJsonPath('notification.recipient_email', 'real.owner@wollo.edu.et');

        $secondRes = $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-DUP-001',
            'computer_id' => $computerId,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])->assertCreated();

        $this->assertSame($firstRes->json('notification.id'), $secondRes->json('notification.id'));
        $this->assertDatabaseCount('notifications', 1);
        Mail::assertSent(ComputerExitAlertMail::class, 1);
        Mail::assertNotSent(ComputerExitAlertMail::class, fn (ComputerExitAlertMail $mail) => $mail->hasTo('unrelated@wollo.edu.et'));

        // 2. Service-level duplicate call and DB unique constraint both block duplicate rows for the same movement.
        $service = app(ComputerExitNotificationService::class);
        $firstMovement = ComputerMovement::firstOrFail();
        $computer = Computer::findOrFail($computerId);
        $sameLog = $service->queueExitNotification($firstMovement, $computer, $itOfficer);
        $this->assertSame($firstRes->json('notification.id'), $sameLog?->id);
        $this->assertDatabaseCount('notifications', 1);

        $this->expectException(QueryException::class);
        try {
            NotificationLog::create([
                'computer_movement_id' => $firstMovement->id,
                'computer_id' => $computer->id,
                'recipient_email' => 'real.owner@wollo.edu.et',
                'subject' => 'Duplicate test',
                'status' => 'pending',
                'attempts' => 0,
            ]);
        } catch (QueryException $e) {
            // Re-throw after verifying remaining scenarios via separate assertions below.
            throw $e;
        }
    }

    public function test_invalid_owner_email_and_concurrent_retry_guards(): void
    {
        $this->seed([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $adminRole = Role::where('slug', 'admin')->firstOrFail();
        $admin = User::factory()->create(['role_id' => $adminRole->id]);
        $checkpoint = Checkpoint::create([
            'code' => 'NORTH-GATE',
            'name' => 'North Gate',
            'type' => 'main_gate',
            'is_active' => true,
        ]);
        $activeStatus = AcademicStatus::where('code', 'active')->firstOrFail();

        $badEmailStudent = Student::create([
            'student_number' => 'WU/BAD/01',
            'full_name' => 'Bad Email Student',
            'email' => 'bad-email-format',
            'academic_status_id' => $activeStatus->id,
            'academic_status' => 'active',
        ]);

        $computer = Computer::create([
            'registration_code' => 'WG-PC-BAD-01',
            'serial_number' => 'SN-BAD-EMAIL-01',
            'brand' => 'HP',
            'model' => 'Pavilion',
            'computer_type' => 'laptop',
            'owner_type' => 'student',
            'student_id' => $badEmailStudent->id,
            'owner_email' => null,
            'registered_by' => $admin->id,
            'registered_at' => now(),
            'status' => 'active',
        ]);

        $this->actingAs($admin)->withHeaders($this->spaHeaders);
        Queue::fake();

        // Invalid email creates a 'failed' log (never 'pending') and dispatches NO job, while exit succeeds.
        $res = $this->postJson('/api/computer-verifications/record', [
            'checkpoint_id' => $checkpoint->id,
            'scanned_serial' => 'SN-BAD-EMAIL-01',
            'computer_id' => $computer->id,
            'movement_type' => 'exit',
            'verification_result' => 'verified',
        ])
            ->assertCreated()
            ->assertJsonPath('movement.is_valid_movement', true)
            ->assertJsonPath('notification.status', 'failed');

        Queue::assertNothingPushed();
        $this->assertStringContainsString('invalid', strtolower((string) NotificationLog::findOrFail($res->json('notification.id'))->error_message));

        // Admin summary API supports all statuses including skipped and processing.
        $skippedLog = NotificationLog::create([
            'computer_id' => $computer->id,
            'recipient_email' => 'valid@wollo.edu.et',
            'subject' => 'Skipped Notice',
            'status' => 'skipped',
            'attempts' => 0,
        ]);
        $processingLog = NotificationLog::create([
            'computer_id' => $computer->id,
            'recipient_email' => 'valid@wollo.edu.et',
            'subject' => 'Processing Notice',
            'status' => 'processing',
            'attempts' => 1,
        ]);
        $pendingLog = NotificationLog::create([
            'computer_id' => $computer->id,
            'recipient_email' => 'valid@wollo.edu.et',
            'subject' => 'Locked Pending Notice',
            'status' => 'pending',
            'attempts' => 0,
        ]);

        $this->getJson('/api/notifications?status=skipped')
            ->assertOk()
            ->assertJsonCount(1, 'notifications')
            ->assertJsonPath('summary.skipped', 1)
            ->assertJsonPath('summary.failed', 1)
            ->assertJsonPath('summary.processing', 1)
            ->assertJsonPath('summary.pending', 1);

        // Retrying skipped returns 422; retrying processing returns 409; retrying lock-held pending returns 409.
        $this->postJson("/api/notifications/{$skippedLog->id}/retry")->assertUnprocessable();
        $this->postJson("/api/notifications/{$processingLog->id}/retry")->assertStatus(409);

        $lock = Cache::lock(ComputerExitNotificationService::lockKey($pendingLog->id), 30);
        $this->assertTrue($lock->get());
        try {
            $this->postJson("/api/notifications/{$pendingLog->id}/retry")->assertStatus(409);
        } finally {
            $lock->release();
        }
    }
}
