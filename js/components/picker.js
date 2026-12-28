// A button-looking box that opens the phone's own picker: the real <select> or
// <input type="date"> sits invisibly on top of it, so a tap opens the native
// control while the box shows a short label ("Dec 24" instead of 12/24/2026).

import { h } from '../dom.js';

/** control: the <select> or <input>; text: what the box shows; placeholder: true to show text muted. */
export function picker({ control, text, placeholder = false, mono = false, extraClass = null }) {
    control.classList.add('picker__control');
    return h('label', { class: ['picker', mono && 'mono', extraClass] },
        h('span', { class: ['picker__text', placeholder && 'picker__text--placeholder'] }, text),
        control,
    );
}
