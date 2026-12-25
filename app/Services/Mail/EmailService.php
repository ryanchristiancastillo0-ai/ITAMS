<?php
declare(strict_types=1);

namespace Itams\Services\Mail;

use Itams\Contracts\ClockInterface;
use Itams\Contracts\JobDispatcherInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\Mail\MailConfigurationException;
use Itams\Exceptions\ValidationException;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;
use Itams\Queue\QueueSettings;
use Itams\Repositories\EmailLogRepository;
use JsonException;
use PDOException;

/**
 * Dispatches transactional emails. The configured queue connection decides delivery:
 * - database: record the email log + enqueue a job inside the caller's transaction (CLI worker sends later).
 * - sync: record the email log inside the caller's transaction, then send after the transaction commits.
 * No provider call ever happens before the outermost transaction commits.
 */
final class EmailService
{
    public function __construct(
        private readonly EmailLogRepository $logs,
        private readonly JobDispatcherInterface $queue,
        private readonly MailSettings $mail,
        private readonly QueueSettings $queueSettings,
        private readonly EmailTemplateService $templates,
        private readonly TransactionManagerInterface $tx,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * @param array{email_type:string, template:string, recipient_email:string, recipient_name?:?string, employee_id?:?string, subject:string, template_data?:array<string,mixed>, idempotency_key:string} $input
     * @return array{status:string, email_log_id:int, duplicate:bool}
     * @throws ValidationException|MailConfigurationException
     */
    public function queue(array $input): array
    {
        $this->mail->assertReadyToQueue();
        $this->queueSettings->assertValid();

        $emailType = trim((string) ($input['email_type'] ?? ''));
        $template = trim((string) ($input['template'] ?? ''));
        $recipientEmail = trim((string) ($input['recipient_email'] ?? ''));
        $recipientName = str_replace(["\r", "\n"], ' ', trim((string) ($input['recipient_name'] ?? '')));
        $employeeId = isset($input['employee_id']) && $input['employee_id'] !== null && $input['employee_id'] !== '' ? trim((string) $input['employee_id']) : null;
        $subject = trim((string) ($input['subject'] ?? ''));
        $key = trim((string) ($input['idempotency_key'] ?? ''));
        $templateData = $input['template_data'] ?? [];

        $errors = [];
        if (preg_match('/^[a-z0-9][a-z0-9_-]{0,59}$/i', $emailType) !== 1) {
            $errors['email_type'] = 'Email type is not valid.';
        }
        if (!$this->templates->supports($template)) {
            $errors['template'] = 'Unknown email template.';
        }
        if (!filter_var($recipientEmail, FILTER_VALIDATE_EMAIL) || strlen($recipientEmail) > 254) {
            $errors['recipient_email'] = 'The recipient email address is not valid.';
        }
        if (mb_strlen($recipientName) > 120) {
            $errors['recipient_name'] = 'The recipient name is too long.';
        }
        if ($employeeId !== null && preg_match('/^[A-Za-z0-9-]{1,20}$/', $employeeId) !== 1) {
            $errors['employee_id'] = 'The employee reference is not valid.';
        }
        if ($subject === '' || mb_strlen($subject) > 255 || preg_match('/[\r\n]/', $subject) === 1) {
            $errors['subject'] = 'A single-line subject of up to 255 characters is required.';
        }
        if ($key === '' || strlen($key) > 160 || preg_match('/[\x00-\x1F\x7F]/', $key) === 1) {
            $errors['idempotency_key'] = 'A stable idempotency key is required.';
        }
        if (!is_array($templateData)) {
            $errors['template_data'] = 'Template data must be an object.';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }

        try {
            $templateJson = json_encode($templateData, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        } catch (JsonException $e) {
            throw new ValidationException(['template_data' => 'Template data could not be encoded.']);
        }
        if (strlen($templateJson) > 16384) {
            throw new ValidationException(['template_data' => 'Template data is too large.']);
        }

        $nowUtc = $this->nowUtc();
        $mode = $this->mail->mode;

        try {
            $result = $this->tx->run(function () use ($emailType, $template, $recipientEmail, $recipientName, $employeeId, $subject, $key, $templateJson, $nowUtc, $mode): array {
                $existing = $this->logs->findByIdempotencyKey($key);
                if ($existing !== null) {
                    return ['status' => (string) $existing['status'], 'email_log_id' => (int) $existing['id'], 'duplicate' => true];
                }
                $logId = $this->logs->insertQueued([
                    'employee_id' => $employeeId,
                    'recipient_email' => $recipientEmail,
                    'recipient_name' => $recipientName !== '' ? $recipientName : null,
                    'email_type' => $emailType,
                    'template' => $template,
                    'template_data' => $templateJson,
                    'subject' => $subject,
                    'delivery_mode' => $mode,
                    'idempotency_key' => $key,
                    'queued_at' => $nowUtc,
                ]);
                $this->queue->enqueue(
                    $this->queueSettings->queue,
                    \Itams\Jobs\SendEmailJob::TYPE,
                    ['email_log_id' => $logId],
                    'email:' . $key,
                    $nowUtc,
                    $this->queueSettings->maxAttempts,
                );
                return ['status' => 'queued', 'email_log_id' => $logId, 'duplicate' => false];
            });
            if (!($result['duplicate'] ?? false)) {
                $fresh = $this->logs->find((int) $result['email_log_id']);
                if ($fresh !== null) {
                    $result['status'] = (string) $fresh['status'];
                }
            }
            return $result;
        } catch (PDOException $e) {
            // A concurrent call with the same idempotency key won the unique index: return that email instead.
            if (($e->errorInfo[0] ?? $e->getCode()) === '23000') {
                $existing = $this->logs->findByIdempotencyKey($key);
                if ($existing !== null) {
                    return ['status' => (string) $existing['status'], 'email_log_id' => (int) $existing['id'], 'duplicate' => true];
                }
            }
            throw $e;
        }
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
}
