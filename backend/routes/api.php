<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CheckpointStatusController;
use App\Http\Controllers\Api\StaffController;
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
});

// Shared Checkpoint Terminal Routes (Registered Device Credential only)
Route::prefix('checkpoint')->middleware('auth.device')->group(function () {
    Route::get('/status', [CheckpointStatusController::class, 'status']);
});
