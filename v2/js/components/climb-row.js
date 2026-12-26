// One climb in a session's Climbs list: name, tag, attempts, grade.
// The tag is "Project" for projects, otherwise the send status.

import { h } from '../dom.js';

const TAG_CLASS = {
    Project: 'tag--project',
    Flash: 'tag--sent',
    Send: 'tag--sent',
    Attempt: 'tag--plain',
    'Gave Up': 'tag--plain',
};

export function climbRow(climb) {
    const tag = climb.isProject ? 'Project' : climb.sendStatus;
    return h('div', { class: 'climb-row' },
        h('span', { class: 'climb-row__name' }, climb.boulderName),
        tag && h('span', { class: ['tag', TAG_CLASS[tag] || 'tag--plain'] }, tag),
        climb.attempts && h('span', { class: 'climb-row__attempts mono', 'aria-label': `${climb.attempts} attempts` },
            `×${climb.attempts}`),
        h('span', { class: 'climb-row__grade mono' }, climb.grade || '–'),
    );
}
