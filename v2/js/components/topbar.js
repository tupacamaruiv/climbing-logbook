// The dark header bar. Home shows a title and date; other screens a back
// button and title; forms that open over a screen (Add Climb) a title and Close.

import { h, icon } from '../dom.js';

export function topbar({ title, date = null, onBack = null, onClose = null }) {
    if (onClose) {
        return h('header', { class: 'topbar topbar--sub' },
            h('h1', { class: 'topbar__title' }, title),
            h('button', { type: 'button', class: 'topbar__close', 'aria-label': 'Close', onClick: onClose },
                icon('M6 6l12 12M18 6L6 18')),
        );
    }
    if (onBack) {
        return h('header', { class: 'topbar topbar--sub' },
            h('button', { type: 'button', class: 'topbar__back', 'aria-label': 'Back', onClick: onBack },
                icon('M15 18l-6-6 6-6')),
            h('h1', { class: 'topbar__title' }, title),
        );
    }
    return h('header', { class: 'topbar' },
        h('h1', { class: 'topbar__title' }, title),
        date && h('span', { class: 'topbar__date mono' }, date),
    );
}
