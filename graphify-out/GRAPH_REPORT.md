# Graph Report - IT Asset Management System  (2026-12-23)

## Corpus Check
- 489 files · ~287,608 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 61 file(s) not represented in the graph (top: .css 31, .map 22, (none) 3)

## Summary
- 4944 nodes · 14213 edges · 264 communities (86 shown, 178 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 782 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- UserRepositoryInterface
- bootstrap.esm.js
- Request
- badge
- bootstrap.esm.min.js
- icon
- bootstrap.bundle.min.js
- h
- bootstrap.bundle.js
- TableSeeder
- formModal
- AuthorizerInterface
- notificationService.js
- bootstrap.js
- Tooltip
- toast
- Tooltip
- Tooltip
- verify_mail.php
- maintenance-dialogs.js
- SearchService
- us
- Tooltip
- Itams\Contracts\ClockInterface
- DomainException
- employees.js
- Carousel
- Carousel
- EmployeeService
- .handle
- TemplateFactory
- TemplateFactory
- app.js
- NotificationEvent
- verify_mail.php
- PdoNotificationRepository
- TemplateFactory
- receiving-new.js
- .userId
- BaseComponent
- Modal
- Modal
- bootstrap.min.js
- Fi
- xn
- Carousel
- api.php
- DatabaseQueue
- Itams\Contracts\ClockInterface
- Carousel
- verify_mail.php
- St
- Nt
- Env
- Dropdown
- getState
- BaseComponent
- BaseComponent
- assignmentService.js
- pi
- Dropdown
- clearanceService.js
- Ze
- Dropdown
- seed.php
- NotificationQueryService
- Modal
- PdoEmployeeRepository
- .get
- Offcanvas
- Dropdown
- Offcanvas
- RuntimeException
- TemplateFactory
- detectOverflow
- B
- Modal
- PdoLocationRepository
- Toast
- Toast
- requireCap
- Tab
- Es
- Gs
- Tab
- ScrollSpy
- Tab
- Tab
- FakeAuth
- dashboardService.js
- warranty.js
- countService.js
- BaseComponent
- ScrollSpy
- WebPushCrypto
- helpers.php
- PDO
- Auth
- FakeAuth
- ._queueCallback
- MailSettings
- TableSelection
- nextId
- ._queueCallback
- ks
- Zn
- ScrollSpy
- Collapse
- retirementService.js
- Qt
- ts
- ScrollSpy
- DepartmentRepositoryInterface
- Ce
- fo
- project.yml
- Backdrop
- Swipe
- Collapse
- Backdrop
- Swipe
- Collapse
- Toast
- Fs
- be
- AuthController
- PdoCategoryRepository
- idMask.js
- xlsx.js
- Vi
- Vn
- export-demo-data.mjs
- Offcanvas
- Itams\Http\Request
- EmployeeRepositoryInterface
- Backdrop
- Backdrop
- Gi
- requestService.js
- PasswordHasherInterface
- ot
- Swipe
- Swipe
- PdoDepartmentRepository
- PdoUserRepository
- Me
- hn
- PageController
- _s
- .render
- sidebar.php
- IdleSessionGuard
- Ti
- R
- on
- actionMenu.js
- PdoProductRepository
- Ie
- MigrationLogInterface
- {closure#1}
- PdoSupplierRepository
- PdoMigrationLog
- app/bootstrap.php
- sw.js
- AdminOnlySeeder
- .login
- verify_backend.php

## God Nodes (most connected - your core abstractions)
1. `h()` - 278 edges
2. `toast()` - 153 edges
3. `getState()` - 127 edges
4. `icon()` - 120 edges
5. `maskedHref()` - 117 edges
6. `badge()` - 116 edges
7. `fmtDate()` - 100 edges
8. `setHeaderActions()` - 93 edges
9. `dataTable()` - 91 edges
10. `requireCap()` - 83 edges

## Surprising Connections (you probably didn't know these)
- `mailSettings()` --calls--> `MailSettings`  [INFERRED]
  tests/verify_mail.php → app/Mail/MailSettings.php
- `{closure#6}()` --calls--> `EmailService`  [INFERRED]
  tests/verify_mail.php → app/Services/Mail/EmailService.php
- `{closure#6}()` --calls--> `DatabaseQueue`  [INFERRED]
  tests/verify_mail.php → app/Queue/DatabaseQueue.php
- `queueSettings()` --calls--> `QueueSettings`  [INFERRED]
  tests/verify_mail.php → app/Queue/QueueSettings.php
- `{closure#6}()` --calls--> `Worker`  [INFERRED]
  tests/verify_mail.php → app/Queue/Worker.php

## Import Cycles
- None detected.

## Communities (264 total, 178 thin omitted)

### Community 0 - "UserRepositoryInterface"
Cohesion: 0.05
Nodes (22): CategoryRepositoryInterface, LocationRepositoryInterface, ProductRepositoryInterface, SupplierRepositoryInterface, NotFoundException, ReferenceController, {closure#1}(), {closure#2}() (+14 more)

### Community 1 - "bootstrap.esm.js"
Cohesion: 0.03
Nodes (59): addHandler(), allowedAttribute(), AttachmentMap, bootstrapDelegationHandler(), bootstrapHandler(), customEvents, Data, Default (+51 more)

### Community 2 - "Request"
Cohesion: 0.07
Nodes (15): {closure#1}(), {closure#3}(), CategoryController, DepartmentController, EmployeeController, LocationController, NotificationController, ProductController (+7 more)

### Community 3 - "badge"
Cohesion: 0.19
Nodes (71): avatarForEmployee(), personInlineForEmployee(), canonicalizeUrlId(), employeeHref(), maskedHref(), setHeaderActions(), root(), hydrateTabs() (+63 more)

### Community 4 - "bootstrap.esm.min.js"
Cohesion: 0.04
Nodes (59): addHandler(), allowedAttribute(), AttachmentMap, bootstrapDelegationHandler(), bootstrapHandler(), customEvents, Data, Default (+51 more)

### Community 5 - "icon"
Cohesion: 0.11
Nodes (57): collator, compare(), dataTable(), announce(), exportCsv(), exportExcel(), exportSelected(), filtered() (+49 more)

### Community 6 - "bootstrap.bundle.min.js"
Cohesion: 0.09
Nodes (44): be(), bi(), Ce(), D(), De(), _e(), ei(), F() (+36 more)

### Community 7 - "h"
Cohesion: 0.11
Nodes (38): AVATAR_SIZES, avatarUrlForEmployee(), createAvatar(), isValidAvatarUrl(), personInline(), append(), h(), nextId() (+30 more)

### Community 8 - "bootstrap.bundle.js"
Cohesion: 0.05
Nodes (58): addHandler(), areValidElements(), arrow(), bootstrapDelegationHandler(), bootstrapHandler(), computeAutoPlacement(), computeOffsets(), computeStyles() (+50 more)

### Community 9 - "TableSeeder"
Cohesion: 0.04
Nodes (19): AuditSeeder, {closure#2}(), {closure#3}(), DatabaseSeeder, DepartmentSeeder, EmployeeSeeder, InventorySeeder, LocationSeeder (+11 more)

### Community 10 - "formModal"
Cohesion: 0.12
Nodes (28): buttonIcon(), field(), FIELD_ICONS, fieldIcon(), formModal(), run(), modalIcon(), NAME_LABEL_ICONS (+20 more)

### Community 11 - "AuthorizerInterface"
Cohesion: 0.14
Nodes (11): AuditLoggerInterface, AuthorizerInterface, IdGeneratorInterface, TransactionManagerInterface, PdoAuditLogger, CategoryService, DepartmentService, LocationService (+3 more)

### Community 12 - "notificationService.js"
Cohesion: 0.07
Nodes (64): maskHref(), maskRecordUrl(), ALLOWED_ICONS, CATEGORY_VARIANTS, EVENT_APPEARANCE, eventKeyName(), getNotificationAppearance(), legacySignal() (+56 more)

### Community 13 - "bootstrap.js"
Cohesion: 0.06
Nodes (23): addHandler(), bootstrapDelegationHandler(), bootstrapHandler(), find(), findHandler(), focusableChildren(), getDataAttribute(), getDataAttributes() (+15 more)

### Community 14 - "Tooltip"
Cohesion: 0.09
Nodes (4): findShadowRoot(), getUID(), Popover, Tooltip

### Community 15 - "toast"
Cohesion: 0.07
Nodes (80): SPEC_TEMPLATES, activationActions(), list(), noun(), reportResult(), reviewBulkAction(), runEach(), runBulk() (+72 more)

### Community 16 - "Tooltip"
Cohesion: 0.09
Nodes (4): findShadowRoot(), getUID(), Popover, Tooltip

### Community 18 - "verify_mail.php"
Cohesion: 0.15
Nodes (4): MailTransportInterface, BrevoMailer, DeliveryResult, EmailMessage

### Community 19 - "maintenance-dialogs.js"
Cohesion: 0.10
Nodes (31): isMaskedId(), resolveId(), resolveRecord(), swap(), refresh(), refresh(), getCount(), days() (+23 more)

### Community 20 - "SearchService"
Cohesion: 0.14
Nodes (7): mask_person_id(), {closure#1}(), {closure#2}(), {closure#3}(), {closure#6}(), {closure#9}(), SearchService

### Community 23 - "Itams\Contracts\ClockInterface"
Cohesion: 0.06
Nodes (9): PreferenceRepositoryInterface, NotificationCatalog, PdoPreferenceRepository, {closure#8}(), {closure#9}(), EmployeeService, NotificationPreferenceService, NotificationService (+1 more)

### Community 25 - "employees.js"
Cohesion: 0.11
Nodes (43): personCell(), isAdmin(), actionButton(), ACTIONS, normalize(), rowActions(), viewAction(), count() (+35 more)

### Community 29 - ".handle"
Cohesion: 0.09
Nodes (6): mask_record_url(), SendEmailJob, SendPushNotificationJob, JobResult, EmailLogRepository, PushDeliveryRepository

### Community 30 - "TemplateFactory"
Cohesion: 0.09
Nodes (5): Config, getElement(), isElement(), TemplateFactory, toType()

### Community 31 - "TemplateFactory"
Cohesion: 0.09
Nodes (5): Config, getElement(), isElement(), TemplateFactory, toType()

### Community 32 - "app.js"
Cohesion: 0.21
Nodes (16): closeSearch(), el(), hideFlyout(), hideTooltips(), isCollapsed(), message(), openSearch(), render() (+8 more)

### Community 33 - "NotificationEvent"
Cohesion: 0.08
Nodes (8): ReminderRuleInterface, NotificationEvent, LoanReminderRule, LowStockRule, OverdueRepairRule, PendingAcknowledgementRule, RuleBase, WarrantyExpiringRule

### Community 34 - "verify_mail.php"
Cohesion: 0.08
Nodes (6): {closure#6}(), FakeTransport, mailSettings(), queueSettings(), TestClock, ThrowingHandler

### Community 37 - "receiving-new.js"
Cohesion: 0.14
Nodes (34): mount(), back(), buildDone(), buildStep1(), buildStep2(), paint(), row(), buildStep3() (+26 more)

### Community 38 - ".userId"
Cohesion: 0.06
Nodes (5): NotificationRepositoryInterface, ValidationException, PushSubscriptionRepository, PushNotificationService, PushSubscriptionService

### Community 39 - "BaseComponent"
Cohesion: 0.09
Nodes (4): Alert, BaseComponent, Button, Toast

### Community 40 - "Modal"
Cohesion: 0.12
Nodes (3): Modal, reflow(), ScrollBarHelper

### Community 41 - "Modal"
Cohesion: 0.12
Nodes (3): Modal, reflow(), ScrollBarHelper

### Community 42 - "bootstrap.min.js"
Cohesion: 0.10
Nodes (19): B(), D(), getDataAttributes(), H(), I(), j(), M(), N() (+11 more)

### Community 45 - "Carousel"
Cohesion: 0.14
Nodes (4): Carousel, getNextActiveElement(), isRTL(), isVisible()

### Community 46 - "api.php"
Cohesion: 0.11
Nodes (3): {closure#9}(), Route, {closure#1}()

### Community 47 - "DatabaseQueue"
Cohesion: 0.10
Nodes (3): DatabaseQueue, QueueSettings, Worker

### Community 48 - "Itams\Contracts\ClockInterface"
Cohesion: 0.04
Nodes (5): RecipientResolverInterface, {closure#19}(), FakeAuth, FakePushTransport, TestClock

### Community 50 - "verify_mail.php"
Cohesion: 0.06
Nodes (10): UserRepositoryInterface, ThrottledException, PasswordResetRepository, {closure#1}(), {closure#2}(), {closure#3}(), {closure#4}(), PasswordResetService (+2 more)

### Community 53 - "Env"
Cohesion: 0.16
Nodes (7): {closure#1}(), {closure#2}(), {closure#1}(), itams_env(), itams_pdo(), Env, PdoConnectionFactory

### Community 54 - "Dropdown"
Cohesion: 0.13
Nodes (3): distanceAndSkiddingToXY(), Dropdown, offset()

### Community 55 - "getState"
Cohesion: 0.07
Nodes (53): addDays(), addMonths(), generateSeed(), pad(), rng(), refresh(), auditFacets(), listAudit() (+45 more)

### Community 56 - "BaseComponent"
Cohesion: 0.11
Nodes (3): BaseComponent, Button, Config

### Community 57 - "BaseComponent"
Cohesion: 0.11
Nodes (3): BaseComponent, Button, Config

### Community 58 - "assignmentService.js"
Cohesion: 0.11
Nodes (30): DEPT_FLOOR, refresh(), refresh(), assignmentFacets(), assignmentFormData(), assignmentState(), assignmentSummary(), daysBetween() (+22 more)

### Community 59 - "pi"
Cohesion: 0.19
Nodes (4): ci(), li(), si(), pi

### Community 60 - "Dropdown"
Cohesion: 0.14
Nodes (4): Dropdown, enableDismissTrigger(), isDisabled(), noop()

### Community 61 - "clearanceService.js"
Cohesion: 0.20
Nodes (20): refresh(), asContact(), beginClearance(), cancelClearance(), clearanceFacets(), clearanceFormData(), clearanceSummary(), completeClearance() (+12 more)

### Community 65 - "NotificationQueryService"
Cohesion: 0.16
Nodes (3): {closure#1}(), {closure#3}(), NotificationQueryService

### Community 68 - ".get"
Cohesion: 0.14
Nodes (5): {closure#1}(), Container, ApiKernel, {closure#2}(), ApiRouter

### Community 72 - "RuntimeException"
Cohesion: 0.14
Nodes (5): PushConfigurationException, QueueConfigurationException, {closure#1}(), FileMigrationSource, SqlMigrationParser

### Community 74 - "detectOverflow"
Cohesion: 0.14
Nodes (35): applyStyles(), contains(), effect$1(), effect$2(), getBoundingClientRect(), getClientRectFromMixedType(), getClippingParents(), getCompositeRect() (+27 more)

### Community 75 - "B"
Cohesion: 0.12
Nodes (3): B, Q, U

### Community 79 - "Toast"
Cohesion: 0.10
Nodes (3): Alert, Offcanvas, Toast

### Community 80 - "requireCap"
Cohesion: 0.12
Nodes (73): FormError, requireCap(), requireSelf(), getOrgSettings(), myPreferences(), RELEVANT, saveOrgSettings(), setNotificationCategory() (+65 more)

### Community 85 - "ScrollSpy"
Cohesion: 0.17
Nodes (3): getNextActiveElement(), isVisible(), ScrollSpy

### Community 89 - "dashboardService.js"
Cohesion: 0.13
Nodes (27): refresh(), activeAsg(), adminDashboard(), breakdown(), clearanceReady(), days(), live(), openLoss() (+19 more)

### Community 90 - "warranty.js"
Cohesion: 0.11
Nodes (40): categoryName(), createProductImage(), PRODUCT_SIZES, productById(), productImageFor(), productImageForAsset(), productImageForProduct(), productPlaceholderKey() (+32 more)

### Community 91 - "countService.js"
Cohesion: 0.31
Nodes (10): countFormData(), decideProposal(), EXPECTED_STATUSES, expectedAt(), listCounts(), maxNo(), normalizeTag(), pad() (+2 more)

### Community 92 - "BaseComponent"
Cohesion: 0.13
Nodes (3): Alert, BaseComponent, Button

### Community 93 - "ScrollSpy"
Cohesion: 0.18
Nodes (3): enableDismissTrigger(), isDisabled(), ScrollSpy

### Community 94 - "WebPushCrypto"
Cohesion: 0.07
Nodes (8): {closure#6}(), PushTransportInterface, PushResult, PushSettings, VapidKeys, WebPushCrypto, WebPushTransport, OpenSslConfig

### Community 95 - "helpers.php"
Cohesion: 0.15
Nodes (17): asset(), avatar_html(), avatar_sizes(), avatar_url_is_valid(), badge(), demo_mode(), e(), icon() (+9 more)

### Community 96 - "PDO"
Cohesion: 0.10
Nodes (5): PdoIdGenerator, PdoTransactionManager, EmployeeAvatarSeeder, ProductImageSeeder, PdoTableWriter

### Community 97 - "Auth"
Cohesion: 0.17
Nodes (3): Auth, theme_boot(), SessionAuthorizer

### Community 100 - "MailSettings"
Cohesion: 0.13
Nodes (5): MailConfigurationException, EmailTemplateService, MailSettings, {closure#1}(), EmailService

### Community 102 - "nextId"
Cohesion: 0.05
Nodes (83): initAvatarFallbacks(), bind(), initConfirm(), options(), baseline(), broadcastHandled(), canPlayNow(), clampVolume() (+75 more)

### Community 108 - "retirementService.js"
Cohesion: 0.15
Nodes (15): refresh(), listReports(), maps(), REPORTS, runReport(), bookValue(), days(), getRetirement() (+7 more)

### Community 112 - "DepartmentRepositoryInterface"
Cohesion: 0.14
Nodes (3): DepartmentRepositoryInterface, {closure#1}(), {closure#2}()

### Community 115 - "project.yml"
Cohesion: 0.08
Nodes (25): activation_command, activation_command_timeout, added_modes, agent_interface, default_modes, encoding, excluded_apis, excluded_tools (+17 more)

### Community 116 - "Backdrop"
Cohesion: 0.26
Nodes (5): Backdrop, execute(), executeAfterTransition(), getTransitionDurationFromElement(), triggerTransitionEnd()

### Community 119 - "Backdrop"
Cohesion: 0.26
Nodes (5): Backdrop, execute(), executeAfterTransition(), getTransitionDurationFromElement(), triggerTransitionEnd()

### Community 125 - "AuthController"
Cohesion: 0.30
Nodes (3): container(), csrf_valid(), AuthController

### Community 127 - "idMask.js"
Cohesion: 0.08
Nodes (51): RFC-4180, closeMenu(), off, openMenu(), place(), cell(), downloadCsv(), toCsv() (+43 more)

### Community 128 - "xlsx.js"
Cohesion: 0.33
Nodes (10): buildXlsx(), buildZip(), colName(), crc32(), CRC_TABLE, encoder, sheetTitle(), sheetXml() (+2 more)

### Community 131 - "export-demo-data.mjs"
Cohesion: 0.12
Nodes (11): day(), depth(), dt(), ev, feed(), files, here, n() (+3 more)

### Community 134 - "Itams\Http\Request"
Cohesion: 0.13
Nodes (4): AccountController, PushSubscriptionController, SearchController, UserController

### Community 135 - "EmployeeRepositoryInterface"
Cohesion: 0.17
Nodes (3): EmployeeRepositoryInterface, is_masked_person_id(), {closure#13}()

### Community 139 - "requestService.js"
Cohesion: 0.18
Nodes (15): actorCaps(), actorRole(), isEmployeeActor(), availableFor(), freeUnits(), getRequest(), join(), KINDS (+7 more)

### Community 141 - "PasswordHasherInterface"
Cohesion: 0.15
Nodes (5): PasswordHasherInterface, NativePasswordHasher, RowSourceInterface, JsonRowSource, PasswordFillingRowSource

### Community 147 - "Me"
Cohesion: 0.27
Nodes (3): je(), e(), Me

### Community 203 - "actionMenu.js"
Cohesion: 0.50
Nodes (8): ensure(), hasVisibleText(), hideTooltip(), installTooltips(), place(), schedule(), show(), targetOf()

### Community 243 - "MigrationLogInterface"
Cohesion: 0.10
Nodes (8): MigrationLogInterface, MigrationSourceInterface, SchemaResetInterface, SqlExecutorInterface, Migration, {closure#2}(), Migrator, PdoSchemaManager

### Community 254 - "app/bootstrap.php"
Cohesion: 0.05
Nodes (9): {closure#3}(), {closure#4}(), {closure#5}(), {closure#8}(), ClockInterface, SystemClock, ReminderRunner, FixedClock (+1 more)

### Community 264 - ".login"
Cohesion: 0.08
Nodes (6): SessionGatewayInterface, AuthenticationException, DomainException, RuleViolationException, PhpSessionGateway, AuthService

### Community 267 - "verify_backend.php"
Cohesion: 0.05
Nodes (7): {closure#7}(), csrf_field(), csrf_token(), FakeSession, FixedClock, FakeAuth, FakeSession

## Knowledge Gaps
- **1 isolated node(s):** `RFC-4180`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 1349 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **178 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rows()` connect `app.js` to `export-demo-data.mjs`, `toast`?**
  _High betweenness centrality (0.072) - this node is a cross-community bridge._
- **What connects `RFC-4180` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `UserRepositoryInterface` be split into smaller, more focused modules?**
  _Cohesion score 0.04519331243469175 - nodes in this community are weakly interconnected._
- **Why does `refresh()` connect `toast` to `app.js`?**
  _High betweenness centrality (0.070) - this node is a cross-community bridge._
- **Should `bootstrap.esm.js` be split into smaller, more focused modules?**
  _Cohesion score 0.03295075897815624 - nodes in this community are weakly interconnected._
- **Should `Request` be split into smaller, more focused modules?**
  _Cohesion score 0.06832298136645963 - nodes in this community are weakly interconnected._
- **Should `bootstrap.esm.min.js` be split into smaller, more focused modules?**
  _Cohesion score 0.039938556067588324 - nodes in this community are weakly interconnected._