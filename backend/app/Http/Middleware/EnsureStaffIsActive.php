<?php

namespace App\Http\Middleware;

use App\Services\StaffSessionService;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

class EnsureStaffIsActive
{
    public function __construct(private readonly StaffSessionService $sessionService) {}

    /**
     * Reject deactivated accounts or non-interactive roles (Security Officers use shared gate terminals).
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (! $user) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        $user = $user->fresh(['role']);

        if (! $user || ! $user->is_active || ! $user->isInteractiveStaff()) {
            $this->sessionService->revokeAll($user);
            Auth::guard('web')->logout();

            if ($request->hasSession()) {
                $request->session()->invalidate();
                $request->session()->regenerateToken();
            }

            return response()->json([
                'message' => 'Your staff account is deactivated or not permitted to access this portal.',
            ], 403);
        }

        return $next($request);
    }
}
