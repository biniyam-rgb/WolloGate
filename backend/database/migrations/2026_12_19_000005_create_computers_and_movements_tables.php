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
        Schema::create('computers', function (Blueprint $table) {
            $table->id();
            $table->string('registration_code')->unique();
            $table->string('serial_number')->index();
            // Enforce active-only serial uniqueness while allowing re-registration after deactivation.
            $table->string('active_serial_number')
                ->nullable()
                ->virtualAs("CASE WHEN status = 'active' THEN UPPER(TRIM(serial_number)) ELSE NULL END")
                ->unique();
            $table->string('brand');
            $table->string('model');
            $table->string('computer_type')->default('laptop');
            $table->string('owner_type')->index();
            $table->foreignId('student_id')->nullable()->constrained('students')->restrictOnDelete();
            $table->foreignId('staff_member_id')->nullable()->constrained('staff_members')->restrictOnDelete();
            $table->foreignId('registered_by')->constrained('users')->restrictOnDelete();
            $table->timestamp('registered_at')->index();
            $table->string('status')->default('active')->index();
            $table->foreignId('deactivated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('deactivated_at')->nullable();
            $table->text('deactivation_reason')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['owner_type', 'student_id']);
            $table->index(['owner_type', 'staff_member_id']);
        });

        Schema::create('computer_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('computer_id')->nullable()->constrained('computers')->restrictOnDelete();
            $table->string('scanned_serial')->index();
            $table->string('owner_type')->nullable();
            $table->foreignId('student_id')->nullable()->constrained('students')->restrictOnDelete();
            $table->foreignId('staff_member_id')->nullable()->constrained('staff_members')->restrictOnDelete();
            $table->string('verification_type')->default('computer')->index();
            $table->string('movement_type')->index();
            $table->string('verification_result')->index();
            $table->foreignId('checkpoint_id')->constrained('checkpoints')->restrictOnDelete();
            $table->foreignId('checkpoint_device_id')->nullable()->constrained('checkpoint_devices')->restrictOnDelete();
            $table->foreignId('officer_id')->nullable()->constrained('users')->restrictOnDelete();
            $table->timestamp('movement_time')->index();
            $table->boolean('is_valid_movement')->default(false)->index();
            $table->boolean('manual_procedure_used')->default(false);
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['computer_id', 'is_valid_movement', 'movement_time'], 'cm_computer_valid_time_idx');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('computer_movements');
        Schema::dropIfExists('computers');
    }
};
