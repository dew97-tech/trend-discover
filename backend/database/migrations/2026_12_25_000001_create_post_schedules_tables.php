<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('post_schedules', function (Blueprint $table) {
            $table->id();
            $table->string('name', 80);
            $table->boolean('is_enabled')->default(true);
            $table->json('days');
            $table->char('run_at', 5);
            $table->string('timezone', 64)->default('UTC');
            $table->unsignedTinyInteger('posts_per_run')->default(1);
            $table->boolean('refresh_first')->default(true);
            $table->foreignId('category_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('technology_id')->nullable()->constrained()->nullOnDelete();
            $table->string('format', 48)->nullable();
            $table->string('tone', 32)->default('technical');
            $table->text('angle')->nullable();
            $table->json('hashtags')->nullable();
            $table->timestamp('next_run_at')->nullable();
            $table->timestamp('last_run_at')->nullable();
            $table->text('last_error')->nullable();
            $table->timestamps();

            $table->index(['is_enabled', 'next_run_at']);
        });

        Schema::create('schedule_images', function (Blueprint $table) {
            $table->id();
            $table->foreignId('post_schedule_id')->constrained()->cascadeOnDelete();
            $table->string('file_path');
            $table->string('original_name');
            $table->unsignedSmallInteger('width')->nullable();
            $table->unsignedSmallInteger('height')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
        });

        Schema::table('content_posts', function (Blueprint $table) {
            $table->foreignId('post_schedule_id')->nullable()->after('trend_id')
                ->constrained()->nullOnDelete();
        });

        // The nightly post used to be fixed in routes/console.php. It carries
        // on as the first schedule, now editable.
        // Plain queries, not the model, which will gain columns this table lacks.
        $next = now()->setTime(2, 30);

        DB::table('post_schedules')->insert([
            'name' => 'Daily post',
            'days' => json_encode([1, 2, 3, 4, 5, 6, 7]),
            'run_at' => '02:30',
            'timezone' => config('app.timezone'),
            'refresh_first' => false,
            'next_run_at' => $next->isPast() ? $next->addDay() : $next,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function down(): void
    {
        Schema::table('content_posts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('post_schedule_id');
        });

        Schema::dropIfExists('schedule_images');
        Schema::dropIfExists('post_schedules');
    }
};
