// Saves on a slow or dropped connection: leaving, switching or typing while
// one runs, and retrying after it fails. Each block names its GitHub issue.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
const SLOW = 300;   // how long a slow save takes
const START_CLIMBING = 'Start Climbing Session', START_TRAINING = 'Start Training Session';

let asked = 0;
window.confirm = () => { asked++; return true; };

const saveBtn = () => $('.bottom-bar .btn--bar');
const addClimbBtn = () => $('.session__climbs-head button');
const logSetBtn = () => $('.training__log');
const row = (id) => db.sessions.find(s => s.session_id === id);
const setsOf = (id) => db.training.filter(t => t.session_id === id);
const climbsOf = (id) => db.climbs.filter(c => c.session_id === id);
const rating = () => Number($('.rating__btn--on')?.textContent) || null;
const rate = (n) => $$('.rating__btn')[n - 1].click();
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const openName = () => $('.training__name')?.textContent;
const exerciseRow = (name) => $$('.training__row').find(r => r.querySelector('.training__row-name').textContent === name);

function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change'));
}
function type(el, text) {
    el.value = text;
    el.dispatchEvent(new Event('input'));
}

/** Clicks with the next query made slow. */
function slowClick(el, ms = SLOW) {
    window.__delayNext = ms;
    el.click();
}

async function home() {
    location.hash = '#/';
    await until(() => byText('button', START_CLIMBING));
    await sleep(20);   // let Home's own queries finish
}
async function open(id) {
    location.hash = `#/session/${id}`;
    await until(() => location.hash === `#/session/${id}` && saveBtn() && rating() === row(id).rating);
}
async function newClimbing() {
    await home();
    byText('button', START_CLIMBING).click();
    await until(() => location.hash === '#/climbing/new' && addClimbBtn());
    change($('.session__location select'), 'Test Wall');
}
async function addExercise(name) {
    change($('.training__add select'), name);
    await until(() => openName() === name);
    await sleep(20);   // its "Last:" set
}
async function setEntry(reps, weight, target = 'entry') {
    const box = target === 'entry' ? '.training__entry' : '.set-edit';
    const value = () => Number($(`${box} span.stepper__value`).textContent) || 0;
    while (value() !== reps) $(`${box} [aria-label="${value() < reps ? 'More' : 'Fewer'} reps"]`).click();
    type($(`#weight-${target}`), String(weight));
}
/** A new training session with these exercises added; the first one's card is open. */
async function newTraining(...names) {
    await home();
    clear();
    byText('button', START_TRAINING).click();
    await until(() => location.hash === '#/training/new' && $('.training__add select:not([disabled])'));
    for (const name of [...names].reverse()) await addExercise(name);
}
async function openAddClimb() {
    addClimbBtn().click();
    await until(() => /climb\/new$/.test(location.hash) && $('#climb-grade'));
}
function fillClimb(name) {
    change($('#climb-grade'), 'V3');
    byText('.segmented__btn', 'Send').click();
    type($('#climb-name'), name);
}

const climbing = db.sessions.filter(s => s.session_type === 'climbing' && climbsOf(s.session_id).length >= 2).map(s => s.session_id);
const training = db.sessions.filter(s => s.session_type === 'training' && setsOf(s.session_id).length >= 2).map(s => s.session_id);

// #48: a slow save never writes its result onto a different session.
async function otherSession() {
    // A climbing save that fails after B is opened leaves B's own save alone.
    await newClimbing();
    window.__failNext = 'offline';
    slowClick(saveBtn());
    await sleep(20);
    const b = climbing[0];
    await open(b);
    rate(2);
    slowClick(saveBtn(), SLOW * 3);
    await until(() => /offline/.test(lastStatus()));
    check('#48 climbing: a failed save leaves the other session saving', saveBtn().disabled && saveBtn().textContent === 'Saving…', saveBtn().textContent);
    await sleep(SLOW * 3);

    await newTraining('Squat');
    window.__failNext = 'offline again';
    slowClick(saveBtn());
    await sleep(20);
    await open(training[0]);
    rate(2);
    slowClick(saveBtn(), SLOW * 3);
    await until(() => /offline again/.test(lastStatus()));
    check('#48 training: a failed save leaves the other session saving', saveBtn().disabled && saveBtn().textContent === 'Saving…', saveBtn().textContent);
    await sleep(SLOW * 3);

    // A save that works: B keeps its ID, its unsaved mark and its values.
    const [, idA, idB] = training;
    await open(idA);
    const before = { ...row(idA) };
    rate(before.rating === 9 ? 8 : 9);
    slowClick(logSetBtn());
    await sleep(20);
    await open(idB);
    rate(1);
    await sleep(SLOW + 50);
    check('#48 training: the other session can still log sets', !logSetBtn().disabled, logSetBtn().textContent);
    asked = 0;
    $('.topbar__back').click();
    await until(() => byText('button', START_CLIMBING));
    check('#48 training: the other session is still marked unsaved', asked === 1, asked);
    await open(idB);
    rate(3);
    saveBtn().click();
    await until(() => byText('button', START_CLIMBING));
    check('#48 training: the other session saves to its own row', row(idB).rating === 3 && row(idA).date === before.date && row(idA).rating !== 3,
        JSON.stringify([row(idA), row(idB)]));
}

finish(async () => {
    await until(() => byText('button', START_CLIMBING));
    await otherSession();
});
