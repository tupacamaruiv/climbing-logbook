// #61: typing goes on while the screen updates by itself. A phone's keyboard
// closes when its text box is replaced, so the box has to stay the same element.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
window.confirm = () => true;

const saveBtn = () => $('.bottom-bar .btn--bar');
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const setsOf = (id) => db.training.filter(t => t.session_id === id);
const climbsOf = (id) => db.climbs.filter(c => c.session_id === id);
const climbing = db.sessions.find(s => s.session_type === 'climbing' && climbsOf(s.session_id).length >= 2).session_id;

function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change'));
}
/** Types at the cursor. */
function type(el, text) {
    el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function home() {
    location.hash = '#/';
    await until(() => byText('button', 'Start Climbing Session'));
    await sleep(50);   // let Home's own queries finish
    clear();
}
/** Holds the next query that `start` sends. Returns the function that lets it go. */
async function hold(start) {
    window.__release = null;
    window.__holdNext = true;
    start();
    await until(() => window.__release);
    return window.__release;
}

/** Types in the middle of the box, lets `update` happen, and types on. */
async function typeThrough(what, id, update, happened, words = ['one two', 'X', 'Y']) {
    const box = $(id);
    const [text, a, b] = words;
    const at = Math.ceil(text.length / 2);
    box.focus();
    box.select();
    type(box, text);
    box.setSelectionRange(at, at);
    type(box, a);
    const before = saveBtn();
    update();
    await until(happened);
    await sleep(50);
    check(`#61 ${what}: (setup) the screen was updated`, happened() && saveBtn() !== before);
    check(`#61 ${what}: the text box stays, with the cursor`, $(id) === box && document.activeElement === box
        && box.selectionStart === at + 1 && box.selectionEnd === at + 1, `${$(id) === box} ${document.activeElement?.id} ${box.selectionStart}`);
    type(document.activeElement === box ? box : $(id), b);
    return text.slice(0, at) + a + b + text.slice(at);
}

async function lists() {
    // Training Notes while the exercises arrive.
    await home();
    let release = await hold(() => byText('button', 'Start Training Session').click());
    await until(() => $('#training-notes'));
    let want = await typeThrough('exercises arrive', '#training-notes', release, () => !$('.training__add select').disabled);
    saveBtn().click();
    await until(lastStatus);
    eq('#61 exercises arrive: all of it is saved', db.sessions.at(-1).notes, want);

    // Session Notes while the locations arrive, and then a save finishes.
    await home();
    byText('button', 'Sign Out').click();
    await until(() => $('#login-email'));
    location.hash = '#/climbing/new';
    await sleep(50);
    $('#login-email').value = 'test@example.com';
    $('#login-password').value = 'made-up';
    release = await hold(() => $('button[type="submit"]').click());
    await until(() => $('#session-notes'));
    await typeThrough('locations arrive', '#session-notes', release, () => !$('.session__location select').disabled);
    change($('.session__location select'), 'Test Wall');
    clear();
    release = await hold(() => saveBtn().click());
    want = await typeThrough('a save finishes', '#session-notes', release, () => /not the changes/.test(lastStatus()));
    clear();
    saveBtn().click();
    await until(() => /saved|logged/.test(lastStatus()));
    eq('#61 a save finishes: what was typed can be saved', db.sessions.at(-1).notes, want);
}

async function weights() {
    await home();
    byText('button', 'Start Training Session').click();
    await until(() => $('.training__add select:not([disabled])'));

    // The weight while "Last:" arrives.
    let release = await hold(() => change($('.training__add select'), 'Squat'));
    await until(() => $('#weight-entry'));
    await typeThrough('"Last:" arrives', '#weight-entry', release, () => $('.training__last'), ['10', '2', '5']);
    eq('#61 "Last:" arrives: the weight is what was typed', $('#weight-entry').value, '1250');
    type($('#weight-entry'), '');
    $('#weight-entry').select();
    type($('#weight-entry'), '0');
    check('#61 the box works the new minus button', $('.training__entry [aria-label="1 lb less"]').disabled);
    $('#weight-entry').select();
    type($('#weight-entry'), '100');
    check('#61 and turns it on again', !$('.training__entry [aria-label="1 lb less"]').disabled);

    // Tapping a button ends the typing: the keyboard closes, as before.
    $('#weight-entry').focus();
    $('.training__entry [aria-label="1 lb more"]').click();
    check('#61 tapping a button ends the typing', document.activeElement !== $('#weight-entry'), document.activeElement?.id);
    eq('#61 and the button works', $('#weight-entry').value, '101');

    // Focused but not typed in: it still gets the values that arrive.
    release = await hold(() => change($('.training__add select'), 'Deadlift'));
    await until(() => $('.training__name')?.textContent === 'Deadlift');
    const box = $('#weight-entry');
    box.focus();
    release();
    await until(() => $('.training__last'));
    check('#61 a box not typed in gets the last weight', $('#weight-entry') === box && Number(box.value) > 0, box.value);

    // The next weight while a set is being logged.
    clear();
    release = await hold(() => $('.training__log').click());
    const count = window.__writes.length;
    await typeThrough('a set is logged', '#weight-entry', release, () => /logged/.test(lastStatus()), ['10', '2', '5']);
    check('#61 (setup) it was logged', window.__writes.length > count);
    eq('#61 a set is logged: the next weight is kept', $('#weight-entry').value, '1250');
}

async function climbForm() {
    await home();
    location.hash = `#/session/${climbing}`;
    await until(() => $('.climb-row'));
    $('.climb-row').click();
    await until(() => $('#climb-name'));
    for (const id of ['#climb-notes', '#climb-name']) {
        clear();
        change($('#climb-grade'), $('#climb-grade').value === 'V4' ? 'V5' : 'V4');
        const release = await hold(() => saveBtn().click());
        await typeThrough(`a climb is saved, ${id}`, id, release, () => /not the changes/.test(lastStatus()));
    }
    saveBtn().click();
    await until(() => !$('#climb-name'));
    eq('#61 a climb is saved: what was typed can be saved', [climbsOf(climbing)[0].boulder_name, climbsOf(climbing)[0].notes], ['one XYtwo', 'one XYtwo']);
}

async function tokenRefresh() {
    await home();
    location.hash = `#/session/${climbing}`;
    await until(() => $('#session-notes'));
    await sleep(50);
    const [button, box] = [saveBtn(), $('#session-notes')];
    box.focus();
    window.__token = 'renewable';
    await window.__auth.getSession();
    await sleep(50);
    check('#61 a token refresh changes nothing on screen', window.__token === 'valid' && saveBtn() === button && $('#session-notes') === box && document.activeElement === box);

    // Real changes of the sign-in still show.
    window.__auth.signOut();
    await until(() => $('#login-email'));
    check('#61 signing out still shows the login form', !!$('#login-email'));
}

finish(async () => {
    await lists();
    await weights();
    await climbForm();
    await tokenRefresh();
});
