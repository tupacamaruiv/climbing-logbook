// Climbing sessions: the location a new one starts with, and unnamed climbs.
// Each block names its GitHub issue.
import { check, eq, sleep, until, $, byText, finish } from './helpers.js';

const db = window.__db;
window.confirm = () => true;

const START = 'Start Climbing Session', STORED = 'lastLocation';
const homePicker = () => $('#home-location');
const picker = () => $('.session__location select');
const saveBtn = () => $('.bottom-bar .btn--bar');
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const climbsOf = (id) => db.climbs.filter(c => c.session_id === id);

function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change'));
}
async function home() {
    location.hash = '#/';
    await until(() => homePicker() && !homePicker().disabled);
    await sleep(50);   // let Home's own queries finish
}
/** Signs out and in, so the lists and Home's location are loaded again. */
async function signInAgain() {
    await home();
    byText('button', 'Sign Out').click();
    await until(() => $('#login-email'));
    await sleep(50);
    $('#login-email').value = 'test@example.com';
    $('#login-password').value = 'made-up';
    $('button[type="submit"]').click();
    await until(() => byText('button', START));
}
async function start() {
    byText('button', START).click();
    await until(() => location.hash === '#/climbing/new' && picker());
}

// #59: a new session starts at an active location that wasn't cleared.
async function startingLocation() {
    await home();
    change(homePicker(), 'Test Wall');
    change(homePicker(), '');
    await start();
    eq('#59 cleared on Home: starts without one', picker().value, '');
    await signInAgain();
    await home();
    eq('#59 cleared on Home: stays cleared after signing in again', homePicker().value, '');

    // The stored location is no longer active.
    localStorage.setItem(STORED, 'Old Gym');
    await signInAgain();
    await home();
    eq('#59 (setup) Home doesn’t offer the old location', homePicker().value, '');
    await start();
    eq('#59 no longer active: starts without one', picker().value, '');

    // The same when the session starts before the locations have loaded.
    for (const [stored, want] of [['Old Gym', ''], ['Test Wall', 'Test Wall']]) {
        localStorage.setItem(STORED, stored);
        await home();
        byText('button', 'Sign Out').click();
        await until(() => $('#login-email'));
        await sleep(50);
        location.hash = '#/climbing/new';
        await sleep(50);
        window.__delayNext = 200;   // the locations
        $('#login-email').value = 'test@example.com';
        $('#login-password').value = 'made-up';
        $('button[type="submit"]').click();
        await until(() => picker());
        check(`#59 ${stored}, still loading: (setup) not loaded yet`, picker().disabled);
        await until(() => !picker().disabled);
        eq(`#59 ${stored}, once loaded: starts at "${want}"`, picker().value, want);
    }

    // A session that has it keeps it.
    const old = db.sessions.find(s => s.session_type === 'climbing');
    old.location = 'Old Gym';
    for (const again of [false, true]) {
        if (again) await signInAgain();
        await home();
        location.hash = `#/session/${old.session_id}`;
        await until(() => picker() && !picker().disabled);
        await sleep(50);
        eq('#59 a past session keeps an inactive location', picker().value, 'Old Gym');
    }
}

finish(async () => {
    await startingLocation();
});
