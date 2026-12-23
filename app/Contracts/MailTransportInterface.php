<?php
declare(strict_types=1);

namespace Itams\Contracts;

use Itams\Mail\DeliveryResult;
use Itams\Mail\EmailMessage;

/** Swappable email transport. Production uses BrevoMailer (native cURL); tests use a fake. */
interface MailTransportInterface
{
    /**
     * @param string $deliveryMode sandbox|development|production (the mode stored when the email was queued)
     */
    public function send(EmailMessage $message, string $deliveryMode): DeliveryResult;
}
