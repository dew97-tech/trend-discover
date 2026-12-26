<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\AiProviderController;
use App\Http\Controllers\Api\CalendarController;
use App\Http\Controllers\Api\ContentImageController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\FeedController;
use App\Http\Controllers\Api\IdeaController;
use App\Http\Controllers\Api\JobRunController;
use App\Http\Controllers\Api\NotificationController;
use App\Http\Controllers\Api\PostController;
use App\Http\Controllers\Api\PostRevisionController;
use App\Http\Controllers\Api\PostScheduleController;
use App\Http\Controllers\Api\PostVersionController;
use App\Http\Controllers\Api\SettingController;
use App\Http\Controllers\Api\SourceController;
use App\Http\Controllers\Api\SystemStatusController;
use App\Http\Controllers\Api\TechnologyController;
use App\Http\Controllers\Api\TrendController;
use App\Http\Middleware\EnforceSessionExpiry;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Route;

Route::get('/health', function (): JsonResponse {
    return response()->json([
        'status' => 'ok',
        'app' => config('app.name'),
        'time' => now()->toIso8601String(),
    ]);
});

Route::get('/auth/registration', [AuthController::class, 'registration']);

Route::prefix('auth')->middleware('throttle:auth')->group(function (): void {
    Route::post('/register', [AuthController::class, 'register']);
    Route::post('/login', [AuthController::class, 'login']);
});

