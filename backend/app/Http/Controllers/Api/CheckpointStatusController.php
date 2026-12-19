<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Models\CheckpointDevice;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CheckpointStatusController extends Controller
{
    public function status(Request $request): JsonResponse
    {
        /** @var CheckpointDevice $device */
        $device = $request->attributes->get('checkpoint_device');
        /** @var Checkpoint $checkpoint */
        $checkpoint = $request->attributes->get('checkpoint');

        return response()->json([
            'device' => [
                'id' => $device->id,
                'device_code' => $device->device_code,
                'name' => $device->name,
                'is_active' => $device->is_active,
                'last_seen_at' => $device->last_seen_at?->toIso8601String(),
            ],
            'checkpoint' => [
                'id' => $checkpoint->id,
                'code' => $checkpoint->code,
                'name' => $checkpoint->name,
                'location' => $checkpoint->location,
                'type' => $checkpoint->type,
                'is_active' => $checkpoint->is_active,
            ],
            'server_time' => now()->toIso8601String(),
            'timezone' => config('app.timezone'),
        ]);
    }
}
