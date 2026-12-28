// Signing out, an expired sign-in and a dropped connection. Each block names its
// GitHub issue. fake-supabase.js explains window.__token.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
const START_CLIMBING = 'Start Climbing Session', START_TRAINING = 'Start Training Session';
window.confirm = () => true;

const saveBtn = () => $('.bottom-bar .btn--bar');
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const tryAgain = () => byText('button', 'Try Again') || byText('button', 'Try again');
const onLogin = () => !!$('#login-email');
const row = (id) => db.sessions.find(s => s.session_id === id);
const setsOf = (id) => db.training.filter(t => t.session_id === id);
const climbsOf = (id) => db.climbs.filter(c => c.session_id === id);
const withRows = (type, rowsOf) => db.sessions.filter(s => s.session_type === type && rowsOf(s.session_id).length >= 2).map(s => s.session_id);
const climbing = withRows('climbing', climbsOf), training = withRows('training', setsOf);

function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change'));
}

async function home() {
    location.hash = '#/';
    await until(() => byText('button', START_CLIMBING));
    await sleep(50);   // let Home's own queries finish
}
async function open(id) {
    location.hash = `#/session/${id}`;
    await until(() => location.hash === `#/session/${id}` && saveBtn());
    await sleep(50);
    clear();
}
async function signIn() {
    $('#login-email').value = 'test@example.com';
    $('#login-password').value = 'made-up';
    $('button[type="submit"]').click();
    await until(() => !onLogin());
    await sleep(50);
}
/** The connection comes back. */
const reconnect = () => { window.__token = 'renewable'; };

// #77: signing out affects only this device.
async function thisDeviceOnly() {
    await home();
    byText('button', 'Sign Out').click();
    await until(onLogin);
    eq('#77 Sign Out signs out this device only', window.__signOuts, ['local']);
    await signIn();

    window.__failNext = 'JWT expired';
    byText('button', 'View All Sessions').click();
    await until(onLogin);
    eq('#77 so does an expired sign-in', window.__signOuts, ['local', 'local']);
    await signIn();
}

// #55: when the sign-in can't be renewed, nothing is sent as a visitor and nothing looks empty.
async function failedRefresh() {
    const visitors = () => window.__queries.filter(q => q.visitor);
    const connection = /Can’t connect/;

    await home();
    window.__token = 'offline';
    clear();
    byText('button', 'View All Sessions').click();
    await until(tryAgain);
    check('#55 All Sessions: shows an error, not an empty list', !!tryAgain() && !$('.empty'), $('.screen__body').textContent);
    check('#55 All Sessions: says it can’t connect', connection.test(lastStatus()), lastStatus());
    reconnect();
    tryAgain().click();
    await until(() => $('.session-row'));
    check('#55 All Sessions: Try Again works as soon as the connection is back', !!$('.session-row'));

    window.__token = 'offline';
    location.hash = `#/session/${climbing[0]}`;
    await until(() => tryAgain() || /exist/.test($('.empty')?.textContent));
    check('#55 a session: shows a connection error, not that it’s gone', connection.test($('.error-text')?.textContent), $('.screen__body').textContent);
    reconnect();
    tryAgain()?.click();
    await until(saveBtn);
    check('#55 a session: Try again opens it', !!saveBtn());

    // Writes: every kind fails with the connection error, and the sign-in and draft are kept.
    window.__token = 'offline';
    $$('.rating__btn').find(b => b.getAttribute('aria-pressed') !== 'true').click();
    const rating = Number($('.rating__btn--on').textContent);
    clear();
    saveBtn().click();
    await until(lastStatus);
    check('#55 Save Changes: says it can’t connect', connection.test(lastStatus()), lastStatus());
    check('#55 Save Changes: still signed in, with the change on screen', !onLogin() && Number($('.rating__btn--on')?.textContent) === rating);
    reconnect();
    saveBtn().click();
    await until(() => row(climbing[0]).rating === rating);
    eq('#55 Save Changes: works when tapped again', row(climbing[0]).rating, rating);

    // Lists that failed to load aren't kept as empty ones.
    await home();
    byText('button', 'Sign Out').click();
    await until(onLogin);
    await signIn();
    await home();
    window.__token = 'offline';
    byText('button', START_TRAINING).click();
    await until(() => $('.training'));
    await sleep(80);
    reconnect();
    await home();
    byText('button', START_TRAINING).click();
    await until(() => $('.training__add option[value="Squat"]'));
    check('#55 Add Exercise isn’t left empty', !!$('.training__add option[value="Squat"]'));

    // A sign-in that really ended goes to the login screen and keeps the draft.
    $$('.rating__btn')[6].click();
    window.__token = 'rejected';
    saveBtn().click();
    await until(onLogin);
    await sleep(50);
    check('#55 a sign-in that has ended goes to the login screen', /expired/.test($('.error-text')?.textContent), $('#app').textContent);
    await signIn();
    check('#55 and signing in again brings back the draft', $('.rating__btn--on')?.textContent === '7', location.hash);

    eq('#55 no query was ever sent without a sign-in', visitors(), []);
    await home();
}

