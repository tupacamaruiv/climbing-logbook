// Training sessions: moving sets to a new date, set edits and the next set's
// steppers. Each block names its GitHub issue.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;

let asked = 0, answer = true;
window.confirm = () => { asked++; return answer; };

const saveBtn = () => $('.bottom-bar .btn--bar');
const logSetBtn = () => $('.training__log');
const doneBtn = () => byText('.set-edit button', 'Done');
const row = (id) => db.sessions.find(s => s.session_id === id);
const setsOf = (id) => db.training.filter(t => t.session_id === id);
const setDates = (id) => [...new Set(setsOf(id).map(t => t.date))];
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const openName = () => $('.training__name')?.textContent;
const reps = (box = '.training__entry') => $(`${box} span.stepper__value`)?.textContent;
/** The next set's reps and weight, as shown. */
const nextSet = () => [reps(), $('#weight-entry')?.value];
const minus = (target) => $(`${target === 'entry' ? '.training__entry' : '.set-edit'} [aria-label="1 lb less"]`);
const moves = () => window.__writes.filter(w => w.table === 'training' && w.op === 'update' && w.patch.date).length;
const training = db.sessions.filter(s => s.session_type === 'training' && setsOf(s.session_id).length >= 2).map(s => s.session_id);

function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change'));
}
function type(el, text) {
    el.value = text;
    el.dispatchEvent(new Event('input'));
}

async function home() {
    location.hash = '#/';
    await until(() => byText('button', 'Start Training Session'));
    await sleep(50);   // let Home's own queries finish
    clear();
}
async function open(id) {
    location.hash = `#/session/${id}`;
    await until(() => location.hash === `#/session/${id}` && $('.training'));
    await sleep(50);
}
async function setDate(date) {
    change($('input[type="date"]'), date);
    await sleep(50);   // its "Last:" set
}
async function save() {
    clear();
    saveBtn().click();
    await until(() => lastStatus() && !byText('.bottom-bar button', 'Saving…'));
    await sleep(50);
}
/** Makes the query after the next one fail: the save works, then moving its sets doesn't. */
async function saveWithoutMove({ replyLost = false } = {}) {
    window.__release = null;
    window.__holdNext = true;
    clear();
    saveBtn().click();
    await until(() => window.__release);
    if (replyLost) window.__loseReplyNext = true;
    else window.__failNext = 'offline';
    window.__release();
    await until(() => /offline|Failed to fetch/.test(lastStatus()));
    await sleep(50);
}
async function addExercise(name) {
    change($('.training__add select'), name);
    await until(() => openName() === name);
    await sleep(50);   // its "Last:" set
}
async function newTraining(name) {
    await home();
    byText('button', 'Start Training Session').click();
    await until(() => location.hash === '#/training/new' && $('.training__add select:not([disabled])'));
    await addExercise(name);
}
async function setEntry(count, weight, target = 'entry') {
    const box = target === 'entry' ? '.training__entry' : '.set-edit';
    const value = () => Number(reps(box)) || 0;
    while (value() !== count) $(`${box} [aria-label="${value() < count ? 'More' : 'Fewer'} reps"]`).click();
    type($(`#weight-${target}`), String(weight));
}
async function logSet(count, weight) {
    if (count) await setEntry(count, weight);
    clear();
    logSetBtn().click();
    await until(() => /logged/.test(lastStatus()));
}
async function done() {
    doneBtn().click();
    await until(() => !$('.set-edit'));
}
async function deleteFirstSet() {
    $('.set-row').click();
    byText('.set-edit button', 'Delete Set').click();
    await until(() => $('.sheet .btn--danger'));
    clear();
    $('.sheet .btn--danger').click();
    await until(() => /Set deleted/.test(lastStatus()));
}

// #56: sets left on the old date by a failed move are moved by the next save.
async function failedMove() {
    // After leaving and opening it again.
    let id = training[0], old = row(id).date;
    await open(id);
    await setDate('2025-03-03');
    await saveWithoutMove();
    eq('#56 (setup) the session moved, its sets did not', [row(id).date, setDates(id)], ['2025-03-03', [old]]);
    await home();
    await open(id);
    await save();
    eq('#56 opened again and saved: the sets are moved', setDates(id), ['2025-03-03']);

    // If the repair fails too, the session counts as unsaved, and Log Set still works.
    id = training[1]; old = row(id).date;
    await open(id);
    await setDate('2025-04-04');
    await saveWithoutMove();
    await home();
    await open(id);
    await saveWithoutMove();
    asked = 0; answer = false;
    $('.topbar__back').click();
    await sleep(50);
    check('#56 a failed repair: leaving asks first', asked === 1 && location.hash === `#/session/${id}`, `${asked} ${location.hash}`);
    answer = true;
    await logSet();
    eq('#56 a failed repair: Log Set repairs it', setDates(id), ['2025-04-04']);

    // The sets moved but the reply was lost, then the old date was chosen again.
    await home();
    id = training[2]; old = row(id).date;
    await open(id);
    await setDate('2025-05-05');
    await saveWithoutMove({ replyLost: true });
    eq('#56 (setup) the sets moved', setDates(id), ['2025-05-05']);
    await setDate(old);
    await save();
    eq('#56 back to the old date after a lost reply: the sets follow', [row(id).date, setDates(id)], [old, [old]]);

    // Nothing to move: nothing is sent.
    await home();
    await open(training[3]);
    const before = moves();
    await save();
    eq('#56 same date: no move is sent', moves() - before, 0);
}

