<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\StaffSessionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function __construct(private readonly StaffSessionService $sessionService) {}

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'login' => ['required_without:email', 'string', 'max:255'],
            'email' => ['required_without:login', 'string', 'max:255'],
            'password' => ['required', 'string'],
            'remember' => ['sometimes', 'boolean'],
        ]);

        $identifier = trim((string) ($validated['login'] ?? $validated['email'] ?? ''));
        $throttleKey = 'wologate-login:'.strtolower($identifier).'|'.$request->ip();

        if (RateLimiter::tooManyAttempts($throttleKey, 5)) {
            $seconds = RateLimiter::availableIn($throttleKey);

            return response()->json([
                'message' => "Too many login attempts. Please try again in {$seconds} seconds.",
            ], 429);
        }

        $user = User::query()
            ->with('role.permissions')
            ->where('email', $identifier)
            ->orWhere('username', $identifier)
            ->first();

        if (! $user || ! Hash::check($validated['password'], $user->password)) {
            RateLimiter::hit($throttleKey, 60);

            AuditLogger::log(
                action: 'auth.login_failed',
                request: $request,
                userId: $user?->id,
                newValues: ['identifier' => $identifier],
                reason: 'Invalid credentials',
            );

            return response()->json([
                'message' => 'Invalid username/email or password.',
            ], 401);
        }

        if (! $user->is_active) {
            AuditLogger::log(
                action: 'auth.login_blocked_inactive',
                request: $request,
                userId: $user->id,
                reason: 'Deactivated staff account attempted login',
            );

            return response()->json([
                'message' => 'Your account has been deactivated. Contact the System Administrator.',
            ], 403);
        }

        if (! $user->isInteractiveStaff()) {
            AuditLogger::log(
                action: 'auth.login_blocked_role',
                request: $request,
                userId: $user->id,
                reason: 'Role does not permit interactive portal login',
            );

            return response()->json([
                'message' => 'Security Officers do not log in individually. Use a registered checkpoint terminal.',
            ], 403);
        }

        RateLimiter::clear($throttleKey);

        Auth::guard('web')->login($user, (bool) ($validated['remember'] ?? false));

        if ($request->hasSession()) {
            $request->session()->regenerate();
        }

        $user->forceFill(['last_login_at' => now()])->saveQuietly();

        AuditLogger::log(
            action: 'auth.login',
            request: $request,
            userId: $user->id,
            auditable: $user,
        );

        return response()->json([
            'message' => 'Logged in successfully.',
            'user' => $this->formatUser($user),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();

        if ($user) {
            AuditLogger::log(
                action: 'auth.logout',
                request: $request,
                userId: $user->id,
                auditable: $user,
            );
        }

        Auth::guard('web')->logout();

        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json([
            'message' => 'Logged out successfully.',
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user()->load('role.permissions');

        return response()->json([
            'user' => $this->formatUser($user),
        ]);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => ['required', 'string', 'current_password'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $user = $request->user();
        $user->forceFill([
            'password' => Hash::make($validated['password']),
        ])->save();

        $currentSessionId = $request->hasSession() ? $request->session()->getId() : null;
        $this->sessionService->revokeOthers($user, $currentSessionId);

        AuditLogger::log(
            action: 'auth.password_changed',
            request: $request,
            userId: $user->id,
            auditable: $user,
        );

        return response()->json([
            'message' => 'Password updated successfully.',
        ]);
    }

    private function formatUser(User $user): array
    {
        $user->loadMissing('role.permissions');

        return [
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->username,
            'employee_code' => $user->employee_code,
            'email' => $user->email,
            'phone' => $user->phone,
            'is_active' => $user->is_active,
            'last_login_at' => $user->last_login_at?->toIso8601String(),
            'role' => $user->role ? [
                'id' => $user->role->id,
                'name' => $user->role->name,
                'slug' => $user->role->slug,
            ] : null,
            'permissions' => $user->permissionSlugs(),
        ];
    }
}
