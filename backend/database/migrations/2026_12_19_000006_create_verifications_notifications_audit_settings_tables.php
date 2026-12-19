<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('student_verifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->nullable()->constrained('students')->restrictOnDelete();
            $table->string('scanned_value')->index();
            $table->string('extracted_student_number')->nullable()->index();
            $table->string('verification_type')->default('student')->index();
            $table->string('direction')->default('entry')->index();
            $table->foreignId('checkpoint_id')->constrained('checkpoints')->restrictOnDelete();
            $table->foreignId('checkpoint_device_id')->nullable()->constrained('checkpoint_devices')->restrictOnDelete();
            $table->foreignId('officer_id')->nullable()->constrained('users')->restrictOnDelete();
            $table->timestamp('verified_at')->index();
            $table->string('result')->index();
            $table->string('method')->default('barcode');
            $table->text('denial_or_warning_reason')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('computer_movement_id')->nullable()->constrained('computer_movements')->nullOnDelete();
            $table->foreignId('computer_id')->nullable()->constrained('computers')->nullOnDelete();
            $table->foreignId('triggered_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('channel')->default('email');
            $table->string('recipient_type')->nullable();
            $table->string('recipient_email')->index();
            $table->string('subject');
            $table->json('payload')->nullable();
            $table->string('status')->default('pending')->index();
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->text('error_message')->nullable();
            $table->timestamp('last_attempted_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('checkpoint_id')->nullable()->constrained('checkpoints')->nullOnDelete();
            $table->foreignId('checkpoint_device_id')->nullable()->constrained('checkpoint_devices')->nullOnDelete();
            $table->string('action')->index();
            $table->string('auditable_type')->nullable();
            $table->unsignedBigInteger('auditable_id')->nullable();
            $table->json('old_values')->nullable();
            $table->json('new_values')->nullable();
            $table->text('reason')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->timestamp('occurred_at')->index();
            $table->timestamps();

            $table->index(['auditable_type', 'auditable_id']);
        });

        Schema::create('system_settings', function (Blueprint $table) {
            $table->id();
            $table->string('key')->unique();
            $table->text('value')->nullable();
            $table->string('value_type')->default('string');
            $table->string('group')->default('general')->index();
            $table->text('description')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('system_settings');
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('notifications');
        Schema::dropIfExists('student_verifications');
    }
};
