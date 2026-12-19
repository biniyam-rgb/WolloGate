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
        Schema::create('academic_statuses', function (Blueprint $table) {
            $table->id();
            $table->string('code')->unique();
            $table->string('name');
            $table->boolean('allows_campus_entry')->default(false);
            $table->text('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('students', function (Blueprint $table) {
            $table->id();
            $table->string('student_number')->unique();
            $table->string('full_name')->index();
            $table->string('email')->nullable()->index();
            $table->string('phone')->nullable();
            $table->string('department')->nullable();
            $table->string('faculty_college')->nullable();
            $table->string('program')->nullable();
            $table->string('year_batch')->nullable();
            $table->foreignId('academic_status_id')->nullable()->constrained('academic_statuses')->restrictOnDelete();
            $table->string('academic_status')->default('pending_verification')->index();
            $table->string('photo_path')->nullable();
            $table->boolean('is_temporary')->default(false)->index();
            $table->string('data_source')->default('manual');
            $table->timestamp('last_synced_at')->nullable();
            $table->timestamp('reconciled_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('staff_members', function (Blueprint $table) {
            $table->id();
            $table->string('staff_number')->nullable()->unique();
            $table->string('full_name')->index();
            $table->string('email')->nullable()->index();
            $table->string('phone')->nullable();
            $table->string('department')->nullable();
            $table->string('job_title')->nullable();
            $table->string('photo_path')->nullable();
            $table->boolean('is_temporary')->default(false)->index();
            $table->string('data_source')->default('manual');
            $table->timestamp('last_synced_at')->nullable();
            $table->timestamp('reconciled_at')->nullable();
            $table->boolean('is_active')->default(true)->index();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('data_imports', function (Blueprint $table) {
            $table->id();
            $table->string('import_type')->default('students')->index();
            $table->string('file_name');
            $table->string('file_path')->nullable();
            $table->foreignId('uploaded_by')->constrained('users')->restrictOnDelete();
            $table->string('status')->default('pending')->index();
            $table->unsignedInteger('total_rows')->default(0);
            $table->unsignedInteger('created_count')->default(0);
            $table->unsignedInteger('updated_count')->default(0);
            $table->unsignedInteger('skipped_count')->default(0);
            $table->unsignedInteger('error_count')->default(0);
            $table->json('errors_summary')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();
        });

        Schema::create('student_status_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained('students')->restrictOnDelete();
            $table->string('previous_status')->nullable();
            $table->string('new_status');
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('data_import_id')->nullable()->constrained('data_imports')->nullOnDelete();
            $table->text('reason')->nullable();
            $table->timestamp('changed_at')->index();
            $table->timestamps();
        });

        Schema::create('data_reconciliation_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('data_import_id')->nullable()->constrained('data_imports')->nullOnDelete();
            $table->string('record_type')->index();
            $table->foreignId('temporary_student_id')->nullable()->constrained('students')->restrictOnDelete();
            $table->foreignId('official_student_id')->nullable()->constrained('students')->restrictOnDelete();
            $table->foreignId('temporary_staff_member_id')->nullable()->constrained('staff_members')->restrictOnDelete();
            $table->foreignId('official_staff_member_id')->nullable()->constrained('staff_members')->restrictOnDelete();
            $table->string('match_identifier')->nullable();
            $table->string('match_status')->index();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('data_reconciliation_logs');
        Schema::dropIfExists('student_status_history');
        Schema::dropIfExists('data_imports');
        Schema::dropIfExists('staff_members');
        Schema::dropIfExists('students');
        Schema::dropIfExists('academic_statuses');
    }
};