// #57: Add Exercise asks before discarding a changed set edit.
async function addExerciseWhileEditing() {
    await newTraining('Squat');
    await logSet(5, 120);
    const id = db.sessions.at(-1).session_id;
    $('.set-row').click();
    type($('#weight-edit'), '125');
    asked = 0; answer = false;
    change($('.training__add select'), 'Deadlift');
    await sleep(50);
    eq('#57 asks first', asked, 1);
    eq('#57 cancelling keeps the edit', [openName(), $('#weight-edit')?.value], ['Squat', '125']);
    check('#57 cancelling doesn’t add the exercise', !$$('.training__row, .training__name').some(r => /Deadlift/.test(r.textContent)));
    eq('#57 cancelling resets the list, so it can be picked again', $('.training__add select').value, '');
    answer = true;
    change($('.training__add select'), 'Deadlift');
    await sleep(50);
    eq('#57 saying yes adds it', [asked, openName(), setsOf(id)[0].weight], [2, 'Deadlift', 120]);

    // An unchanged edit doesn't ask.
    $('.training__row').click();
    $('.set-row').click();
    asked = 0;
    change($('.training__add select'), 'Bench Press');
    await sleep(50);
    eq('#57 an unchanged edit doesn’t ask', [asked, openName()], [0, 'Bench Press']);
}

// #62: the weight's minus button follows what's typed.
async function minusAfterTyping() {
    await newTraining('Squat');
    type($('#weight-entry'), '');
    $('.training__entry [aria-label="More reps"]').click();   // draws the screen with a blank weight
    check('#62 blank: minus is off', minus('entry').disabled);
    type($('#weight-entry'), '100');
    check('#62 typed: minus is on', !minus('entry').disabled);
    minus('entry').click();
    eq('#62 and it works', $('#weight-entry').value, '99');
    type($('#weight-entry'), '0');
    check('#62 typed 0: minus is off', minus('entry').disabled);
    type($('#weight-entry'), '100');
    await logSet();
    $('.set-row').click();
    type($('#weight-edit'), '');
    $('.set-edit [aria-label="More reps"]').click();
    check('#62 editing, blank: minus is off', minus('edit').disabled);
    type($('#weight-edit'), '50');
    minus('edit').click();
    eq('#62 editing: minus works after typing', $('#weight-edit').value, '49');
    await done();
}

// #70: after an exercise's only set is deleted, the next one starts from "Last:".
async function deleteOnlySet() {
    await newTraining('Squat');
    const last = nextSet();
    check('#70 (setup) starts from the "Last:" set', Number(last[0]) > 0 && Number(last[1]) > 0, last.join());
    await logSet(9, 300);
    await deleteFirstSet();
    eq('#70 the steppers start from "Last:" again', nextSet(), last);
    check('#70 its "Last:" line is shown', $('.training__last')?.textContent.includes(`${last[0]} @ ${last[1]} lb`), $('.training__last')?.textContent);

    // With other sets left, it follows the last one of them.
    await logSet(6, 200);
    await logSet(7, 210);
    await deleteFirstSet();
    eq('#70 with a set left: starts from that one', nextSet(), ['7', '210']);
}

// #71: values entered for the next set survive correcting or deleting another one.
async function keepNextSet() {
    await newTraining('Squat');
    await logSet(5, 120);
    await setEntry(6, 130);
    $('.set-row').click();
    await setEntry(4, 120, 'edit');
    await done();
    eq('#71 values entered survive an edit', nextSet(), ['6', '130']);
    $('.set-row').click();
    await done();
    eq('#71 and an edit that changed nothing', nextSet(), ['6', '130']);

    // Once logged they're the last set, not values for the next one.
    await logSet();
    $$('.set-row')[1].click();
    await setEntry(8, 140, 'edit');
    await done();
    eq('#71 untouched steppers follow the last set', nextSet(), ['8', '140']);

    await setEntry(9, 150);
    await deleteFirstSet();
    eq('#71 values entered survive a delete', nextSet(), ['9', '150']);

    // Changed while the set before is still being logged.
    window.__delayNext = 200;
    clear();
    logSetBtn().click();
    await setEntry(10, 160);
    await until(() => /logged/.test(lastStatus()));
    $('.set-row').click();
    await setEntry(3, 100, 'edit');
    await done();
    eq('#71 values entered while logging survive too', nextSet(), ['10', '160']);
}

finish(async () => {
    await failedMove();
    await addExerciseWhileEditing();
    await minusAfterTyping();
    await deleteOnlySet();
    await keepNextSet();
});
