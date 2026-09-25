<?php

namespace Tests\Feature;

use App\Enums\TrendWorkflowStatus;
use App\Models\ContentPost;
use App\Models\Trend;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PostPublishingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Sanctum::actingAs(User::factory()->create());
    }

    private function makeTrend(): Trend
    {
        return Trend::query()->create([
            'title' => 'A publishable trend',
            'status' => 'discovered',
            'trend_score' => 70,
        ]);
    }

    private function makePost(Trend $trend, array $attributes = []): ContentPost
    {
        return ContentPost::query()->create(array_merge([
            'trend_id' => $trend->id,
            'title' => 'Post',
            'hook' => 'A hook',
            'body' => str_repeat('body ', 100),
            'format' => 'quick_tip',
            'tone' => 'technical',
            'status' => 'ready',
        ], $attributes));
    }

    public function test_marking_posted_stamps_the_date_and_syncs_the_trend(): void
    {
        $trend = $this->makeTrend();
        $post = $this->makePost($trend);

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'published'])
            ->assertOk()
            ->assertJsonPath('data.status', 'published')
            ->assertJsonPath('data.published_channel', 'linkedin');

        $fresh = $post->fresh();

        $this->assertNotNull($fresh->published_at);
        $this->assertSame('linkedin', $fresh->published_channel);
        $this->assertSame(TrendWorkflowStatus::Posted, $trend->fresh()->workflow_status);
    }

    public function test_republishing_keeps_the_original_published_at(): void
    {
        $trend = $this->makeTrend();
        $post = $this->makePost($trend);

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'published'])->assertOk();
        $firstStamp = $post->fresh()->published_at;

        $this->travel(5)->minutes();

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'published'])->assertOk();

        $this->assertSame(
            $firstStamp->toIso8601String(),
            $post->fresh()->published_at->toIso8601String(),
        );
    }

    public function test_unmarking_clears_fields_and_restores_the_trend_only_when_alone(): void
    {
        $trend = $this->makeTrend();
        $first = $this->makePost($trend);
        $second = $this->makePost($trend, ['title' => 'Second post']);

        $this->postJson("/api/posts/{$first->id}/status", ['status' => 'published'])->assertOk();
        $this->postJson("/api/posts/{$second->id}/status", ['status' => 'published'])->assertOk();

        // Unpublish one — the other is still posted, so the trend stays posted.
        $this->postJson("/api/posts/{$first->id}/status", ['status' => 'ready'])->assertOk();

        $this->assertNull($first->fresh()->published_at);
        $this->assertNull($first->fresh()->published_channel);
        $this->assertSame(TrendWorkflowStatus::Posted, $trend->fresh()->workflow_status);

        // Unpublish the last one — the trend returns to Ready.
        $this->postJson("/api/posts/{$second->id}/status", ['status' => 'ready'])->assertOk();

        $this->assertSame(TrendWorkflowStatus::Ready, $trend->fresh()->workflow_status);
    }

    public function test_published_post_leaves_the_active_filter(): void
    {
        $trend = $this->makeTrend();
        $post = $this->makePost($trend);

        $this->getJson('/api/posts?filter[status]=draft,review,ready')
            ->assertOk()
            ->assertJsonFragment(['id' => $post->id]);

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'published'])->assertOk();

        $response = $this->getJson('/api/posts?filter[status]=draft,review,ready')->assertOk();

        $ids = collect($response->json('data'))->pluck('id')->all();

        $this->assertNotContains($post->id, $ids);
    }

    public function test_soft_deleted_trend_does_not_block_publishing(): void
    {
        $trend = $this->makeTrend();
        $post = $this->makePost($trend);

        $trend->sourceItems()->detach();
        $trend->delete();

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'published'])
            ->assertOk()
            ->assertJsonPath('data.status', 'published');

        $this->assertNotNull($post->fresh()->published_at);
    }

    public function test_invalid_status_is_rejected(): void
    {
        $trend = $this->makeTrend();
        $post = $this->makePost($trend);

        $this->postJson("/api/posts/{$post->id}/status", ['status' => 'posted'])
            ->assertStatus(422);
    }
}
