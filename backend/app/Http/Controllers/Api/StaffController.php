<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\StaffSessionService;
use App\Support\ValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class StaffController extends Controller
{
    public function __construct(private readonly StaffSessionService $sessionService) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'role' => ['nullable', 'string', 'exists:roles,slug'],
            'is_active' => ['nullable', 'in:0,1,true,false'],
        ]);

        $query = User::query()
            ->with('role')
            ->orderBy('name');

        if ($search = trim((string) ($validated['search'] ?? ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('username', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('employee_code', 'like', "%{$search}%");
            });
        }

        if ($roleSlug = ($validated['role'] ?? null)) {
            $query->whereHas('role', fn ($q) => $q->where('slug', $roleSlug));
        }

        if (array_key_exists('is_active', $validated) && $validated['is_active'] !== null && $validated['is_active'] !== '') {
            $query->where('is_active', filter_var($validated['is_active'], FILTER_VALIDATE_BOOLEAN));
        }

        $users = $query->get()->map(fn (User $user) => $this->formatStaff($user));

        $assignableRoles = Role::query()
            ->whereIn('slug', User::INTERACTIVE_ROLE_SLUGS)
            ->orderBy('id')
            ->get(['id', 'name', 'slug', 'description']);

        return response()->json([
            'users' => $users,
            'assignable_roles' => $assignableRoles,
        ]);
    }

    public function roles(): JsonResponse
    {
        $roles = Role::query()
            ->with('permissions:id,name,slug,module')
            ->orderBy('id')
            ->get()
            ->map(fn (Role $role) => [
                'id' => $role->id,
                'name' => $role->name,
                'slug' => $role->slug,
                'description' => $role->description,
                'interactive_login' => in_array($role->slug, User::INTERACTIVE_ROLE_SLUGS, true),
                'permissions' => $role->permissions->map(fn ($p) => [
                    'id' => $p->id,
                    'name' => $p->name,
                    'slug' => $p->slug,
                    'module' => $p->module,
                ])->values(),
            ]);

        return response()->json(['roles' => $roles]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:255'],
            'username' => ['required', 'string', 'min:2', 'max:100', 'alpha_dash', 'unique:users,username'],
            'employee_code' => ['nullable', 'string', 'max:100', 'unique:users,employee_code'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'phone' => ValidationRules::phone(),
            'role_id' => ['required', 'integer', 'exists:roles,id'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ], ValidationRules::messages());

        $role = Role::findOrFail($validated['role_id']);
        if (! in_array($role->slug, User::INTERACTIVE_ROLE_SLUGS, true)) {
            return response()->json([
                'message' => 'Only System Administrator and IT Officer accounts can be created for individual login.',
                'errors' => [
                    'role_id' => ['Security Officers operate via shared checkpoint terminals without individual accounts.'],
                ],
            ], 422);
        }

        $staff = User::create([
            'role_id' => $role->id,
            'name' => trim($validated['name']),
            'username' => trim($validated['username']),
            'employee_code' => isset($validated['employee_code']) ? trim((string) $validated['employee_code']) ?: null : null,
            'email' => strtolower(trim($validated['email'])),
            'phone' => isset($validated['phone']) ? trim((string) $validated['phone']) ?: null : null,
            'password' => Hash::make($validated['password']),
            'is_active' => true,
        ]);

        $staff->load('role');

        AuditLogger::log(
            action: 'staff.created',
            request: $request,
            userId: $request->user()->id,
            auditable: $staff,
            newValues: [
                'name' => $staff->name,
                'username' => $staff->username,
                'email' => $staff->email,
                'role' => $role->slug,
            ],
        );

        return response()->json([
            'message' => 'Staff account created successfully.',
            'user' => $this->formatStaff($staff),
        ], 201);
    }

    public function show(User $user): JsonResponse
    {
        $user->load('role');

        return response()->json([
            'user' => $this->formatStaff($user),
        ]);
    }

    public function update(Request $request, User $user): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'min:2', 'max:255'],
            'username' => ['sometimes', 'required', 'string', 'min:2', 'max:100', 'alpha_dash', Rule::unique('users', 'username')->ignore($user->id)],
            'employee_code' => ['nullable', 'string', 'max:100', Rule::unique('users', 'employee_code')->ignore($user->id)],
            'email' => ['sometimes', 'required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'phone' => ValidationRules::phone(),
            'role_id' => ['sometimes', 'required', 'integer', 'exists:roles,id'],
        ], ValidationRules::messages());

        $actor = $request->user();
        $oldSnapshot = [
            'name' => $user->name,
            'username' => $user->username,
            'email' => $user->email,
            'role_id' => $user->role_id,
        ];

        if (isset($validated['role_id'])) {
            $role = Role::findOrFail($validated['role_id']);
            if (! in_array($role->slug, User::INTERACTIVE_ROLE_SLUGS, true)) {
                return response()->json([
                    'message' => 'Only System Administrator and IT Officer roles are permitted for staff accounts.',
                    'errors' => [
                        'role_id' => ['Security Officers do not have individual login accounts.'],
                    ],
                ], 422);
            }

            if ($actor->id === $user->id && $role->slug !== 'admin') {
                return response()->json([
                    'message' => 'You cannot remove your own Administrator role.',
                ], 422);
            }
        }

        $user->fill($validated);
        if (isset($validated['email'])) {
            $user->email = strtolower(trim($validated['email']));
        }
        $user->save();
        $user->load('role');

        AuditLogger::log(
            action: 'staff.updated',
            request: $request,
            userId: $actor->id,
            auditable: $user,
            oldValues: $oldSnapshot,
            newValues: [
                'name' => $user->name,
                'username' => $user->username,
                'email' => $user->email,
                'role_id' => $user->role_id,
            ],
        );

        return response()->json([
            'message' => 'Staff account updated successfully.',
            'user' => $this->formatStaff($user),
        ]);
    }

    public function deactivate(Request $request, User $user): JsonResponse
    {
        $actor = $request->user();

        if ($actor->id === $user->id) {
            return response()->json([
                'message' => 'You cannot deactivate your own active Administrator account.',
            ], 422);
        }

        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $user->forceFill([
            'is_active' => false,
            'deactivated_at' => now(),
            'deactivated_by' => $actor->id,
        ])->save();

        $this->sessionService->revokeAll($user);
        $user->load('role');

        AuditLogger::log(
            action: 'staff.deactivated',
            request: $request,
            userId: $actor->id,
            auditable: $user,
            oldValues: ['is_active' => true],
            newValues: ['is_active' => false],
            reason: $validated['reason'] ?? 'Account deactivated by administrator',
        );

        return response()->json([
            'message' => 'Staff account deactivated and active sessions revoked.',
            'user' => $this->formatStaff($user),
        ]);
    }

    public function reactivate(Request $request, User $user): JsonResponse
    {
        $user->forceFill([
            'is_active' => true,
            'deactivated_at' => null,
            'deactivated_by' => null,
        ])->save();

        $user->load('role');

        AuditLogger::log(
            action: 'staff.reactivated',
            request: $request,
            userId: $request->user()->id,
            auditable: $user,
            oldValues: ['is_active' => false],
            newValues: ['is_active' => true],
        );

        return response()->json([
            'message' => 'Staff account reactivated successfully.',
            'user' => $this->formatStaff($user),
        ]);
    }

    public function resetPassword(Request $request, User $user): JsonResponse
    {
        $validated = $request->validate([
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $user->forceFill([
            'password' => Hash::make($validated['password']),
        ])->save();

        $this->sessionService->revokeAll($user);

        AuditLogger::log(
            action: 'staff.password_reset',
            request: $request,
            userId: $request->user()->id,
            auditable: $user,
            reason: 'Password reset by System Administrator',
        );

        return response()->json([
            'message' => 'Password reset successfully and existing sessions revoked.',
        ]);
    }

    private function formatStaff(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->username,
            'employee_code' => $user->employee_code,
            'email' => $user->email,
            'phone' => $user->phone,
            'is_active' => $user->is_active,
            'last_login_at' => $user->last_login_at?->toIso8601String(),
            'deactivated_at' => $user->deactivated_at?->toIso8601String(),
            'role' => $user->role ? [
                'id' => $user->role->id,
                'name' => $user->role->name,
                'slug' => $user->role->slug,
            ] : null,
        ];
    }
}
