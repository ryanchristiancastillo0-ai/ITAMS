<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\NotificationPreferenceService;
use Itams\Services\NotificationQueryService;

/** Thin: the person is whoever the session says; nothing here accepts a user id from the request. */
final class NotificationController
{
    public function __construct(
        private readonly NotificationQueryService $service,
        private readonly NotificationPreferenceService $preferences,
        private readonly JsonResponder $json,
    ) {
    }

    public function index(Request $r): Response
    {
        return $this->json->ok($this->service->list($r->query));
    }

    public function updates(Request $r): Response
    {
        return $this->json->ok($this->service->updates((int) ($r->query['cursor'] ?? 0)));
    }

    public function read(Request $r): Response
    {
        return $this->json->ok($this->service->markRead([$r->param('id')]));
    }

    public function unread(Request $r): Response
    {
        return $this->json->ok($this->service->markUnread([$r->param('id')]));
    }

    public function readAll(Request $r): Response
    {
        return $this->json->ok($this->service->markAllRead());
    }

    public function bulkRead(Request $r): Response
    {
        return $this->json->ok($this->service->markRead(is_array($r->input('ids')) ? $r->input('ids') : []));
    }

    public function bulkUnread(Request $r): Response
    {
        return $this->json->ok($this->service->markUnread(is_array($r->input('ids')) ? $r->input('ids') : []));
    }

    public function preferences(Request $r): Response
    {
        return $this->json->ok($this->preferences->get());
    }

    public function savePreferences(Request $r): Response
    {
        return $this->json->ok($this->preferences->update($r->body));
    }
}
