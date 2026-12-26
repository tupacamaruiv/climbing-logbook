// A bottom sheet that confirms a delete (mockup D · Delete confirmation):
// dimmed screen, title, what will be lost, a red confirm button and Cancel.
// Used by Edit Climb (M3) and Delete Set (M4); deleting sessions reuses it (M5).

import { h } from '../dom.js';

export function confirmSheet({ title, text, confirmLabel, busy = false, onConfirm, onCancel }) {
    return h('div', { class: 'sheet' },
        h('div', { class: 'sheet__backdrop', onClick: busy ? null : onCancel }),
        h('div', { class: 'sheet__panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
            h('h2', { id: 'sheet-title', class: 'sheet__title' }, title),
            h('p', { class: 'sheet__text' }, text),
            h('button', { type: 'button', class: 'btn btn--danger btn--bar', disabled: busy, onClick: onConfirm },
                busy ? 'Deleting…' : confirmLabel),
            h('button', { type: 'button', class: 'btn btn--secondary', disabled: busy, onClick: onCancel }, 'Cancel'),
        ),
    );
}
