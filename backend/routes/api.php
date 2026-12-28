<?php

use App\Http\Controllers\Api\AdminAlertController;
use App\Http\Controllers\Api\AuditLogController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CheckpointController;
use App\Http\Controllers\Api\ComputerController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\NotificationController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\ScannerSessionController;
use App\Http\Controllers\Api\StaffController;
use App\Http\Controllers\Api\StudentController;
use App\Http\Controllers\Api\StudentImportController;
use App\Http\Controllers\Api\StudentVerificationController;
use App\Http\Controllers\Api\SystemSettingController;
use Illuminate\Support\Facades\Route;

Route::get('/test', function () {
    return response()->json([
        'application' => config('app.name', 'WolloGate'),
        'status' => 'success',
        'message' => 'WolloGate API is working!',
        'timezone' => config('app.timezone'),
        'timestamp' => now()->toIso8601String(),
    ]);
});

// Public display preferences (safe non-sensitive campus timezone & calendar format for terminal and login)
Route::get('/display-preferences', [SystemSettingController::class, 'displayPreferences']);

// Interactive Staff Authentication (System Administrator & IT Officer only)
Route::post('/login', [AuthController::class, 'login']);

Route::middleware(['auth:sanctum', 'active.staff'])->group(function () {
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/user', [AuthController::class, 'me']);
    Route::put('/profile', [AuthController::class, 'updateProfile']);
    Route::get('/profile/photo', [AuthController::class, 'showProfilePhoto']);
    Route::post('/profile/photo', [AuthController::class, 'uploadProfilePhoto']);
    Route::delete('/profile/photo', [AuthController::class, 'deleteProfilePhoto']);
    Route::post('/password/change', [AuthController::class, 'changePassword']);

    // Staff & Role Management (System Administrator only)
    Route::middleware('permission:staff.manage')->group(function () {
        Route::get('/roles', [StaffController::class, 'roles']);
        Route::get('/users', [StaffController::class, 'index']);
        Route::post('/users', [StaffController::class, 'store']);
        Route::get('/users/{user}', [StaffController::class, 'show']);
        Route::put('/users/{user}', [StaffController::class, 'update']);
        Route::patch('/users/{user}/deactivate', [StaffController::class, 'deactivate']);
        Route::patch('/users/{user}/reactivate', [StaffController::class, 'reactivate']);
        Route::post('/users/{user}/reset-password', [StaffController::class, 'resetPassword']);
    });

    // Checkpoints Management (System Administrator only)
    Route::middleware('permission:checkpoints.manage')->group(function () {
        Route::get('/checkpoints', [CheckpointController::class, 'index']);
        Route::post('/checkpoints', [CheckpointController::class, 'store']);
        Route::get('/checkpoints/{checkpoint}', [CheckpointController::class, 'show']);
        Route::put('/checkpoints/{checkpoint}', [CheckpointController::class, 'update']);
        Route::patch('/checkpoints/{checkpoint}/deactivate', [CheckpointController::class, 'deactivate']);
        Route::patch('/checkpoints/{checkpoint}/reactivate', [CheckpointController::class, 'reactivate']);
    });

    // Student Records + Protected Photos (Admin & IT Officer)
    Route::middleware('permission:students.view,students.manage')->group(function () {
        Route::get('/students', [StudentController::class, 'index']);
        Route::get('/students/search', [StudentController::class, 'index']);
        Route::get('/students/{student}', [StudentController::class, 'show']);
        Route::get('/students/{student}/history', [StudentController::class, 'history']);
        Route::get('/students/{student}/photo', [StudentController::class, 'showPhoto']);
    });

    Route::middleware('permission:students.manage')->group(function () {
        Route::post('/students', [StudentController::class, 'store']);
        Route::put('/students/{student}', [StudentController::class, 'update']);
        Route::post('/students/{student}/photo', [StudentController::class, 'uploadPhoto']);
    });

    // Destructive Student & Import Cleanup (System Administrator only)
    Route::middleware('permission:students.import')->group(function () {
        Route::delete('/students/{student}', [StudentController::class, 'destroy']);
        Route::delete('/imports/students/{dataImport}', [StudentImportController::class, 'destroy']);
    });

    // Student Data Import (Administrator, or IT Officer if assigned)
    Route::middleware('permission:students.import,students.import_assigned')->group(function () {
        Route::get('/imports/students', [StudentImportController::class, 'index']);
        Route::get('/imports/students/template', [StudentImportController::class, 'template']);
        Route::get('/imports/students/progress/{progressKey}', [StudentImportController::class, 'progress']);
        Route::post('/imports/students/preview', [StudentImportController::class, 'preview']);
        Route::post('/imports/students/{dataImport}/confirm', [StudentImportController::class, 'confirm']);
        Route::get('/imports/students/{dataImport}/preview-photo/{row}', [StudentImportController::class, 'previewPhoto'])->whereNumber('row');
        Route::get('/imports/students/{dataImport}/students', [StudentImportController::class, 'students']);
        Route::get('/imports/students/{dataImport}', [StudentImportController::class, 'show']);
        Route::get('/imports/students/{dataImport}/errors', [StudentImportController::class, 'errors']);
    });

    // Personal Computer Registration & Management (IT Officer & System Administrator)
    Route::middleware('permission:computers.manage')->group(function () {
        Route::get('/computers', [ComputerController::class, 'index']);
        Route::post('/computers', [ComputerController::class, 'store']);
        Route::put('/computers/{computer}', [ComputerController::class, 'update']);
        Route::patch('/computers/{computer}/deactivate', [ComputerController::class, 'deactivate']);
        Route::get('/computers/{computer}/movements', [ComputerController::class, 'movements']);
    });

    // Computer Exit & Return Verification (IT Officer & System Administrator)
    Route::middleware('permission:computers.exit_return')->group(function () {
        Route::post('/computer-verifications/lookup', [ComputerController::class, 'lookup']);
        Route::post('/computer-verifications/record', [ComputerController::class, 'recordMovement']);
        Route::get('/computer-verifications/recent', [ComputerController::class, 'recentMovements']);
    });

    // Exit Email Notification Logs & Retries (IT Officer & System Administrator)
    Route::middleware('permission:computers.manage,computers.exit_return,reports.view_all')->group(function () {
        Route::get('/notifications', [NotificationController::class, 'index']);
        Route::post('/notifications/{notificationLog}/retry', [NotificationController::class, 'retry']);
    });

    // Overview Dashboard (System Administrator & IT Officer)
    Route::middleware('permission:dashboard.full,dashboard.operational')->group(function () {
        Route::get('/dashboard', [DashboardController::class, 'summary']);
    });

    // Operational & Entry Reports + Excel/CSV Exports + Late Entry Review + Admin Alerts
    Route::middleware('permission:reports.view_all')->group(function () {
        Route::get('/reports/student-entries', [ReportController::class, 'studentEntries']);
        Route::get('/reports/late-entries', [ReportController::class, 'lateEntries']);
        Route::patch('/reports/late-entries/{verification}/review', [ReportController::class, 'reviewLateEntry']);
        Route::get('/admin-alerts', [AdminAlertController::class, 'index']);
        Route::patch('/admin-alerts/{adminAlert}/read', [AdminAlertController::class, 'markRead']);
        Route::post('/admin-alerts/mark-all-read', [AdminAlertController::class, 'markAllRead']);
    });

    Route::middleware('permission:reports.view_all,reports.view_registration')->group(function () {
        Route::get('/reports/computer-movements', [ReportController::class, 'computerMovements']);
        Route::get('/reports/computer-registrations', [ReportController::class, 'computerRegistrations']);
        Route::get('/reports/export', [ReportController::class, 'export']);
    });

    // Audit Logs (Admin sees all; IT Officer sees own actions)
    Route::middleware('permission:audit_logs.view_all,audit_logs.view_own')->group(function () {
        Route::get('/audit-logs', [AuditLogController::class, 'index']);
    });

    // System Settings (System Administrator only)
    Route::middleware('permission:settings.manage')->group(function () {
        Route::get('/settings', [SystemSettingController::class, 'index']);
        Route::put('/settings', [SystemSettingController::class, 'update']);
    });
});

