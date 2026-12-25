<?php

namespace Tests\Feature;

use App\Exceptions\DeliveryFailed;
use App\Jobs\DeliverNoticeJob;
use App\Jobs\GeneratePostJob;
use App\Jobs\WriteScheduledPostsJob;
use App\Models\Notice;
use App\Models\PostSchedule;
use App\Models\SystemSetting;
use App\Models\Trend;
use App\Models\User;
use App\Services\AI\PostSpec;
use App\Services\Notifications\NotificationSettings;
use App\Services\Notifications\Notifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NotificationTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN = '123456789:AAabcdefghijklmnopqrstuvwxyz12345';

    protected function setUp(): void
    {
        parent::setUp();

        Sanctum::actingAs(User::factory()->create());
    }

    private function fakeTelegram(array $updates = [['message' => ['chat' => ['id' => 42]]]], int $status = 200): void
    {
        Http::fake([
            '*/getMe' => Http::response(['ok' => true, 'result' => ['username' => 'my_bot']], $status),
            '*/getUpdates' => Http::response(['ok' => true, 'result' => $updates]),
            '*/sendMessage' => Http::response(['ok' => true]),
        ]);
    }

    private function connect(): void
    {
        $this->fakeTelegram();
        $this->postJson('/api/notifications/telegram', ['token' => self::TOKEN])->assertOk();
    }

    // ── When something is announced ─────────────────────────────────

    public function test_a_finished_post_is_announced_with_a_link(): void
    {
        $trend = Trend::query()->create(['title' => 'T', 'status' => 'discovered', 'trend_score' => 70]);

        dispatch_sync(new GeneratePostJob($trend->id, new PostSpec('quick_tip')));

        $notice = Notice::query()->sole();
        $this->assertSame(['post_ready', "/studio/{$trend->posts()->sole()->id}"], [$notice->type, $notice->path]);
        $this->getJson('/api/notifications')->assertJsonPath('unread', 1)->assertJsonPath('data.0.title', 'Your post is ready')->assertJsonPath('data.0.read', false);
    }

    public function test_a_schedule_that_writes_nothing_says_so_once(): void
    {
        $schedule = PostSchedule::query()->create(['name' => 'Weekly', 'days' => [1], 'run_at' => '08:00']);

        WriteScheduledPostsJob::dispatchSync($schedule->id);
        (new WriteScheduledPostsJob(999))->failed(new \RuntimeException('x'));

        $notice = Notice::query()->sole();
        $this->assertSame(['schedule_failed', 'Weekly could not write a post', '/jobs'], [$notice->type, $notice->title, $notice->path]);
        $this->assertStringContainsString('No unused trend', $notice->body);
    }

    public function test_a_crashing_schedule_run_is_reported_once(): void
    {
        $schedule = PostSchedule::query()->create(['name' => 'Weekly', 'days' => [1], 'run_at' => '08:00']);
        DB::listen(function ($query): void {
            if (preg_match('/^select .* from [`"]trends[`"]/', $query->sql)) {
                throw new \RuntimeException('Database went away');
            }
        });

        try {
            WriteScheduledPostsJob::dispatchSync($schedule->id);
        } catch (\RuntimeException) {
            // Workers call failed() themselves; so does the sync driver.
        }

        $this->assertSame(['Database went away'], Notice::query()->pluck('body')->all());
        $this->assertSame('Database went away', $schedule->refresh()->last_error);
        $this->assertDatabaseHas('job_runs', ['job_class' => WriteScheduledPostsJob::class, 'status' => 'failed']);
    }

    public function test_switched_off_notices_are_not_created(): void
    {
        $this->patchJson('/api/notifications/settings', ['post_ready' => false])->assertOk()->assertJsonPath('post_ready', false)->assertJsonPath('schedule_failed', true);

        Notifier::send(Notice::POST_READY, 'Nope');

        $this->assertSame(0, Notice::query()->count());
    }

    public function test_reading_leaves_later_notices_unread_and_old_ones_are_pruned(): void
    {
        Notifier::send(Notice::POST_READY, 'One');
        $seen = Notice::query()->sole();
        Notifier::send(Notice::POST_READY, 'Two');

        $this->postJson('/api/notifications/read', ['up_to' => $seen->id])->assertOk()->assertJsonPath('unread', 1);

        $seen->forceFill(['created_at' => now()->subDays(61)])->save();
        $this->artisan('model:prune', ['--model' => [Notice::class]]);
        $this->assertSame(['Two'], Notice::query()->pluck('title')->all());
    }

    // ── Telegram ────────────────────────────────────────────────────

    public function test_connecting_telegram_finds_the_chat_and_never_returns_the_token(): void
    {
        $this->connect();

        $response = $this->getJson('/api/notifications/settings')->assertJsonPath('telegram_enabled', true)->assertJsonPath('telegram_bot', 'my_bot');
        $this->assertStringNotContainsString('AAabc', $response->content());
        $this->assertStringNotContainsString('AAabc', json_encode(SystemSetting::get('notifications')));
        $this->assertSame(['token' => self::TOKEN, 'chat_id' => '42'], NotificationSettings::telegram());

        $this->patchJson('/api/notifications/settings', ['telegram_enabled' => false])->assertOk();
        $this->assertNull(NotificationSettings::telegram());
        $this->deleteJson('/api/notifications/telegram')->assertOk()->assertJsonPath('telegram_bot', null);
    }

    public function test_connecting_telegram_explains_each_problem(): void
    {
        $this->postJson('/api/notifications/telegram', ['token' => 'hello'])->assertUnprocessable();

        $this->fakeTelegram(updates: []);
        $this->postJson('/api/notifications/telegram', ['token' => self::TOKEN])->assertUnprocessable()->assertJsonPath('message', 'Open @my_bot in Telegram, send it any message, then press Connect again.');

        foreach ([401 => 'does not recognise', 403 => 'was blocked', 500 => 'refused the message (500)'] as $status => $reason) {
            Http::swap(new \Illuminate\Http\Client\Factory);
            Http::fake(['*' => Http::response([], $status)]);
            $this->assertStringContainsString($reason, $this->postJson('/api/notifications/telegram', ['token' => self::TOKEN])->assertUnprocessable()->json('message'));
        }
    }

    public function test_telegram_errors_never_contain_the_token(): void
    {
        $this->connect();
        Http::swap(new \Illuminate\Http\Client\Factory);
        Http::fake(fn ($request) => throw new ConnectionException('cURL error 28 for '.$request->url()));

        $response = $this->postJson('/api/notifications/test', ['channel' => 'telegram'])->assertUnprocessable();

        $this->assertSame('Telegram could not be reached.', $response->json('message'));
        $this->assertStringNotContainsString('AAabc', $response->content());
    }

    public function test_a_changed_app_key_disconnects_instead_of_crashing(): void
    {
        SystemSetting::put('notifications', ['telegram_enabled' => true, 'telegram_token' => 'not encrypted', 'telegram_chat_id' => '1']);

        $this->assertNull(NotificationSettings::telegram());
        Notifier::send(Notice::POST_READY, 'Still works');
        $this->assertSame(1, Notice::query()->count());
    }

    public function test_notices_reach_telegram_with_a_full_link(): void
    {
        config(['app.frontend_url' => 'https://trends.example.com/']);
        $this->connect();

        Notifier::send(Notice::POST_READY, 'Your post is ready', 'The hook', '/studio/7');

        Http::assertSent(fn ($request) => str_ends_with($request->url(), '/sendMessage') && $request['chat_id'] === '42'
            && $request['text'] === "Your post is ready\n\nThe hook\n\nhttps://trends.example.com/studio/7");
    }

    // ── Email ───────────────────────────────────────────────────────

    public function test_email_needs_an_address_and_a_real_mailer(): void
    {
        $this->patchJson('/api/notifications/settings', ['email_enabled' => true, 'email' => null])->assertUnprocessable();
        $this->patchJson('/api/notifications/settings', ['email_enabled' => true, 'email' => 'me@example.test'])->assertOk()->assertJsonPath('email_ready', false);

        config(['mail.default' => 'smtp']);
        $this->getJson('/api/notifications/settings')->assertJsonPath('email_ready', true);
    }

    public function test_email_is_sent_and_failures_are_explained(): void
    {
        $this->postJson('/api/notifications/test', ['channel' => 'email'])->assertUnprocessable()->assertJsonPath('message', 'No email address is set.');
        $this->patchJson('/api/notifications/settings', ['email_enabled' => true, 'email' => 'me@example.test'])->assertOk();

        $this->postJson('/api/notifications/test', ['channel' => 'email'])->assertOk();
        $sent = app('mailer')->getSymfonyTransport()->messages()->sole()->getOriginalMessage();
        $this->assertSame('me@example.test', $sent->getTo()[0]->getAddress());
        $this->assertStringContainsString('This is a test', $sent->getTextBody());

        Mail::shouldReceive('raw')->andThrow(new \RuntimeException('smtp password wrong: hunter2'));
        $message = $this->postJson('/api/notifications/test', ['channel' => 'email'])->assertUnprocessable()->json('message');
        $this->assertStringNotContainsString('hunter2', $message);
    }

    public function test_each_channel_gets_its_own_job_and_final_failures_are_logged(): void
    {
        $this->connect();
        $this->patchJson('/api/notifications/settings', ['email_enabled' => true, 'email' => 'me@example.test']);
        Queue::fake();
        Notifier::send(Notice::POST_READY, 'Hi');
        Queue::assertPushed(DeliverNoticeJob::class, 2);

        Log::shouldReceive('warning')->once()->withArgs(fn ($message, $context) => str_contains($message, 'telegram') && $context['reason'] === 'Nope');
        (new DeliverNoticeJob(1, 'telegram'))->failed(new DeliveryFailed('Nope'));
        (new DeliverNoticeJob(12345, 'telegram'))->handle(app(Notifier::class));
    }

    public function test_sending_without_a_connection_is_explained(): void
    {
        $this->postJson('/api/notifications/test', ['channel' => 'telegram'])->assertUnprocessable()->assertJsonPath('message', 'Telegram is not connected.');
        $this->postJson('/api/notifications/test', ['channel' => 'pigeon'])->assertUnprocessable();
    }

    public function test_new_endpoints_require_sign_in(): void
    {
        $this->app['auth']->forgetGuards();

        foreach (['/api/notifications', '/api/notifications/settings', '/api/calendar', '/api/system/status'] as $url) {
            $this->getJson($url)->assertUnauthorized();
        }
        foreach (['/api/ideas', '/api/feeds', '/api/technologies', '/api/posts/bulk', '/api/notifications/telegram'] as $url) {
            $this->postJson($url)->assertUnauthorized();
        }
    }
}
