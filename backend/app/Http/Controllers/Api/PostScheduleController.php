<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\SavePostScheduleRequest;
use App\Http\Resources\PostScheduleResource;
use App\Models\PostSchedule;
use App\Models\ScheduleImage;
use App\Models\Trend;
use App\Services\NightlyPostSelector;
use App\Services\Scheduling\ScheduleRunner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Storage;

class PostScheduleController extends Controller
{
    private const MAX_IMAGES = 30;

    public function index(): AnonymousResourceCollection
    {
        return PostScheduleResource::collection(
            PostSchedule::query()->with($this->relations())->orderBy('id')->get(),
        );
    }

    public function show(PostSchedule $schedule): PostScheduleResource
    {
        return $this->resource($schedule);
    }

    public function store(SavePostScheduleRequest $request): JsonResponse
    {
        $schedule = PostSchedule::query()->create($request->attributesToSave());

        return $this->resource($schedule)->response()->setStatusCode(201);
    }

    public function update(SavePostScheduleRequest $request, PostSchedule $schedule): PostScheduleResource
    {
        $schedule->update($request->attributesToSave());

        return $this->resource($schedule);
    }

    /** Posts it already wrote stay in the Library. */
    public function destroy(PostSchedule $schedule): JsonResponse
    {
        $schedule->delete();
        Storage::disk('public')->deleteDirectory("schedule-images/{$schedule->id}");

        return response()->json(['message' => 'Schedule deleted.']);
    }

    public function run(PostSchedule $schedule, ScheduleRunner $runner): JsonResponse
    {
        if (! $runner->runNow($schedule)) {
            return response()->json(['message' => 'This schedule just started. Give it a minute.'], 409);
        }

        return response()->json(['message' => 'Started. New posts appear in Studio when they are written.'], 202);
    }

    /** What a schedule with these settings would write about right now. */
    public function topics(Request $request, NightlyPostSelector $selector): JsonResponse
    {
        $filters = $request->validate([
            'category_id' => ['nullable', 'integer'],
            'technology_id' => ['nullable', 'integer'],
        ]);

        return response()->json([
            'data' => $selector->topicsFor(new PostSchedule($filters), 5)->map(fn (Trend $trend) => [
                'id' => $trend->id,
                'title' => $trend->title,
                'trend_score' => (float) $trend->trend_score,
            ])->values(),
        ]);
    }

    public function uploadImage(Request $request, PostSchedule $schedule): JsonResponse
    {
        $request->validate(['image' => ['required', 'image', 'max:4096']]);

        if ($schedule->images()->count() >= self::MAX_IMAGES) {
            return response()->json(['message' => 'A schedule can hold '.self::MAX_IMAGES.' images. Remove one first.'], 422);
        }

        $file = $request->file('image');
        [$width, $height] = getimagesize($file->getRealPath()) ?: [null, null];

        $schedule->images()->create([
            'file_path' => $file->store("schedule-images/{$schedule->id}", 'public'),
            'original_name' => str($file->getClientOriginalName())->limit(200, '')->toString(),
            'width' => $width,
            'height' => $height,
        ]);

        return $this->resource($schedule)->response()->setStatusCode(201);
    }

    public function destroyImage(PostSchedule $schedule, ScheduleImage $image): PostScheduleResource
    {
        abort_unless($image->post_schedule_id === $schedule->id, 404);

        $image->delete();
        Storage::disk('public')->delete($image->file_path);

        return $this->resource($schedule);
    }

    private function resource(PostSchedule $schedule): PostScheduleResource
    {
        return new PostScheduleResource($schedule->refresh()->load($this->relations()));
    }

    private function relations(): array
    {
        return [
            'category:id,name',
            'technology:id,name',
            'images' => fn ($q) => $q->orderBy('id'),
            'posts' => fn ($q) => $q->orderByDesc('id')->limit(3),
        ];
    }
}
