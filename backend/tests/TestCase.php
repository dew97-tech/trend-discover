<?php

namespace Tests;

use App\Services\Web\SafeHttp;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // Tests fake the pages themselves, so names must not need real DNS.
        $this->app->bind(SafeHttp::class, fn () => new SafeHttp(fn (string $host): array => ['93.184.216.34']));
    }
}
