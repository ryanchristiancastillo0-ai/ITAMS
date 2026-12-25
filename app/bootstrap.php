<?php
declare(strict_types=1);

/**
 * Composition root for the web app: the ONLY place that decides which implementation backs each interface.
 * To swap MySQL for something else, or add a feature, change or add bindings here.
 *
 *   $container = require BASE_PATH . '/app/bootstrap.php';
 */

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\CategoryRepositoryInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\DepartmentRepositoryInterface;
use Itams\Contracts\EmployeeRepositoryInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\IncidentRepositoryInterface;
use Itams\Contracts\JobDispatcherInterface;
use Itams\Contracts\LocationRepositoryInterface;
use Itams\Contracts\MailTransportInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Contracts\PasswordHasherInterface;
use Itams\Contracts\ProductRepositoryInterface;
use Itams\Contracts\PushTransportInterface;
use Itams\Contracts\RecipientResolverInterface;
use Itams\Contracts\SessionGatewayInterface;
use Itams\Contracts\SupplierRepositoryInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Contracts\UserRepositoryInterface;
use Itams\Core\Container;
use Itams\Database\Env;
use Itams\Database\PdoConnectionFactory;
use Itams\Http\ApiRouter;
use Itams\Http\Middleware\VerifyCsrfToken;
use Itams\Infrastructure\NativePasswordHasher;
use Itams\Infrastructure\PdoAuditLogger;
use Itams\Infrastructure\PdoIdGenerator;
use Itams\Infrastructure\PdoTransactionManager;
use Itams\Infrastructure\PhpSessionGateway;
use Itams\Infrastructure\SystemClock;
use Itams\Mail\BrevoMailer;
use Itams\Mail\MailSettings;
use Itams\Push\PushSettings;
use Itams\Push\WebPushTransport;
use Itams\Queue\DatabaseQueue;
use Itams\Queue\QueueSettings;
use Itams\Queue\SyncJobDispatcher;
use Itams\Repositories\PdoCategoryRepository;
use Itams\Repositories\PdoDepartmentRepository;
use Itams\Repositories\PdoEmployeeRepository;
use Itams\Repositories\PdoIncidentRepository;
use Itams\Repositories\PdoLocationRepository;
use Itams\Repositories\PdoNotificationRepository;
use Itams\Repositories\PdoProductRepository;
use Itams\Repositories\PdoRecipientResolver;
use Itams\Repositories\PdoSupplierRepository;
use Itams\Repositories\PdoUserRepository;
use Itams\Security\SessionAuthorizer;

require_once BASE_PATH . '/app/autoload.php';

$container = new Container();
$container->instance(Container::class, $container); // so the API kernel resolves controllers from THIS container

// Settings and connection (built on first use, so pages that never touch the database do not need one).
$container->singleton(Env::class, static fn (): Env => Env::load(BASE_PATH . '/.env'));
$container->singleton(PDO::class, static fn (Container $c): PDO => (new PdoConnectionFactory($c->get(Env::class)))->create());
$container->singleton(ClockInterface::class, static fn (Container $c): ClockInterface => new SystemClock($c->get(Env::class)->get('APP_TIMEZONE', 'Asia/Manila')));

// Email and job queue configuration (parsed once from .env; credentials never leave the server).
$container->singleton(MailSettings::class, static fn (Container $c): MailSettings => MailSettings::fromEnv($c->get(Env::class)));
$container->singleton(QueueSettings::class, static fn (Container $c): QueueSettings => QueueSettings::fromEnv($c->get(Env::class)));
$container->singleton(JobDispatcherInterface::class, static function (Container $c): JobDispatcherInterface {
    $settings = $c->get(QueueSettings::class);
    return $settings->isSync()
        ? $c->get(SyncJobDispatcher::class)
        : $c->get(DatabaseQueue::class);
});
$container->bind(MailTransportInterface::class, BrevoMailer::class);
$container->singleton(PushSettings::class, static fn (Container $c): PushSettings => PushSettings::fromEnv($c->get(Env::class)));
$container->bind(PushTransportInterface::class, WebPushTransport::class);

// Cross-cutting services
$container->bind(AuthorizerInterface::class, SessionAuthorizer::class);
$container->bind(SessionGatewayInterface::class, PhpSessionGateway::class);
$container->bind(PasswordHasherInterface::class, NativePasswordHasher::class);
$container->bind(TransactionManagerInterface::class, PdoTransactionManager::class);
$container->bind(IdGeneratorInterface::class, PdoIdGenerator::class);
$container->bind(AuditLoggerInterface::class, PdoAuditLogger::class);
$container->singleton(VerifyCsrfToken::class, static fn (): VerifyCsrfToken => new VerifyCsrfToken(csrf_token()));

// Repositories: one line per aggregate. Swap an implementation here and nothing else changes.
$container->bind(UserRepositoryInterface::class, PdoUserRepository::class);
$container->bind(DepartmentRepositoryInterface::class, PdoDepartmentRepository::class);
$container->bind(LocationRepositoryInterface::class, PdoLocationRepository::class);
$container->bind(CategoryRepositoryInterface::class, PdoCategoryRepository::class);
$container->bind(SupplierRepositoryInterface::class, PdoSupplierRepository::class);
$container->bind(ProductRepositoryInterface::class, PdoProductRepository::class);
$container->bind(EmployeeRepositoryInterface::class, PdoEmployeeRepository::class);
$container->bind(NotificationRepositoryInterface::class, PdoNotificationRepository::class);
$container->bind(IncidentRepositoryInterface::class, PdoIncidentRepository::class);
$container->bind(\Itams\Contracts\PreferenceRepositoryInterface::class, \Itams\Repositories\PdoPreferenceRepository::class);
$container->bind(RecipientResolverInterface::class, PdoRecipientResolver::class);

// Reminder notifications (safe to run repeatedly: event keys are deduped per recipient).
$container->singleton(\Itams\Notifications\ReminderRunner::class, static function (Container $c): \Itams\Notifications\ReminderRunner {
    $pdo = $c->get(PDO::class);
    return new \Itams\Notifications\ReminderRunner([
        new \Itams\Notifications\Rules\LowStockRule($pdo),
        new \Itams\Notifications\Rules\LoanReminderRule($pdo),
        new \Itams\Notifications\Rules\PendingAcknowledgementRule($pdo),
        new \Itams\Notifications\Rules\OverdueRepairRule($pdo),
        new \Itams\Notifications\Rules\WarrantyExpiringRule($pdo),
    ], $c->get(\Itams\Services\NotificationService::class), $c->get(ClockInterface::class));
});

// API routes (see routes/api.php)
$container->singleton(ApiRouter::class, static function (): ApiRouter {
    $api = new ApiRouter();
    require BASE_PATH . '/routes/api.php';
    return $api;
});

return $container;
