<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('computers', function (Blueprint $table): void {
            $table->string('owner_email', 255)->nullable()->after('staff_member_id');
            $table->string('owner_phone', 50)->nullable()->after('owner_email');
        });
    }

    public function down(): void
    {
        Schema::table('computers', function (Blueprint $table): void {
            $table->dropColumn(['owner_email', 'owner_phone']);
        });
    }
};
