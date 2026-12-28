<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\StaffSessionService;
use App\Support\ValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rules\Password;
use Symfony\Component\HttpFoundation\StreamedResponse;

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

    public function updateProfile(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:255'],
            'phone' => ValidationRules::phone(),
        ], ValidationRules::messages());

        $user = $request->user();
        $oldValues = [
            'name' => $user->name,
            'phone' => $user->phone,
        ];

        $user->forceFill([
            'name' => trim($validated['name']),
            'phone' => isset($validated['phone']) ? trim((string) $validated['phone']) ?: null : null,
        ])->save();

        AuditLogger::log(
            action: 'profile.updated',
            request: $request,
            userId: $user->id,
            auditable: $user,
            oldValues: $oldValues,
            newValues: [
                'name' => $user->name,
                'phone' => $user->phone,
            ],
        );

        return response()->json([
            'message' => 'Profile updated successfully.',
            'user' => $this->formatUser($user->fresh('role.permissions')),
        ]);
    }

    public function uploadProfilePhoto(Request $request): JsonResponse
    {
        $request->validate([
            'photo' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $user = $request->user();
        $previousPath = $user->photo_path;
        $storedPath = Storage::disk('local')->putFile('photos/users', $request->file('photo'));

        $user->forceFill([
            'photo_path' => $storedPath,
        ])->save();

        if ($previousPath && $previousPath !== $storedPath && Storage::disk('local')->exists($previousPath)) {
            Storage::disk('local')->delete($previousPath);
        }

        AuditLogger::log(
            action: 'profile.photo_updated',
            request: $request,
            userId: $user->id,
            auditable: $user,
        );

        return response()->json([
            'message' => 'Profile photo updated successfully.',
            'user' => $this->formatUser($user->fresh('role.permissions')),
        ]);
    }

    public function deleteProfilePhoto(Request $request): JsonResponse
    {
        $user = $request->user();
        $previousPath = $user->photo_path;

        if ($previousPath && Storage::disk('local')->exists($previousPath)) {
            Storage::disk('local')->delete($previousPath);
        }

        $user->forceFill([
            'photo_path' => null,
        ])->save();

        AuditLogger::log(
            action: 'profile.photo_removed',
            request: $request,
            userId: $user->id,
            auditable: $user,
        );

        return response()->json([
            'message' => 'Profile photo removed.',
            'user' => $this->formatUser($user->fresh('role.permissions')),
        ]);
    }

    public function showProfilePhoto(Request $request): StreamedResponse|JsonResponse
    {
        $user = $request->user();
        if (! $user->photo_path || ! Storage::disk('local')->exists($user->photo_path)) {
            return response()->json(['message' => 'Photo not available.'], 404);
        }

        return Storage::disk('local')->response($user->photo_path, null, [
            'Cache-Control' => 'private, max-age=300',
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
        $hasPhoto = (bool) ($user->photo_path && Storage::disk('local')->exists($user->photo_path));
        $version = $user->updated_at?->timestamp ?? 0;

        return [
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->username,
            'employee_code' => $user->employee_code,
            'email' => $user->email,
            'phone' => $user->phone,
            'has_photo' => $hasPhoto,
            'photo_url' => $hasPhoto ? "/api/profile/photo?v={$version}" : null,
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
