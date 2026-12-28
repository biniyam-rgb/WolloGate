<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class ScannerSessionTest extends TestCase
{
    public function test_phone_scanner_pairing_heartbeat_scan_deduplication_and_disconnect(): void
    {
        Cache::flush();

        $create = $this->postJson('/api/scanner-sessions', [
            'mode' => 'student_entry',
            'label' => 'Main Gate',
        ])
            ->assertCreated()
            ->assertJsonPath('mode', 'student_entry')
            ->assertJsonPath('label', 'Main Gate');

        $token = $create->json('token');
        $this->assertMatchesRegularExpression('/^[a-f0-9]{48}$/', $token);

        // Before phone connects
        $this->getJson("/api/scanner-sessions/{$token}/status")
            ->assertOk()
            ->assertJsonPath('phone_connected', false)
            ->assertJsonCount(0, 'scans');

        // Phone heartbeat marks session connected
        $this->postJson("/api/scanner-sessions/{$token}/heartbeat")
            ->assertOk()
            ->assertJsonPath('connected', true)
            ->assertJsonPath('label', 'Main Gate');

        $this->getJson("/api/scanner-sessions/{$token}/status")
            ->assertOk()
            ->assertJsonPath('phone_connected', true);

        // Push a barcode scan, and immediate duplicate is suppressed
        $this->postJson("/api/scanner-sessions/{$token}/scan", [
            'value' => "WU/1001/15\n",
        ])
            ->assertCreated()
            ->assertJsonPath('deduplicated', false)
            ->assertJsonPath('scan.value', 'WU/1001/15');

        $this->postJson("/api/scanner-sessions/{$token}/scan", [
            'value' => 'wu/1001/15',
        ])
            ->assertOk()
            ->assertJsonPath('deduplicated', true);

        // Consuming pops the scan once
        $this->getJson("/api/scanner-sessions/{$token}/status?consume=1")
            ->assertOk()
            ->assertJsonCount(1, 'scans')
            ->assertJsonPath('scans.0.value', 'WU/1001/15');

        $this->getJson("/api/scanner-sessions/{$token}/status?consume=1")
            ->assertOk()
            ->assertJsonCount(0, 'scans');

        // Disconnecting invalidates the session
        $this->deleteJson("/api/scanner-sessions/{$token}")->assertOk();
        $this->getJson("/api/scanner-sessions/{$token}/status")->assertNotFound();
        $this->postJson("/api/scanner-sessions/{$token}/scan", ['value' => 'WU/1001/15'])->assertNotFound();
    }

    public function test_invalid_scanner_token_and_empty_scan_are_rejected(): void
    {
        $this->getJson('/api/scanner-sessions/not-a-valid-token/status')->assertNotFound();

        $token = $this->postJson('/api/scanner-sessions', [
            'mode' => 'computer_serial',
        ])->assertCreated()->json('token');

        $this->postJson("/api/scanner-sessions/{$token}/scan", [
            'value' => '   ',
        ])->assertUnprocessable();
    }
}
