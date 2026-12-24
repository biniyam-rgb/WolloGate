<?php

namespace Database\Seeders;

use App\Models\SystemSetting;
use Illuminate\Database\Seeder;

class SystemSettingSeeder extends Seeder
{
    /**
     * Seed configurable system settings referenced by the specification.
     */
    public function run(): void
    {
        $settings = [
            [
                'key' => 'timezone',
                'value' => 'Africa/Addis_Ababa',
                'value_type' => 'string',
                'group' => 'general',
                'description' => 'Consistent campus timezone used across verifications, movements, and reports.',
            ],
            [
                'key' => 'calendar_mode',
                'value' => 'gregorian',
                'value_type' => 'string',
                'group' => 'general',
                'description' => 'Date and clock display format used across WolloGate: Gregorian, Ethiopian (calendar + local time), or Both.',
            ],
            [
                'key' => 'max_computers_per_owner',
                'value' => null,
                'value_type' => 'integer',
                'group' => 'computers',
                'description' => 'Optional maximum active registered computers per student (blank for unlimited).',
            ],
            [
                'key' => 'it_officer_can_update_any_computer',
                'value' => '1',
                'value_type' => 'boolean',
                'group' => 'computers',
                'description' => 'Policy controlling whether any IT Officer or only the registering officer may update/deactivate a computer (FR-059).',
            ],
            [
                'key' => 'email_notifications_enabled',
                'value' => '1',
                'value_type' => 'boolean',
                'group' => 'notifications',
                'description' => 'Controls whether informational exit emails are queued after recorded computer exits.',
            ],
        ];

        foreach ($settings as $setting) {
            SystemSetting::firstOrCreate(
                ['key' => $setting['key']],
                $setting
            );
        }
    }
}
