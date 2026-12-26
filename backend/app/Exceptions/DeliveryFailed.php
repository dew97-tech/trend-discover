<?php

namespace App\Exceptions;

/** A notification could not be sent. The message is safe to show and to log. */
class DeliveryFailed extends \RuntimeException {}
