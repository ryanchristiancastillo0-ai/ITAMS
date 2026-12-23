<?php
declare(strict_types=1);

namespace Itams\Exceptions\Push;

use RuntimeException;

/** Web Push configuration is missing or invalid. Messages never contain keys or subscription secrets. */
final class PushConfigurationException extends RuntimeException
{
}
