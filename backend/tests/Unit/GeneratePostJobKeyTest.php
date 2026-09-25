<?php

namespace Tests\Unit;

use App\Jobs\GeneratePostJob;
use App\Services\AI\PostSpec;
use Illuminate\Bus\UniqueLock;
use Tests\TestCase;

class GeneratePostJobKeyTest extends TestCase
{
    public function test_key_stays_within_the_cache_locks_column_limit_for_any_angle(): void
    {
        // 640 chars — beyond the 500-char validation cap, so this is a hard ceiling.
        $job = new GeneratePostJob(427, new PostSpec(
            format: 'nextjs_hack',
            tone: 'technical',
            angle: str_repeat('long angle text ', 40),
        ));

        $this->assertLessThan(80, strlen($job->uniqueId()));
        $this->assertLessThan(255, strlen(UniqueLock::getKey($job)));
    }

    public function test_unique_id_is_stable_for_a_spec_and_changes_with_the_angle(): void
    {
        $first = new GeneratePostJob(1, new PostSpec('quick_tip', 'technical', 'focus on A'));
        $same = new GeneratePostJob(1, new PostSpec('quick_tip', 'technical', 'focus on A'));
        $other = new GeneratePostJob(1, new PostSpec('quick_tip', 'technical', 'focus on B'));

        $this->assertSame($first->uniqueId(), $same->uniqueId());
        $this->assertNotSame($first->uniqueId(), $other->uniqueId());
    }
}
