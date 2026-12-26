// The dark header bar. Home shows a title and date; other screens a back button and title.

import { h, icon } from '../dom.js';

export function topbar({ title, date = null, onBack = null }) {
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
