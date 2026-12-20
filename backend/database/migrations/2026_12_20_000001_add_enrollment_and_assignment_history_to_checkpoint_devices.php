<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('checkpoint_devices', function (Blueprint $table) {
            $table->string('token_hash', 64)->nullable()->change();
            $table->string('enrollment_code_hash', 64)->nullable()->unique()->after('token_hash');
            $table->timestamp('enrollment_expires_at')->nullable()->after('enrollment_code_hash');
            $table->timestamp('enrolled_at')->nullable()->after('enrollment_expires_at');
            $table->timestamp('credential_expires_at')->nullable()->after('enrolled_at');
            $table->foreignId('replaced_by_device_id')
                ->nullable()
                ->after('deactivated_by')
                ->constrained('checkpoint_devices')
                ->nullOnDelete();
        });

        // Mark any pre-existing token-paired devices as enrolled.
        DB::table('checkpoint_devices')
            ->whereNotNull('token_hash')
            ->whereNull('enrolled_at')
            ->update(['enrolled_at' => now()]);

        Schema::create('checkpoint_device_assignments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('checkpoint_device_id')->constrained('checkpoint_devices')->restrictOnDelete();
            $table->foreignId('previous_checkpoint_id')->nullable()->constrained('checkpoints')->restrictOnDelete();
            $table->foreignId('new_checkpoint_id')->constrained('checkpoints')->restrictOnDelete();
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('reason')->nullable();
            $table->timestamp('changed_at')->index();
            $table->timestamps();

            $table->index(['checkpoint_device_id', 'changed_at'], 'cda_device_changed_idx');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('checkpoint_device_assignments');

        Schema::table('checkpoint_devices', function (Blueprint $table) {
            $table->dropConstrainedForeignId('replaced_by_device_id');
            $table->dropUnique(['enrollment_code_hash']);
            $table->dropColumn([
                'enrollment_code_hash',
                'enrollment_expires_at',
                'enrolled_at',
                'credential_expires_at',
            ]);
            $table->string('token_hash', 64)->nullable(false)->change();
        });
    }
};
