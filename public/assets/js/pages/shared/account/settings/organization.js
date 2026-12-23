/* Organization Settings (administrators): the organization's name and the defaults other pages use. The data service enforces settings.system. */
import { h, nextId } from '../../../../core/dom.js';
import { lazyRegion } from '../../../../core/loader.js';
import { sk } from '../../../../core/skeleton.js';
import { getOrgSettings, saveOrgSettings } from '../../../../services/accountService.js';
import { settingsRow, fieldBlock, formController, actionButtons } from './ui.js';

export function init({ body, actions }) {
    let ctrl = null;
    const region = lazyRegion(body, {
        load: () => getOrgSettings(),
        skeleton: () => sk.form(3),
        render(org) {
            const formId = nextId('org');
            const f = {
                name: fieldBlock({ value: org.name, maxlength: 60, name: 'name' }),
                warrantyAlertDays: fieldBlock({ type: 'number', value: String(org.warrantyAlertDays), inputmode: 'numeric', name: 'warrantyAlertDays' }),
                defaultLoanDays: fieldBlock({ type: 'number', value: String(org.defaultLoanDays), inputmode: 'numeric', name: 'defaultLoanDays' }),
            };
            const form = h('form', { id: formId, class: 'settings-form', novalidate: true },
                settingsRow({ label: 'Organization name', help: 'Shown in reports and printed documents.', forId: f.name.id, control: f.name.el }),
                settingsRow({ label: 'Warranty alert window', help: 'Days before expiry that equipment counts as “Expiring soon” on Warranty, the dashboard and reports (7–365).', forId: f.warrantyAlertDays.id, control: f.warrantyAlertDays.el }),
                settingsRow({ label: 'Default loan length', help: 'Pre-fills the return date when assigning a loan, in days (1–365).', forId: f.defaultLoanDays.id, control: f.defaultLoanDays.el }));
            const btns = actionButtons(formId);
            actions.replaceChildren(btns.el);
            ctrl = formController({ form, fields: f, saveBtn: btns.save, cancelBtn: btns.cancel, success: 'Organization settings saved.', onSubmit: (v) => saveOrgSettings(v) });
            return form;
        },
    });
    return { load: () => region.run(), isDirty: () => Boolean(ctrl && ctrl.isDirty()) };
}
