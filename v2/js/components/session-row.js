// One session in a list: type marker, name, date. Used by Home and (M5) All Sessions.

import { h } from '../dom.js';
import { formatShortDate, sessionName } from '../logic/format.js';

/** session: { sessionId, sessionType, date, location }; onOpen(sessionId). */
export function sessionRow(session, today, onOpen) {
    const isTraining = session.sessionType === 'training';
    return h('button', {
        type: 'button',
        class: 'session-row',
        onClick: () => onOpen(session.sessionId),
    },
        h('span', { class: ['session-row__marker', isTraining && 'session-row__marker--training'] }),
        h('span', { class: 'session-row__name' }, sessionName(session)),
        h('span', { class: 'session-row__date mono' }, formatShortDate(session.date, today)),
    );
}
