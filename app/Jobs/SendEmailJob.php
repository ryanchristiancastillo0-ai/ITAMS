<?php
declare(strict_types=1);

namespace Itams\Jobs;

use Itams\Contracts\ClockInterface;
use Itams\Contracts\MailTransportInterface;
use Itams\Exceptions\Mail\MailConfigurationException;
use Itams\Mail\DeliveryResult;
use Itams\Mail\EmailMessage;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;
use Itams\Queue\JobResult;
use Itams\Repositories\EmailLogRepository;
use Throwable;

/**
 * Allowlisted handler for job_type "email.send". The job payload only carries {"email_log_id": N};
 * everything else (recipient snapshot, template snapshot, subject, delivery mode) lives in email_logs.
 */
final class SendEmailJob
{
    public const TYPE = 'email.send';

    public function __construct(
        private readonly EmailLogRepository $logs,
        private readonly MailSettings $settings,
        private readonly EmailTemplateService $templates,
        private readonly MailTransportInterface $transport,
        private readonly ClockInterface $clock,
    ) {
    }

    /** Worker pauses email jobs while MAIL_ENABLED=false (jobs stay queued, attempts are not consumed). */
    public function isEnabled(): bool
    {
        return $this->settings->enabled;
    }

    /** @param array<string,mixed> $job */
    public function handle(array $job, string $nowUtc): JobResult
    {
        $id = self::logId($job['payload'] ?? null);
        if ($id === null) {
            return JobResult::fail('invalid_payload', 'The email job payload is not valid.');
        }
        $log = $this->logs->find($id);
        if ($log === null) {
            return JobResult::fail('log_missing', 'The email record for this job no longer exists.');
        }
        $status = (string) $log['status'];
        if (in_array($status, ['accepted', 'sandbox', 'failed', 'uncertain'], true)) {
            return JobResult::fail('already_processed', 'This email was already processed.');
        }
        if (!in_array($status, ['queued', 'retrying'], true)) {
            return JobResult::fail('invalid_state', 'The email is not in a state that can be sent.');
        }
        $mode = (string) $log['delivery_mode'];
        if ($mode !== $this->settings->mode) {
            $this->logs->markFailed($id, 'mode_mismatch', 'The delivery mode changed after this email was queued; it was not sent.', $nowUtc);
            return JobResult::fail('mode_mismatch', 'The delivery mode changed after this email was queued; it was not sent.');
        }
        $template = (string) $log['template'];
        if (!$this->templates->supports($template)) {
            $this->logs->markFailed($id, 'unknown_template', 'The email template is not in the allowlist.', $nowUtc);
            return JobResult::fail('unknown_template', 'The email template is not in the allowlist.');
        }
        $data = self::decodeTemplateData($log['template_data'] ?? null);
        if ($data === null) {
            $this->logs->markFailed($id, 'invalid_template_data', 'The stored template data is not valid.', $nowUtc);
            return JobResult::fail('invalid_template_data', 'The stored template data is not valid.');
        }
        // Marked BEFORE the provider call so an interrupted attempt is recovered as uncertain, never blindly resent.
        if (!$this->logs->markProcessing($id, $nowUtc)) {
            return JobResult::fail('state_changed', 'The email record changed before sending started.');
        }
        try {
            $preheader = is_string($data['preheader'] ?? null) ? $data['preheader'] : '';
            $html = $this->templates->render($template, $data, $this->settings->appUrl, (string) $log['subject'], $preheader);
        } catch (MailConfigurationException|Throwable $e) {
            $this->logs->markFailed($id, 'template_error', 'The email template could not be rendered.', $nowUtc);
            return JobResult::fail('template_error', 'The email template could not be rendered.');
        }

        $message = new EmailMessage(
            (string) $log['recipient_email'],
            (string) ($log['recipient_name'] ?? ''),
            (string) $log['subject'],
            $html,
        );
        try {
            $result = $this->transport->send($message, $mode);
        } catch (Throwable $e) {
            $this->logs->markUncertain($id, 'transport_exception', 'The email provider call failed unexpectedly; the email was not resent.', $nowUtc);
            return JobResult::uncertain('delivery_uncertain', 'The email provider call failed unexpectedly; the email was not resent automatically.');
        }

        return match ($result->outcome) {
            DeliveryResult::ACCEPTED => $this->accepted($id, $mode, $result, $nowUtc),
            DeliveryResult::RETRYABLE => $this->retryable($id, $job, $result, $nowUtc),
            DeliveryResult::PERMANENT => $this->permanent($id, $result, $nowUtc),
            default => $this->uncertain($id, $result, $nowUtc),
        };
    }

