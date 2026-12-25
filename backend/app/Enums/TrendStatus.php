<?php

namespace App\Enums;

enum TrendStatus: string
{
    case Discovered = 'discovered';
    case Researching = 'researching';
    case Researched = 'researched';
    case Archived = 'archived';
}
