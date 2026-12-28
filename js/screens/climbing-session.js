// Climbing session: location and date, rating, Session Notes, Climbs, Save Session.
// Climbs are optional: a session can be saved with an empty Climbs list (quick log).
// A session opened from a list says Save Changes; once saved, Delete Session
// sits below the content and asks first in a bottom sheet.
//
// data: {
//   today,       'YYYY-MM-DD'
//   session,     state.climbing (see state.js)
//   locations,   active location names, or null while loading
//   locationsError,   string or null
// }
// actions: { back(), setLocation(name), setDate(iso), setRating(n | null),
//            setNotes(text), addClimb(), openClimb(climbId), save(), retry(),
//            retryLocations(),
//            askDeleteSession(), cancelDeleteSession(), confirmDeleteSession() }

import { h, icon } from '../dom.js';
import { topbar } from '../components/topbar.js';
import { picker } from '../components/picker.js';
import { loadError } from '../components/load-error.js';
import { ratingRow } from '../components/rating-row.js';
import { climbRow } from '../components/climb-row.js';
import { confirmSheet } from '../components/confirm-sheet.js';
import { formatShortDate, sessionDeletePrompt } from '../logic/format.js';

export function render(container, data, actions) {
    const s = data.session;
    // A session opened from a list isn't known to be climbing until it loads.
    const known = !(s.loading || s.loadError || s.notFound) || s.isNew;
    const header = topbar({ title: known ? 'Climbing Session' : 'Session', onBack: actions.back });

    if (s.loading || s.loadError || s.notFound) {
        container.replaceChildren(header, h('div', { class: 'screen__body' }, loadingMessage(s, actions)));
        return;
    }

    const notes = h('textarea', {
        id: 'session-notes',
        class: 'field__textarea session__notes',
        value: s.notes,   // already the template for a session with no notes (app.js)
        onInput: (e) => actions.setNotes(e.target.value),
    });

    container.replaceChildren(
        header,
        h('div', { class: 'screen__body screen__body--with-bar' },
            h('div', { class: 'session__where' },
                locationPicker(s, data, actions),
                datePicker(s, data.today, actions),
            ),
            data.locations === null && data.locationsError
                && loadError('Couldn’t load locations.', actions.retryLocations),
            ratingRow({ value: s.rating, onSelect: actions.setRating }),
            h('div', { class: 'field' },
                h('label', { class: 'field__label', for: 'session-notes' }, 'Session Notes'),
                notes),
            climbsSection(s, actions),
            !s.isNew && h('button', {
                type: 'button', class: 'link-btn link-btn--danger session__delete',
                disabled: s.saving, onClick: actions.askDeleteSession,
            }, 'Delete Session'),
        ),
        h('div', { class: 'bottom-bar' },
            h('button', {
                type: 'button', class: 'btn btn--primary btn--bar',
                disabled: s.saving || s.deletingSession, onClick: actions.save,
            }, s.saving ? 'Saving…' : (s.startedHere ? 'Save Session' : 'Save Changes'))),
        ...(s.confirmingSessionDelete ? [confirmSheet({
            title: 'Delete this session?',
            ...sessionDeletePrompt(s, s.climbs.length, data.today),
            busy: s.deletingSession,
            onConfirm: actions.confirmDeleteSession,
            onCancel: actions.cancelDeleteSession,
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

function locationPicker(s, { locations, locationsError }, actions) {
    // Keep the session's own location in the list even if it's no longer active.
    const names = locations ? [...locations] : [];
    if (s.location && !names.includes(s.location)) names.unshift(s.location);
    const select = h('select', {
        'aria-label': 'Location',
        disabled: locations === null,
        onChange: (e) => actions.setLocation(e.target.value),
    },
        h('option', { value: '', disabled: true, selected: !s.location }, 'Choose location'),
        names.map(name => h('option', { value: name, selected: name === s.location }, name)),
    );
    return picker({
        control: select,
        text: s.location || (locations === null && !locationsError ? 'Loading…' : 'Choose location'),
        placeholder: !s.location,
        extraClass: 'session__location',
    });
}

function datePicker(s, today, actions) {
    const input = h('input', {
        type: 'date',
        'aria-label': 'Date',
        value: s.date,
        required: true,
        onChange: (e) => { if (e.target.value) actions.setDate(e.target.value); },
    });
    return picker({ control: input, text: formatShortDate(s.date, today), mono: true, extraClass: 'session__date' });
}

function climbsSection(s, actions) {
    const list = s.climbs.length
        ? h('div', { class: 'card' }, s.climbs.map(c => climbRow(c, actions.openClimb)))
        : h('p', { class: 'session__no-climbs' }, 'No climbs logged. Climbs are optional.');
    return h('section', { class: 'session__climbs' },
        h('div', { class: 'session__climbs-head' },
            h('h2', { class: 'section-title' }, 'Climbs'),
            h('button', {
                type: 'button', class: 'btn-small', disabled: s.saving, onClick: actions.addClimb,
            }, icon('M12 5v14M5 12h14', 18), 'Add Climb'),
        ),
        list,
    );
}
