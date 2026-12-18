<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/user', function (Request $request) {
    return $request->user();
})->middleware('auth:sanctum');

Route::get('/test', function () {
    return response()->json([
        'application' => config('app.name', 'WolloGate'),
        'status' => 'success',
        'message' => 'WolloGate API is working!',
        'timezone' => config('app.timezone'),
        'timestamp' => now()->toIso8601String(),
    ]);
});