    /**
     * Recovery for a reservation that expired (worker crashed or was killed).
     * @param array<string,mixed> $job
     */
    public function recoverStale(array $job, string $nowUtc): JobResult
    {
        $id = self::logId($job['payload'] ?? null);
        $log = $id !== null ? $this->logs->find($id) : null;
        if ($id === null || $log === null) {
            return JobResult::fail('stale_unrecoverable', 'The abandoned job could not be matched to an email record.');
        }
        $status = (string) $log['status'];
        if ($status === 'processing') {
            $this->logs->markUncertain($id, 'worker_interrupted', 'The worker stopped while this email may have been sent; it was not resent automatically.', $nowUtc);
            return JobResult::uncertain('delivery_uncertain', 'The worker stopped while this email may have been sent; it was not resent automatically.');
        }
        if (in_array($status, ['queued', 'retrying'], true)) {
            if ((int) $job['attempts'] >= (int) $job['max_attempts']) {
                $this->logs->markFailed($id, 'max_attempts_exceeded', 'The email was not sent after its final attempt.', $nowUtc);
                return JobResult::fail('max_attempts_exceeded', 'The email was not sent after its final attempt.');
            }
            return JobResult::retry('stale_released', 'The job reservation expired; the job was released for another attempt.');
        }
        // Email already finished (accepted/sandbox/failed/uncertain): just clean up the stale job row.
        return JobResult::ok();
    }

    private function accepted(int $id, string $mode, DeliveryResult $result, string $nowUtc): JobResult
    {
        $status = $mode === 'sandbox' ? 'sandbox' : 'accepted';
        $this->logs->markAccepted($id, $status, $result->providerMessageId, $nowUtc);
        return JobResult::ok();
    }

    /** @param array<string,mixed> $job */
    private function retryable(int $id, array $job, DeliveryResult $result, string $nowUtc): JobResult
    {
        if ((int) $job['attempts'] >= (int) $job['max_attempts']) {
            $this->logs->markFailed($id, $result->errorCode, $result->message, $nowUtc);
            return JobResult::fail($result->errorCode, $result->message);
        }
        $this->logs->markRetrying($id, $result->errorCode, $result->message, $nowUtc);
        return JobResult::retry($result->errorCode, $result->message, $result->retryAfterSeconds);
    }

    private function permanent(int $id, DeliveryResult $result, string $nowUtc): JobResult
    {
        $this->logs->markFailed($id, $result->errorCode, $result->message, $nowUtc);
        return JobResult::fail($result->errorCode, $result->message);
    }

    private function uncertain(int $id, DeliveryResult $result, string $nowUtc): JobResult
    {
        $this->logs->markUncertain($id, $result->errorCode, $result->message, $nowUtc);
        return JobResult::uncertain($result->errorCode, $result->message);
    }

    private static function logId(mixed $payload): ?int
    {
        if (!is_array($payload)) {
            return null;
        }
        $raw = $payload['email_log_id'] ?? null;
        if (is_int($raw) && $raw > 0) {
            return $raw;
        }
        if (is_string($raw) && ctype_digit($raw) && (int) $raw > 0) {
            return (int) $raw;
        }
        return null;
    }

    /** @return array<string,mixed>|null null when the stored JSON is not a valid object/array */
    private static function decodeTemplateData(mixed $raw): ?array
    {
        if ($raw === null || $raw === '') {
            return [];
        }
        if (is_array($raw)) {
            return $raw;
        }
        $decoded = json_decode((string) $raw, true);
        return is_array($decoded) ? $decoded : null;
    }
}
