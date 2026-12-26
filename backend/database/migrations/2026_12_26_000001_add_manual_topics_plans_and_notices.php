<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('trends', function (Blueprint $table) {
            // 'manual' topics come from the author's own idea or link.
            $table->string('origin', 16)->default('collected')->after('status')->index();
            $table->string('source_url', 2048)->nullable()->after('origin');
        });

        Schema::table('content_posts', function (Blueprint $table) {
            $table->date('planned_for')->nullable()->after('published_channel')->index();
        });

        Schema::table('post_schedules', function (Blueprint $table) {
            $table->boolean('plan_posts')->default(true)->after('refresh_first');
        });

        Schema::create('notices', function (Blueprint $table) {
            $table->id();
            $table->string('type', 32);
            $table->string('title');
            $table->text('body')->nullable();
            $table->string('path')->nullable();
            $table->timestamp('read_at')->nullable()->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('notices');

        Schema::table('post_schedules', fn (Blueprint $table) => $table->dropColumn('plan_posts'));

        Schema::table('content_posts', function (Blueprint $table) {
            $table->dropIndex(['planned_for']);
            $table->dropColumn('planned_for');
        });

        Schema::table('trends', function (Blueprint $table) {
            $table->dropIndex(['origin']);
            $table->dropColumn(['origin', 'source_url']);
        });
    }
};
