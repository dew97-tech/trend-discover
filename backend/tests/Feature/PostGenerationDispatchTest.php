<?php

namespace Tests\Feature;

use App\Jobs\GeneratePostJob;
use App\Models\ContentPost;
use App\Models\Trend;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PostGenerationDispatchTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Unique locks live in the (shared) array cache — isolate tests.
        Cache::flush();

        Sanctum::actingAs(User::factory()->create());
    }

    private function trend(): Trend
    {
        return Trend::query()->create([
            'title' => 'Dispatch test trend',
            'status' => 'discovered',
            'trend_score' => 60,
        ]);
    }

    public function test_a_long_angle_dispatches_and_an_identical_second_request_is_rejected(): void
    {
        Queue::fake();
        $trend = $this->trend();

        // ~250-char angle: the old raw uniqueId overflowed cache_locks.key (255)
        // and the dispatch was silently dropped while the API returned 202.
        $payload = [
            'format' => 'nextjs_hack',
            'tone' => 'technical',
            'angle' => str_repeat('make it understandable for juniors ', 6),
        ];

        $this->postJson("/api/trends/{$trend->id}/generate", $payload)
            ->assertStatus(202)
            ->assertJsonPath('message', 'Post generation queued.');

        Queue::assertPushedTimes(GeneratePostJob::class, 1);

        $this->postJson("/api/trends/{$trend->id}/generate", $payload)
            ->assertStatus(409)
            ->assertJsonPath(
                'message',
                'This exact style, voice and angle is already queued — wait for it or change the angle.',
            );

        Queue::assertPushedTimes(GeneratePostJob::class, 1);
    }

    public function test_a_different_angle_is_not_blocked(): void
    {
        Queue::fake();
        $trend = $this->trend();

        $this->postJson("/api/trends/{$trend->id}/generate", [
            'format' => 'quick_tip',
            'tone' => 'technical',
            'angle' => 'first angle',
        ])->assertStatus(202);

        $this->postJson("/api/trends/{$trend->id}/generate", [
            'format' => 'quick_tip',
            'tone' => 'technical',
            'angle' => 'second angle',
        ])->assertStatus(202);

        Queue::assertPushedTimes(GeneratePostJob::class, 2);
    }

    public function test_regenerate_rejects_a_duplicate_pending_generation(): void
    {
        Queue::fake();
        $trend = $this->trend();

        $post = ContentPost::query()->create([
            'trend_id' => $trend->id,
            'title' => 'Post',
            'hook' => 'Hook',
            'body' => str_repeat('body ', 50),
            'format' => 'quick_tip',
            'tone' => 'technical',
            'angle' => str_repeat('a long steering angle ', 8),
            'status' => 'ready',
        ]);

        $this->postJson("/api/posts/{$post->id}/regenerate")->assertStatus(202);
        $this->postJson("/api/posts/{$post->id}/regenerate")->assertStatus(409);

        Queue::assertPushedTimes(GeneratePostJob::class, 1);
    }
}
