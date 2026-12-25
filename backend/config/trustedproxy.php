<?php

return [

    /*
    | Reverse proxies whose X-Forwarded-* headers are believed: comma-separated
    | IPs or CIDR ranges. Without it, everyone behind a proxy shares one IP and
    | one sign-in limit. Never trust addresses that clients can connect from.
    */
    'proxies' => env('TRUSTED_PROXIES'),

];
