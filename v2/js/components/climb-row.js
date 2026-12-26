// One climb in a session's Climbs list: name, tag, attempts, grade.
// The tag is "Project" for projects, otherwise the send status.
// Tapping the row opens the climb for editing.

import { h } from '../dom.js';

const TAG_CLASS = {
    Project: 'tag--project',
    Flash: 'tag--sent',
    Send: 'tag--sent',
    Attempt: 'tag--plain',
    'Gave Up': 'tag--plain',
};

/** onOpen(climbId) */
export function climbRow(climb, onOpen) {
    const tag = climb.isProject ? 'Project' : climb.sendStatus;
    return h('button', { type: 'button', class: 'climb-row', onClick: () => onOpen(climb.climbId) },
        h('span', { class: 'climb-row__name' }, climb.boulderName),
        tag && h('span', { class: ['tag', TAG_CLASS[tag] || 'tag--plain'] }, tag),
        climb.attempts && h('span', { class: 'climb-row__attempts mono', 'aria-label': `${climb.attempts} attempts` },
            `×${climb.attempts}`),
        h('span', { class: 'climb-row__grade mono' }, climb.grade || '–'),
    );
}
