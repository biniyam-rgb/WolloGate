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
            [
                'key' => 'curfew_enabled',
                'value' => '1',
                'value_type' => 'boolean',
                'group' => 'curfew',
                'description' => 'Enforce campus entry curfew hours with late-entry alerts and hard blocking past the maximum late limit.',
            ],
            [
                'key' => 'curfew_start_time',
                'value' => '21:00',
                'value_type' => 'string',
                'group' => 'curfew',
                'description' => 'Allowed entry cutoff time in 24-hour format (e.g. 21:00 = 3:00 evening Ethiopian LT / 9:00 PM).',
            ],
            [
                'key' => 'curfew_end_time',
                'value' => '06:00',
                'value_type' => 'string',
                'group' => 'curfew',
                'description' => 'Morning time when normal on-time entry resumes (e.g. 06:00 = 12:00 morning Ethiopian LT / 6:00 AM).',
            ],
            [
                'key' => 'curfew_max_late_minutes',
                'value' => '120',
                'value_type' => 'integer',
                'group' => 'curfew',
                'description' => 'Maximum minutes past curfew where Security Officers may allow entry (e.g. 120 = 2 hours). Arrivals at or past this limit are hard-blocked.',
            ],
            [
                'key' => 'curfew_repeat_window_days',
                'value' => '30',
                'value_type' => 'integer',
                'group' => 'curfew',
                'description' => 'Number of days counted when tracking repeat late entries for each student.',
            ],
            [
                'key' => 'curfew_repeat_alert_threshold',
                'value' => '2',
                'value_type' => 'integer',
                'group' => 'curfew',
                'description' => 'Number of late entries in the tracking window before alerting Admin as a repeat offender.',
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
