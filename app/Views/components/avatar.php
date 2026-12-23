<?php
/** Reusable avatar component. @var ?string $url @var ?string $name @var string $size @var string $class @var bool $eager */
echo avatar_html($url ?? null, $name ?? '', $size ?? 'md', $class ?? '', !empty($eager));
