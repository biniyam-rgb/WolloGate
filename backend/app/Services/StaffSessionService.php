<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;

class StaffSessionService
{
    /**
     * Immediately invalidate all stored DB sessions and tokens for a staff user.
     */
    public function revokeAll(User $user): void
    {
        DB::table('sessions')->where('user_id', $user->id)->delete();

        if (method_exists($user, 'tokens')) {
            $user->tokens()->delete();
        }
    }

    /**
     * Invalidate all sessions except the current browser session.
     */
    public function revokeOthers(User $user, ?string $currentSessionId): void
    {
        $query = DB::table('sessions')->where('user_id', $user->id);

        if ($currentSessionId) {
            $query->where('id', '!=', $currentSessionId);
        }

        $query->delete();
    }
}
