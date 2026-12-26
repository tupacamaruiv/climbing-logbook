// Add Climb: grade, boulder name, send status, attempts, Project and
// Performance Highlight, notes, Log Climb. Opens over a climbing session,
// which is already saved by the time this screen shows.
//
// data:    { form: state.addClimb (see state.js) }
// actions: { close(), set(patch), setText(patch), log() }
//   set() re-renders (buttons, stepper, checkboxes); setText() doesn't (typing).

import { h, icon } from '../dom.js';
import { topbar } from '../components/topbar.js';
import { stepper } from '../components/stepper.js';
import { GRADES } from '../logic/grades.js';
import { SEND_STATUSES } from '../fields.js';

const CHECK = 'M5 12l5 5 9-10';

export function render(container, data, actions) {
    const f = data.form;

    container.replaceChildren(
        topbar({ title: 'Add Climb', onClose: actions.close }),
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
        ),
        h('div', { class: 'bottom-bar' },
            h('button', {
                type: 'button', class: 'btn btn--primary btn--bar',
                disabled: f.saving, onClick: actions.log,
            }, f.saving ? 'Logging…' : 'Log Climb')),
    );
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
