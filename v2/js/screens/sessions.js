// All Sessions: filter buttons, sessions grouped by month, Show more.
//
// data: {
//   today,        'YYYY-MM-DD'
//   list: {
//     filter,       'all' | 'climbing' | 'training'
//     sessions,     session[] (newest first) or null while the first page loads
//     hasMore,      true when there's another page
//     loadingMore,  true while Show more is fetching
//     error,        string or null (the first page failed)
//   }
// }
// actions: { back(), setFilter(type), showMore(), openSession(id), retry() }

import { h } from '../dom.js';
import { topbar } from '../components/topbar.js';
import { sessionRow } from '../components/session-row.js';
import { groupByMonth } from '../logic/months.js';

const FILTERS = [
    { type: 'all', label: 'All' },
    { type: 'climbing', label: 'Climbing' },
    { type: 'training', label: 'Training' },
];

const EMPTY = {
    all: 'No sessions yet.',
    climbing: 'No climbing sessions yet.',
    training: 'No training sessions yet.',
};

export function render(container, data, actions) {
    container.replaceChildren(
        topbar({ title: 'All Sessions', onBack: actions.back }),
        h('div', { class: 'screen__body sessions' },
            filters(data.list, actions),
            content(data, actions),
        ),
    );
}

function filters(list, actions) {
    return h('div', { class: 'segmented segmented--3', role: 'group', 'aria-label': 'Show' },
        FILTERS.map(({ type, label }) => {
            const on = list.filter === type;
            return h('button', {
                type: 'button',
                class: ['segmented__btn', 'sessions__filter', on && 'segmented__btn--on'],
                'aria-pressed': on ? 'true' : 'false',
                'data-filter': type,
                onClick: () => { if (!on) actions.setFilter(type); },
            }, label);
        }),
    );
}

function content(data, actions) {
    const { list } = data;
    if (list.sessions === null) {
        if (list.error) {
            return h('div', { class: 'sessions__error' },
                h('p', { class: 'error-text' }, 'Couldn’t load sessions.'),
                h('button', { type: 'button', class: 'btn btn--secondary', onClick: actions.retry }, 'Try Again'));
        }
        return h('p', { class: 'empty' }, 'Loading…');
    }
    if (list.sessions.length === 0) return h('p', { class: 'empty' }, EMPTY[list.filter]);

    return [
        groupByMonth(list.sessions).map(month =>
            h('section', { class: 'sessions__month', 'data-month': month.key },
                h('h2', { class: 'sessions__month-title' }, month.name),
                h('div', { class: 'card' },
                    month.sessions.map(s => sessionRow(s, data.today, actions.openSession))),
            )),
        list.hasMore && h('button', {
            type: 'button',
            class: 'btn btn--secondary sessions__more',
            disabled: list.loadingMore,
            onClick: actions.showMore,
        }, list.loadingMore ? 'Loading…' : 'Show more'),
    ];
}
