<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Simplify schema for WolloGate Version 1 by removing V2 device tables and columns.
     */
    public function up(): void
    {
        Schema::dropIfExists('checkpoint_device_assignments');

        if (Schema::hasColumn('student_verifications', 'checkpoint_device_id')) {
            Schema::table('student_verifications', function (Blueprint $table) {
                $table->dropConstrainedForeignId('checkpoint_device_id');
            });
        }

        if (Schema::hasColumn('computer_movements', 'checkpoint_device_id')) {
            Schema::table('computer_movements', function (Blueprint $table) {
                $table->dropConstrainedForeignId('checkpoint_device_id');
            });
        }

        if (Schema::hasColumn('audit_logs', 'checkpoint_device_id')) {
            Schema::table('audit_logs', function (Blueprint $table) {
                $table->dropConstrainedForeignId('checkpoint_device_id');
            });
        }

        Schema::table('visitor_visits', function (Blueprint $table) {
            if (Schema::hasColumn('visitor_visits', 'check_in_device_id')) {
                $table->dropConstrainedForeignId('check_in_device_id');
            }
            if (Schema::hasColumn('visitor_visits', 'check_out_device_id')) {
                $table->dropConstrainedForeignId('check_out_device_id');
            }
        });

        Schema::dropIfExists('checkpoint_devices');

        DB::table('permissions')->where('slug', 'checkpoint_devices.manage')->delete();
    }

    /**
     * Reverse the migrations (restores base device structure for future Version 2).
     */
    public function down(): void
    {
        if (! Schema::hasTable('checkpoint_devices')) {
            Schema::create('checkpoint_devices', function (Blueprint $table) {
                $table->id();
                $table->string('device_code')->unique();
                $table->string('name');
                $table->foreignId('checkpoint_id')->constrained('checkpoints')->restrictOnDelete();
                $table->string('token_hash', 64)->nullable()->unique();
                $table->string('enrollment_code_hash', 64)->nullable()->unique();
                $table->timestamp('enrollment_expires_at')->nullable();
                $table->timestamp('enrolled_at')->nullable();
                $table->timestamp('credential_expires_at')->nullable();
                $table->boolean('is_active')->default(true)->index();
                $table->timestamp('last_seen_at')->nullable();
                $table->foreignId('registered_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('deactivated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->unsignedBigInteger('replaced_by_device_id')->nullable()->index();
                $table->timestamp('deactivated_at')->nullable();
                $table->text('notes')->nullable();
                $table->timestamps();

                $table->index(['checkpoint_id', 'is_active']);
            });
        }

        if (! Schema::hasTable('checkpoint_device_assignments')) {
            Schema::create('checkpoint_device_assignments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('checkpoint_device_id')->constrained('checkpoint_devices')->cascadeOnDelete();
                $table->foreignId('previous_checkpoint_id')->nullable()->constrained('checkpoints')->restrictOnDelete();
                $table->foreignId('new_checkpoint_id')->constrained('checkpoints')->restrictOnDelete();
                $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->text('reason')->nullable();
                $table->timestamp('changed_at')->index();
                $table->timestamps();
            });
        }

        if (! Schema::hasColumn('student_verifications', 'checkpoint_device_id')) {
            Schema::table('student_verifications', function (Blueprint $table) {
                $table->foreignId('checkpoint_device_id')->nullable()->after('checkpoint_id')->constrained('checkpoint_devices')->restrictOnDelete();
            });
        }

        if (! Schema::hasColumn('computer_movements', 'checkpoint_device_id')) {
            Schema::table('computer_movements', function (Blueprint $table) {
                $table->foreignId('checkpoint_device_id')->nullable()->after('checkpoint_id')->constrained('checkpoint_devices')->restrictOnDelete();
            });
        }

        if (! Schema::hasColumn('audit_logs', 'checkpoint_device_id')) {
            Schema::table('audit_logs', function (Blueprint $table) {
                $table->foreignId('checkpoint_device_id')->nullable()->after('checkpoint_id')->constrained('checkpoint_devices')->nullOnDelete();
            });
        }

        Schema::table('visitor_visits', function (Blueprint $table) {
            if (! Schema::hasColumn('visitor_visits', 'check_in_device_id')) {
                $table->foreignId('check_in_device_id')->nullable()->after('check_in_checkpoint_id')->constrained('checkpoint_devices')->restrictOnDelete();
            }
            if (! Schema::hasColumn('visitor_visits', 'check_out_device_id')) {
                $table->foreignId('check_out_device_id')->nullable()->after('check_out_checkpoint_id')->constrained('checkpoint_devices')->restrictOnDelete();
            }
        });
    }
};
