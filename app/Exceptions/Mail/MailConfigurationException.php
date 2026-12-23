<?php
declare(strict_types=1);

namespace Itams\Exceptions\Mail;

use RuntimeException;

/** Email or queue configuration is missing or invalid. Messages never contain credentials. */
final class MailConfigurationException extends RuntimeException
{
}
