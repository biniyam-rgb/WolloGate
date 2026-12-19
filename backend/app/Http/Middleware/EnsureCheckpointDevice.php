<?php

namespace App\Http\Middleware;

use App\Models\CheckpointDevice;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureCheckpointDevice
{
    /**
     * Authenticate a shared checkpoint terminal by its registered device credential.
     * The assigned checkpoint is resolved exclusively on the server side.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $plainToken = $request->header('X-Device-Token') ?: $request->bearerToken();

        if (! is_string($plainToken) || trim($plainToken) === '') {
            return response()->json([
                'message' => 'Checkpoint device credential is required.',
            ], 401);
        }

        $device = CheckpointDevice::query()
            ->with('checkpoint')
            ->where('token_hash', CheckpointDevice::hashToken($plainToken))
            ->first();

        if (! $device) {
            return response()->json([
                'message' => 'Invalid checkpoint device credential.',
            ], 401);
        }

        if (! $device->is_active) {
            return response()->json([
                'message' => 'This checkpoint device has been deactivated.',
            ], 403);
        }

        if (! $device->checkpoint || ! $device->checkpoint->is_active) {
            return response()->json([
                'message' => 'The assigned checkpoint is currently inactive.',
            ], 403);
        }

        if ($device->last_seen_at === null || $device->last_seen_at->lt(now()->subMinute())) {
            $device->forceFill(['last_seen_at' => now()])->saveQuietly();
        }

        $request->attributes->set('checkpoint_device', $device);
        $request->attributes->set('checkpoint', $device->checkpoint);

        return $next($request);
    }
}
