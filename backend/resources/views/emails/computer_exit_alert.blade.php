<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>{{ $log->subject }}</title>
</head>
<body style="font-family: Arial, sans-serif; color: #1e293b; background-color: #f8fafc; margin: 0; padding: 24px;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden;">
        <div style="background-color: #0f2942; color: #ffffff; padding: 20px 24px;">
            <h1 style="margin: 0; font-size: 20px;">Wollo<span style="color: #f5b700;">Gate</span> Security Notice</h1>
            <p style="margin: 6px 0 0; font-size: 13px; color: #cbd5e1;">Personal Computer Exit Verification Alert</p>
        </div>

        <div style="padding: 24px; line-height: 1.6; font-size: 14px;">
            <p style="margin-top: 0;">Dear <strong>{{ $details['owner_name'] ?? 'Owner' }}</strong>,</p>
            <p>
                A registered personal computer linked to your Wollo University record was verified as
                <strong>exiting campus</strong>. Please review the details below:
            </p>

            <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">
                <tr>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 40%;">Registration Code</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">{{ $details['registration_code'] ?? '—' }}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Serial Number</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">{{ $details['serial_number'] ?? '—' }}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Device Brand / Model</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">{{ $details['brand_model'] ?? '—' }}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Checkpoint</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">{{ $details['checkpoint_name'] ?? '—' }}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Verified By</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">{{ $details['officer_name'] ?? 'IT Officer' }}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; color: #64748b;">Date &amp; Time ({{ $details['timezone'] ?? 'Africa/Addis_Ababa' }})</td>
                    <td style="padding: 8px;">{{ $details['movement_time_formatted'] ?? '—' }}</td>
                </tr>
            </table>

            <div style="background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; font-size: 13px; color: #78350f;">
                <strong>Did you authorize this exit?</strong> If you did not carry or authorize this computer leaving campus, contact the Wollo University IT &amp; Campus Security Office immediately.
            </div>
        </div>
    </div>
</body>
</html>
