<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\StaffMember;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class StaffMemberController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = StaffMember::query()
            ->withCount('computers')
            ->orderBy('full_name');

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search): void {
                $q->where('staff_number', 'like', "%{$search}%")
                    ->orWhere('full_name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('department', 'like', "%{$search}%")
                    ->orWhere('job_title', 'like', "%{$search}%");
            });
        }

        if ($request->filled('is_temporary')) {
            $query->where('is_temporary', filter_var($request->query('is_temporary'), FILTER_VALIDATE_BOOLEAN));
        }

        if ($request->filled('is_active')) {
            $query->where('is_active', filter_var($request->query('is_active'), FILTER_VALIDATE_BOOLEAN));
        }

        $perPage = min(max((int) $request->query('per_page', 25), 1), 100);
        $paginated = $query->paginate($perPage);

        return response()->json([
            'staff_members' => collect($paginated->items())->map(fn (StaffMember $m) => $this->formatMember($m))->values(),
            'meta' => [
                'current_page' => $paginated->currentPage(),
                'last_page' => $paginated->lastPage(),
                'per_page' => $paginated->perPage(),
                'total' => $paginated->total(),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'staff_number' => ['nullable', 'string', 'max:64', 'unique:staff_members,staff_number'],
            'full_name' => ['required', 'string', 'max:255'],
            'email' => ['nullable', 'email', 'max:255'],
            'phone' => ['nullable', 'string', 'max:50'],
            'department' => ['nullable', 'string', 'max:255'],
            'job_title' => ['nullable', 'string', 'max:255'],
            'is_temporary' => ['sometimes', 'boolean'],
        ]);

        $isTemporary = (bool) ($validated['is_temporary'] ?? false);
        $actorId = $request->user()->id;

        $member = StaffMember::create([
            'staff_number' => isset($validated['staff_number']) ? trim((string) $validated['staff_number']) ?: null : null,
            'full_name' => trim($validated['full_name']),
            'email' => isset($validated['email']) ? strtolower(trim((string) $validated['email'])) ?: null : null,
            'phone' => isset($validated['phone']) ? trim((string) $validated['phone']) ?: null : null,
            'department' => isset($validated['department']) ? trim((string) $validated['department']) ?: null : null,
            'job_title' => isset($validated['job_title']) ? trim((string) $validated['job_title']) ?: null : null,
            'is_temporary' => $isTemporary,
            'data_source' => $isTemporary ? 'manual_temporary' : 'manual',
            'last_synced_at' => $isTemporary ? null : now(),
            'is_active' => true,
            'created_by' => $actorId,
            'updated_by' => $actorId,
        ]);

        AuditLogger::log(
            action: 'staff_member.created',
            request: $request,
            userId: $actorId,
            auditable: $member,
            newValues: [
                'staff_number' => $member->staff_number,
                'full_name' => $member->full_name,
                'is_temporary' => $member->is_temporary,
            ],
        );

        $member->loadCount('computers');

        return response()->json([
            'message' => $isTemporary
                ? 'Temporary staff owner record created successfully.'
                : 'Staff owner record created successfully.',
            'staff_member' => $this->formatMember($member),
        ], 201);
    }

    public function show(StaffMember $staffMember): JsonResponse
    {
        $staffMember->loadCount('computers');

        return response()->json([
            'staff_member' => $this->formatMember($staffMember),
        ]);
    }

    public function update(Request $request, StaffMember $staffMember): JsonResponse
    {
        $validated = $request->validate([
            'staff_number' => ['nullable', 'string', 'max:64', Rule::unique('staff_members', 'staff_number')->ignore($staffMember->id)],
            'full_name' => ['sometimes', 'required', 'string', 'max:255'],
            'email' => ['nullable', 'email', 'max:255'],
            'phone' => ['nullable', 'string', 'max:50'],
            'department' => ['nullable', 'string', 'max:255'],
            'job_title' => ['nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $oldSnapshot = [
            'staff_number' => $staffMember->staff_number,
            'full_name' => $staffMember->full_name,
            'email' => $staffMember->email,
            'is_active' => $staffMember->is_active,
        ];

        $staffMember->fill([
            'staff_number' => array_key_exists('staff_number', $validated)
                ? (trim((string) $validated['staff_number']) ?: null)
                : $staffMember->staff_number,
            'full_name' => isset($validated['full_name']) ? trim($validated['full_name']) : $staffMember->full_name,
            'email' => array_key_exists('email', $validated)
                ? (strtolower(trim((string) $validated['email'])) ?: null)
                : $staffMember->email,
            'phone' => array_key_exists('phone', $validated)
                ? (trim((string) $validated['phone']) ?: null)
                : $staffMember->phone,
            'department' => array_key_exists('department', $validated)
                ? (trim((string) $validated['department']) ?: null)
                : $staffMember->department,
            'job_title' => array_key_exists('job_title', $validated)
                ? (trim((string) $validated['job_title']) ?: null)
                : $staffMember->job_title,
            'is_active' => array_key_exists('is_active', $validated)
                ? (bool) $validated['is_active']
                : $staffMember->is_active,
            'updated_by' => $request->user()->id,
        ])->save();

        AuditLogger::log(
            action: 'staff_member.updated',
            request: $request,
            userId: $request->user()->id,
            auditable: $staffMember,
            oldValues: $oldSnapshot,
            newValues: [
                'staff_number' => $staffMember->staff_number,
                'full_name' => $staffMember->full_name,
                'email' => $staffMember->email,
                'is_active' => $staffMember->is_active,
            ],
        );

        $staffMember->loadCount('computers');

        return response()->json([
            'message' => 'Staff owner record updated successfully.',
            'staff_member' => $this->formatMember($staffMember),
        ]);
    }

    public function uploadPhoto(Request $request, StaffMember $staffMember): JsonResponse
    {
        $request->validate([
            'photo' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $previousPath = $staffMember->photo_path;
        $storedPath = Storage::disk('local')->putFile('photos/staff', $request->file('photo'));

        $staffMember->forceFill([
            'photo_path' => $storedPath,
            'updated_by' => $request->user()->id,
        ])->save();

        if ($previousPath && $previousPath !== $storedPath && Storage::disk('local')->exists($previousPath)) {
            Storage::disk('local')->delete($previousPath);
        }

        AuditLogger::log(
            action: 'staff_member.photo_updated',
            request: $request,
            userId: $request->user()->id,
            auditable: $staffMember,
        );

        $staffMember->loadCount('computers');

        return response()->json([
            'message' => 'Staff photo uploaded to protected private storage.',
            'staff_member' => $this->formatMember($staffMember),
        ]);
    }

    public function showPhoto(StaffMember $staffMember): StreamedResponse|JsonResponse
    {
        if (! $staffMember->photo_path || ! Storage::disk('local')->exists($staffMember->photo_path)) {
            return response()->json(['message' => 'Photo not available.'], 404);
        }

        return Storage::disk('local')->response($staffMember->photo_path, null, [
            'Cache-Control' => 'private, no-store, max-age=0',
        ]);
    }

    private function formatMember(StaffMember $member): array
    {
        $hasPhoto = (bool) ($member->photo_path && Storage::disk('local')->exists($member->photo_path));

        return [
            'id' => $member->id,
            'staff_number' => $member->staff_number,
            'full_name' => $member->full_name,
            'email' => $member->email,
            'phone' => $member->phone,
            'department' => $member->department,
            'job_title' => $member->job_title,
            'is_temporary' => $member->is_temporary,
            'is_active' => $member->is_active,
            'data_source' => $member->data_source,
            'last_synced_at' => $member->last_synced_at?->toIso8601String(),
            'reconciled_at' => $member->reconciled_at?->toIso8601String(),
            'has_photo' => $hasPhoto,
            'photo_url' => $hasPhoto ? "/api/staff-members/{$member->id}/photo" : null,
            'computers_count' => $member->computers_count ?? 0,
            'created_at' => $member->created_at?->toIso8601String(),
        ];
    }
}
