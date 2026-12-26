// The status toast at the bottom of the screen ("Signed out", errors).

import { h } from '../dom.js';

let timer = null;

/** type: 'success' | 'error'. Clears itself after 5 seconds. */
export function showStatus(message, type = 'success') {
    const box = document.getElementById('status');
    clearTimeout(timer);
    box.replaceChildren(h('div', { class: ['status__msg', `status__msg--${type}`] }, message));
    timer = setTimeout(() => box.replaceChildren(), 5000);
}
