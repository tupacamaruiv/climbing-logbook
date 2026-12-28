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

finish(async () => {
    await until(() => byText('button', START_CLIMBING));
    await thisDeviceOnly();
});
