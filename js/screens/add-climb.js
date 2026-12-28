// Add Climb and Edit Climb: grade, boulder name, send status, attempts,
// Project and Performance Highlight, notes. Opens over a climbing session,
// which is already saved by the time this screen shows.
// Edit Climb (form.climbId set) is the same form, prefilled, with Save
// Changes and Delete Climb (which asks first, in a bottom sheet).
//
// data:    { form: state.addClimb (see state.js) }
// actions: { close(), retry(), set(patch), setText(patch), log(),
//            askDelete(), cancelDelete(), confirmDelete() }
//   set() re-renders (buttons, stepper, checkboxes); setText() doesn't (typing).

import { h, icon } from '../dom.js';
import { topbar } from '../components/topbar.js';
import { stepper } from '../components/stepper.js';
import { loadError } from '../components/load-error.js';
import { confirmSheet } from '../components/confirm-sheet.js';
import { climbName } from '../logic/format.js';
import { GRADES } from '../logic/grades.js';
import { SEND_STATUSES } from '../fields.js';

const CHECK = 'M5 12l5 5 9-10';

export function render(container, data, actions) {
    const f = data.form;
    const editing = !!f.climbId;
    const header = topbar({ title: editing ? 'Edit Climb' : 'Add Climb', onClose: actions.close });

    if (f.loading || f.notFound || f.loadError) {
        container.replaceChildren(header, h('div', { class: 'screen__body' },
            f.loadError ? loadError(f.loadError, actions.retry)
                : h('p', { class: 'empty' }, f.loading ? 'Loading…' : 'This climb doesn’t exist any more.')));
        return;
    }

    const busy = f.saving || f.deleting;
    container.replaceChildren(
        header,
        h('div', { class: 'screen__body screen__body--with-bar add-climb' },
            h('div', { class: 'add-climb__top' },
                gradeField(f, actions),
                h('div', { class: 'field add-climb__name' },
                    h('label', { class: 'field__label', for: 'climb-name' }, 'Boulder Name (optional)'),
                    h('input', {
                        id: 'climb-name', class: 'field__input', type: 'text', value: f.boulderName,
                        autocomplete: 'off', autocapitalize: 'words',
                        onInput: (e) => actions.setText({ boulderName: e.target.value }),
                    })),
            ),
            sendStatusField(f, actions),
            stepper({
                label: 'Attempts', value: f.attempts, min: 1, max: 999,
                onChange: (attempts) => actions.set({ attempts }),
            }),
            h('div', { class: 'card' },
                checkRow('Project', 'climb-project', f.isProject, (v) => actions.set({ isProject: v })),
                checkRow('Performance Highlight', 'climb-highlight', f.performanceHighlight,
                    (v) => actions.set({ performanceHighlight: v })),
            ),
            h('div', { class: 'field' },
                h('label', { class: 'field__label', for: 'climb-notes' }, 'Notes'),
                h('textarea', {
                    id: 'climb-notes', class: 'field__textarea add-climb__notes', value: f.notes,
                    placeholder: 'Beta, technique, thoughts...',
                    onInput: (e) => actions.setText({ notes: e.target.value }),
                })),
            editing && h('button', {
                type: 'button', class: 'link-btn link-btn--danger add-climb__delete',
                disabled: busy, onClick: actions.askDelete,
            }, 'Delete Climb'),
        ),
        h('div', { class: 'bottom-bar' },
            h('button', {
                type: 'button', class: 'btn btn--primary btn--bar',
                disabled: busy, onClick: actions.log,
            }, saveLabel(f, editing))),
        // replaceChildren (unlike h) would print a bare `false`, so add the sheet only when open.
        ...(f.confirmingDelete ? [confirmSheet({
            title: 'Delete this climb?',
            text: `${climbName(f.original.boulderName, f.original.grade)}${f.original.grade ? ` (${f.original.grade})` : ''} will be deleted. This can’t be undone.`,
            confirmLabel: 'Delete Climb',
            busy: f.deleting,
            onConfirm: actions.confirmDelete,
            onCancel: actions.cancelDelete,
        })] : []),
    );
}

function saveLabel(f, editing) {
    if (editing) return f.saving ? 'Saving…' : 'Save Changes';
    return f.saving ? 'Logging…' : 'Log Climb';
}

function gradeField(f, actions) {
    return h('div', { class: 'field add-climb__grade' },
        h('label', { class: 'field__label', for: 'climb-grade' }, 'Grade'),
        h('select', {
            id: 'climb-grade', class: 'field__select mono',
            onChange: (e) => actions.set({ grade: e.target.value }),
        },
            h('option', { value: '', disabled: true, selected: !f.grade }, '–'),
            GRADES.map(g => h('option', { value: g, selected: g === f.grade }, g)),
        ));
}

function sendStatusField(f, actions) {
    return h('div', { class: 'field', role: 'group', 'aria-label': 'Send Status' },
        h('span', { class: 'field__label' }, 'Send Status'),
        h('div', { class: 'segmented' },
            SEND_STATUSES.map(status => {
                const on = f.sendStatus === status;
                return h('button', {
                    type: 'button',
                    class: ['segmented__btn', on && 'segmented__btn--on'],
                    'aria-pressed': on ? 'true' : 'false',
                    onClick: () => actions.set({ sendStatus: status }),
                }, status);
            })),
    );
}

function checkRow(label, id, checked, onChange) {
    return h('label', { class: 'check-row', for: id },
        h('span', {}, label),
        h('input', {
            id, type: 'checkbox', class: 'check-row__input', checked,
            onChange: (e) => onChange(e.target.checked),
        }),
        h('span', { class: 'check-row__box', 'aria-hidden': 'true' }, icon(CHECK, 18)),
    );
}
