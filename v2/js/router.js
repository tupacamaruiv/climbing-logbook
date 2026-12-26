// Hash routes (architecture rule 6): GitHub Pages can't rewrite URLs.
//
//   #/                      home
//   #/sessions              all sessions (M5)
//   #/climbing/new          new climbing session (M3)
//   #/training/new          new training session (M4)
//   #/session/<sessionId>   open a past session (M3-M5)
//
// parse() is a plain function so it can be checked without a page.

const ROUTES = [
    { name: 'home',         pattern: [] },
    { name: 'sessions',     pattern: ['sessions'] },
    { name: 'newClimbing',  pattern: ['climbing', 'new'] },
    { name: 'newTraining',  pattern: ['training', 'new'] },
    { name: 'session',      pattern: ['session', ':sessionId'] },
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

/** Calls onChange(route) now and on every hash change. */
export function start(onChange) {
    const emit = () => onChange(parse(location.hash));
    window.addEventListener('hashchange', emit);
    emit();
}
