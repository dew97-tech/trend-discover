<?php

namespace App\Repositories\Contracts;

interface SourceItemRepositoryInterface
{
    public function insertUniqueBatch(array $rows): int;

    public function countSince(int $days = 7): int;
}
