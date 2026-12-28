// Shown at startup when the stored sign-in can't be checked because there's no
// connection. Signing in again isn't needed, so it isn't the login form.
//
// data:    { busy }
// actions: { retry() }

import { h } from '../dom.js';
import { topbar } from '../components/topbar.js';

export function render(container, data, actions) {
    container.replaceChildren(
        topbar({ title: 'My Logbook' }),
        h('div', { class: 'screen__body' },
            h('div', { class: 'load-error' },
                h('p', { class: 'error-text', role: 'alert' }, 'Can’t connect. Check your signal and try again.'),
                h('button', { type: 'button', class: 'btn btn--secondary', disabled: data.busy, onClick: actions.retry },
                    data.busy ? 'Connecting…' : 'Try Again'))),
    );
}
