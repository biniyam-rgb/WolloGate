<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Checkpoint;
use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\DataImport;
use App\Models\NotificationLog;
use App\Models\Student;
use App\Models\StudentVerification;
use App\Models\SystemSetting;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

class DashboardController extends Controller
{
    public function summary(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'range' => ['sometimes', 'string', 'in:today,7d,30d'],
            'checkpoint_id' => [
                'nullable',
                function (string $attribute, mixed $value, \Closure $fail): void {
                    if ($value === '' || $value === null || $value === 'all') {
                        return;
                    }
                    if (! ctype_digit((string) $value) || ! Checkpoint::whereKey((int) $value)->exists()) {
                        $fail('The selected checkpoint is invalid.');
                    }
                },
            ],
        ]);

        $isFullDashboard = (bool) $request->user()?->hasPermission('dashboard.full');

        $range = $validated['range'] ?? 'today';

        $rawCheckpointId = $validated['checkpoint_id'] ?? null;
        $checkpointId = $rawCheckpointId !== null && $rawCheckpointId !== '' && $rawCheckpointId !== 'all'
            ? (int) $rawCheckpointId
            : null;

        $tz = SystemSetting::campusTimezone();
        $dbTz = config('app.timezone', 'Africa/Addis_Ababa');
        $now = now($tz);
        $todayStart = $now->copy()->startOfDay();
        $nowDb = $now->copy()->timezone($dbTz);
        $todayStartDb = $todayStart->copy()->timezone($dbTz);

        [$periodStart, $prevStart, $prevEnd, $comparisonLabel] = match ($range) {
            '7d' => [
                $now->copy()->subDays(6)->startOfDay(),
                $now->copy()->subDays(13)->startOfDay(),
                $now->copy()->subDays(6)->startOfDay()->subSecond(),
                'vs prior 7 days',
            ],
            '30d' => [
                $now->copy()->subDays(29)->startOfDay(),
                $now->copy()->subDays(59)->startOfDay(),
                $now->copy()->subDays(29)->startOfDay()->subSecond(),
                'vs prior 30 days',
            ],
            default => [
                $todayStart->copy(),
                $todayStart->copy()->subDay(),
                $todayStart->copy()->subSecond(),
                'vs yesterday',
            ],
        };

        $periodStartDb = $periodStart->copy()->timezone($dbTz);
        $prevStartDb = $prevStart->copy()->timezone($dbTz);
        $prevEndDb = $prevEnd->copy()->timezone($dbTz);

        $scopedVerifications = collect();
        $entriesAllowedToday = 0;
        $entriesDeniedToday = 0;
        $prevAllowedCount = 0;
        $prevDeniedCount = 0;
        $periodAllowedCount = 0;
        $periodDeniedCount = 0;
        $pendingLateReviews = 0;
        $curfewBlockedToday = 0;
        $officialStudentsCount = 0;
        $missingStudentPhotos = 0;
        $lastImport = null;

        if ($isFullDashboard) {
            $verificationsQuery = StudentVerification::query()
                ->when($checkpointId, fn ($q) => $q->where('checkpoint_id', $checkpointId));

            $entriesAllowedToday = (clone $verificationsQuery)
                ->where('result', 'entry_allowed')
                ->where('verified_at', '>=', $todayStartDb)
                ->count();

            $entriesDeniedToday = (clone $verificationsQuery)
                ->where('result', 'entry_denied')
                ->where('verified_at', '>=', $todayStartDb)
                ->count();

            $periodVerifications = (clone $verificationsQuery)
                ->whereBetween('verified_at', [$periodStartDb, $nowDb])
                ->get(['checkpoint_id', 'result', 'verified_at']);

            $prevAllowedCount = (clone $verificationsQuery)
                ->where('result', 'entry_allowed')
                ->whereBetween('verified_at', [$prevStartDb, $prevEndDb])
                ->count();

            $prevDeniedCount = (clone $verificationsQuery)
                ->where('result', 'entry_denied')
                ->whereBetween('verified_at', [$prevStartDb, $prevEndDb])
                ->count();

            $periodAllowedCount = $periodVerifications->where('result', 'entry_allowed')->count();
            $periodDeniedCount = $periodVerifications->where('result', 'entry_denied')->count();
            $scopedVerifications = $periodVerifications;

            $pendingLateReviews = StudentVerification::where('is_late_entry', true)
                ->where('late_penalty_status', 'pending_review')
                ->count();
            $curfewBlockedToday = (clone $verificationsQuery)
                ->where('is_curfew_blocked', true)
                ->where('verified_at', '>=', $todayStartDb)
                ->count();
            $officialStudentsCount = Student::where('is_temporary', false)->count();
            $missingStudentPhotos = Student::where('is_temporary', false)->whereNull('photo_path')->count();
            $lastImport = DataImport::whereIn('status', ['completed', 'completed_with_errors'])
                ->latest('completed_at')
                ->first();
        }

        $movementsQuery = ComputerMovement::query()
            ->where('movement_type', 'exit')
            ->when($checkpointId, fn ($q) => $q->where('checkpoint_id', $checkpointId));

        $periodMovements = (clone $movementsQuery)
            ->whereBetween('movement_time', [$periodStartDb, $nowDb])
            ->get(['checkpoint_id', 'movement_type', 'movement_time']);

        $prevMovementsCount = (clone $movementsQuery)
            ->whereBetween('movement_time', [$prevStartDb, $prevEndDb])
            ->count();

        $periodExits = $periodMovements->count();
        $periodMovementsTotal = $periodExits;

        // Registered computers donut breakdown (campus-wide inventory)
        $totalComputers = Computer::count();
        $activeComputers = Computer::query()
            ->where('status', 'active')
            ->with('latestValidMovement')
            ->get();

        $computersOutside = $activeComputers
            ->filter(fn (Computer $computer) => $computer->currentMovementState() === 'recorded_outside')
            ->count();

        $computersInside = max(0, $activeComputers->count() - $computersOutside);
        $inactiveComputers = max(0, $totalComputers - $activeComputers->count());

        // Time-series for line chart & sparklines
        [$entriesSeries, $sparkAllowed, $sparkDenied, $sparkMovements, $entriesPeak] = $this->buildTimeSeries(
            $range,
            $now,
            $periodStart,
            $scopedVerifications,
            $periodMovements,
            $tz
        );

        // Last 7 days computer exits bar chart
        $sevenDayStart = $now->copy()->subDays(6)->startOfDay();
        $sevenDayMovements = (clone $movementsQuery)
            ->whereBetween('movement_time', [$sevenDayStart->copy()->timezone($dbTz), $nowDb])
            ->get(['movement_type', 'movement_time']);

        $computerMovements7d = $this->buildSevenDayComputerSeries($now, $sevenDayMovements, $tz);
        $outsideSparkline = array_map(fn (array $d) => $d['exits'], $computerMovements7d);
        $todayExits = $computerMovements7d[count($computerMovements7d) - 1]['exits'] ?? 0;
        $yesterdayExits = $computerMovements7d[count($computerMovements7d) - 2]['exits'] ?? 0;

        // Checkpoints dropdown + activity by checkpoint
        $allCheckpoints = Checkpoint::query()
            ->orderByDesc('is_active')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_active']);

        $checkpointActivity = $this->buildCheckpointActivity(
            $allCheckpoints,
            $scopedVerifications,
            $periodMovements,
            $checkpointId
        );

        $peakHourWindow = $this->computePeakHourWindow($scopedVerifications, $periodMovements, $tz);

        // Operational / System health counts
        $failedNotifications = NotificationLog::where('status', 'failed')->count();
        $pendingNotifications = NotificationLog::where('status', 'pending')->count();
        $activeCheckpoints = $allCheckpoints->where('is_active', true)->count();

        // Recent activity list (filtered by checkpoint when selected)
        $recentStudentVerifications = $isFullDashboard
            ? StudentVerification::query()
                ->when($checkpointId, fn ($q) => $q->where('checkpoint_id', $checkpointId))
                ->with(['student:id,student_number,full_name', 'checkpoint:id,code,name'])
                ->orderByDesc('verified_at')
                ->orderByDesc('id')
                ->limit(6)
                ->get()
                ->map(fn (StudentVerification $item) => [
                    'id' => 'sv-'.$item->id,
                    'time' => $item->verified_at?->toIso8601String(),
                    'checkpoint_code' => $item->checkpoint?->code ?? '—',
                    'checkpoint_name' => $item->checkpoint?->name ?? '—',
                    'subject' => $item->student?->student_number ?? $item->extracted_student_number ?? $item->scanned_value,
                    'subject_name' => $item->student?->full_name,
                    'action' => $item->method === 'manual_search' ? 'Entry search' : 'Entry scan',
                    'result' => $item->result === 'entry_allowed' ? 'Allowed' : 'Rejected',
                    'tone' => $item->result === 'entry_allowed' ? 'success' : 'danger',
                ])
            : collect();

        $recentComputerMovements = (clone $movementsQuery)
            ->with(['computer:id,registration_code,serial_number', 'checkpoint:id,code,name', 'officer:id,name'])
            ->orderByDesc('movement_time')
            ->orderByDesc('id')
            ->limit(6)
            ->get()
            ->map(fn (ComputerMovement $item) => [
                'id' => 'cm-'.$item->id,
                'time' => $item->movement_time?->toIso8601String(),
                'checkpoint_code' => $item->checkpoint?->code ?? '—',
                'checkpoint_name' => $item->checkpoint?->name ?? '—',
                'subject' => $item->scanned_serial,
                'subject_name' => $item->computer?->registration_code,
                'action' => 'Computer exit',
                'result' => $item->verification_result === 'verified' ? 'Verified' : ucfirst(str_replace('_', ' ', $item->verification_result)),
                'tone' => $item->is_valid_movement ? 'success' : 'warning',
            ]);

        $recentActivity = $recentStudentVerifications
            ->concat($recentComputerMovements)
            ->sortByDesc('time')
            ->take(8)
            ->values();

        $systemHealth = $isFullDashboard
            ? [
                [
                    'id' => 'student-import',
                    'label' => 'Student data import',
                    'value' => $lastImport?->completed_at?->copy()->timezone($tz)->format('d M Y') ?? 'No imports yet',
                    'status' => $lastImport ? 'ok' : 'warning',
                    'to' => '/imports',
                ],
                [
                    'id' => 'exit-email',
                    'label' => 'Exit email service',
                    'value' => $failedNotifications > 0
                        ? "{$failedNotifications} failed"
                        : ($pendingNotifications > 0 ? "{$pendingNotifications} queued" : 'Healthy'),
                    'status' => $failedNotifications > 0 ? 'warning' : 'ok',
                    'to' => '/computers?tab=notifications',
                ],
                [
                    'id' => 'active-checkpoints',
                    'label' => 'Active checkpoints',
                    'value' => $activeCheckpoints > 0 ? "{$activeCheckpoints} active" : 'None active',
                    'status' => $activeCheckpoints > 0 ? 'ok' : 'danger',
                    'to' => '/checkpoints',
                ],
                [
                    'id' => 'student-photos',
                    'label' => 'Student photos',
                    'value' => $officialStudentsCount === 0
                        ? 'No students yet'
                        : ($missingStudentPhotos > 0 ? "{$missingStudentPhotos} missing" : 'All complete'),
                    'status' => $officialStudentsCount > 0 && $missingStudentPhotos === 0 ? 'ok' : 'warning',
                    'to' => '/students',
                ],
            ]
            : [
                [
                    'id' => 'exit-email',
                    'label' => 'Exit email service',
                    'value' => $failedNotifications > 0
                        ? "{$failedNotifications} failed"
                        : ($pendingNotifications > 0 ? "{$pendingNotifications} queued" : 'Healthy'),
                    'status' => $failedNotifications > 0 ? 'warning' : 'ok',
                    'to' => null,
                ],
                [
                    'id' => 'active-checkpoints',
                    'label' => 'Active checkpoints',
                    'value' => $activeCheckpoints > 0 ? "{$activeCheckpoints} active" : 'None active',
                    'status' => $activeCheckpoints > 0 ? 'ok' : 'danger',
                    'to' => null,
                ],
            ];

        $needsAttention = [];
        if ($isFullDashboard && $curfewBlockedToday > 0) {
            $needsAttention[] = [
                'id' => 'curfew-blocked-today',
                'label' => "{$curfewBlockedToday} entry attempt(s) blocked today (exceeded curfew limit)",
                'to' => '/reports?tab=late_entries',
                'tone' => 'danger',
            ];
        }
        if ($isFullDashboard && $pendingLateReviews > 0) {
            $needsAttention[] = [
                'id' => 'pending-late-reviews',
                'label' => "{$pendingLateReviews} late student entry record(s) awaiting Admin review",
                'to' => '/reports?tab=late_entries',
                'tone' => 'warning',
            ];
        }
        if ($failedNotifications > 0) {
            $needsAttention[] = [
                'id' => 'failed-notifications',
                'label' => "{$failedNotifications} exit email notification(s) failed",
                'to' => $isFullDashboard ? '/computers?tab=notifications' : null,
                'tone' => 'danger',
            ];
        }
        if ($pendingNotifications > 0) {
            $queueDriver = config('queue.default', 'sync');
            $hint = $queueDriver === 'sync'
                ? 'configure SMTP in .env and run php artisan wollogate:send-pending-emails'
                : 'run php artisan queue:work';
            $needsAttention[] = [
                'id' => 'pending-notifications',
                'label' => "{$pendingNotifications} exit email notification(s) pending delivery ({$hint})",
                'to' => $isFullDashboard ? '/computers?tab=notifications' : null,
                'tone' => 'warning',
            ];
        }
        if ($isFullDashboard && $activeCheckpoints === 0) {
            $needsAttention[] = [
                'id' => 'no-checkpoints',
                'label' => 'No active checkpoints configured',
                'to' => '/checkpoints',
                'tone' => 'danger',
            ];
        }
        if ($isFullDashboard) {
            if ($lastImport) {
                $needsAttention[] = [
                    'id' => 'last-import',
                    'label' => 'Last student import: '.$lastImport->completed_at?->copy()->timezone($tz)->format('d M Y H:i'),
                    'to' => '/imports',
                    'tone' => 'neutral',
                ];
            } else {
                $needsAttention[] = [
                    'id' => 'no-import',
                    'label' => 'No completed student Excel import yet',
                    'to' => '/imports',
                    'tone' => 'neutral',
                ];
            }
        }

        $kpis = [
            'computers_outside' => $computersOutside,
            'active_computers' => $activeComputers->count(),
            'active_checkpoints' => $activeCheckpoints,
            'failed_notifications' => $failedNotifications,
            'computer_movements' => [
                'value' => $periodMovementsTotal,
                'exits' => $periodExits,
                'previous' => $prevMovementsCount,
                'delta' => $periodMovementsTotal - $prevMovementsCount,
                'delta_label' => $this->formatCountDelta($periodMovementsTotal, $prevMovementsCount),
                'comparison_label' => $comparisonLabel,
                'sparkline' => $sparkMovements,
            ],
            'computers_outside_summary' => [
                'value' => $computersOutside,
                'active_computers' => $activeComputers->count(),
                'delta' => $todayExits - $yesterdayExits,
                'delta_label' => $this->formatCountDelta($todayExits, $yesterdayExits),
                'comparison_label' => 'exits vs yesterday',
                'sparkline' => $outsideSparkline,
            ],
        ];

        if ($isFullDashboard) {
            $kpis['entries_allowed_today'] = $entriesAllowedToday;
            $kpis['entries_denied_today'] = $entriesDeniedToday;
            $kpis['active_students'] = $officialStudentsCount;
            $kpis['pending_late_reviews'] = $pendingLateReviews;
            $kpis['curfew_blocked_today'] = $curfewBlockedToday;
            $kpis['allowed'] = [
                'value' => $periodAllowedCount,
                'previous' => $prevAllowedCount,
                'delta' => $periodAllowedCount - $prevAllowedCount,
                'delta_label' => $this->formatPercentOrCountDelta($periodAllowedCount, $prevAllowedCount),
                'comparison_label' => $comparisonLabel,
                'sparkline' => $sparkAllowed,
            ];
            $kpis['denied'] = [
                'value' => $periodDeniedCount,
                'previous' => $prevDeniedCount,
                'delta' => $periodDeniedCount - $prevDeniedCount,
                'delta_label' => $this->formatCountDelta($periodDeniedCount, $prevDeniedCount),
                'comparison_label' => $comparisonLabel,
                'sparkline' => $sparkDenied,
            ];
        }

        return response()->json([
            'scope' => $isFullDashboard ? 'full' : 'computers_only',
            'filters' => [
                'range' => $range,
                'checkpoint_id' => $checkpointId,
                'comparison_label' => $comparisonLabel,
            ],
            'checkpoints' => $allCheckpoints->map(fn (Checkpoint $cp) => [
                'id' => $cp->id,
                'code' => $cp->code,
                'name' => $cp->name,
                'is_active' => (bool) $cp->is_active,
            ])->values(),
            'kpis' => $kpis,
            'entries_series' => $isFullDashboard ? $entriesSeries : [],
            'entries_peak' => $isFullDashboard ? $entriesPeak : null,
            'computer_breakdown' => [
                'total' => $totalComputers,
                'inside_campus' => $computersInside,
                'outside_campus' => $computersOutside,
                'inactive' => $inactiveComputers,
            ],
            'computer_movements_7d' => $computerMovements7d,
            'checkpoint_activity' => $checkpointActivity,
            'peak_hour_window' => $peakHourWindow,
            'recent_activity' => $recentActivity,
            'system_health' => $systemHealth,
            'needs_attention' => $needsAttention,
            'generated_at' => $now->toIso8601String(),
        ]);
    }

    /**
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, int>, 2: array<int, int>, 3: array<int, int>, 4: array<string, mixed>|null}
     */
    private function buildTimeSeries(
        string $range,
        Carbon $now,
        Carbon $periodStart,
        Collection $verifications,
        Collection $movements,
        string $tz
    ): array {
        if ($range === 'today') {
            $minHour = 6;
            $maxHour = max(18, $now->copy()->timezone($tz)->hour);

            foreach ($verifications as $v) {
                $h = $v->verified_at?->copy()->timezone($tz)->hour;
                if ($h !== null) {
                    $minHour = min($minHour, $h);
                    $maxHour = max($maxHour, $h);
                }
            }
            foreach ($movements as $m) {
                $h = $m->movement_time?->copy()->timezone($tz)->hour;
                if ($h !== null) {
                    $minHour = min($minHour, $h);
                    $maxHour = max($maxHour, $h);
                }
            }

            $buckets = [];
            for ($h = $minHour; $h <= $maxHour; $h++) {
                $buckets[$h] = [
                    'key' => $h,
                    'label' => str_pad((string) $h, 2, '0', STR_PAD_LEFT).':00',
                    'short_label' => str_pad((string) $h, 2, '0', STR_PAD_LEFT),
                    'allowed' => 0,
                    'denied' => 0,
                    'movements' => 0,
                ];
            }

            foreach ($verifications as $v) {
                $h = $v->verified_at?->copy()->timezone($tz)->hour;
                if ($h !== null && isset($buckets[$h])) {
                    if ($v->result === 'entry_allowed') {
                        $buckets[$h]['allowed']++;
                    } else {
                        $buckets[$h]['denied']++;
                    }
                }
            }

            foreach ($movements as $m) {
                $h = $m->movement_time?->copy()->timezone($tz)->hour;
                if ($h !== null && isset($buckets[$h])) {
                    $buckets[$h]['movements']++;
                }
            }

            $series = array_values($buckets);
        } else {
            $days = $range === '7d' ? 7 : 30;
            $buckets = [];
            for ($i = 0; $i < $days; $i++) {
                $date = $periodStart->copy()->addDays($i);
                $key = $date->format('Y-m-d');
                $buckets[$key] = [
                    'key' => $key,
                    'label' => $date->format('M j'),
                    'short_label' => $days <= 7 ? $date->format('D j') : $date->format('M j'),
                    'allowed' => 0,
                    'denied' => 0,
                    'movements' => 0,
                ];
            }

            foreach ($verifications as $v) {
                $key = $v->verified_at?->copy()->timezone($tz)->format('Y-m-d');
                if ($key !== null && isset($buckets[$key])) {
                    if ($v->result === 'entry_allowed') {
                        $buckets[$key]['allowed']++;
                    } else {
                        $buckets[$key]['denied']++;
                    }
                }
            }

            foreach ($movements as $m) {
                $key = $m->movement_time?->copy()->timezone($tz)->format('Y-m-d');
                if ($key !== null && isset($buckets[$key])) {
                    $buckets[$key]['movements']++;
                }
            }

            $series = array_values($buckets);
        }

        $peak = null;
        $peakTotal = 0;
        foreach ($series as $idx => $point) {
            $total = $point['allowed'] + $point['denied'];
            if ($total > $peakTotal) {
                $peakTotal = $total;
                $peak = [
                    'index' => $idx,
                    'label' => $point['label'],
                    'total' => $total,
                    'allowed' => $point['allowed'],
                    'denied' => $point['denied'],
                ];
            }
        }

        $sparkAllowed = array_map(fn (array $p) => $p['allowed'], $series);
        $sparkDenied = array_map(fn (array $p) => $p['denied'], $series);
        $sparkMovements = array_map(fn (array $p) => $p['movements'], $series);

        $lineSeries = array_map(fn (array $p) => [
            'label' => $p['label'],
            'short_label' => $p['short_label'],
            'allowed' => $p['allowed'],
            'denied' => $p['denied'],
        ], $series);

        return [$lineSeries, $sparkAllowed, $sparkDenied, $sparkMovements, $peak];
    }

    /**
     * @return array<int, array{date: string, label: string, exits: int}>
     */
    private function buildSevenDayComputerSeries(Carbon $now, Collection $movements, string $tz): array
    {
        $start = $now->copy()->subDays(6)->startOfDay();
        $days = [];

        for ($i = 0; $i < 7; $i++) {
            $d = $start->copy()->addDays($i);
            $key = $d->format('Y-m-d');
            $days[$key] = [
                'date' => $key,
                'label' => $d->format('D j'),
                'exits' => 0,
            ];
        }

        foreach ($movements as $m) {
            $key = $m->movement_time?->copy()->timezone($tz)->format('Y-m-d');
            if ($key !== null && isset($days[$key]) && $m->movement_type === 'exit') {
                $days[$key]['exits']++;
            }
        }

        return array_values($days);
    }

    /**
     * @return array<int, array{id: int, code: string, name: string, count: int, student_entries: int, computer_movements: int, is_active: bool}>
     */
    private function buildCheckpointActivity(
        Collection $checkpoints,
        Collection $verifications,
        Collection $movements,
        ?int $selectedCheckpointId
    ): array {
        $studentCounts = $verifications->groupBy('checkpoint_id')->map->count();
        $movementCounts = $movements->groupBy('checkpoint_id')->map->count();

        return $checkpoints
            ->filter(fn (Checkpoint $cp) => $selectedCheckpointId ? $cp->id === $selectedCheckpointId : ($cp->is_active || ($studentCounts[$cp->id] ?? 0) > 0 || ($movementCounts[$cp->id] ?? 0) > 0))
            ->map(function (Checkpoint $cp) use ($studentCounts, $movementCounts): array {
                $sv = (int) ($studentCounts[$cp->id] ?? 0);
                $cm = (int) ($movementCounts[$cp->id] ?? 0);

                return [
                    'id' => $cp->id,
                    'code' => $cp->code,
                    'name' => $cp->name,
                    'count' => $sv + $cm,
                    'student_entries' => $sv,
                    'computer_movements' => $cm,
                    'is_active' => (bool) $cp->is_active,
                ];
            })
            ->sortByDesc('count')
            ->values()
            ->all();
    }

    private function computePeakHourWindow(Collection $verifications, Collection $movements, string $tz): ?string
    {
        $hourTotals = [];

        foreach ($verifications as $v) {
            $h = $v->verified_at?->copy()->timezone($tz)->hour;
            if ($h !== null) {
                $hourTotals[$h] = ($hourTotals[$h] ?? 0) + 1;
            }
        }

        foreach ($movements as $m) {
            $h = $m->movement_time?->copy()->timezone($tz)->hour;
            if ($h !== null) {
                $hourTotals[$h] = ($hourTotals[$h] ?? 0) + 1;
            }
        }

        if (empty($hourTotals)) {
            return null;
        }

        arsort($hourTotals);
        $peakHour = (int) array_key_first($hourTotals);
        $startStr = str_pad((string) $peakHour, 2, '0', STR_PAD_LEFT).':00';
        $endStr = str_pad((string) (($peakHour + 1) % 24), 2, '0', STR_PAD_LEFT).':00';

        return "{$startStr} to {$endStr}";
    }

    private function formatPercentOrCountDelta(int $current, int $previous): string
    {
        if ($previous === 0) {
            if ($current === 0) {
                return '0';
            }

            return "+{$current} new";
        }

        $pct = (($current - $previous) / $previous) * 100;
        $rounded = number_format(abs($pct), 1);

        if ($pct > 0) {
            return "+{$rounded}%";
        }
        if ($pct < 0) {
            return "-{$rounded}%";
        }

        return '0.0%';
    }

    private function formatCountDelta(int $current, int $previous): string
    {
        $diff = $current - $previous;
        if ($diff > 0) {
            return "+{$diff} more";
        }
        if ($diff < 0) {
            return $diff.' fewer';
        }

        return '0 change';
    }
}
