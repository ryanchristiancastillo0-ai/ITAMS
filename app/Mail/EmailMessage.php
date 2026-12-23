<?php
declare(strict_types=1);

namespace Itams\Mail;

/** One rendered email ready for the provider. CC/BCC/attachments are not supported because no existing workflow uses them. */
final class EmailMessage
{
    public function __construct(
        public readonly string $toEmail,
        public readonly string $toName,
        public readonly string $subject,
        public readonly string $html,
    ) {
    }
}
