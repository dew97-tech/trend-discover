<?php

namespace App\Repositories\Eloquent;

use App\Models\SourceItem;
use App\Repositories\Contracts\SourceItemRepositoryInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class SourceItemRepository implements SourceItemRepositoryInterface
{
    public function insertUniqueBatch(array $rows): int
    {
        if ($rows === []) {
            return 0;
        }

        return SourceItem::query()->insertOrIgnore($rows);
    }

    public function countSince(int $days = 7): int
    {
        return DB::table('source_items')
            ->where('published_at', '>=', Carbon::now()->subDays($days))
            ->count();
    }
}