// Shared Checkpoint Terminal Routes (Version 1 manual checkpoint selection; no Security Officer login)
Route::prefix('checkpoint')->group(function () {
    Route::get('/options', [CheckpointController::class, 'activeOptions']);
    Route::post('/student-verifications/lookup', [StudentVerificationController::class, 'lookup']);
    Route::post('/student-verifications', [StudentVerificationController::class, 'store']);
    Route::get('/student-verifications/recent', [StudentVerificationController::class, 'recent']);
    Route::get('/students/{student}/photo', [StudentVerificationController::class, 'showPhoto']);
});

// QR-Paired Mobile Phone Scanner Sessions (short-lived random cache tokens)
Route::prefix('scanner-sessions')->group(function () {
    Route::post('/', [ScannerSessionController::class, 'store'])->middleware('throttle:30,1,scanner-create');
    Route::get('/{token}/status', [ScannerSessionController::class, 'status'])->middleware('throttle:180,1,scanner-status');
    Route::post('/{token}/heartbeat', [ScannerSessionController::class, 'heartbeat'])->middleware('throttle:120,1,scanner-heartbeat');
    Route::post('/{token}/scan', [ScannerSessionController::class, 'pushScan'])->middleware('throttle:120,1,scanner-scan');
    Route::delete('/{token}', [ScannerSessionController::class, 'destroy']);
});
