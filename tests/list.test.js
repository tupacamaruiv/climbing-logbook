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

finish(async () => {
    await stuckShowMore();
    await showMoreDuringRefresh();
    await lateAnswer();
});
