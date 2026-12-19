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
        Schema::create('visitors', function (Blueprint $table) {
            $table->id();
            $table->string('full_name')->index();
            $table->string('contact')->index();
            $table->string('id_type')->nullable();
            $table->string('id_reference')->nullable()->index();
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('visitor_visits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('visitor_id')->constrained('visitors')->restrictOnDelete();
            $table->string('purpose');
            $table->string('host_or_department');
            $table->string('status')->default('checked_in')->index();
            $table->foreignId('check_in_checkpoint_id')->constrained('checkpoints')->restrictOnDelete();
            $table->foreignId('check_in_device_id')->nullable()->constrained('checkpoint_devices')->restrictOnDelete();
            $table->foreignId('check_in_officer_id')->nullable()->constrained('users')->restrictOnDelete();
            $table->timestamp('check_in_at')->index();
            $table->foreignId('check_out_checkpoint_id')->nullable()->constrained('checkpoints')->restrictOnDelete();
            $table->foreignId('check_out_device_id')->nullable()->constrained('checkpoint_devices')->restrictOnDelete();
            $table->foreignId('check_out_officer_id')->nullable()->constrained('users')->restrictOnDelete();
            $table->timestamp('check_out_at')->nullable()->index();
            $table->string('badge_number')->nullable();
            $table->boolean('escort_required')->default(false);
            $table->boolean('manual_procedure_used')->default(false);
            $table->text('denial_reason')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['visitor_id', 'status']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('visitor_visits');
        Schema::dropIfExists('visitors');
    }
};
