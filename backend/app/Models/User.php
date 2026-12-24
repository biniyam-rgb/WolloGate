<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

#[Fillable([
    'role_id',
    'name',
    'username',
    'employee_code',
    'email',
    'phone',
    'photo_path',
    'password',
    'is_active',
    'last_login_at',
    'deactivated_at',
    'deactivated_by',
])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    public const INTERACTIVE_ROLE_SLUGS = ['admin', 'it_officer'];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
            'last_login_at' => 'datetime',
            'deactivated_at' => 'datetime',
        ];
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    public function deactivator(): BelongsTo
    {
        return $this->belongsTo(self::class, 'deactivated_by');
    }

    public function isInteractiveStaff(): bool
    {
        $slug = $this->role?->slug;

        return $slug !== null && in_array($slug, self::INTERACTIVE_ROLE_SLUGS, true);
    }

    public function hasRole(string $slug): bool
    {
        return $this->role?->slug === $slug;
    }

    public function hasPermission(string $permissionSlug): bool
    {
        $role = $this->role;

        if (! $role) {
            return false;
        }

        if ($role->relationLoaded('permissions')) {
            return $role->permissions->contains('slug', $permissionSlug);
        }

        return $role->permissions()->where('slug', $permissionSlug)->exists();
    }

    /**
     * @return list<string>
     */
    public function permissionSlugs(): array
    {
        if (! $this->role) {
            return [];
        }

        $this->role->loadMissing('permissions');

        return $this->role->permissions->pluck('slug')->values()->all();
    }
}
