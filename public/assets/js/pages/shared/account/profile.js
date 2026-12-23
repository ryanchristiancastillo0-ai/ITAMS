/* My profile: the signed-in person's own record. Only the phone number is self-editable; everything else is managed by an administrator. */
import { h } from '../../../core/dom.js';
import { toast } from '../../../core/toast.js';
import { formModal } from '../../../core/form.js';
import { badge, details, fmtDate } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { myProfile, updateMyProfile } from '../../../services/selfService.js';
import { fillPanel } from '../components/ui-parts.js';
import { createAvatar } from '../../../core/avatar.js';
import { maskId } from '../../../core/idMask.js';

export async function mount(root, { ctx }) {
    async function render() {
        const p = await myProfile();
        if (!p) { root.replaceChildren(h('section', { class: 'panel panel-body', text: 'Your employee record could not be found.' })); return; }
        setHeaderActions(h('button', { type: 'button', class: 'btn btn-light', onclick: async () => {
            const out = await formModal({ title: 'Update contact details', submitLabel: 'Save', size: 'sm', fields: [{ name: 'phone', label: 'Work phone', type: 'tel', maxlength: 20, value: p.phone, help: 'Name, position and department are managed by an administrator.' }], onSubmit: (v) => updateMyProfile(v) }).result;
            if (out !== null) { toast('Profile updated.'); render(); }
        } }, 'Edit contact details'));
        // The summary strip and panel frames are rendered by app/Views/pages/shared/account/profile.php.
        root.querySelector('[data-slot="summary"]').replaceChildren(
            createAvatar({ src: ctx.user.avatarUrl, name: ctx.user.name, size: 'xl', eager: true }),
            h('span', { class: 'asset-head__tag', text: p.name }),
            badge(ctx.roleLabel),
            h('span', { class: 'asset-head__meta', text: p.position + ' · ' + p.department }));
        fillPanel(root, 'personal', details([['Employee number', p.id ? h('span', { class: 'mono', text: maskId(p.id) }) : null], ['Full name', p.name], ['Work e-mail', p.email], ['Work phone', p.phone || null], ['Position', p.position], ['Department', p.department], ['Hired', fmtDate(p.hireDate)]]));
        fillPanel(root, 'account', details([['Role', badge(ctx.roleLabel)], ['Employment status', badge(p.status)], ['Account status', p.account ? badge(p.account) : null], ['Last sign-in', p.lastLogin ? fmtDate(p.lastLogin) : null], ['Equipment assigned to me', String(p.assigned)]]));
    }
    await render();
}
