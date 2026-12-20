<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CheckpointController;
use App\Http\Controllers\Api\ComputerController;
use App\Http\Controllers\Api\ReconciliationController;
use App\Http\Controllers\Api\StaffController;
use App\Http\Controllers\Api\StaffMemberController;
use App\Http\Controllers\Api\StudentController;
use App\Http\Controllers\Api\StudentImportController;
use App\Http\Controllers\Api\StudentVerificationController;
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

// Interactive Staff Authentication (System Administrator & IT Officer only)
Route::post('/login', [AuthController::class, 'login']);

Route::middleware(['auth:sanctum', 'active.staff'])->group(function () {
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/user', [AuthController::class, 'me']);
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

    // Student & Staff Owner Records + Protected Photos (Admin & IT Officer)
    Route::middleware('permission:students.view,students.manage')->group(function () {
        Route::get('/students', [StudentController::class, 'index']);
        Route::get('/students/search', [StudentController::class, 'index']);
        Route::get('/students/{student}', [StudentController::class, 'show']);
        Route::get('/students/{student}/history', [StudentController::class, 'history']);
        Route::get('/students/{student}/photo', [StudentController::class, 'showPhoto']);

        Route::get('/staff-members', [StaffMemberController::class, 'index']);
        Route::get('/staff-members/{staffMember}', [StaffMemberController::class, 'show']);
        Route::get('/staff-members/{staffMember}/photo', [StaffMemberController::class, 'showPhoto']);
    });

    Route::middleware('permission:students.manage')->group(function () {
        Route::post('/students', [StudentController::class, 'store']);
        Route::put('/students/{student}', [StudentController::class, 'update']);
        Route::post('/students/{student}/photo', [StudentController::class, 'uploadPhoto']);

        Route::post('/staff-members', [StaffMemberController::class, 'store']);
        Route::put('/staff-members/{staffMember}', [StaffMemberController::class, 'update']);
        Route::post('/staff-members/{staffMember}/photo', [StaffMemberController::class, 'uploadPhoto']);

        Route::get('/reconciliation', [ReconciliationController::class, 'index']);
        Route::post('/reconciliation/review', [ReconciliationController::class, 'review']);
    });

    // Student Data Import (Administrator, or IT Officer if assigned)
    Route::middleware('permission:students.import,students.import_assigned')->group(function () {
        Route::get('/imports/students', [StudentImportController::class, 'index']);
        Route::get('/imports/students/template', [StudentImportController::class, 'template']);
        Route::post('/imports/students/preview', [StudentImportController::class, 'preview']);
        Route::post('/imports/students/{dataImport}/confirm', [StudentImportController::class, 'confirm']);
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
});

// Shared Checkpoint Terminal Routes (Version 1 manual checkpoint selection; no Security Officer login)
Route::prefix('checkpoint')->group(function () {
    Route::get('/options', [CheckpointController::class, 'activeOptions']);
    Route::post('/student-verifications/lookup', [StudentVerificationController::class, 'lookup']);
    Route::post('/student-verifications', [StudentVerificationController::class, 'store']);
    Route::get('/student-verifications/recent', [StudentVerificationController::class, 'recent']);
    Route::get('/students/{student}/photo', [StudentVerificationController::class, 'showPhoto']);
});
