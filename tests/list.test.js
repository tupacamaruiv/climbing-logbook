// All Sessions on a slow or dropped connection: Show more, refreshes, signing
// out and late saves. Each block names its GitHub issue.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
window.confirm = () => true;

// Climbing rows show their location, so this shows which session each row is.
for (const s of db.sessions) if (s.session_type === 'climbing') s.location = s.session_id;

const names = () => $$('.sessions__month .session-row__name').map(n => n.textContent);
const moreBtn = () => $('.sessions__more');
const saveBtn = () => $('.bottom-bar .btn--bar');
const filterOn = () => $('.sessions__filter[aria-pressed="true"]')?.dataset.filter;
const onLogin = () => !!$('#login-email');
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const row = (id) => db.sessions.find(s => s.session_id === id);
const listQueries = () => window.__queries.filter(q => q.table === 'sessions' && q.range).length;
const recentNames = () => $$('.home__recent .session-row__name').map(n => n.textContent);

const newestFirst = (a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)
    || b.session_id.localeCompare(a.session_id);
/** The IDs of the newest climbing sessions, as they are in the database now. */
const stored = (count) => db.sessions.filter(s => s.session_type === 'climbing').sort(newestFirst)
    .slice(0, count).map(s => s.session_id);

/** Holds the next query that `start` sends. Returns the function that lets it go. */
async function hold(start) {
    window.__release = null;
    window.__holdNext = true;
    start();
    await until(() => window.__release);
    return window.__release;
}

async function home() {
    location.hash = '#/';
    await until(() => byText('button', 'View All Sessions'));
    await sleep(50);   // let Home's own queries finish
}
/** All Sessions, showing the first 50 climbing sessions. */
async function openList() {
    await home();
    byText('button', 'View All Sessions').click();
    await until(() => $('.sessions__filter[data-filter="climbing"]'));
    $('.sessions__filter[data-filter="climbing"]').click();
    await until(() => filterOn() === 'climbing' && names().length === 50);
    clear();
}
async function openRow(id) {
    $$('.sessions__month .session-row')[names().indexOf(id)].click();
    await until(() => location.hash === `#/session/${id}` && $('.rating__btn'));
    await sleep(20);
}
const back = () => $('.topbar__back').click();
const onList = () => until(() => location.hash === '#/sessions' && moreBtn());

function setDate(date) {
    const input = $('input[type="date"]');
    input.value = date;
    input.dispatchEvent(new Event('change'));
}
async function deleteOnScreen() {
    byText('button', 'Delete Session').click();
    await until(() => $('.sheet .btn--danger'));
    $('.sheet .btn--danger').click();
}

// #66: a refresh that replaces Show more and then fails leaves the button usable.
async function stuckShowMore() {
    await openList();
    const id = names()[3];
    const releaseMore = await hold(() => moreBtn().click());
    check('#66 Show more is loading', moreBtn().disabled);
    await openRow(id);
    window.__failNext = 'offline';
    back();
    await onList();
    await until(() => /offline/.test(lastStatus()));
    check('#66 after the failed refresh, Show more can be tapped', !moreBtn().disabled && moreBtn().textContent === 'Show more', moreBtn().textContent);
    releaseMore();
    await sleep(50);
    moreBtn().click();
    await until(() => names().length === 100);
    eq('#66 and it loads the next page', names(), stored(100));
}

// #67: Show more during or after a refresh neither skips a session nor keeps a deleted one.
async function showMoreDuringRefresh() {
    await openList();
    let gone = names()[3];
    await openRow(gone);
    let releaseDelete = await hold(deleteOnScreen);
    const releaseRefresh = await hold(releaseDelete);
    await onList();
    check('#67 (setup) the deleted session is still listed', names().includes(gone));
    moreBtn().click();
    await sleep(50);
    releaseRefresh();
    await until(() => names().length > 90);
    await sleep(50);
    eq('#67 during a refresh: the first 100 sessions, none skipped', names(), stored(100));
    check('#67 during a refresh: the button is back', !moreBtn().disabled);

    // The same when the refresh failed.
    await openList();
    gone = names()[3];
    await openRow(gone);
    releaseDelete = await hold(deleteOnScreen);
    window.__failNext = 'offline';   // for the refresh
    releaseDelete();
    await onList();
    await until(() => /offline/.test(lastStatus()));
    check('#67 (setup) after the failed refresh it is still listed', names().includes(gone));
    moreBtn().click();
    await until(() => names().length > 90);
    eq('#67 after a failed refresh: the first 100 sessions, none skipped', names(), stored(100));

    // Without a refresh, Show more still asks only for the next page.
    moreBtn().click();
    await until(() => names().length === 150);
    eq('#67 otherwise only the next page is fetched', window.__queries.at(-1).range, [100, 150]);

    // A refresh that replaces Show more brings its page too.
    await openList();
    const id = names()[3];
    const releaseMore = await hold(() => moreBtn().click());
    await openRow(id);
    back();
    await onList();
    await until(() => names().length === 100);
    releaseMore();
    await sleep(50);
    eq('#67 a refresh that replaces Show more loads its page', names(), stored(100));
}

