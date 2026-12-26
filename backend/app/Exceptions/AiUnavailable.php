<?php

namespace App\Exceptions;

/** An AI service refused or failed. The message says what to do and holds no key. */
class AiUnavailable extends \RuntimeException {}
