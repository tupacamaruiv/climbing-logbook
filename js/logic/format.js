// Formatting helpers. Plain functions, no page access (architecture rule 2).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Today as 'YYYY-MM-DD' in local time (the same form Postgres DATE columns use). */
export function localToday(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** 'YYYY-MM-DD' -> { y, m, d } with m 1-12. Parsed by hand so no time zone can shift the day. */
function parseIsoDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return { y, m, d };
}

/** '2026-12-24' -> 'Thu, Dec 24' this year, 'Wed, Dec 24, 2025' in other years. */
export function formatLongDate(iso, todayIso) {
    const { y, m, d } = parseIsoDate(iso);
    const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];
    return `${weekday}, ${formatShortDate(iso, todayIso)}`;
}

/** Session row date: 'Dec 22' this year, 'Dec 22, 2025' in other years. */
export function formatShortDate(iso, todayIso) {
    const { y, m, d } = parseIsoDate(iso);
    const thisYear = parseIsoDate(todayIso).y;
    return y === thisYear ? `${MONTHS[m - 1]} ${d}` : `${MONTHS[m - 1]} ${d}, ${y}`;
}

/**
 * The name saved for a climb logged without one: 'Unnamed V5'. The column
 * can't be empty, and this matches how unnamed climbs were named by hand in v1.
 */
export function climbName(name, grade) {
    const trimmed = (name || '').trim();
    if (trimmed) return trimmed;
    return grade ? `Unnamed ${grade}` : 'Unnamed';
}

/** What a session is called in lists: its location, or 'Training'. */
export function sessionName(session) {
    return session.sessionType === 'training' ? 'Training' : (session.location || 'Climbing');
}

/**
 * Delete Session's confirmation: what goes with it (mockup D · Delete confirmation).
 * count is its saved climbs (climbing) or sets (training).
 * -> { text: 'Peak Boulders on Dec 20 and its 2 climbs will be deleted. …', confirmLabel }
 */
export function sessionDeletePrompt(session, count, todayIso) {
    const one = session.sessionType === 'training' ? 'set' : 'climb';
    const noun = count === 1 ? one : one + 's';
    const what = `${sessionName(session)} on ${formatShortDate(session.date, todayIso)}`;
    return {
        text: `${what}${count ? ` and its ${count} ${noun}` : ''} will be deleted. This can’t be undone.`,
        confirmLabel: count ? `Delete Session and ${noun[0].toUpperCase()}${noun.slice(1)}` : 'Delete Session',
    };
}
