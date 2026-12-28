<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('student_verifications', function (Blueprint $table): void {
            $table->boolean('is_late_entry')->default(false)->after('method');
            $table->boolean('is_curfew_blocked')->default(false)->after('is_late_entry');
            $table->unsignedInteger('minutes_late')->nullable()->after('is_curfew_blocked');
            $table->string('late_reason', 255)->nullable()->after('minutes_late');
            $table->unsignedInteger('late_offense_number')->nullable()->after('late_reason');
            $table->string('late_penalty_status', 40)->nullable()->after('late_offense_number');
            $table->text('late_review_note')->nullable()->after('late_penalty_status');
            $table->foreignId('late_reviewed_by')->nullable()->after('late_review_note')->constrained('users')->nullOnDelete();
            $table->timestamp('late_reviewed_at')->nullable()->after('late_reviewed_by');

            $table->index(['is_late_entry', 'verified_at'], 'sv_late_verified_idx');
            $table->index(['student_id', 'is_late_entry', 'verified_at'], 'sv_student_late_idx');
        });

        Schema::create('admin_alerts', function (Blueprint $table): void {
            $table->id();
            $table->string('type', 50);
            $table->string('severity', 20)->default('warning');
            $table->string('title', 160);
            $table->text('message');
            $table->foreignId('student_id')->nullable()->constrained('students')->nullOnDelete();
            $table->foreignId('student_verification_id')->nullable()->constrained('student_verifications')->nullOnDelete();
            $table->foreignId('checkpoint_id')->nullable()->constrained('checkpoints')->nullOnDelete();
            $table->boolean('is_read')->default(false);
            $table->foreignId('read_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('read_at')->nullable();
            $table->timestamps();

            $table->index(['is_read', 'created_at'], 'admin_alerts_unread_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_alerts');

        Schema::table('student_verifications', function (Blueprint $table): void {
            $table->dropIndex('sv_late_verified_idx');
            $table->dropIndex('sv_student_late_idx');
            $table->dropConstrainedForeignId('late_reviewed_by');
            $table->dropColumn([
                'is_late_entry',
                'is_curfew_blocked',
                'minutes_late',
                'late_reason',
                'late_offense_number',
                'late_penalty_status',
                'late_review_note',
                'late_reviewed_at',
            ]);
        });
    }
};
