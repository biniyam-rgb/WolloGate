<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class ScannerSessionController extends Controller
{
    private const TTL_SECONDS = 7200; // 2 hours
    private const MAX_QUEUE = 20;
    private const PHONE_ACTIVE_SECONDS = 15;
    private const DUPLICATE_SUPPRESS_SECONDS = 1.5;

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'mode' => ['required', Rule::in(['student_entry', 'computer_serial'])],
            'label' => ['nullable', 'string', 'max:120'],
        ]);

        $token = bin2hex(random_bytes(24));
        $nowIso = now()->toIso8601String();
        $label = trim((string) ($validated['label'] ?? ''));
        if ($label === '') {
            $label = $validated['mode'] === 'computer_serial'
                ? 'Computer Exit Verification'
                : 'Student Entry Checkpoint';
        }

        $session = [
            'token' => $token,
            'mode' => $validated['mode'],
            'label' => $label,
            'created_at' => $nowIso,
            'last_seen_at' => $nowIso,
            'phone_last_seen_at' => null,
            'last_scan_value' => null,
            'last_scan_at_ms' => 0,
            'queue' => [],
        ];

        Cache::put($this->cacheKey($token), $session, self::TTL_SECONDS);

        return response()->json([
            'token' => $token,
            'mode' => $session['mode'],
            'label' => $session['label'],
            'expires_in' => self::TTL_SECONDS,
            'lan_ips' => $this->detectLanIps(),
        ], 201);
    }

    public function status(Request $request, string $token): JsonResponse
    {
        $token = $this->sanitizeToken($token);
        if (! $token) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        $consume = filter_var($request->query('consume', '0'), FILTER_VALIDATE_BOOLEAN);
        $cacheKey = $this->cacheKey($token);

        $peek = Cache::get($cacheKey);
        if (! is_array($peek)) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        $needsWrite = $consume && (
            ! empty($peek['queue'])
            || $this->isOlderThan($peek['last_seen_at'] ?? null, 5)
        );

        $lanIps = $this->detectLanIps();

        if (! $needsWrite) {
            return response()->json([
                'token' => $token,
                'mode' => $peek['mode'],
                'label' => $peek['label'],
                'phone_connected' => $this->isPhoneConnected($peek['phone_last_seen_at'] ?? null),
                'phone_last_seen_at' => $peek['phone_last_seen_at'] ?? null,
                'last_scan_value' => $peek['last_scan_value'] ?? null,
                'scans' => [],
                'lan_ips' => $lanIps,
            ]);
        }

        $result = $this->withLock($token, function () use ($cacheKey, $token, $consume, $lanIps): ?array {
            $session = Cache::get($cacheKey);
            if (! is_array($session)) {
                return null;
            }

            $scans = $consume ? array_values($session['queue'] ?? []) : [];
            $session['last_seen_at'] = now()->toIso8601String();
            if ($consume) {
                $session['queue'] = [];
            }

            Cache::put($cacheKey, $session, self::TTL_SECONDS);

            return [
                'token' => $token,
                'mode' => $session['mode'],
                'label' => $session['label'],
                'phone_connected' => $this->isPhoneConnected($session['phone_last_seen_at'] ?? null),
                'phone_last_seen_at' => $session['phone_last_seen_at'] ?? null,
                'last_scan_value' => $session['last_scan_value'] ?? null,
                'scans' => $scans,
                'lan_ips' => $lanIps,
            ];
        });

        if ($result === null) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        return response()->json($result);
    }

    public function heartbeat(string $token): JsonResponse
    {
        $token = $this->sanitizeToken($token);
        if (! $token) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        $result = $this->withLock($token, function () use ($token): ?array {
            $session = Cache::get($this->cacheKey($token));
            if (! is_array($session)) {
                return null;
            }

            $session['phone_last_seen_at'] = now()->toIso8601String();
            Cache::put($this->cacheKey($token), $session, self::TTL_SECONDS);

            return [
                'connected' => true,
                'mode' => $session['mode'],
                'label' => $session['label'],
            ];
        });

        if ($result === null) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        return response()->json($result);
    }

    public function pushScan(Request $request, string $token): JsonResponse
    {
        $token = $this->sanitizeToken($token);
        if (! $token) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        $validated = $request->validate([
            'value' => ['required', 'string', 'max:255'],
        ]);

        $cleanValue = preg_replace('/[\r\n\t]+/', '', trim($validated['value'])) ?? '';
        if ($cleanValue === '') {
            return response()->json([
                'message' => 'Scanned barcode value cannot be empty.',
                'errors' => ['value' => ['Scanned barcode value cannot be empty.']],
            ], 422);
        }

        $outcome = $this->withLock($token, function () use ($token, $cleanValue): ?array {
            $session = Cache::get($this->cacheKey($token));
            if (! is_array($session)) {
                return null;
            }

            $nowMs = (int) round(microtime(true) * 1000);
            $lastVal = (string) ($session['last_scan_value'] ?? '');
            $lastMs = (int) ($session['last_scan_at_ms'] ?? 0);

            $session['phone_last_seen_at'] = now()->toIso8601String();

            if (
                $lastVal !== ''
                && strcasecmp($lastVal, $cleanValue) === 0
                && ($nowMs - $lastMs) < (self::DUPLICATE_SUPPRESS_SECONDS * 1000)
            ) {
                Cache::put($this->cacheKey($token), $session, self::TTL_SECONDS);

                return [
                    'deduplicated' => true,
                    'scan' => [
                        'value' => $cleanValue,
                        'scanned_at' => now()->toIso8601String(),
                    ],
                ];
            }

            $scan = [
                'id' => (string) Str::uuid(),
                'value' => $cleanValue,
                'scanned_at' => now()->toIso8601String(),
            ];

            $queue = $session['queue'] ?? [];
            $queue[] = $scan;
            if (count($queue) > self::MAX_QUEUE) {
                $queue = array_slice($queue, -self::MAX_QUEUE);
            }

            $session['queue'] = $queue;
            $session['last_scan_value'] = $cleanValue;
            $session['last_scan_at_ms'] = $nowMs;
            Cache::put($this->cacheKey($token), $session, self::TTL_SECONDS);

            return [
                'deduplicated' => false,
                'scan' => $scan,
            ];
        });

        if ($outcome === null) {
            return response()->json(['message' => 'Scanner session not found or expired.'], 404);
        }

        return response()->json([
            'message' => $outcome['deduplicated']
                ? 'Duplicate scan ignored.'
                : 'Barcode sent to PC terminal.',
            'deduplicated' => $outcome['deduplicated'],
            'scan' => $outcome['scan'],
        ], $outcome['deduplicated'] ? 200 : 201);
    }

    public function destroy(string $token): JsonResponse
    {
        $token = $this->sanitizeToken($token);
        if ($token) {
            Cache::forget($this->cacheKey($token));
        }

        return response()->json([
            'message' => 'Phone scanner disconnected.',
        ]);
    }

    private function sanitizeToken(string $token): ?string
    {
        $trimmed = trim($token);
        if (preg_match('/^[a-f0-9]{48}$/', $trimmed) !== 1) {
            return null;
        }

        return $trimmed;
    }

    private function cacheKey(string $token): string
    {
        return "scanner_session:{$token}";
    }

    private function isPhoneConnected(?string $phoneLastSeenIso): bool
    {
        if (! $phoneLastSeenIso) {
            return false;
        }

        try {
            return now()->diffInSeconds($phoneLastSeenIso, true) <= self::PHONE_ACTIVE_SECONDS;
        } catch (\Throwable) {
            return false;
        }
    }

    private function isOlderThan(?string $isoTimestamp, int $seconds): bool
    {
        if (! $isoTimestamp) {
            return true;
        }

        try {
            return now()->diffInSeconds($isoTimestamp, true) >= $seconds;
        } catch (\Throwable) {
            return true;
        }
    }

    /**
     * @template T
     * @param  callable(): T  $callback
     * @return T
     */
    private function withLock(string $token, callable $callback): mixed
    {
        try {
            return Cache::lock("scanner_session_lock:{$token}", 3)->block(1, $callback);
        } catch (\Throwable) {
            return $callback();
        }
    }

    /**
     * @return array<int, string>
     */
    private function detectLanIps(): array
    {
        $candidates = [];

        if (function_exists('net_get_interfaces')) {
            $interfaces = @net_get_interfaces();
            if (is_array($interfaces)) {
                foreach ($interfaces as $iface) {
                    if (empty($iface['up']) || empty($iface['unicast']) || ! is_array($iface['unicast'])) {
                        continue;
                    }
                    foreach ($iface['unicast'] as $entry) {
                        $addr = $entry['address'] ?? '';
                        if (is_string($addr) && filter_var($addr, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                            $candidates[] = $addr;
                        }
                    }
                }
            }
        }

        if (empty($candidates)) {
            $hostIps = @gethostbynamel((string) gethostname());
            if (is_array($hostIps)) {
                foreach ($hostIps as $addr) {
                    if (filter_var($addr, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                        $candidates[] = $addr;
                    }
                }
            }
        }

        $filtered = array_values(array_unique(array_filter($candidates, function (string $ip): bool {
            return ! str_starts_with($ip, '127.')
                && ! str_starts_with($ip, '169.254.')
                && $ip !== '0.0.0.0';
        })));

        usort($filtered, function (string $a, string $b): int {
            $score = static function (string $ip): int {
                if (str_starts_with($ip, '192.168.')) return 0;
                if (str_starts_with($ip, '10.')) return 1;
                if (preg_match('/^172\.(1[6-9]|2\d|3[0-1])\./', $ip) === 1) return 2;
                return 3;
            };

            return $score($a) <=> $score($b);
        });

        return $filtered;
    }
}
