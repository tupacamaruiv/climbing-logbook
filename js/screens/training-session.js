// Training session (mockups D · Training session and D · Edit a set): date,
// one card per exercise, Add Exercise, rating, Training Notes, Save Session.
// Sets are optional: a session can be saved with just a rating and notes.
// A session opened from a list says Save Changes; once saved, Delete Session
// sits below the content and asks first in a bottom sheet.
//
// The open exercise's card shows its "Last:" line, the sets logged so far
// and big Reps and Weight steppers with "Log Set N". Other exercises
// collapse to a summary row; tapping one opens it. Tapping a set row edits
// that set in place (steppers, Delete Set, Done).
//
// data: {
//   today,       'YYYY-MM-DD'
//   session,     state.training (see state.js)
//   exercises,   active exercise names, or null while loading
//   exercisesError,   string or null
// }
// actions: { back(), setDate(iso), setRating(n | null), setNotes(text),
//            addExercise(name), changeExercise(from, to), removeExercise(name),
//            openExercise(name), stepReps(target, delta), stepWeight(target, delta),
//            typeWeight(target, text), logSet(), editSet(trainingId), doneEdit(),
//            askDeleteSet(), cancelDeleteSet(), confirmDeleteSet(), save(), retry(),
//            retryExercises(),
//            askDeleteSession(), cancelDeleteSession(), confirmDeleteSession() }
//   target is 'entry' (the next set) or 'edit' (the set being edited).

import { h, icon } from '../dom.js';
import { topbar } from '../components/topbar.js';
import { picker } from '../components/picker.js';
import { loadError } from '../components/load-error.js';
import { ratingRow } from '../components/rating-row.js';
import { stepper } from '../components/stepper.js';
import { confirmSheet } from '../components/confirm-sheet.js';
import { formatHeaderDate, sessionDeletePrompt } from '../logic/format.js';
import {
    exerciseOrder, exerciseSummary, lastLine, repsText, weightText, parseWeight,
} from '../logic/steppers.js';

const REMOVE = '__remove__';
const PLUS = 'M12 5v14M5 12h14';
const CHEVRON = 'M6 9l6 6 6-6';

export function render(container, data, actions) {
    const s = data.session;
    const header = topbar({ title: 'Training Session', onBack: actions.back });

    if (s.loading || s.loadError || s.notFound) {
        container.replaceChildren(header, h('div', { class: 'screen__body' }, loadingMessage(s, actions)));
        return;
    }

    const names = exerciseOrder(s.sets, s.pending);
    const busy = s.saving || s.logging;
    const deleting = s.confirmingDelete && s.sets.find(x => x.trainingId === s.confirmingDelete);

    container.replaceChildren(
        header,
        h('div', { class: 'screen__body screen__body--with-bar training' },
            datePicker(s, actions),
            names.map(name => (name === s.open
                ? openCard(name, s, data, actions)
                : collapsedRow(name, s, actions))),
            data.exercises === null && data.exercisesError
                ? loadError('Couldn’t load exercises.', actions.retryExercises)
                : addExercisePicker(data.exercises, actions),
            h('div', { class: 'training__end' },
                ratingRow({ value: s.rating, onSelect: actions.setRating }),
                h('div', { class: 'field' },
                    h('label', { class: 'field__label', for: 'training-notes' }, 'Training Notes'),
                    h('textarea', {
                        id: 'training-notes', class: 'field__textarea training__notes', value: s.notes,
                        placeholder: 'Form notes, how it felt...',
                        onInput: (e) => actions.setNotes(e.target.value),
                    })),
            ),
            !s.isNew && h('button', {
                type: 'button', class: 'link-btn link-btn--danger session__delete',
                disabled: busy, onClick: actions.askDeleteSession,
            }, 'Delete Session'),
        ),
        h('div', { class: 'bottom-bar' },
            h('button', {
                type: 'button', class: 'btn btn--primary btn--bar',
                disabled: busy || s.deletingSession, onClick: actions.save,
            }, s.saving ? 'Saving…' : (s.startedHere ? 'Save Session' : 'Save Changes'))),
        ...(s.confirmingSessionDelete ? [confirmSheet({
            title: 'Delete this session?',
            ...sessionDeletePrompt(s, s.sets.length, data.today),
            busy: s.deletingSession,
            onConfirm: actions.confirmDeleteSession,
            onCancel: actions.cancelDeleteSession,
        })] : []),
        ...(deleting ? [confirmSheet({
            title: 'Delete this set?',
            text: `${deleting.exercise}, set ${setNumber(s.sets, deleting)}: ${repsText(deleting.reps)} @ ${weightText(deleting.weight)} will be deleted. This can’t be undone.`,
            confirmLabel: 'Delete Set',
            busy: s.deleting,
            onConfirm: actions.confirmDeleteSet,
            onCancel: actions.cancelDeleteSet,
        })] : []),
    );
}

function loadingMessage(s, actions) {
    if (s.loading) return h('p', { class: 'empty' }, 'Loading…');
    if (s.notFound) return h('p', { class: 'empty' }, 'This session doesn’t exist any more.');
    return h('div', { class: 'session__load-error' },
        h('p', { class: 'error-text' }, s.loadError),
        h('button', { type: 'button', class: 'link-btn', onClick: actions.retry }, 'Try again'));
}

function setNumber(sets, set) {
    return sets.filter(x => x.exercise === set.exercise).indexOf(set) + 1;
}

