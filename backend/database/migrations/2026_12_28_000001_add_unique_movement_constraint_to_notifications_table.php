<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Prevent duplicate notification rows for the same computer movement event.
     */
    public function up(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->unique('computer_movement_id', 'notifications_computer_movement_id_unique');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->dropUnique('notifications_computer_movement_id_unique');
        });
    }
};
