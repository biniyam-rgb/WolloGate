<?php

namespace App\Mail;

use App\Models\NotificationLog;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class ComputerExitAlertMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public readonly NotificationLog $notificationLog) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->notificationLog->subject,
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.computer_exit_alert',
            with: [
                'log' => $this->notificationLog,
                'details' => $this->notificationLog->payload ?? [],
            ],
        );
    }
}