// #74: an answer that arrives after sign-out isn't stored.
async function lateAnswer() {
    for (const [what, start] of [
        ['first page', () => $('.sessions__filter[data-filter="all"]').click()],
        ['Show more', () => moreBtn().click()],
    ]) {
        await openList();
        const release = await hold(start);
        window.__auth.signOut();   // as when it ends in another tab
        await until(onLogin);
        release();
        await sleep(50);
        $('#login-email').value = 'test@example.com';
        $('#login-password').value = 'made-up';
        $('button[type="submit"]').click();
        await until(() => names().length);
        check(`#74 ${what}: signing back in starts on All`, filterOn() === 'all', filterOn());
        check(`#74 ${what}: with one page`, names().length === 50, names().length);
    }
}

// #89: a save or delete that finishes after you left shows on the list, and on Home.
async function lateSave() {
    // Save Changes with a new date, from the list.
    await openList();
    let id = names()[10];
    await openRow(id);
    setDate('2026-12-24');
    let release = await hold(() => saveBtn().click());
    back();
    await onList();
    await sleep(50);
    check('#89 (setup) the list came back with the old date', names()[0] !== id && names().includes(id));
    release();
    await until(() => names()[0] === id);
    eq('#89 save: the list shows the new date', names(), stored(50));
    check('#89 save: says Session saved', /Session saved/.test(lastStatus()), lastStatus());

    // A delete.
    id = names()[5];
    await openRow(id);
    release = await hold(deleteOnScreen);
    location.hash = '#/sessions';
    await onList();
    await sleep(50);
    check('#89 (setup) the session is still listed', names().includes(id));
    release();
    await until(() => !names().includes(id));
    eq('#89 delete: the list no longer has it', names(), stored(50));

    // A training session's new date.
    $('.sessions__filter[data-filter="training"]').click();
    await until(() => filterOn() === 'training' && names().length === 50);
    const dates = () => $$('.sessions__month .session-row').map(r => r.textContent);
    const before = dates();
    $$('.sessions__month .session-row')[4].click();
    await until(() => $('.training'));
    await sleep(50);
    setDate('2026-12-25');
    await sleep(50);   // its "Last:" set
    release = await hold(() => saveBtn().click());
    back();
    await onList();
    await sleep(50);
    eq('#89 (setup) the training list came back unchanged', dates(), before);
    release();
    await until(() => dates()[0] !== before[0]);
    check('#89 training: the list shows the new date', /25/.test(dates()[0]), dates()[0]);

    // A save that finishes while Show more runs doesn't lose the page asked for.
    await openList();
    id = names()[10];
    await openRow(id);
    setDate('2026-12-26');
    release = await hold(() => saveBtn().click());
    back();
    await onList();
    await sleep(50);
    const releaseMore = await hold(() => moreBtn().click());
    release();
    await until(() => names().length === 100);
    releaseMore();
    await sleep(50);
    eq('#89 during Show more: 100 sessions with the new date', names(), stored(100));

    // Home's Recent Sessions.
    await home();
    id = stored(20).at(-1);
    location.hash = `#/session/${id}`;
    await until(() => location.hash === `#/session/${id}` && $('.rating__btn'));
    await sleep(50);
    setDate('2026-12-27');
    release = await hold(() => saveBtn().click());
    await home();
    check('#89 (setup) Home came back without it', !recentNames().includes(id));
    release();
    await until(() => recentNames()[0] === id);
    check('#89 Home: Recent Sessions shows the new date', recentNames()[0] === id, recentNames().join());

    // A save that fails changes nothing, so nothing is reloaded.
    await openList();
    await openRow(names()[2]);
    setDate('2026-12-28');
    window.__failNext = 'offline';
    release = await hold(() => saveBtn().click());
    back();
    await onList();
    await sleep(50);
    const queries = listQueries();
    release();
    await until(() => /offline/.test(lastStatus()));
    await sleep(50);
    check('#89 a failed save: its error stays, no reload', /offline/.test(lastStatus()) && listQueries() === queries, lastStatus());
}

finish(async () => {
    await stuckShowMore();
    await showMoreDuringRefresh();
    await lateAnswer();
    await lateSave();
});
