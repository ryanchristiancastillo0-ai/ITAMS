/*
 * Install App: lets the person install ITAMS as an app on this device from Settings.
 * The browser's own install prompt is used on Chromium; iOS/Safari gets Share-sheet steps in the existing modal.
 * State is read from core/pwa.js and refreshed through the itams:pwa-install event.
 */
import { h } from '../../../../core/dom.js';
import { icon } from '../../../../core/icons.js';
import { getInstallState, promptInstall } from '../../../../core/pwa.js';

export function init({ body }) {
    const status = h('p', { class: 'install-app__status' });
    const hint = h('p', { class: 'install-app__hint' });
    const action = h('button', { type: 'button', class: 'btn btn-primary install-app__btn' });
    const panel = h('div', { class: 'install-app' },
        h('span', { class: 'install-app__icon', 'aria-hidden': 'true' }, icon('download', 20)),
        h('div', { class: 'install-app__text' }, status, hint),
        action);
    body.append(panel);

    const setAction = (label, show) => {
        action.replaceChildren(icon('download', 16), h('span', { text: label }));
        action.hidden = !show;
    };

    function render() {
        const s = getInstallState();
        if (s.installed) {
            status.textContent = 'Installed on this device';
            hint.textContent = s.standalone
                ? 'ITAMS is running as an app on this device.'
                : 'ITAMS is installed on this device. Open it from your home screen or app list.';
            setAction('Install App', false);
            return;
        }
        if (s.canPrompt) {
            status.textContent = 'Install ITAMS on this device';
            hint.textContent = 'Open ITAMS from your home screen or desktop in its own window, with quick access even when your browser is closed.';
            setAction('Install App', true);
            return;
        }
        if (s.ios) {
            status.textContent = 'Install on iPhone or iPad';
            hint.textContent = 'Add ITAMS to your Home Screen from Safari to use it like an app, full screen.';
            setAction('Show install steps', true);
            return;
        }
        status.textContent = 'Install ITAMS on this device';
        hint.textContent = s.dismissed
            ? 'Installation was cancelled. You can try again from your browser menu (Install app or Add to Home screen).'
            : 'Your browser can install ITAMS. Open your browser menu and choose “Install app” or “Add to Home screen”.';
        setAction('Install App', false);
    }

    action.addEventListener('click', async () => {
        await promptInstall();
        render();
    });
    document.addEventListener('itams:pwa-install', () => { if (body.isConnected) { render(); } });
    render();
    return { load: () => render(), isDirty: () => false };
}
