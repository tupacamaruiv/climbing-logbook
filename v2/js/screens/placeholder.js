// Stand-in for screens that later milestones build (M3-M5). Removed once they exist.
//
// data:    { title, text }
// actions: { back() }

import { h } from '../dom.js';
import { topbar } from '../components/topbar.js';

export function render(container, data, actions) {
    container.replaceChildren(
        topbar({ title: data.title, onBack: actions.back }),
        h('div', { class: 'screen__body' },
            h('p', { class: 'placeholder__text' }, data.text)),
    );
}
