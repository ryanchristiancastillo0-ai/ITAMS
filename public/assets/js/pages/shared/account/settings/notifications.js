/* Notifications: which kinds of notifications you receive (existing switches) plus Web Push controls for this device. */
import { h } from '../../../../core/dom.js';
import { toast } from '../../../../core/toast.js';
import { lazyRegion } from '../../../../core/loader.js';
import { sk } from '../../../../core/skeleton.js';
import { api } from '../../../../services/api.js';
import { setNotificationCategory } from '../../../../services/accountService.js';
import { TYPES } from '../../../../services/notificationService.js';
import {
    isSupported, isInsecureConnection, isIosNeedsInstall, fetchPushStatus,
    enablePush, disablePush, sendTestNotification,
} from '../../../../services/pushService.js';
import {
    getNotificationSoundVolume, setNotificationSoundEnabled, setNotificationSoundVolume, testNotificationSound,
} from '../../../../core/notification-sound.js';
import { settingsRow } from './ui.js';

/** Related categories are grouped; a group only appears when this role actually receives one of its categories. */
const GROUPS = [
    { label: 'Requests and approvals', help: 'Items waiting for a decision, and decisions that involve you.', keys: ['request', 'retirement', 'count'] },
    { label: 'Equipment activity', help: 'Assignments, returns and problems reported on equipment.', keys: ['assignment', 'return', 'incident'] },
    { label: 'Operations', help: 'Staff clearances and stock levels.', keys: ['clearance', 'stock'] },
];
const RELEVANT = { admin: ['retirement', 'count', 'clearance', 'stock'], it_staff: ['request', 'return', 'incident', 'stock', 'assignment', 'clearance'], employee: ['request', 'assignment', 'return', 'incident', 'clearance'] };
const sub = (on) => (on ? 'Shown in your notifications' : 'Muted. You will not see these');

/** Human-readable status of the most recent push delivery for this account (helps spot a stopped worker). */
function lastDeliveryText(s) {
    const d = s.lastDelivery;
    if (!d) { return ''; }
    if (d.status === 'queued') { return 'The last push notification is still queued — start the background worker (php bin/worker.php) to deliver it.'; }
    if (d.status === 'retrying') { return 'The last push is waiting to retry (' + (d.errorCode || 'temporary provider error') + ').'; }
    if (d.status === 'accepted') { return 'The last push notification was accepted by the push service.'; }
    if (d.status === 'failed') { return 'The last push notification failed (' + (d.errorCode || 'error') + ').'; }
    if (d.status === 'uncertain') { return 'The last push outcome is uncertain (' + (d.errorCode || 'no reliable response') + ').'; }
    if (d.status === 'skipped') { return 'The last push notification was skipped (' + (d.errorCode || 'not eligible') + ').'; }
    return '';
}

