/* Auth pages still register the shared service worker (so the app is installable from /login too) and get the
 * resilient manifest, without any app-only menu/toast UI. */
import { initPwa } from './core/pwa.js';

initPwa({ ui: false });
