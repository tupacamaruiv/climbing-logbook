// Month grouping for All Sessions. Plain functions, no page access (architecture rule 2).

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

/** '2026-12-22' -> 'December 2026'. */
export function monthName(iso) {
    const [y, m] = iso.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
}

/**
 * Sessions (already newest first) -> [{ key: '2026-12', name: 'December 2026', sessions }].
 * Every loaded page is grouped together, so a month split across two pages
 * keeps one heading.
 */
export function groupByMonth(sessions) {
    const groups = [];
    for (const s of sessions) {
        const key = s.date.slice(0, 7);
        const last = groups[groups.length - 1];
        if (last && last.key === key) last.sessions.push(s);
        else groups.push({ key, name: monthName(s.date), sessions: [s] });
    }
    return groups;
}

/** Adds a page to the loaded sessions, skipping any already there (by sessionId). */
export function appendPage(loaded, page) {
    const seen = new Set(loaded.map(s => s.sessionId));
    return loaded.concat(page.filter(s => !seen.has(s.sessionId)));
}
