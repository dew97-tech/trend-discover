<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\AiProviders;
use App\Support\Heartbeat;
use Illuminate\Http\JsonResponse;

class SystemStatusController extends Controller
{
    public function __invoke(): JsonResponse
    {
        return response()->json([
            'scheduler' => Heartbeat::status(Heartbeat::SCHEDULER),
            'worker' => Heartbeat::status(Heartbeat::WORKER),
            'ai' => ['connected' => AiProviders::connected()],
            'waiting_jobs' => Heartbeat::waitingJobs(),
        ]);
    }
}
