<?php

namespace App\Services;

use App\Models\Student;
use App\Models\StudentVerification;
use App\Models\SystemSetting;
use Carbon\Carbon;

class CurfewPolicyService
{
    public const DEFAULT_START_TIME = '21:00';
    public const DEFAULT_END_TIME = '06:00';
    public const DEFAULT_MAX_LATE_MINUTES = 120;
    public const DEFAULT_REPEAT_WINDOW_DAYS = 30;
    public const DEFAULT_REPEAT_ALERT_THRESHOLD = 2;

    public function getPolicy(): array
    {
        $keys = [
            'curfew_enabled',
            'curfew_start_time',
            'curfew_end_time',
            'curfew_max_late_minutes',
            'curfew_repeat_window_days',
            'curfew_repeat_alert_threshold',
        ];

        $raw = SystemSetting::whereIn('key', $keys)->pluck('value', 'key');

        $enabledRaw = $raw['curfew_enabled'] ?? '1';
        $enabled = ! in_array(strtolower((string) $enabledRaw), ['0', 'false', 'off', 'no'], true);

        $startTime = $this->normalizeTime($raw['curfew_start_time'] ?? null, self::DEFAULT_START_TIME);
        $endTime = $this->normalizeTime($raw['curfew_end_time'] ?? null, self::DEFAULT_END_TIME);

        $maxLateMinutes = (int) ($raw['curfew_max_late_minutes'] ?? self::DEFAULT_MAX_LATE_MINUTES);
        if ($maxLateMinutes < 1 || $maxLateMinutes > 720) {
            $maxLateMinutes = self::DEFAULT_MAX_LATE_MINUTES;
        }

        $repeatWindowDays = (int) ($raw['curfew_repeat_window_days'] ?? self::DEFAULT_REPEAT_WINDOW_DAYS);
        if ($repeatWindowDays < 1 || $repeatWindowDays > 365) {
            $repeatWindowDays = self::DEFAULT_REPEAT_WINDOW_DAYS;
        }

        $repeatThreshold = (int) ($raw['curfew_repeat_alert_threshold'] ?? self::DEFAULT_REPEAT_ALERT_THRESHOLD);
        if ($repeatThreshold < 2 || $repeatThreshold > 20) {
            $repeatThreshold = self::DEFAULT_REPEAT_ALERT_THRESHOLD;
        }

        return [
            'enabled' => $enabled,
            'start_time' => $startTime,
            'end_time' => $endTime,
            'max_late_minutes' => $maxLateMinutes,
            'repeat_window_days' => $repeatWindowDays,
            'repeat_alert_threshold' => $repeatThreshold,
        ];
    }

    public function evaluate(?Carbon $at = null, ?Student $student = null): array
    {
        $policy = $this->getPolicy();
        $tz = SystemSetting::campusTimezone();
        $dbTz = config('app.timezone', 'Africa/Addis_Ababa');
        $localNow = ($at ? $at->copy() : now($tz))->timezone($tz);

        $base = [
            'enabled' => $policy['enabled'],
            'status' => 'normal',
            'is_late' => false,
            'is_blocked' => false,
            'start_time' => $policy['start_time'],
            'end_time' => $policy['end_time'],
            'max_late_minutes' => $policy['max_late_minutes'],
            'minutes_late' => 0,
            'minutes_remaining_before_block' => null,
            'repeat_window_days' => $policy['repeat_window_days'],
            'repeat_alert_threshold' => $policy['repeat_alert_threshold'],
            'previous_late_count' => 0,
            'offense_number' => null,
            'is_repeated_offender' => false,
            'suggested_action' => null,
            'message' => null,
        ];

        if (! $policy['enabled']) {
            return $base;
        }

        $startMinutes = $this->timeToMinutes($policy['start_time']);
        $endMinutes = $this->timeToMinutes($policy['end_time']);
        $currentMinutes = ($localNow->hour * 60) + $localNow->minute;

        $inCurfewWindow = false;
        $minutesLate = 0;

        if ($startMinutes > $endMinutes) {
            // Overnight window (e.g. 21:00 -> 06:00).
            if ($currentMinutes >= $startMinutes) {
                $inCurfewWindow = true;
                $minutesLate = $currentMinutes - $startMinutes;
            } elseif ($currentMinutes < $endMinutes) {
                $inCurfewWindow = true;
                $minutesLate = (1440 - $startMinutes) + $currentMinutes;
            }
        } elseif ($startMinutes < $endMinutes) {
            // Same-day window (e.g. 18:00 -> 23:00).
            if ($currentMinutes >= $startMinutes && $currentMinutes < $endMinutes) {
                $inCurfewWindow = true;
                $minutesLate = $currentMinutes - $startMinutes;
            }
        }

        if (! $inCurfewWindow) {
            return $base;
        }

        $isBlocked = $minutesLate >= $policy['max_late_minutes'];
        $previousLateCount = 0;
        if ($student) {
            $windowStartDb = $localNow
                ->copy()
                ->subDays($policy['repeat_window_days'])
                ->timezone($dbTz);

            $previousLateCount = StudentVerification::query()
                ->where('student_id', $student->id)
                ->where(function ($q): void {
                    $q->where('is_late_entry', true)
                        ->orWhere('is_curfew_blocked', true);
                })
                ->where('verified_at', '>=', $windowStartDb)
                ->count();
        }

        $offenseNumber = $previousLateCount + 1;
        $isRepeated = $offenseNumber >= $policy['repeat_alert_threshold'];

        $suggestedAction = $isBlocked
            ? 'Block entry (exceeded maximum late time)'
            : match (true) {
                $offenseNumber >= 3 => 'Disciplinary action',
                $offenseNumber === 2 => 'Written warning / Proctor notice',
                default => 'Verbal warning',
            };

        $lateLabel = $this->formatDuration($minutesLate);
        $limitLabel = $this->formatDuration($policy['max_late_minutes']);

        $message = $isBlocked
            ? "Entry blocked: {$lateLabel} after curfew ({$policy['start_time']}). Maximum allowed late time is {$limitLabel}."
            : "Late entry: {$lateLabel} after curfew ({$policy['start_time']}). Security Officers may allow entry; Administrator will be notified.";

        return [
            ...$base,
            'status' => $isBlocked ? 'late_blocked' : 'late_allowed',
            'is_late' => true,
            'is_blocked' => $isBlocked,
            'minutes_late' => $minutesLate,
            'minutes_remaining_before_block' => $isBlocked ? 0 : max(0, $policy['max_late_minutes'] - $minutesLate),
            'previous_late_count' => $previousLateCount,
            'offense_number' => $offenseNumber,
            'is_repeated_offender' => $isRepeated,
            'suggested_action' => $suggestedAction,
            'message' => $message,
        ];
    }

    public function formatDuration(int $minutes): string
    {
        if ($minutes < 60) {
            return "{$minutes} min";
        }
        $hours = intdiv($minutes, 60);
        $rem = $minutes % 60;
        if ($rem === 0) {
            return $hours === 1 ? '1 hr' : "{$hours} hr";
        }
        return "{$hours} hr {$rem} min";
    }

    private function normalizeTime(?string $value, string $fallback): string
    {
        $trimmed = trim((string) $value);
        if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $trimmed) === 1) {
            return $trimmed;
        }
        return $fallback;
    }

    private function timeToMinutes(string $hhmm): int
    {
        [$h, $m] = explode(':', $hhmm);
        return ((int) $h * 60) + (int) $m;
    }
}
