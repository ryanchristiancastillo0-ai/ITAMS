<?php
declare(strict_types=1);

namespace Itams\Exceptions\Queue;

use RuntimeException;

/** Queue/worker configuration is missing or invalid. */
final class QueueConfigurationException extends RuntimeException
{
}
