<?php

namespace Database\Seeders;

use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        $this->call([
            RolePermissionSeeder::class,
            AcademicStatusSeeder::class,
            SystemSettingSeeder::class,
        ]);

        $adminRole = Role::where('slug', 'admin')->first();

        if ($adminRole) {
            User::firstOrCreate(
                ['email' => 'admin@wollogate.edu.et'],
                [
                    'role_id' => $adminRole->id,
                    'name' => 'WolloGate System Administrator',
                    'username' => 'admin',
                    'password' => Hash::make(env('ADMIN_SEED_PASSWORD', 'ChangeMe123!')),
                    'is_active' => true,
                    'email_verified_at' => now(),
                ]
            );
        }
    }
}