Route::middleware(['auth:sanctum', EnforceSessionExpiry::class])->group(function (): void {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/dashboard', [DashboardController::class, 'index']);
    Route::get('/sources', [SourceController::class, 'index']);
    Route::patch('/sources/{source}', [SourceController::class, 'update']);
    Route::post('/sources/{source}/collect-now', [SourceController::class, 'collectNow'])->middleware('throttle:ai');
    Route::get('/jobs', [JobRunController::class, 'index']);
    Route::get('/jobs/{id}/log', [JobRunController::class, 'log']);

    // Manual pipeline triggers
    Route::post('/pipeline/detect', function (): JsonResponse {
        \App\Jobs\DetectTrendsJob::dispatch();

        \Illuminate\Support\Facades\Log::channel('pipeline')
            ->info('[PipelineController] detection dispatched manually');

        return response()->json(['message' => 'Trend detection queued.'], 202);
    })->middleware('throttle:ai');

    Route::get('/settings', [SettingController::class, 'index']);
    Route::patch('/settings', [SettingController::class, 'update']);
    Route::get('/settings/ai', [AiProviderController::class, 'index']);
    Route::put('/settings/ai/{provider}/key', [AiProviderController::class, 'saveKey'])->middleware('throttle:ai');
    Route::delete('/settings/ai/{provider}/key', [AiProviderController::class, 'forgetKey']);
    Route::get('/settings/ai/{provider}/models', [AiProviderController::class, 'models'])->middleware('throttle:ai');
    Route::post('/settings/ai/{provider}/activate', [AiProviderController::class, 'activate'])->middleware('throttle:ai');
    Route::get('/settings/models', [SettingController::class, 'models']);
    Route::post('/settings/models/refresh', [SettingController::class, 'refreshModels'])->middleware('throttle:ai');

    Route::get('/taxonomy', [TrendController::class, 'taxonomy']);
    Route::get('/trends', [TrendController::class, 'index']);
    Route::get('/trends/{id}', [TrendController::class, 'show'])->name('trends.show');
    Route::post('/trends/{id}/rescore', [TrendController::class, 'rescore'])->middleware('throttle:ai');
    Route::patch('/trends/{id}/workflow-status', [TrendController::class, 'updateWorkflowStatus']);
    Route::post('/trends/{id}/generate', [TrendController::class, 'generate'])->middleware('throttle:ai');
    Route::delete('/trends/{id}', [TrendController::class, 'destroy']);
    Route::post('/trends/{id}/restore', [TrendController::class, 'restore']);

    Route::get('/system/status', SystemStatusController::class);

    // Notifications
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::post('/notifications/read', [NotificationController::class, 'markRead']);
    Route::get('/notifications/settings', [NotificationController::class, 'settings']);
    Route::patch('/notifications/settings', [NotificationController::class, 'updateSettings']);
    Route::post('/notifications/telegram', [NotificationController::class, 'connectTelegram'])->middleware('throttle:ai');
    Route::delete('/notifications/telegram', [NotificationController::class, 'disconnectTelegram']);
    Route::post('/notifications/test', [NotificationController::class, 'test'])->middleware('throttle:ai');

    // Calendar
    Route::get('/calendar', [CalendarController::class, 'index']);
    Route::patch('/posts/{post}/plan', [CalendarController::class, 'plan']);

    // Own ideas and links
    Route::post('/ideas', [IdeaController::class, 'store'])->middleware('throttle:ai');

    // Feeds and technologies to follow
    Route::post('/feeds', [FeedController::class, 'store'])->middleware('throttle:ai');
    Route::delete('/sources/{source}/feeds', [FeedController::class, 'destroy']);
    Route::post('/technologies', [TechnologyController::class, 'store']);
    Route::delete('/technologies/{technology}', [TechnologyController::class, 'destroy']);

    // Automatic posts
    Route::get('/schedules', [PostScheduleController::class, 'index']);
    Route::post('/schedules', [PostScheduleController::class, 'store']);
    Route::get('/schedules/topics', [PostScheduleController::class, 'topics']);
    Route::get('/schedules/{schedule}', [PostScheduleController::class, 'show']);
    Route::patch('/schedules/{schedule}', [PostScheduleController::class, 'update']);
    Route::delete('/schedules/{schedule}', [PostScheduleController::class, 'destroy']);
    Route::post('/schedules/{schedule}/run', [PostScheduleController::class, 'run'])->middleware('throttle:ai');
    Route::post('/schedules/{schedule}/images', [PostScheduleController::class, 'uploadImage']);
    Route::delete('/schedules/{schedule}/images/{image}', [PostScheduleController::class, 'destroyImage']);

    Route::get('/posts', [PostController::class, 'index']);
    Route::post('/posts/bulk', [PostController::class, 'bulk']);
    Route::post('/posts/bulk/undo', [PostController::class, 'undoBulk']);
    Route::get('/posts/grouped', [PostController::class, 'grouped']);
    Route::delete('/posts', [PostController::class, 'destroyByTrend']);
    Route::get('/posts/{id}', [PostController::class, 'show']);
    Route::patch('/posts/{id}', [PostController::class, 'update']);
    Route::delete('/posts/{id}', [PostController::class, 'destroy']);
    Route::post('/posts/{id}/status', [PostController::class, 'updateStatus']);
    Route::post('/posts/{id}/regenerate', [PostController::class, 'regenerate'])->middleware('throttle:ai');
    Route::post('/posts/{id}/hashtags', [PostController::class, 'generateHashtags'])->middleware('throttle:ai');

    // Visual assets for posts
    Route::get('/posts/{post}/images', [ContentImageController::class, 'index']);
    Route::post('/posts/{post}/images/snippet', [ContentImageController::class, 'suggestSnippet'])->middleware('throttle:ai');
    Route::post('/posts/{post}/images/prompt', [ContentImageController::class, 'generatePrompt'])->middleware('throttle:ai');
    Route::post('/posts/{post}/images/upload', [ContentImageController::class, 'upload']);
    Route::delete('/images/{id}', [ContentImageController::class, 'destroy']);

    // Saved versions
    Route::get('/posts/{post}/versions', [PostVersionController::class, 'index']);
    Route::post('/posts/{post}/versions/{version}/restore', [PostVersionController::class, 'restore']);

    // AI revision suggestions (hook/body corrections)
    Route::get('/posts/{post}/revisions', [PostRevisionController::class, 'index']);
    Route::post('/posts/{post}/revisions', [PostRevisionController::class, 'store'])->middleware('throttle:ai');
    Route::post('/posts/{post}/revisions/{revision}/apply', [PostRevisionController::class, 'apply']);
    Route::post('/posts/{post}/revisions/{revision}/discard', [PostRevisionController::class, 'discard']);
});
