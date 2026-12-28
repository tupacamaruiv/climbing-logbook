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

finish(async () => {
    await until(() => byText('button', START_CLIMBING));
    await thisDeviceOnly();
    await failedRefresh();
});
