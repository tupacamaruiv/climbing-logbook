// Click-through of All Sessions and Delete Session.
import { check, sleep, until, $, $$, byText, finish } from './helpers.js';

const rows = () => $$('.sessions__month .session-row');
const rowNames = () => rows().map(r => r.querySelector('.session-row__name').textContent);
const headings = () => $$('.sessions__month-title').map(h => h.textContent);
const moreBtn = () => $('.sessions__more');
const filterOn = () => $('.sessions__filter[aria-pressed="true"]')?.dataset.filter;
const saveBtn = () => $('.bottom-bar .btn--bar');
const lastStatus = () => $('#status')?.textContent || '';
window.confirm = () => true;

const sorted = (type) => window.__db.sessions.filter(s => type === 'all' || s.session_type === type)
    .sort((a, b) => (b.date.localeCompare(a.date)) || (b.created_at.localeCompare(a.created_at)) || b.session_id.localeCompare(a.session_id));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthsOf = (list) => [...new Set(list.map(s => s.date.slice(0, 7)))].map(k => `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`);
const rowIds = () => rows().map(r => r.dataset.id);

async function showAll(expectedTotal) {
    let clicks = 0;
    while (moreBtn() && clicks < 20) {
        const before = rows().length;
        moreBtn().click(); clicks++;
        await until(() => rows().length > before);
    }
    return clicks;
}

async function filterFlow(type, total, pages) {
    if (filterOn() !== type) {
        $(`.sessions__filter[data-filter="${type}"]`).click();
        await until(() => rows().length && filterOn() === type && !$('.empty'));
    }
    const exp = sorted(type);
    check(`${type}: first page is 50 rows`, rows().length === Math.min(50, total), rows().length);
    check(`${type}: Show more shown on page 1`, !!moreBtn() === total > 50);
    const q = window.__queries.filter(q => q.table === 'sessions' && q.range).at(-1);
    check(`${type}: query filters by type and asks for 51`, q && q.range[0] === 0 && q.range[1] === 50 && (type === 'all' ? q.filter === '' : q.filter === `session_type=${type}`), JSON.stringify(q));
    const clicks = await showAll();
    check(`${type}: ${pages - 1} Show more taps load everything`, clicks === pages - 1, clicks);
    check(`${type}: all ${total} rows shown`, rows().length === total, rows().length);
    check(`${type}: Show more gone at the end`, !moreBtn());
    check(`${type}: rows in order, no repeats`, JSON.stringify(rowNames()) === JSON.stringify(exp.map(s => s.session_type === 'training' ? 'Training' : (s.location || 'Climbing'))));
    const hs = headings();
    check(`${type}: one heading per month, newest first`, JSON.stringify(hs) === JSON.stringify(monthsOf(exp)), hs.join('|'));
    check(`${type}: markers match type`, type === 'all' || rows().every(r =>
        r.querySelector('.session-row__marker').classList.contains('session-row__marker--training') === (type === 'training')));
}

async function openFromHomeHash(id) {
    location.hash = '#/';
    await until(() => byText('button', 'View All Sessions'));
    location.hash = `#/session/${id}`;
    await until(() => location.hash === `#/session/${id}` && saveBtn() && !$('.empty'));
}
const sheet = () => $('.sheet');
const delBtn = () => byText('button', 'Delete Session');

