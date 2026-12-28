// A failed load: what failed, with a Try Again button.

import { h } from '../dom.js';

export function loadError(text, onRetry) {
    return h('div', { class: 'load-error' },
        h('p', { class: 'error-text' }, text),
        h('button', { type: 'button', class: 'btn btn--secondary', onClick: onRetry }, 'Try Again'));
}
