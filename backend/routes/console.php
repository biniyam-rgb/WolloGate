<?php

use App\Models\NotificationLog;
use App\Services\ComputerExitNotificationService;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('wollogate:send-pending-emails {--include-failed : Also retry previously failed notifications} {--allow-log : Allow sending when MAIL_MAILER is set to log}', function () {
    $mailer = config('mail.default');
    if ($mailer === 'log' && ! $this->option('allow-log')) {
        $this->warn('MAIL_MAILER is currently set to "log", so emails would only be written to storage/logs/laravel.log instead of real inboxes.');
        $this->line('Configure real SMTP in backend/.env first, or re-run with --allow-log for local testing.');

        return 1;
    }

    $statuses = $this->option('include-failed') ? ['pending', 'failed'] : ['pending'];
    $logs = NotificationLog::query()
        ->whereIn('status', $statuses)
        ->orderBy('id')
        ->get();

    if ($logs->isEmpty()) {
        $this->info('No pending exit email notifications found.');

        return 0;
    }

    $service = app(ComputerExitNotificationService::class);
    $sent = 0;
    $failed = 0;
    $skipped = 0;

    foreach ($logs as $log) {
        if (! filter_var($log->recipient_email, FILTER_VALIDATE_EMAIL)) {
            $this->warn("Skipped #{$log->id}: invalid email ({$log->recipient_email})");
            $skipped++;
            continue;
        }

        $updated = $service->retry($log);
        if (! $updated) {
            $this->warn("Skipped #{$log->id}: already sent or currently being processed.");
            $skipped++;
            continue;
        }

        if ($updated->status === 'sent') {
            $sent++;
            $this->info("Sent #{$updated->id} to {$updated->recipient_email}");
        } elseif ($updated->status === 'failed') {
            $failed++;
            $this->error("Failed #{$updated->id} ({$updated->recipient_email}): {$updated->error_message}");
        } else {
            $this->line("Queued #{$updated->id} ({$updated->recipient_email}) — status: {$updated->status}");
        }
    }

    if ($sent > 0 && DB::getSchemaBuilder()->hasTable('jobs')) {
        $remainingPending = NotificationLog::where('status', 'pending')->count();
        if ($remainingPending === 0) {
            DB::table('jobs')->where('payload', 'like', '%SendComputerExitNotification%')->delete();
        }
    }

    $this->newLine();
    $this->info("Finished: {$sent} sent, {$failed} failed, {$skipped} skipped.");

    return $failed > 0 ? 1 : 0;
})->purpose('Send pending computer exit email notifications immediately');
