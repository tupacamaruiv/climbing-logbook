// Hash routes (architecture rule 6): GitHub Pages can't rewrite URLs.
//
//   #/                      home
//   #/sessions              All Sessions
//   #/climbing/new          new climbing session (M3)
//   #/training/new          new training session (M4)
//   #/session/<sessionId>   open a session (climbing or training)
//   #/session/<sessionId>/climb/new   Add Climb (M3)
//   #/session/<sessionId>/climb/<climbId>   Edit Climb (M3)
//
// parse() is a plain function so it can be checked without a page.

const ROUTES = [
    { name: 'home',         pattern: [] },
    { name: 'sessions',     pattern: ['sessions'] },
    { name: 'newClimbing',  pattern: ['climbing', 'new'] },
    { name: 'newTraining',  pattern: ['training', 'new'] },
    { name: 'session',      pattern: ['session', ':sessionId'] },
    { name: 'addClimb',     pattern: ['session', ':sessionId', 'climb', 'new'] },   // before editClimb: 'new' is not an ID
    { name: 'editClimb',    pattern: ['session', ':sessionId', 'climb', ':climbId'] },
];

/** '#/session/S123' -> { name: 'session', params: { sessionId: 'S123' } }. Unknown -> home. */
export function parse(hash) {
    const parts = (hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
    for (const route of ROUTES) {
        if (route.pattern.length !== parts.length) continue;
        const params = {};
        const matches = route.pattern.every((seg, i) => {
            if (seg.startsWith(':')) {
                params[seg.slice(1)] = decodeURIComponent(parts[i]);
                return true;
            }
            return seg === parts[i];
        });
        if (matches) return { name: route.name, params };
    }
    return { name: 'home', params: {} };
}

/** Builds the hash for a route, e.g. href('session', { sessionId: 'S1' }) -> '#/session/S1'. */
export function href(name, params = {}) {
    const route = ROUTES.find(r => r.name === name);
    if (!route) throw new Error(`Unknown route: ${name}`);
    const parts = route.pattern.map(seg =>
        seg.startsWith(':') ? encodeURIComponent(params[seg.slice(1)]) : seg);
    return '#/' + parts.join('/');
}

export function go(name, params) {
    location.hash = href(name, params);
}

// Every entry of ours in the browser's history is marked, in history.state:
//   index   its place among the others
//   from    the address of the entry before it; null when that isn't ours
let here = { index: 0, address: null };   // the entry on screen

let emit = () => {};

/**
 * Swaps the current history entry for another route, without adding one, and
 * reports it right away. Used when a new session gets its ID: #/climbing/new
 * becomes #/session/S123, so Back never returns to the unsaved form.
 */
export function replace(name, params) {
    history.replaceState(history.state, '', href(name, params));
    emit();
}

/** Whether the entry before this one is that route. */
export function cameFrom(name, params) {
    return history.state?.from === href(name, params);
}

/**
 * Leaves this screen for the one it was opened from: goes back if that's the
 * entry before this one, or else puts it in this one's place. Either way, Back
 * doesn't return to the screen that was left.
 */
export function leave(name, params) {
    if (cameFrom(name, params)) history.back();
    else replace(name, params);
}

/** Calls onChange(route) now and on every hash change. */
export function start(onChange) {
    emit = () => {
        const route = parse(location.hash);
        // An entry without a mark is new: from go(), or an address typed or pasted.
        if (history.state?.index === undefined) {
            history.replaceState({ index: here.address ? here.index + 1 : 0, from: here.address }, '');
        }
        here = { index: history.state.index, address: href(route.name, route.params) };
        onChange(route);
    };
    window.addEventListener('hashchange', emit);
    emit();
}