/** Device-specific push controls. Only shown when the browser, context and server configuration allow it. */
function initPushSection(form) {
    const rows = [];
    const clear = () => { rows.forEach((r) => r.remove()); rows.length = 0; };
    const add = (...nodes) => { nodes.forEach((n) => { rows.push(n); form.append(n); }); };

    let status = null;
    let busy = false;
    let lastError = '';

    const unsupported = (message) => add(settingsRow({
        label: 'Push Notifications',
        help: message,
        control: h('span', { class: 'srow__help', text: 'Unavailable' }),
    }));

    if (isInsecureConnection()) { unsupported('A secure connection is required to enable notifications.'); return; }
    if (!isSupported()) { unsupported('Push notifications are unavailable in this browser.'); return; }
    if (isIosNeedsInstall()) { unsupported('On iPhone and iPad, add ITAMS to your Home Screen to enable push notifications.'); return; }

    const placeholder = settingsRow({
        label: 'Push Notifications',
        help: 'Receive notifications on this device, even when ITAMS is not open.',
        control: h('span', { class: 'srow__help', text: 'Checking push notification support…' }),
    });
    add(placeholder);

    function deviceHelp(s) {
        const base = (() => {
            if (!s.configured) { return 'Push notifications are disabled by the administrator.'; }
            if (s.permission === 'denied') { return 'Notifications are blocked. Enable them in your browser\'s site settings.'; }
            if (lastError) { return lastError; }
            if (!s.pushEnabled) { return 'Turn on "Allow push notifications" above to use push on your devices.'; }
            if (s.currentDevice.enabled && s.permission === 'granted') { return 'Push notifications are enabled on this device.'; }
            if (s.permission === 'default') { return 'Enable push notifications to receive important updates.'; }
            return 'Enable push notifications to receive important updates.';
        })();
        const last = lastDeliveryText(s);
        return last && s.permission !== 'denied' ? base + ' ' + last : base;
    }

    function render() {
        clear();
        const s = status;
        if (!s) {
            add(settingsRow({ label: 'Push Notifications', help: 'Receive notifications on this device, even when ITAMS is not open.', control: h('span', { class: 'srow__help', text: 'Could not check push notification status.' }) }));
            return;
        }
        if (!s.configured) {
            unsupported('Push notifications are disabled by the administrator.');
            return;
        }

        // Account-wide switch
        const accountId = 'pref-push-account';
        const accountSwitch = h('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id: accountId, checked: Boolean(s.pushEnabled), disabled: busy });
        accountSwitch.addEventListener('change', async () => {
            const want = accountSwitch.checked;
            if (busy) { return; }
            busy = true; accountSwitch.disabled = true; lastError = '';
            try {
                const prefs = await api.put('/notifications/preferences', { pushEnabled: want });
                status = { ...status, pushEnabled: Boolean(prefs && prefs.pushEnabled) };
                toast(status.pushEnabled ? 'Push notifications turned on for your account.' : 'Push notifications turned off for your account.');
            } catch (err) {
                accountSwitch.checked = !want;
                toast((err && err.message) || 'Could not update this setting.', 'danger');
            } finally {
                busy = false;
                render();
            }
        });
        add(settingsRow({
            label: 'Allow push notifications',
            help: 'Account-wide switch. When off, no push notifications are sent to any of your devices.',
            forId: accountId,
            control: h('div', { class: 'form-check form-switch m-0' }, accountSwitch),
        }));

        // This device switch (+ test button when active)
        const deviceId = 'pref-push-device';
        const denied = s.permission === 'denied';
        const canToggle = s.pushEnabled && !denied && !busy;
        const deviceSwitch = h('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id: deviceId, checked: Boolean(s.currentDevice && s.currentDevice.enabled), disabled: !canToggle });
        deviceSwitch.addEventListener('change', async () => {
            const want = deviceSwitch.checked;
            if (busy) { return; }
            busy = true; lastError = ''; deviceSwitch.disabled = true;
            try {
                const next = want ? await enablePush() : await disablePush();
                status = next;
                toast(want ? 'Push notifications enabled on this device.' : 'Push notifications disabled on this device.');
            } catch (err) {
                deviceSwitch.checked = !want;
                lastError = (err && err.message) || 'Could not update push notifications on this device.';
                toast(lastError, 'danger');
                try { status = await fetchPushStatus(); } catch (e) { /* keep current status */ }
            } finally {
                busy = false;
                render();
            }
        });

        const controls = [];
        if (s.currentDevice && s.currentDevice.enabled && s.pushEnabled && s.permission === 'granted') {
            const testBtn = h('button', {
                type: 'button', class: 'btn btn-light btn-sm', text: 'Send test notification',
                onclick: async () => {
                    if (busy) { return; }
                    busy = true; testBtn.disabled = true;
                    try {
                        const result = await sendTestNotification();
                        const status = result?.status || 'queued';
                        const message = result?.message || (status === 'queued' ? 'Test notification queued.' : 'Test notification processed.');
                        if (status === 'failed' || status === 'uncertain') {
                            toast(message, 'danger');
                        } else if (status === 'skipped') {
                            toast(message, 'warning');
                        } else {
                            toast(message);
                        }
                        // Refresh the status so the final delivery result becomes visible (queued -> accepted/failed in DB mode).
                        setTimeout(() => { if (form.isConnected) { refresh(); } }, 1200);
                        setTimeout(() => { if (form.isConnected) { refresh(); } }, 5000);
                    } catch (err) {
                        toast((err && err.message) || 'Could not send the test notification.', 'danger');
                    } finally {
                        busy = false; testBtn.disabled = false;
                    }
                },
            });
            controls.push(testBtn);
        }
        controls.push(h('div', { class: 'form-check form-switch m-0' }, deviceSwitch));
        add(settingsRow({
            label: 'This device',
            help: deviceHelp(s),
            forId: deviceId,
            control: h('div', { class: 'push-device-control' }, controls),
        }));
    }

    const refresh = async () => {
        try {
            status = await fetchPushStatus();
        } catch (e) {
            status = null;
        }
        render();
    };
    refresh();
    window.addEventListener('itams:push-changed', () => { if (form.isConnected) { refresh(); } });
}

export function init({ ctx, body }) {
    const region = lazyRegion(body, {
        // Category preferences come from the server (notification_preferences.muted_types), the same source the push worker checks.
        load: async () => {
            const prefs = await api.get('/notifications/preferences');
            const muted = new Set(Array.isArray(prefs.mutedTypes) ? prefs.mutedTypes : []);
            const keys = RELEVANT[(ctx && ctx.role) || 'employee'] || RELEVANT.employee;
            return {
                sound: Boolean(prefs.sound),
                muted,
                categories: keys.map((key) => ({ key, label: TYPES[key] || key, on: !muted.has(key) })),
            };
        },
        skeleton: () => sk.form(3),
        render(prefs) {
            const muted = prefs.muted || new Set();
            const byKey = new Map(prefs.categories.map((c) => [c.key, c]));

            // Sound section (per-user). Sound is OFF by default until enabled.
            const soundId = 'pref-notification-sound';
            const soundHint = h('span', { class: 'switch-list__sub', text: prefs.sound ? 'Plays a sound when a new notification arrives.' : 'No sound when new notifications arrive.' });
            const soundInput = h('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id: soundId, checked: Boolean(prefs.sound) });
            const volumeWrap = h('div', { class: 'd-flex align-items-center gap-2 mt-2' });
            const volumeInput = h('input', { type: 'range', class: 'form-range', min: '0', max: '100', step: '5', value: String(Math.round(getNotificationSoundVolume() * 100)), style: 'max-width:180px;' });
            const volumeLabel = h('span', { class: 'srow__help', text: Math.round(getNotificationSoundVolume() * 100) + '%' });
            const testBtn = h('button', { type: 'button', class: 'btn btn-light btn-sm', text: 'Test sound' });

            const syncSoundControls = () => {
                const on = soundInput.checked;
                volumeInput.disabled = !on;
                testBtn.disabled = false;
                soundHint.textContent = on ? 'Plays a sound when a new notification arrives.' : 'No sound when new notifications arrive.';
            };

            soundInput.addEventListener('change', async () => {
                const want = soundInput.checked;
                soundInput.disabled = true;
                try {
                    const saved = await api.put('/notifications/preferences', { sound: want });
                    const on = Boolean(saved && saved.sound);
                    prefs.sound = on;
                    soundInput.checked = on;
                    setNotificationSoundEnabled(on);
                    syncSoundControls();
                    toast(on ? 'Notification sounds turned on.' : 'Notification sounds turned off.');
                } catch (err) {
                    soundInput.checked = !want;
                    toast((err && err.message) || 'Could not update notification sound setting.', 'danger');
                } finally {
                    soundInput.disabled = false;
                }
            });

            volumeInput.addEventListener('input', () => {
                const pct = Number(volumeInput.value);
                volumeLabel.textContent = pct + '%';
                setNotificationSoundVolume(pct / 100);
            });
            volumeInput.addEventListener('change', () => {
                // Persisted by module; keep as a user interaction point.
                const pct = Number(volumeInput.value);
                setNotificationSoundVolume(pct / 100);
            });

            testBtn.addEventListener('click', async () => {
                testBtn.disabled = true;
                try {
                    // Test plays manually and does not touch notification tracking.
                    await testNotificationSound();
                } catch (err) {
                    toast((err && err.message) || 'Could not play the notification sound. Check browser sound/autoplay settings.', 'warning');
                } finally {
                    testBtn.disabled = false;
                }
            });

            volumeWrap.append(h('span', { class: 'srow__help', text: 'Volume' }), volumeInput, volumeLabel, testBtn);
            syncSoundControls();
            setNotificationSoundEnabled(Boolean(prefs.sound));

            const soundRow = settingsRow({
                label: 'Notification sounds',
                help: 'Play a sound for new notifications on this account. Existing notifications will not replay.',
                forId: soundId,
                control: h('div', {}, h('div', { class: 'form-check form-switch m-0' }, soundInput), soundHint, volumeWrap),
            });

            const rows = [soundRow, ...GROUPS.map((g) => ({ g, items: g.keys.map((k) => byKey.get(k)).filter(Boolean) })).filter((x) => x.items.length)
                .map(({ g, items }) => settingsRow({
                    label: g.label, help: g.help, role: 'group',
                    control: h('div', { class: 'switch-list' }, items.map((c) => {
                        const id = 'pref-' + c.key;
                        const hint = h('span', { class: 'switch-list__sub', text: sub(c.on) });
                        const input = h('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id, checked: c.on });
                        input.addEventListener('change', async () => {
                            const want = input.checked;
                            input.disabled = true;
                            const next = new Set(muted);
                            if (want) { next.delete(c.key); } else { next.add(c.key); }
                            try {
                                await api.put('/notifications/preferences', { mutedTypes: [...next] });
                                muted.clear(); next.forEach((x) => muted.add(x));
                                c.on = want; hint.textContent = sub(want);
                                // Keep the browser demo store's category state in sync for demo-only notices.
                                setNotificationCategory(c.key, want).catch(() => {});
                                toast(c.label + (want ? ' notifications on.' : ' notifications muted.'));
                            } catch (err) {
                                input.checked = !want;
                                toast((err && err.message) || 'Could not update this setting.', 'danger');
                            } finally { input.disabled = false; }
                        });
                        return h('div', { class: 'switch-list__item' }, h('label', { class: 'switch-list__label', for: id }, c.label, hint), h('div', { class: 'form-check form-switch m-0' }, input));
                    })),
                }))];
            const form = h('div', { class: 'settings-form' }, rows);
            initPushSection(form);
            return form;
        },
    });
    return { load: () => region.run(), isDirty: () => false };
}
