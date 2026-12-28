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

// #60: an unnamed climb is named after its grade, also when that changes.
async function unnamedClimb() {
    const session = db.sessions.findLast(s => s.session_type === 'climbing' && climbsOf(s.session_id).length >= 2);
    const id = session.session_id;
    const [first, second] = climbsOf(id);
    first.boulder_name = 'Unnamed V5';
    first.grade = 'V5';
    second.boulder_name = 'Unnamed V5';   // typed, or kept from another grade
    second.grade = 'V2';
    const stored = (climb) => db.climbs.find(c => c.climb_id === climb.climb_id);
    const nameField = () => $('#climb-name');
    async function edit(climb) {
        await home();
        location.hash = `#/session/${id}/climb/${climb.climb_id}`;
        await until(nameField);
        clear();
    }
    async function save() {
        saveBtn().click();
        await until(lastStatus);
        await until(() => !nameField());
    }

    let asked = 0;
    window.confirm = () => { asked++; return true; };
    await edit(first);
    eq('#60 its name field is blank', nameField().value, '');
    $('.topbar__close').click();
    await until(() => !nameField());
    eq('#60 opening it isn’t a change', asked, 0);

    await edit(first);
    change($('#climb-grade'), 'V6');
    await save();
    eq('#60 a new grade: the name follows', [stored(first).boulder_name, stored(first).grade], ['Unnamed V6', 'V6']);
    check('#60 and the message says so', /^Unnamed V6 saved/.test(lastStatus()), lastStatus());

    await edit(first);
    nameField().value = 'The Arete';
    nameField().dispatchEvent(new Event('input'));
    await save();
    await edit(first);
    eq('#60 a typed name is shown', nameField().value, 'The Arete');
    change($('#climb-grade'), 'V7');
    await save();
    eq('#60 a typed name stays', [stored(first).boulder_name, stored(first).grade], ['The Arete', 'V7']);

    await edit(second);
    eq('#60 a name with another grade is shown', nameField().value, 'Unnamed V5');
    change($('#climb-grade'), 'V3');
    await save();
    eq('#60 and stays', [stored(second).boulder_name, stored(second).grade], ['Unnamed V5', 'V3']);

    // Deleting names it.
    Object.assign(stored(first), { boulder_name: 'Unnamed V7', grade: 'V7' });
    await edit(first);
    byText('button', 'Delete Climb').click();
    await until(() => $('.sheet'));
    check('#60 the delete question names it', /^Unnamed V7 \(V7\) will be deleted/.test($('.sheet__text').textContent), $('.sheet__text').textContent);
    $('.sheet .btn--danger').click();
    await until(lastStatus);
    eq('#60 so does the message', lastStatus(), 'Unnamed V7 deleted');
}

finish(async () => {
    await startingLocation();
    await unnamedClimb();
});
