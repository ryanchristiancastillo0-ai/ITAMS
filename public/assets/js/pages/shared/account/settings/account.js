/* Account Information: who you are. Admin can edit their own name/email/contact; other fields remain managed/read-only. */
import { h, nextId } from '../../../../core/dom.js';
import { lazyRegion } from '../../../../core/loader.js';
import { sk } from '../../../../core/skeleton.js';
import { myProfile, updateMyProfile } from '../../../../services/selfService.js';
import { settingsRow, fieldBlock, formController, actionButtons } from './ui.js';
import { createAvatar } from '../../../../core/avatar.js';
import { maskId } from '../../../../core/idMask.js';

export function init({ ctx, body, actions }) {
    let ctrl = null;
    const isAdmin = ctx.role === 'admin';
    const region = lazyRegion(body, {
        load: () => myProfile(),
        skeleton: () => [sk.profile(), sk.form(5)],
        render(p) {
            if (!p) { return h('p', { class: 'settings-note', text: 'Your employee record could not be found.' }); }
            const formId = nextId('acct');
            const managed = 'Managed by an administrator.';
            const f = {
                name: fieldBlock({ value: p.name, readonly: !isAdmin, name: 'name', maxlength: 120 }),
                email: fieldBlock({ type: 'email', value: p.email, readonly: !isAdmin, name: 'email', maxlength: 150, autocomplete: 'email' }),
                id: fieldBlock({ value: p.id ? maskId(p.id) : '', readonly: true }),
                department: fieldBlock({ value: p.department, readonly: true }),
                role: fieldBlock({ value: ctx.roleLabel, readonly: true }),
                phone: fieldBlock({ type: 'tel', value: p.phone, maxlength: 20, inputmode: 'tel', autocomplete: 'tel', name: 'phone' }),
            };
            const form = h('form', { id: formId, class: 'settings-form', novalidate: true },
                settingsRow({ label: 'Profile picture', help: 'Your profile picture is shown across ITAMS.', control: createAvatar({ src: ctx.user.avatarUrl, name: ctx.user.name, size: 'xl' }) }),
                settingsRow({ label: 'Full name', help: isAdmin ? 'Your display name.' : managed, forId: f.name.id, control: f.name.el }),
                settingsRow({ label: 'Email address', help: isAdmin ? 'Used for sign-in and notifications.' : managed, forId: f.email.id, control: f.email.el }),
                settingsRow({ label: 'Employee ID', forId: f.id.id, control: f.id.el }),
                settingsRow({ label: 'Department', help: managed, forId: f.department.id, control: f.department.el }),
                settingsRow({ label: 'Role', help: managed, forId: f.role.id, control: f.role.el }),
                settingsRow({ label: 'Contact number', help: 'A work phone number colleagues can reach you on.', forId: f.phone.id, control: f.phone.el }));
            const btns = actionButtons(formId);
            actions.replaceChildren(btns.el);
            ctrl = formController({
                form, fields: f, saveBtn: btns.save, cancelBtn: btns.cancel,
                success: isAdmin ? 'Account information saved.' : 'Contact details saved.',
                onSubmit: (v) => updateMyProfile(isAdmin ? { name: v.name, email: v.email, phone: v.phone } : { phone: v.phone }),
            });
            return form;
        },
    });
    return { load: () => region.run(), isDirty: () => Boolean(ctrl && ctrl.isDirty()) };
}
