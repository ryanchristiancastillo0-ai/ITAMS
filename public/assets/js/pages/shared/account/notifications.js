/* Notifications for the signed-in person only. Read state is kept per user. Selecting notices allows marking several read/unread at once. */
import { h } from '../../../core/dom.js';
import { toast } from '../../../core/toast.js';
import { emptyState } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { TableSelection, checkbox, countLabel } from '../../../core/tableSelection.js';
import { bootstrapIcon, getNotificationAppearance, notificationIcon, notificationLabel, typeIcon, typeLabel } from '../../../core/notifications/categories.js';
import { notificationsFor, markRead, markAllRead, markUnread, TYPES } from '../../../services/notificationService.js';
import { loadServerNotifications, subscribeServerNotifications } from '../../../services/serverNotifications.js';
import { when } from '../components/ui-parts.js';

export async function mount(root) {
    let filter = 'all', items = [], lastCount = 0;
    // The live region, filter chips, bulk bar and list frame are rendered by app/Views/pages/shared/account/notifications.php.
    const list = root.querySelector('[data-slot="list"]');
    const chips = root.querySelector('[data-slot="chips"]');
    const live = root.querySelector('[data-slot="live"]');

    // Independent selection state for this list (notifications are a personal list, so no role-specific actions are offered).
    const master = checkbox({ label: 'Select all notifications' });
    const bar = root.querySelector('[data-slot="bar"]');
    const count = bar.querySelector('.dt-bulk__count');
    const readBtn = bar.querySelector('[data-action="read"]'), unreadBtn = bar.querySelector('[data-action="unread"]');
    readBtn.addEventListener('click', () => apply(true));
    unreadBtn.addEventListener('click', () => apply(false));
    bar.querySelector('[data-action="clear"]').addEventListener('click', () => sel.clearSelection());
    const sel = new TableSelection({ rowId: (n) => n.id, getRows: () => items, getMatching: () => items, getPage: () => items, onChange: (s) => { sync(); if (s.count !== lastCount) { live.textContent = s.count ? countLabel(s.count, 'notifications') : 'Selection cleared'; lastCount = s.count; } } });
    sel.initialize({ masters: [master.input], bar, render: (s) => { count.textContent = countLabel(s.count, 'notifications'); } });
    master.input.addEventListener('change', () => (master.input.checked ? sel.selectCurrentPage() : sel.deselectCurrentPage()));

    function sync() { list.querySelectorAll('li[data-id]').forEach((li) => { const on = sel.isSelected(li.dataset.id); li.classList.toggle('is-selected', on); li.querySelector('input.dt-check').checked = on; }); }

    let busy = false;
    async function apply(read) {
        if (busy) { return; }
        busy = true; readBtn.disabled = unreadBtn.disabled = true;
        try {
            const current = new Map(notificationsFor().map((n) => [n.id, n]));
            // Revalidate against the latest state: only notices that would actually change are processed.
            const ids = sel.getSelectedIds().filter((id) => current.has(id) && current.get(id).unread === read);
            const skipped = sel.getSelectedCount() - ids.length;
            if (!ids.length) { toast('The selected notifications are already marked as ' + (read ? 'read' : 'unread') + '.'); return; }
            await (read ? markRead(ids) : markUnread(ids));
            sel.clearSelection();
            toast(ids.length + ' notification' + (ids.length === 1 ? '' : 's') + ' marked as ' + (read ? 'read' : 'unread') + (skipped ? '; ' + skipped + ' already were.' : '.'));
            render();
        } catch (e) { toast(e.message || 'Could not update the notifications.', 'danger'); } finally { busy = false; readBtn.disabled = unreadBtn.disabled = false; }
    }

    const render = () => {
        const all = notificationsFor();
        items = all.filter((n) => (filter === 'unread' ? n.unread : filter === 'all' ? true : n.type === filter));
        sel.reconcile();
        const types = [...new Set(all.map((n) => n.type))];
        const unread = all.filter((n) => n.unread).length;
        const setFilter = (k) => { if (k !== filter) { sel.clearSelection(); } filter = k; render(); };
        const chipDefs = [['all', 'All', 'inbox', String(all.length)], ['unread', 'Unread', 'envelope', String(unread)], ...types.map((t) => [t, TYPES[t] || typeLabel(t), typeIcon(t), ''])];
        chips.replaceChildren(...chipDefs.map(([k, label, iconName, count]) => h('button', {
            type: 'button', class: 'btn btn-sm notif-chip ' + (filter === k ? 'btn-primary' : 'btn-light'), 'aria-pressed': String(filter === k), onclick: () => setFilter(k),
        }, bootstrapIcon(iconName, 'notif-chip__icon'), h('span', { text: label }), count !== '' ? h('span', { class: 'notif-chip__count', text: count }) : null)));
        setHeaderActions(h('button', { type: 'button', class: 'btn btn-light', disabled: !all.some((n) => n.unread), onclick: async () => { await markAllRead(); toast('All notifications marked as read.'); render(); } }, bootstrapIcon('check2-all'), 'Mark all as read'));
        list.replaceChildren(items.length ? h('div', {},
            h('label', { class: 'queue__selectall' }, master.el, h('span', { text: 'Select all' })),
            h('ul', { class: 'notif-list-page' }, items.map((n) => {
                const appearance = getNotificationAppearance(n);
                return h('li', {
                    class: 'notif-row' + (n.unread ? ' is-unread' : '') + (sel.isSelected(n.id) ? ' is-selected' : ''), 'data-id': n.id, 'data-variant': appearance.variant,
                },
                (() => { const c = checkbox({ label: 'Select notification: ' + n.text, id: n.id }); c.input.checked = sel.isSelected(n.id); c.input.addEventListener('change', () => sel.toggleRow(n.id, c.input.checked)); return c.el; })(),
                notificationIcon(n, 'notif-row__icon'),
                h('div', { class: 'notif-row__main' },
                    h('div', { class: 'notif-row__meta' },
                        h('span', { class: 'notif-row__kind', text: TYPES[n.type] || typeLabel(n.type) }),
                        notificationLabel(n),
                        h('span', { class: 'notif-row__time', text: when(n.at) })),
                    h('a', { class: 'notif-row__text' + (n.unread ? ' strong' : ''), href: n.href, onclick: () => { if (n.unread) { markRead([n.id]); } }, text: n.text }),
                    n.message && n.message !== n.text ? h('p', { class: 'notif-row__message', text: n.message }) : null),
                h('div', { class: 'notif-row__actions' },
                    h('button', { type: 'button', class: 'row-action notif-row__action', onclick: async () => { await (n.unread ? markRead([n.id]) : markUnread([n.id])); render(); } },
                        bootstrapIcon(n.unread ? 'check2' : 'arrow-counterclockwise'), h('span', { text: n.unread ? 'Mark read' : 'Mark unread' }))
                )
                );
            })))
            : emptyState({ title: 'No notifications', text: filter === 'all' ? 'You are all caught up.' : 'Nothing matches this filter.' }));
        sel.updateMasterCheckbox(); sel.updateToolbar();
    };
    await loadServerNotifications().catch(() => {});
    render();
    subscribeServerNotifications(() => { if (root.isConnected) { render(); } });
}
