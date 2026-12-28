<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Seeder;

class RolePermissionSeeder extends Seeder
{
    /**
     * Seed the default WolloGate roles and Section 3.4 permission matrix.
     */
    public function run(): void
    {
        $permissions = [
            ['slug' => 'dashboard.full', 'name' => 'Full Dashboard', 'module' => 'dashboard'],
            ['slug' => 'dashboard.operational', 'name' => 'Operational Dashboard', 'module' => 'dashboard'],
            ['slug' => 'staff.manage', 'name' => 'Manage Staff Accounts', 'module' => 'staff'],
            ['slug' => 'checkpoints.manage', 'name' => 'Manage Checkpoints', 'module' => 'checkpoints'],
            ['slug' => 'checkpoints.view_assigned', 'name' => 'View Selected Checkpoint (Shared Terminal)', 'module' => 'checkpoints'],
            ['slug' => 'students.import', 'name' => 'Import Student Data', 'module' => 'students'],
            ['slug' => 'students.import_assigned', 'name' => 'Import Student Data (When Assigned)', 'module' => 'students'],
            ['slug' => 'students.verify', 'name' => 'Verify Student ID at Gate', 'module' => 'students'],
            ['slug' => 'students.view', 'name' => 'View Full Student Records', 'module' => 'students'],
            ['slug' => 'students.view_limited', 'name' => 'Limited Student Record View', 'module' => 'students'],
            ['slug' => 'students.manage', 'name' => 'Authorized Student Record Management', 'module' => 'students'],
            ['slug' => 'visitors.manage', 'name' => 'Visitor Check-In & Checkout', 'module' => 'visitors'],
            ['slug' => 'computers.manage', 'name' => 'Register, Update & Deactivate Computers', 'module' => 'computers'],
            ['slug' => 'computers.exit_return', 'name' => 'Verify Computer Exit & Return', 'module' => 'computers'],
            ['slug' => 'reports.view_all', 'name' => 'View & Export All Reports', 'module' => 'reports'],
            ['slug' => 'reports.view_limited', 'name' => 'View Limited Operational Reports', 'module' => 'reports'],
            ['slug' => 'reports.view_registration', 'name' => 'View Registration Reports', 'module' => 'reports'],
            ['slug' => 'audit_logs.view_all', 'name' => 'View All Audit Logs', 'module' => 'audit_logs'],
            ['slug' => 'audit_logs.view_own', 'name' => 'View Own Audit Logs', 'module' => 'audit_logs'],
            ['slug' => 'settings.manage', 'name' => 'Manage System Settings', 'module' => 'settings'],
        ];

        $permissionIdsBySlug = [];
        foreach ($permissions as $permissionData) {
            $permission = Permission::updateOrCreate(
                ['slug' => $permissionData['slug']],
                [
                    'name' => $permissionData['name'],
                    'module' => $permissionData['module'],
                ]
            );
            $permissionIdsBySlug[$permission->slug] = $permission->id;
        }

        $roles = [
            [
                'slug' => 'admin',
                'name' => 'System Administrator',
                'description' => 'Manages staff accounts, roles, checkpoints, imports, records, reports, audit logs, and settings.',
                'permissions' => [
                    'dashboard.full',
                    'staff.manage',
                    'checkpoints.manage',
                    'students.import',
                    'students.verify',
                    'students.view',
                    'students.manage',
                    'visitors.manage',
                    'computers.manage',
                    'computers.exit_return',
                    'reports.view_all',
                    'audit_logs.view_all',
                    'settings.manage',
                ],
            ],
            [
                'slug' => 'security_officer',
                'name' => 'Security Officer',
                'description' => 'Operates the shared checkpoint terminal without individual login for student entry verification.',
                'permissions' => [
                    'checkpoints.view_assigned',
                    'students.verify',
                    'students.view_limited',
                ],
            ],
            [
                'slug' => 'it_officer',
                'name' => 'IT Officer',
                'description' => 'Views student records (read-only) and manages student computer registrations, exit/return verification, and computer reports.',
                'permissions' => [
                    'dashboard.operational',
                    'students.view',
                    'computers.manage',
                    'computers.exit_return',
                    'reports.view_registration',
                    'audit_logs.view_own',
                ],
            ],
        ];

        foreach ($roles as $roleData) {
            $role = Role::updateOrCreate(
                ['slug' => $roleData['slug']],
                [
                    'name' => $roleData['name'],
                    'description' => $roleData['description'],
                    'is_system' => true,
                ]
            );

            $permissionIds = array_map(
                fn (string $slug) => $permissionIdsBySlug[$slug],
                $roleData['permissions']
            );
            $role->permissions()->sync($permissionIds);
        }
    }
}
