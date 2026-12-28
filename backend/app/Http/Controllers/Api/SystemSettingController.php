<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\SystemSetting;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SystemSettingController extends Controller
{
    public function index(): JsonResponse
    {
        $settings = SystemSetting::query()
            ->where('key', '!=', 'barcode_id_pattern')
            ->with('updater:id,name,username')
            ->orderBy('group')
            ->orderBy('id')
            ->get()
            ->map(fn (SystemSetting $s) => $this->formatSetting($s));

        return response()->json([
            'settings' => $settings,
        ]);
    }

    public function displayPreferences(): JsonResponse
    {
        return response()->json([
            'timezone' => SystemSetting::campusTimezone(),
            'calendar_mode' => SystemSetting::calendarMode(),
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'settings' => ['required', 'array', 'min:1'],
            'settings.*.key' => ['required', 'string', 'distinct', 'exists:system_settings,key'],
            'settings.*.value' => ['nullable', 'string', 'max:500'],
        ]);

        $items = $validated['settings'];
        $existingByKey = SystemSetting::whereIn('key', collect($items)->pluck('key'))->get()->keyBy('key');

        // Validate semantic rules per setting key before mutating.
        $errors = [];
        foreach ($items as $item) {
            $key = $item['key'];
            $rawVal = $item['value'] === null ? null : trim((string) $item['value']);
            $val = $rawVal === '' ? null : $rawVal;

            if ($key === 'timezone') {
                if ($val === null || ! in_array($val, timezone_identifiers_list(), true)) {
                    $errors['settings'] = ["Invalid timezone identifier: '{$val}'."];
                }
            } elseif ($key === 'calendar_mode') {
                if ($val === null || ! in_array($val, ['gregorian', 'ethiopian', 'both'], true)) {
                    $errors['settings'] = ['Calendar mode must be gregorian, ethiopian, or both.'];
                }
            } elseif ($key === 'max_computers_per_owner' && $val !== null) {
                if (! ctype_digit($val) || (int) $val < 1) {
                    $errors['settings'] = ['Max computers per owner must be a positive whole number or blank for unlimited.'];
                }
            } elseif (in_array($key, ['it_officer_can_update_any_computer', 'email_notifications_enabled', 'curfew_enabled'], true)) {
                if (! in_array($val, ['0', '1'], true)) {
                    $errors['settings'] = ["Setting '{$key}' must be '1' (enabled) or '0' (disabled)."];
                }
            } elseif (in_array($key, ['curfew_start_time', 'curfew_end_time'], true)) {
                if ($val === null || preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $val) !== 1) {
                    $errors['settings'] = ["Setting '{$key}' must be a valid 24-hour time (HH:MM)."];
                }
            } elseif ($key === 'curfew_max_late_minutes') {
                if ($val === null || ! ctype_digit($val) || (int) $val < 1 || (int) $val > 720) {
                    $errors['settings'] = ['Maximum late minutes must be a whole number between 1 and 720 (12 hours).'];
                }
            } elseif ($key === 'curfew_repeat_window_days') {
                if ($val === null || ! ctype_digit($val) || (int) $val < 1 || (int) $val > 365) {
                    $errors['settings'] = ['Repeat-late tracking window must be between 1 and 365 days.'];
                }
            } elseif ($key === 'curfew_repeat_alert_threshold') {
                if ($val === null || ! ctype_digit($val) || (int) $val < 2 || (int) $val > 20) {
                    $errors['settings'] = ['Repeat-late alert threshold must be between 2 and 20 late entries.'];
                }
            }
        }

        if (! empty($errors)) {
            return response()->json([
                'message' => $errors['settings'][0],
                'errors' => $errors,
            ], 422);
        }

        $actorId = $request->user()->id;
        $changed = [];

        DB::transaction(function () use ($items, $existingByKey, $actorId, &$changed, $request): void {
            foreach ($items as $item) {
                $key = $item['key'];
                /** @var SystemSetting $setting */
                $setting = $existingByKey[$key];
                $rawVal = $item['value'] === null ? null : trim((string) $item['value']);
                $newValue = $rawVal === '' ? null : $rawVal;

                if ($setting->value === $newValue) {
                    continue;
                }

                $oldValue = $setting->value;
                $setting->forceFill([
                    'value' => $newValue,
                    'updated_by' => $actorId,
                ])->save();

                $changed[$key] = ['old' => $oldValue, 'new' => $newValue];

                AuditLogger::log(
                    action: 'system_setting.updated',
                    request: $request,
                    userId: $actorId,
                    auditable: $setting,
                    oldValues: ['key' => $key, 'value' => $oldValue],
                    newValues: ['key' => $key, 'value' => $newValue],
                );
            }
        });

        $updatedSettings = SystemSetting::query()
            ->where('key', '!=', 'barcode_id_pattern')
            ->with('updater:id,name,username')
            ->orderBy('group')
            ->orderBy('id')
            ->get()
            ->map(fn (SystemSetting $s) => $this->formatSetting($s));

        return response()->json([
            'message' => count($changed) > 0
                ? 'System settings saved successfully.'
                : 'No settings were changed.',
            'changed_count' => count($changed),
            'settings' => $updatedSettings,
        ]);
    }

    private function formatSetting(SystemSetting $setting): array
    {
        return [
            'id' => $setting->id,
            'key' => $setting->key,
            'value' => $setting->value,
            'value_type' => $setting->value_type,
            'group' => $setting->group,
            'description' => $setting->description,
            'updated_at' => $setting->updated_at?->toIso8601String(),
            'updated_by' => $setting->updater ? [
                'id' => $setting->updater->id,
                'name' => $setting->updater->name,
                'username' => $setting->updater->username,
            ] : null,
        ];
    }
}
