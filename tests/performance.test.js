// Downloading only what's needed. Each block names its GitHub issue.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
window.confirm = () => true;

const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const asked = (table) => window.__queries.filter(q => q.table === table);
const childrenOf = (table, id) => db[table].filter(r => r.session_id === id);
const find = (type, table) => db.sessions.find(s => s.session_type === type && childrenOf(table, s.session_id).length >= 2);

/** Signs in with this address open, so nothing has been loaded yet. */
async function startAt(hash, ready) {
    location.hash = '#/';
    (await until(() => byText('button', 'Sign Out'))).click();
    await until(() => $('#login-email'));
    location.hash = hash;
    await sleep(50);
    window.__queries.length = 0;
    $('#login-email').value = 'test@example.com';
    $('#login-password').value = 'made-up';
    $('button[type="submit"]').click();
    await until(ready);
    await sleep(100);
}
async function save(button) {
    clear();
    button.click();
    await until(lastStatus);
    await sleep(50);
}

// #84: a session asks only for what its screen shows.
async function neededData() {
    const train = find('training', 'training'), climb = find('climbing', 'climbs');
    const boulder = childrenOf('climbs', climb.session_id)[0];
    for (const row of [train, climb, boulder]) row.media = 'made-up.mp4';
    train.rating = climb.rating = 8;
    const noMedia = (what) => {
        const all = window.__queries.filter(q => q.columns && /\*|media/.test(q.columns));
        eq(`#84 ${what}: media isn’t asked for`, all.map(q => `${q.op} ${q.table}`), []);
    };

    await startAt(`#/session/${train.session_id}`, () => $('.training__add select:not([disabled])'));
    eq('#84 training session: locations aren’t asked for', asked('locations').length, 0);
    check('#84 training session: its sets are shown', $$('.set-row').length > 0);
    $$('.rating__btn')[2].click();
    await save($('.bottom-bar .btn--bar'));
    noMedia('training session');

    await startAt(`#/session/${climb.session_id}`, () => $('.session__location select:not([disabled])'));
    eq('#84 climbing session: locations are asked for once', asked('locations').length, 1);
    eq('#84 climbing session: the picker has them all', $$('.session__location option').map(o => o.value).filter(Boolean), db.locations.map(l => l.name).sort());
    eq('#84 climbing session: its location is chosen', $('.session__location select').value, climb.location);
    $$('.rating__btn')[2].click();
    await save($('.bottom-bar .btn--bar'));
    noMedia('climbing session');

    await startAt(`#/session/${climb.session_id}/climb/${boulder.climb_id}`, () => $('#climb-name'));
    $('#climb-name').value = 'Renamed';
    $('#climb-name').dispatchEvent(new Event('input', { bubbles: true }));
    await save($('.bottom-bar .btn--bar'));
    noMedia('climb');

    const now = [train, climb].map(s => db.sessions.find(r => r.session_id === s.session_id));
    const saved = db.climbs.find(c => c.climb_id === boulder.climb_id);
    eq('#84 (setup) all three were saved', [...now.map(s => s.rating), saved.boulder_name], [3, 3, 'Renamed']);
    eq('#84 saving leaves the stored media alone', [...now, saved].map(r => r.media), Array(3).fill('made-up.mp4'));
}

// #83: the page lists every module up front, so the browser needn't find them one import at a time.
async function preloads() {
    // The page as published: the test page leaves out what comes from other sites.
    const page = new DOMParser().parseFromString(await (await fetch('index.html')).text(), 'text/html');
    const mapScript = page.querySelector('script[type="importmap"]');
    const { imports, integrity } = JSON.parse(mapScript.textContent);
    const links = [...page.querySelectorAll('link[rel="modulepreload"]')];
    const ours = Object.values(imports).filter(url => url.startsWith('./'));
    eq('#83 every module is preloaded, from the address it’s imported from', links.map(l => l.getAttribute('href')).sort(),
        [...ours.map(url => url.slice(2)), ...Object.keys(integrity)].sort());
    eq('#83 supabase-js’s files keep their hashes', links.filter(l => l.integrity).map(l => [l.getAttribute('href'), l.integrity]), Object.entries(integrity));
    // Some browsers ignore an import map that comes after a module has started loading.
    check('#83 the import map comes first', links.length > 0
        && links.every(l => mapScript.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING));

    const app = await (await fetch('js/db.js')).text();
    const supabase = app.match(/SUPABASE_URL = '([^']+)'/)[1];
    eq('#83 it connects early to both sites', [supabase, 'https://cdn.jsdelivr.net']
        .filter(url => !page.querySelector(`link[rel="preconnect"][href="${url}"][crossorigin]`)), []);

    const scripts = performance.getEntriesByType('resource').map(e => e.name).filter(url => /\/js\//.test(url));
    check('#83 (setup) the modules were downloaded', scripts.length > ours.length, scripts.length);
    eq('#83 no module is downloaded twice', scripts.filter((url, i) => scripts.indexOf(url) !== i), []);
}

/** The app in a frame, where a module that's preloaded and imported can't be downloaded. */
async function missingModule() {
    const html = (await (await fetch('app.html')).text()).replaceAll(/js\/logic\/grades\.js\?v=\w+/g, 'js/gone.js');
    const frame = document.createElement('iframe');
    document.body.append(frame);
    frame.srcdoc = html.replace('<head>', `<head><base href="${location.href.replace(/[^/]*$/, '')}">`);
    const text = () => frame.contentDocument?.querySelector('#app')?.textContent || '';
    await until(() => /Couldn’t load/.test(text()));
    check('#83 a missing module still says so, with Reload', html.split('js/gone.js').length === 3 && /Couldn’t load.*Reload/s.test(text()), text());
    frame.remove();
}

finish(async () => {
    await until(() => byText('button', 'Start Climbing Session'));
    await preloads();
    await missingModule();
    await neededData();
});
