// The 1-10 rating row. Tapping the chosen number again clears it (rating is optional).
// Used by the climbing session (M3) and training session (M4).

import { h } from '../dom.js';

/** value: 1-10 or null; onSelect(number | null). */
export function ratingRow({ label = 'Rating', value, onSelect }) {
    const buttons = [];
    for (let n = 1; n <= 10; n++) {
        const selected = value === n;
        buttons.push(h('button', {
            type: 'button',
            class: ['rating__btn', 'mono', selected && 'rating__btn--on'],
            'aria-pressed': selected ? 'true' : 'false',
            onClick: () => onSelect(selected ? null : n),
        }, n));
    }
    return h('div', { class: 'field', role: 'group', 'aria-label': label },
        h('span', { class: 'field__label' }, label),
        h('div', { class: 'rating' }, buttons),
    );
}