// #76: at startup, no connection isn't the same as signed out.
async function startup() {
    /** The app in a frame, started with this stored sign-in. */
    async function start(token) {
        $('iframe')?.remove();
        const frame = document.createElement('iframe');
        frame.src = `app.html?token=${token}`;
        document.body.append(frame);
        await new Promise(r => frame.addEventListener('load', r));
        const page = {
            win: frame.contentWindow,
            text: () => frame.contentDocument.querySelector('#app').textContent,
            find: (s) => frame.contentDocument.querySelector(s),
            button: (text) => [...frame.contentDocument.querySelectorAll('button')].find(b => b.textContent === text),
        };
        await until(() => !/^Loading/.test(page.text()));
        await sleep(100);
        return page;
    }

    let page = await start('offline');
    check('#76 no connection: says so, without the login form', /Can’t connect/.test(page.text()) && !page.find('#login-email'), page.text());
    page.button('Try Again')?.click();
    check('#76 Try Again shows it’s working', page.button('Connecting…')?.disabled, page.text());
    await sleep(100);
    check('#76 still no connection: Try Again comes back', !!page.button('Try Again') && !page.find('#login-email'), page.text());
    page.win.__token = 'renewable';
    page.button('Try Again')?.click();
    await until(() => page.find('.session-row'));
    check('#76 connection back: Try Again opens the logbook', !!page.find('.session-row'), page.text());

    // supabase-js also tries by itself; when that works the app opens without a tap.
    page = await start('offline');
    page.win.__token = 'renewable';
    page.win.__auth.lastRefreshFailure = null;
    page.win.__auth.getSession();
    await until(() => page.find('.session-row'));
    check('#76 connection back: opens by itself', !!page.find('.session-row'), page.text());

    page = await start('offline');
    page.win.__token = 'rejected';
    page.button('Try Again')?.click();
    await until(() => page.find('#login-email'));
    check('#76 the sign-in turns out to have ended: login form', !!page.find('#login-email'), page.text());

    for (const token of ['none', 'rejected']) {
        page = await start(token);
        check(`#76 really signed out (${token}): login form`, !!page.find('#login-email') && !/connect/.test(page.text()), page.text());
    }
    page = await start('renewable');
    check('#76 expired but renewed: opens as usual', !!page.find('.session-row'), page.text());
    $('iframe').remove();

    // Losing the connection later, with a session open, never shows the login form.
    await open(climbing[1]);
    window.__token = 'offline';
    await window.__auth.getSession();
    await sleep(50);
    check('#76 connection lost later: the session stays open', !onLogin() && !!saveBtn());
    reconnect();
    window.__auth.lastRefreshFailure = null;
}

// #54: "deleted" is only said when the row is gone.
async function deletes() {
    const confirmBtn = () => $('.sheet .btn--danger') || $$('.sheet button').find(b => /^Delete/.test(b.textContent));
    async function openClimb(id) {
        await open(id);
        $('.climb-row').click();
        await until(() => byText('button', 'Delete Climb'));
    }
    async function openSet(id) {
        await open(id);
        $('.set-row').click();
        await until(() => byText('button', 'Delete Set'));
    }
    const kinds = [
        { what: 'session', label: 'Delete Session', ids: climbing.slice(2, 5), open, count: () => db.sessions.length },
        { what: 'training session', label: 'Delete Session', ids: training.slice(0, 3), open, count: () => db.sessions.length },
        { what: 'climb', label: 'Delete Climb', ids: climbing.slice(5, 8), open: openClimb, count: () => db.climbs.length },
        { what: 'set', label: 'Delete Set', ids: training.slice(3, 6), open: openSet, count: () => db.training.length },
    ];
    for (const { what, label, ids, open, count } of kinds) {
        const tapDelete = async () => {
            clear();
            byText('button', label).click();
            await until(confirmBtn);
            confirmBtn().click();
            await until(lastStatus);
            await sleep(50);
        };

        // No connection, then a delete that matches nothing though the row is there.
        await open(ids[0]);
        const where = location.hash, before = count();
        for (const [why, setUp, tearDown] of [
            ['no connection', () => { window.__token = 'offline'; }, reconnect],
            ['nothing deleted', () => { window.__denyDelete = true; }, () => { window.__denyDelete = false; }],
        ]) {
            setUp();
            await tapDelete();
            tearDown();
            check(`#54 ${what}, ${why}: says it couldn’t delete`, /Couldn’t delete/.test(lastStatus()) && count() === before, lastStatus());
            check(`#54 ${what}, ${why}: stays there to try again`, location.hash === where && !!byText('button', label) && !$('.sheet'), location.hash);
        }
        await tapDelete();
        check(`#54 ${what}: trying again deletes it`, / deleted$/.test(lastStatus()) && count() < before, lastStatus());

        // The delete worked but its reply was lost: trying again finds it gone.
        await open(ids[1]);
        const n = count();
        window.__loseReplyNext = true;
        await tapDelete();
        check(`#54 ${what}, lost reply: shows an error`, /Couldn’t delete/.test(lastStatus()) && count() < n, lastStatus());
        await tapDelete();
        check(`#54 ${what}, lost reply: trying again says it’s deleted`, / deleted$/.test(lastStatus()), lastStatus());
    }
    await home();
}