function datePicker(s, actions) {
    const input = h('input', {
        type: 'date', 'aria-label': 'Date', value: s.date, required: true,
        onChange: (e) => { if (e.target.value) actions.setDate(e.target.value); },
    });
    return picker({
        control: input, text: formatHeaderDate(s.date), mono: true, extraClass: 'training__date',
    });
}

/** The exercise list as a native select, for Add Exercise and for changing an empty card's exercise. */
function exerciseSelect(exercises, { label, current = null, withRemove = false, onPick }) {
    const names = exercises ? [...exercises] : [];
    if (current && !names.includes(current)) names.unshift(current);
    return h('select', {
        'aria-label': label,
        disabled: exercises === null,
        onChange: (e) => onPick(e.target.value),
    },
        h('option', { value: '', disabled: true, selected: !current }, label),
        names.map(name => h('option', { value: name, selected: name === current }, name)),
        withRemove && h('option', { value: REMOVE }, 'Remove this exercise'),
    );
}

function addExercisePicker(exercises, actions) {
    return picker({
        control: exerciseSelect(exercises, {
            label: 'Add Exercise',
            onPick: (name) => { if (name) actions.addExercise(name); },
        }),
        text: h('span', { class: 'training__add-text' },
            icon(PLUS, 20), exercises === null ? 'Loading exercises…' : 'Add Exercise'),
        extraClass: 'training__add',
    });
}

function collapsedRow(name, s, actions) {
    const sets = s.sets.filter(x => x.exercise === name);
    return h('button', {
        type: 'button', class: 'training__row', onClick: () => actions.openExercise(name),
    },
        h('span', { class: 'training__row-name' }, name),
        h('span', { class: 'training__row-summary mono' }, exerciseSummary(sets)),
    );
}

function openCard(name, s, data, actions) {
    const sets = s.sets.filter(x => x.exercise === name);
    const last = s.last[name];
    const line = last && last !== 'loading' ? lastLine(last, data.today) : null;
    const editing = s.editing && sets.some(x => x.trainingId === s.editing.trainingId);

    return h('section', { class: 'card training__card', 'aria-label': name },
        h('div', { class: 'training__card-head' },
            h('h2', { class: 'training__name' }, name),
            sets.length === 0 && h('label', { class: 'training__change' },
                icon(CHEVRON, 22),
                exerciseSelect(data.exercises, {
                    label: 'Change exercise', current: name, withRemove: true,
                    onPick: (to) => (to === REMOVE ? actions.removeExercise(name) : actions.changeExercise(name, to)),
                })),
        ),
        line && h('p', { class: 'training__last mono' }, line),
        sets.length > 0 && h('div', { class: 'training__sets' },
            sets.map((set, i) => (s.editing?.trainingId === set.trainingId
                ? editPanel(i + 1, s, actions)
                : setRow(i + 1, set, s, actions)))),
        !editing && entry(sets.length + 1, s, actions),
    );
}

function setRow(n, set, s, actions) {
    return h('div', { class: 'training__set' },
        h('button', {
            type: 'button', class: 'set-row mono',
            disabled: s.saving || s.logging,
            'aria-label': `Set ${n}: ${repsText(set.reps)}, ${weightText(set.weight)}. Edit`,
            onClick: () => actions.editSet(set.trainingId),
        },
            h('span', { class: 'set-row__n' }, n),
            h('span', {}, repsText(set.reps)),
            h('span', { class: 'set-row__weight' }, weightText(set.weight)),
        ),
        set.notes && h('p', { class: 'set-row__notes' }, set.notes),
    );
}

function weightStepper(target, text, actions, layout) {
    const n = parseWeight(text);
    return stepper({
        label: 'Weight (lb)', value: text, layout,
        input: { id: `weight-${target}`, label: 'Weight in pounds', onInput: (t) => actions.typeWeight(target, t) },
        onStep: (delta) => actions.stepWeight(target, delta),
        canDecrease: Number.isFinite(n) && n > 0,
        lessLabel: '1 lb less', moreLabel: '1 lb more',
    });
}

function repsStepper(target, reps, actions, layout) {
    return stepper({
        label: 'Reps', value: reps, min: 1, layout,
        onStep: (delta) => actions.stepReps(target, delta),
        canDecrease: reps !== null && reps > 1,
    });
}

function entry(n, s, actions) {
    return h('div', { class: 'training__entry' },
        h('div', { class: 'training__steppers' },
            repsStepper('entry', s.entry.reps, actions, 'column'),
            weightStepper('entry', s.entry.weight, actions, 'column'),
        ),
        h('button', {
            type: 'button', class: 'btn btn--amber training__log',
            disabled: s.saving || s.logging, onClick: actions.logSet,
        }, s.logging ? 'Logging…' : `Log Set ${n}`),
    );
}

function editPanel(n, s, actions) {
    const e = s.editing;
    return h('div', { class: 'set-edit', role: 'group', 'aria-label': `Edit set ${n}` },
        h('span', { class: 'set-edit__title' }, `Set ${n}`),
        repsStepper('edit', e.reps, actions, 'compact'),
        weightStepper('edit', e.weight, actions, 'compact'),
        h('div', { class: 'set-edit__buttons' },
            h('button', {
                type: 'button', class: 'btn btn--outline-danger', disabled: e.saving,
                onClick: actions.askDeleteSet,
            }, 'Delete Set'),
            h('button', {
                type: 'button', class: 'btn btn--primary', disabled: e.saving, onClick: actions.doneEdit,
            }, e.saving ? 'Saving…' : 'Done'),
        ),
    );
}