async function deleteFlow() {
    const db = window.__db;
    const climbsOf = (id) => db.climbs.filter(c => c.session_id === id).length;
    const setsOf = (id) => db.training.filter(t => t.session_id === id).length;

    // New climbing session: Save Session, no Delete until saved.
    location.hash = '#/';
    await until(() => byText('button', 'Start Climbing Session'));
    byText('button', 'Start Climbing Session').click();
    await until(() => location.hash === '#/climbing/new' && saveBtn());
    check('new session: button says Save Session', saveBtn().textContent === 'Save Session', saveBtn().textContent);
    check('new session: no Delete Session', !delBtn());
    if (!$('.session__location select').value) {
        const sel = $('.session__location select'); sel.value = sel.options[1].value; sel.dispatchEvent(new Event('change'));
    }
    $$('button').find(b => /Add Climb/.test(b.textContent)).click();
    await until(() => /climb\/new$/.test(location.hash) && $('.topbar__close'));
    $('.topbar__close').click();
    await until(() => /^#\/session\/[^/]+$/.test(location.hash) && saveBtn() && $('.session__climbs'));
    check('started here, saved once: still Save Session', saveBtn().textContent === 'Save Session', saveBtn().textContent);
    check('started here, saved once: Delete Session shown', !!delBtn(), location.hash);
    const newId = location.hash.split('/').pop();
    delBtn().click();
    await until(() => sheet());
    check('new session sheet: no climbs named', /will be deleted/.test(sheet().textContent) && !/climb/.test($('.sheet__text').textContent) && !!byText('.sheet button', 'Delete Session'), $('.sheet__text')?.textContent);
    byText('.sheet button', 'Delete Session').click();
    await until(() => byText('button', 'View All Sessions'));
    check('deleting a session started from Home goes Home', location.hash === '#/');
    check('it is gone from the data', !db.sessions.some(x => x.session_id === newId));

    // Past climbing session with climbs, from All Sessions.
    const withClimbs = sorted('climbing').find(x => climbsOf(x.session_id) >= 2);
    const nClimbs = climbsOf(withClimbs.session_id);
    const idx = sorted('climbing').indexOf(withClimbs);
    byText('button', 'View All Sessions').click();
    await until(() => rows().length);
    $('.sessions__filter[data-filter="climbing"]').click();
    await until(() => filterOn() === 'climbing' && rows().length === 50 && !$('.empty'));
    while (rows().length <= idx && moreBtn()) { const b = rows().length; moreBtn().click(); await until(() => rows().length > b); }
    const total = rows().length;
    rows()[idx].click();
    await until(() => location.hash === `#/session/${withClimbs.session_id}` && saveBtn() && $('.session__climbs'));
    check('past session: button says Save Changes', saveBtn().textContent === 'Save Changes', saveBtn().textContent);
    check('past session: Delete Session below the climbs', !!delBtn() && delBtn().previousElementSibling?.classList.contains('session__climbs'));
    check('climb rows have no chevron', !$('.climb-row svg'));
    delBtn().click();
    await until(() => sheet());
    const expDate = new Date(withClimbs.date + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    check('sheet names the session and its climbs',
        $('.sheet__text').textContent === `${withClimbs.location} on ${expDate}${withClimbs.date.startsWith(String(new Date().getFullYear())) ? '' : ', ' + withClimbs.date.slice(0, 4)} and its ${nClimbs} climbs will be deleted. This can’t be undone.`,
        $('.sheet__text').textContent);
    check('confirm says Delete Session and Climbs', !!byText('.sheet button', 'Delete Session and Climbs'));
    const w0 = window.__writes.length;
    byText('.sheet button', 'Cancel').click();
    await sleep(30);
    check('Cancel closes the sheet and writes nothing', !sheet() && window.__writes.length === w0);

    // Failure: sheet closes, error shown, session stays.
    delBtn().click();
    await until(() => sheet());
    window.__failNext = 'offline';
    byText('.sheet button', 'Delete Session and Climbs').click();
    await until(() => !sheet());
    check('delete failure: error toast, still on the session', /offline/.test(lastStatus()) && location.hash === `#/session/${withClimbs.session_id}` && db.sessions.some(x => x.session_id === withClimbs.session_id), lastStatus());

    // Real delete, with an unsaved edit on screen (no "leave without saving" prompt).
    let asked = false; window.confirm = () => { asked = true; return true; };
    $$('.rating__btn')[2].click();
    delBtn().click();
    await until(() => sheet());
    window.__delayNext = 150;
    byText('.sheet button', 'Delete Session and Climbs').click();
    await sleep(20);
    check('while deleting: Deleting… and buttons disabled', byText('.sheet button', 'Deleting…')?.disabled && byText('.sheet button', 'Cancel').disabled);
    await until(() => location.hash === '#/sessions' && rows().length && !$('.sheet'));
    await sleep(100);
    check('delete returns to All Sessions', location.hash === '#/sessions');
    check('no leave-without-saving prompt after a delete', !asked);
    const dw = window.__writes.filter(w => w.op === 'delete');
    check('one delete on sessions, nothing else deleted by the app', dw.length === 1 + 1 && dw.at(-1).table === 'sessions' && dw.at(-1).filter.trim() === `session_id=${withClimbs.session_id}`, JSON.stringify(dw));
    check('cascade removed its climbs', climbsOf(withClimbs.session_id) === 0);
    check('status says Session deleted', /Session deleted/.test(lastStatus()), lastStatus());
    const nameOf = x => x.session_type === 'training' ? 'Training' : (x.location || 'Climbing');
    check('list refreshed without it, filter kept', filterOn() === 'climbing' && rows().length === Math.min(total, 171)
        && JSON.stringify(rowNames()) === JSON.stringify(sorted('climbing').slice(0, rows().length).map(nameOf)), `${rows().length} of ${total}`);
    window.confirm = () => true;

    // Training session from Home with sets.
    const tr = window.__db.sessions.filter(x => x.session_type === 'training').find(x => setsOf(x.session_id) >= 2);
    const nSets = setsOf(tr.session_id);
    await openFromHomeHash(tr.session_id);
    await until(() => $('.training'));
    check('past training session: Save Changes', saveBtn().textContent === 'Save Changes', saveBtn().textContent);
    check('past training session: Delete Session shown', !!delBtn());
    delBtn().click();
    await until(() => sheet());
    check('training sheet names Training and its sets', /^Training on .* and its \d+ sets will be deleted\. This can’t be undone\.$/.test($('.sheet__text').textContent) && $('.sheet__text').textContent.includes(`its ${nSets} sets`), $('.sheet__text').textContent);
    byText('.sheet button', 'Delete Session and Sets').click();
    await until(() => byText('button', 'View All Sessions') && !$('.sheet'));
    await sleep(100);
    check('training delete goes Home (opened outside the list)', location.hash === '#/');
    check('cascade removed its sets', setsOf(tr.session_id) === 0 && !db.sessions.some(x => x.session_id === tr.session_id));

    // New training session: Save Session label.
    byText('button', 'Start Training Session').click();
    await until(() => location.hash === '#/training/new' && saveBtn());
    check('new training: Save Session, no Delete', saveBtn().textContent === 'Save Session' && !delBtn());

    // Singular: a climbing session with exactly one climb.
    const one = window.__db.sessions.find(x => x.session_type === 'climbing' && climbsOf(x.session_id) === 1);
    if (one) {
        await openFromHomeHash(one.session_id);
        delBtn().click();
        await until(() => sheet());
        check('one climb: "its 1 climb" and Delete Session and Climb', / and its 1 climb will/.test($('.sheet__text').textContent) && !!byText('.sheet button', 'Delete Session and Climb'), $('.sheet__text').textContent);
        byText('.sheet button', 'Cancel').click();
    }
}

async function run() {
    // Tag rows with their IDs so tests can find them (the click handler knows the ID; the DOM doesn't).
    const tag = () => {
        const exp = sorted(filterOn() || 'all');
        rows().forEach((r, i) => { if (exp[i]) r.dataset.id = exp[i].session_id; });
    };

    await until(() => byText('button', 'View All Sessions'));
    check('home loads', !!byText('button', 'View All Sessions'));
    byText('button', 'View All Sessions').click();
    await until(() => rows().length);
    check('route is #/sessions', location.hash === '#/sessions', location.hash);
    check('title All Sessions', $('.topbar__title')?.textContent === 'All Sessions');
    check('All is on by default', filterOn() === 'all');

    // Month split by the page boundary keeps one heading.
    const all = sorted('all');
    const splitMonth = all[49].date.slice(0, 7) === all[50].date.slice(0, 7);
    check('(data) a month spans the first page boundary', splitMonth, `${all[49].date} / ${all[50].date}`);
    await filterFlow('all', 280, 6);
    await filterFlow('training', 108, 3);
    await filterFlow('climbing', 172, 4);

    // Back to All, two pages, open a row deep in the list, come back.
    $('.sessions__filter[data-filter="all"]').click();
    await until(() => filterOn() === 'all' && rows().length === 50);
    moreBtn().click();
    await until(() => rows().length === 100);
    tag();
    const target = rows()[70];
    target.scrollIntoView();
    const y = window.scrollY;
    const id = all[70].session_id;
    target.click();
    await until(() => location.hash === `#/session/${id}` && saveBtn());
    check('tapping a row opens that session', location.hash === `#/session/${id}`, location.hash);
    $('.topbar__back').click();
    await until(() => location.hash === '#/sessions' && rows().length);
    check('Back returns to All Sessions', location.hash === '#/sessions', location.hash);
    check('Back keeps the 100 rows loaded', rows().length === 100, rows().length);
    check('Back keeps the scroll position', Math.abs(window.scrollY - y) < 5, `${window.scrollY} vs ${y}`);
    await sleep(100);
    const refresh = window.__queries.filter(q => q.table === 'sessions' && q.range).at(-1);
    check('Back reloads the loaded pages quietly', refresh.range[0] === 0 && refresh.range[1] === 100, JSON.stringify(refresh.range));
    check('still 100 rows after refresh, Show more kept', rows().length === 100 && !!moreBtn(), rows().length);

    // Training filter: open a training session, Back keeps the filter.
    $('.sessions__filter[data-filter="training"]').click();
    await until(() => filterOn() === 'training' && rows().length === 50);
    check('filter change scrolls to top', window.scrollY === 0, window.scrollY);
    tag();
    const tId = sorted('training')[3].session_id;
    rows()[3].click();
    await until(() => location.hash === `#/session/${tId}` && saveBtn());
    check('training session opens', location.hash === `#/session/${tId}` && !!$('.training'));
    $('.topbar__back').click();
    await until(() => location.hash === '#/sessions' && rows().length);
    check('Back keeps the Training filter', filterOn() === 'training' && rows().length === 50);

    // Edit a climbing session from the list and save: returns to the list.
    $('.sessions__filter[data-filter="climbing"]').click();
    await until(() => filterOn() === 'climbing' && rows().length === 50);
    tag();
    const cId = sorted('climbing')[1].session_id;
    rows()[1].click();
    await until(() => location.hash === `#/session/${cId}` && saveBtn());
    const writesBefore = window.__writes.length;
    const pick = $$('.rating__btn').find(b => b.getAttribute('aria-pressed') !== 'true');
    pick.click();
    saveBtn().click();
    await until(() => location.hash === '#/sessions' && rows().length);
    check('Save from a listed session returns to All Sessions', location.hash === '#/sessions', location.hash);
    check('Save wrote one session update', window.__writes.slice(writesBefore).some(w => w.table === 'sessions' && w.op === 'update' && w.filter.includes(cId)));
    check('Save shows its status on the list', /Session saved/.test(lastStatus()), lastStatus());
    check('climbing filter kept after save', filterOn() === 'climbing');

    // A session's Add Climb round trip still goes back to the list.
    rows()[1].click();
    await until(() => location.hash === `#/session/${cId}` && saveBtn());
    const add = $$('button').find(b => /Add Climb/.test(b.textContent));
    add.click();
    await until(() => /climb\/new$/.test(location.hash) && $(".topbar__close"));
    check('Add Climb opens', !!$('.topbar__close'), location.hash + ' ' + ($('.topbar')?.outerHTML || '').slice(0, 300));
    $('.topbar__close').click();
    await until(() => location.hash === `#/session/${cId}` && saveBtn());
    check('closing Add Climb returns to the session', !!$('.topbar__back'), location.hash + ' ' + ($('.topbar')?.outerHTML || '').slice(0, 300));
    $('.topbar__back').click();
    await until(() => location.hash === '#/sessions' && rows().length);
    check('after Add Climb and close, Back still returns to the list', location.hash === '#/sessions', location.hash);

    // Errors: first page fails, retry works.
    window.__failNext = 'network down';
    $('.sessions__filter[data-filter="all"]').click();
    await until(() => byText('button', 'Try Again'));
    check('first-page failure shows Try Again', !!byText('button', 'Try Again'));
    check('first-page failure shows the error toast', /network down/.test(lastStatus()), lastStatus());
    byText('button', 'Try Again').click();
    await until(() => rows().length === 50);
    check('Try Again loads the page', rows().length === 50);

    // Show more fails: button comes back, rows unchanged.
    window.__failNext = 'timeout';
    moreBtn().click();
    await until(() => moreBtn() && !moreBtn().disabled && /timeout/.test(lastStatus()));
    check('Show more failure keeps 50 rows and the button', rows().length === 50 && !!moreBtn() && !moreBtn().disabled);
    moreBtn().click();
    await until(() => rows().length === 100);
    check('Show more works after a failure', rows().length === 100);

    // Stale answer: a slow Climbing load is overtaken by Training.
    window.__delayNext = 400;
    $('.sessions__filter[data-filter="climbing"]').click();
    await sleep(20);
    $('.sessions__filter[data-filter="training"]').click();
    await sleep(700);
    check('a slower, older load never replaces the newer filter',
        filterOn() === 'training' && rowNames().every(n => n === 'Training') && rows().length === 50, `${filterOn()} ${rows().length}`);

    // Show more is ignored while loading (double tap).
    window.__delayNext = 200;
    const qBefore = window.__queries.length;
    moreBtn().click(); moreBtn().click();
    check('Show more shows Loading… and is disabled', moreBtn().disabled && moreBtn().textContent === 'Loading…');
    await until(() => rows().length === 100);
    check('double tap on Show more loads one page', window.__queries.length - qBefore === 1 && rows().length === 100, window.__queries.length - qBefore);

    // Topbar Back goes Home; coming back starts fresh on All.
    $('.topbar__back').click();
    await until(() => location.hash === '#/' && byText('button', 'View All Sessions'));
    check('Back on All Sessions goes Home', !!byText('button', 'View All Sessions'));
    byText('button', 'View All Sessions').click();
    await until(() => rows().length);
    check('re-opening starts on All with one page', filterOn() === 'all' && rows().length === 50);

    // Regression: a session opened from Home goes back Home.
    $('.topbar__back').click();
    await until(() => byText('button', 'View All Sessions'));
    $$('.home__recent .session-row')[0].click();
    await until(() => /#\/session\//.test(location.hash) && saveBtn());
    $('.topbar__back').click();
    await until(() => byText('button', 'View All Sessions'));
    check('session from Home: Back goes Home', location.hash === '#/' && !!byText('button', 'View All Sessions'), location.hash);

    await deleteFlow();
}
finish(run);