// #65: every failed load on Home and in the pickers says so and can be tried again.
async function retryLoads() {
    const text = () => $('.screen__body').textContent;

    // Home, with nothing loaded yet.
    await home();
    byText('button', 'Sign Out').click();
    await until(onLogin);
    await signInOffline();
    check('#65 Home: says sessions and locations failed', /Couldn’t load sessions/.test(text()) && /Couldn’t load locations/.test(text()) && !/Loading/.test(text()), text());
    reconnect();
    tryAgain()?.click();
    await until(() => $('.session-row') && !$('#home-location').disabled);
    check('#65 Home: one Try Again loads both', !!$('.session-row') && !$('#home-location').disabled && !tryAgain(), text());

    // Home again, when only refreshing Recent Sessions fails.
    await open(climbing[8]);
    window.__failNext = 'timeout';
    await home();
    check('#65 Home refresh: keeps the sessions and offers Try Again', !!$('.session-row') && !!tryAgain(), text());
    tryAgain()?.click();
    await until(() => !tryAgain());
    await sleep(50);
    check('#65 Home refresh: Try Again clears the error', !!$('.session-row') && !tryAgain(), text());

    // The location picker of a climbing session.
    await home();
    await forgetLists(START_CLIMBING);
    check('#65 climbing: says locations failed', /Couldn’t load locations/.test(text()) && !/Loading/.test(text()), text());
    reconnect();
    tryAgain()?.click();
    await until(() => $('.session__location option[value="Test Wall"]'));
    check('#65 climbing: Try Again fills the picker', !!$('.session__location option[value="Test Wall"]') && !tryAgain(), text());

    // The exercise picker of a training session, keeping what was entered.
    await home();
    await forgetLists(START_TRAINING);
    check('#65 training: says exercises failed', /Couldn’t load exercises/.test(text()) && !/Loading/.test(text()), text());
    $$('.rating__btn')[4].click();
    reconnect();
    tryAgain()?.click();
    await until(() => $('.training__add option[value="Squat"]'));
    check('#65 training: Try Again fills Add Exercise', !!$('.training__add option[value="Squat"]') && !tryAgain(), text());
    check('#65 training: the rating is kept', $('.rating__btn--on')?.textContent === '5');
    await home();

    /** Signs in, and the connection drops right after. */
    async function signInOffline() {
        $('#login-email').value = 'test@example.com';
        $('#login-password').value = 'made-up';
        $('button[type="submit"]').click();
        window.__token = 'offline';
        await until(() => !onLogin());
        await sleep(150);
    }
    /** Signs out and in without a connection, then starts a session. */
    async function forgetLists(start) {
        byText('button', 'Sign Out').click();
        await until(onLogin);
        await signInOffline();
        byText('button', start).click();
        await until(() => saveBtn());
        await sleep(100);
    }
}

// #91: without a connection, the message matches whether this device was signed out.
async function signOutOffline() {
    const signOut = async () => {
        clear();
        byText('button', 'Sign Out').click();
        await until(lastStatus);
        await sleep(50);
    };

    // The sign-in still works: supabase-js removes it, but reports an error.
    await home();
    window.__signOutOffline = true;
    await signOut();
    check('#91 valid sign-in: signed out, and says so', onLogin() && lastStatus() === 'Signed out', lastStatus());
    window.__signOutOffline = false;
    await signIn();

    // It has expired and can't be renewed: supabase-js keeps it.
    await home();
    window.__token = 'offline';
    await signOut();
    check('#91 expired sign-in: still signed in, and says so', !onLogin() && /Can’t connect.*still signed in/.test(lastStatus()), lastStatus());
    reconnect();
    await signOut();
    check('#91 connection back: Sign Out works right away', onLogin() && lastStatus() === 'Signed out', lastStatus());
    await signIn();

    // The server says it has ended: it's gone from this device.
    await home();
    window.__token = 'rejected';
    await signOut();
    check('#91 a sign-in that has ended: signed out, and says so', onLogin() && lastStatus() === 'Signed out', lastStatus());
    await signIn();
}

finish(async () => {
    await until(() => byText('button', START_CLIMBING));
    await thisDeviceOnly();
    await failedRefresh();
    await startup();
    await deletes();
    await retryLoads();
    await signOutOffline();
});
