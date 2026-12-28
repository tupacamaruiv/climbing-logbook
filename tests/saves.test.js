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

// #49 (and #48 for climbing): a save, log or delete that finishes after you left the screen doesn't navigate.
async function leftTheScreen() {
    // A new session's Add Climb, then B is opened: once loaded, and while still loading.
    for (const loading of [false, true]) {
        const what = loading ? 'a session still loading' : 'another session';
        const b = climbing[loading ? 2 : 1];
        await newClimbing();
        const count = db.sessions.length;
        slowClick(addClimbBtn());
        await sleep(20);
        if (loading) window.__delayNext = SLOW * 2;
        location.hash = `#/session/${b}`;
        await sleep(SLOW * 3);
        check(`#49 first Add Climb, then ${what}: stays there`, location.hash === `#/session/${b}` && rating() === row(b).rating, `${location.hash} ${rating()}`);
        const saved = db.sessions.at(-1);
        check(`#48 (data) ${what}: the first session was saved`, db.sessions.length === count + 1 && saved.location === 'Test Wall');
        const old = { ...saved };
        if ($('.rating')) { rate(row(b).rating === 4 ? 5 : 4); saveBtn()?.click(); }
        await sleep(50);
        check(`#48 climbing, ${what}: it saves to its own row`, [4, 5].includes(row(b).rating) && JSON.stringify(saved) === JSON.stringify(old), JSON.stringify(saved));
    }

    // Save Changes from All Sessions, then Back.
    for (const kind of ['climbing', 'training']) {
        await home();
        byText('button', 'View All Sessions').click();
        await until(() => $('.sessions__filter'));
        $(`.sessions__filter[data-filter="${kind}"]`).click();
        await until(() => $$('.sessions__month .session-row').length);
        $('.sessions__month .session-row').click();
        await until(() => /#\/session\//.test(location.hash) && $('.rating'));
        slowClick(saveBtn());
        $('.topbar__back').click();
        await until(() => location.hash === '#/sessions');
        await sleep(SLOW + 50);
        check(`#49 ${kind}: Save Changes then Back stays on All Sessions`, location.hash === '#/sessions', location.hash);
        check(`#49 ${kind}: it still says the session was saved`, /Session saved/.test(lastStatus()), lastStatus());
    }

    // Save Changes, then a climb is opened.
    await home();
    await open(climbing[3]);
    slowClick(saveBtn());
    $('.climb-row').click();
    await until(() => $('#climb-grade'));
    const form = location.hash;
    await sleep(SLOW + 50);
    check('#49 Save Changes then a climb: the climb stays open', location.hash === form && !!$('#climb-grade'), location.hash);

    // Log Climb, Save Changes and Delete Climb, with the form closed meanwhile.
    for (const action of ['Log Climb', 'Save Changes', 'Delete Climb']) {
        const id = climbing[4];
        await home();
        await open(id);
        const shown = $$('.climb-row').length;
        if (action === 'Log Climb') await openAddClimb();
        else {
            $('.climb-row').click();
            await until(() => $('#climb-grade'));
        }
        if (action !== 'Delete Climb') {
            fillClimb(`Slow ${action}`);
            slowClick(saveBtn());
        } else {
            byText('button', 'Delete Climb').click();
            slowClick(byText('.sheet button', 'Delete Climb'));
        }
        $('.topbar__close').click();
        await until(() => location.hash === `#/session/${id}` && $('.climb-row'));
        await sleep(SLOW + 50);
        check(`#49 ${action} then Close: stays on the session`, location.hash === `#/session/${id}`, location.hash);
        const want = shown + { 'Log Climb': 1, 'Save Changes': 0, 'Delete Climb': -1 }[action];
        check(`#49 ${action} then Close: the list is up to date`, $$('.climb-row').length === want
            && (action === 'Delete Climb' || $$('.climb-row__name').some(n => n.textContent === `Slow ${action}`)), $$('.climb-row').length);
    }

    // A failed log after another form is opened leaves that form alone.
    await home();
    await open(climbing[5]);
    await openAddClimb();
    fillClimb('Fails');
    window.__failNext = 'no signal';
    slowClick(saveBtn());
    $('.topbar__close').click();
    await until(() => addClimbBtn());
    await openAddClimb();
    fillClimb('Second');
    slowClick(saveBtn(), SLOW * 2);
    await until(() => /no signal/.test(lastStatus()));
    check('#49 a failed climb leaves the next climb’s form logging', saveBtn().textContent === 'Logging…', saveBtn().textContent);
    await sleep(SLOW * 2);

    // Delete Session, then the phone's Back.
    for (const id of [climbing[6], training[3]]) {
        await home();
        await open(id);
        byText('button', 'Delete Session').click();
        slowClick($('.sheet .btn--danger'));
        await open(climbing[7]);
        await sleep(SLOW + 50);
        check('#49 Delete Session then another session: stays there', location.hash === `#/session/${climbing[7]}` && !row(id), location.hash);
    }

    // The first Log Set of a new session, then Home.
    await newTraining('Squat');
    await setEntry(5, 225);
    slowClick(logSetBtn());
    await home();
    await sleep(SLOW + 50);
    check('#49 first Log Set then Home: stays on Home', location.hash === '#/' && !!byText('button', START_CLIMBING), location.hash);
    const s = db.sessions.at(-1);
    eq('#49 first Log Set then Home: the set is still logged', setsOf(s.session_id).map(x => [x.exercise, x.reps, x.weight, x.date]), [['Squat', 5, 225, s.date]]);
}

// #51: what changes while a session is saving isn't lost.
async function changedMeanwhile() {
    const edits = {
        rating: () => rate(7),
        date: () => change($('input[type="date"]'), '2026-11-11'),
        location: () => change($('.session__location select'), 'Demo Crag'),
        notes: () => type($('textarea'), 'typed while saving'),
    };
    const start = {
        climbing: newClimbing,
        training: () => newTraining('Squat'),
    };
    for (const kind of ['climbing', 'training']) {
        for (const field of Object.keys(edits)) {
            if (kind === 'training' && field === 'location') continue;
            await start[kind]();
            slowClick(saveBtn());
            await sleep(20);
            edits[field]();
            await sleep(SLOW + 50);
            const saved = db.sessions.at(-1);
            check(`#51 ${kind}: ${field} changed during Save Session stays on the screen`, location.hash === `#/session/${saved.session_id}` && !!saveBtn(), location.hash);
            check(`#51 ${kind}: ${field}: the message says so`, /changes/.test(lastStatus()), lastStatus());
            saveBtn()?.click();
            await until(() => byText('button', START_CLIMBING));
            const want = { rating: 7, date: '2026-11-11', location: 'Demo Crag', notes: 'typed while saving' }[field];
            check(`#51 ${kind}: ${field}: saving again stores it and leaves`, saved[field] === want && location.hash === '#/', JSON.stringify(saved));
        }
    }

    // Log Set saves the session too.
    await newTraining('Squat');
    await setEntry(5, 225);
    slowClick(logSetBtn());
    await sleep(20);
    rate(7);
    await until(() => /set 1 logged/.test(lastStatus()));
    asked = 0;
    $('.topbar__back').click();
    await until(() => byText('button', START_CLIMBING));
    check('#51 a rating tapped during Log Set: Back asks first', asked === 1, asked);

    // A set edit changed while the session saves.
    const id = training[4];
    await open(id);
    $('.set-row').click();
    slowClick(saveBtn());
    await sleep(20);
    $('.set-edit [aria-label="More reps"]').click();
    await sleep(SLOW + 50);
    check('#51 a set edited during Save Changes stays open', location.hash === `#/session/${id}` && !!$('.set-edit'), location.hash);
}

// #52: a set goes to the exercise that was open when Log Set was tapped.
async function rightExercise() {
    for (const existing of [false, true]) {
        await newTraining('Squat', 'Bench Press');
        if (existing) {
            await setEntry(3, 100);
            logSetBtn().click();
            await until(() => /set 1 logged/.test(lastStatus()));
            type($('textarea'), 'unsaved notes');
        }
        await setEntry(5, 225);
        slowClick(logSetBtn());
        await sleep(20);
        exerciseRow('Bench Press').click();
        await sleep(SLOW + 50);
        const what = existing ? 'unsaved notes' : 'new session';
        const sets = setsOf(db.sessions.at(-1).session_id);
        check(`#52 ${what}: logged under Squat`, sets.length === (existing ? 2 : 1) && sets.at(-1).exercise === 'Squat' && sets.at(-1).weight === 225, JSON.stringify(sets));
        check(`#52 ${what}: Bench Press stays open`, openName() === 'Bench Press', openName());
    }
}

// #53: retrying after a lost reply leaves one row, with the latest values.
async function retries() {
    const lost = () => until(() => /Failed to fetch/.test(lastStatus()));

    for (const [kind, start] of [['climbing', newClimbing], ['training', () => newTraining('Squat')]]) {
        await start();
        const count = db.sessions.length;
        clear();
        window.__loseReplyNext = true;
        saveBtn().click();
        await lost();
        rate(6);
        change($('input[type="date"]'), '2026-10-10');
        saveBtn().click();
        await until(() => byText('button', START_CLIMBING));
        const s = db.sessions.at(-1);
        eq(`#53 ${kind} session: one row, latest values`, [db.sessions.length - count, s.rating, s.date], [1, 6, '2026-10-10']);
    }

    // An expired sign-in keeps the draft and its ID.
    await newClimbing();
    const before = db.sessions.length;
    clear();
    window.__loseReplyNext = true;
    saveBtn().click();
    await lost();
    rate(4);
    window.__failNext = 'JWT expired';
    saveBtn().click();
    await until(() => $('input[type="password"]'));
    type($('input[type="email"]'), 'test@example.com');
    type($('input[type="password"]'), 'made-up');
    $('button[type="submit"]').click();
    await until(() => addClimbBtn());
    check('#53 expired sign-in: the draft is kept', location.hash === '#/climbing/new' && rating() === 4, `${location.hash} ${rating()}`);
    saveBtn().click();
    await until(() => byText('button', START_CLIMBING));
    eq('#53 expired sign-in: still one row, latest values', [db.sessions.length - before, db.sessions.at(-1).rating], [1, 4]);

    // A climb.
    const id = climbing[8];
    await open(id);
    const climbs = climbsOf(id).length;
    await openAddClimb();
    fillClimb('First name');
    clear();
    window.__loseReplyNext = true;
    saveBtn().click();
    await lost();
    type($('#climb-name'), 'Second name');
    saveBtn().click();
    await until(() => location.hash === `#/session/${id}` && $('.climb-row'));
    eq('#53 climb: one row, latest values', [climbsOf(id).length - climbs, climbsOf(id).at(-1).boulder_name], [1, 'Second name']);
    check('#53 climb: listed once', $$('.climb-row').length === climbs + 1, $$('.climb-row').length);
    await openAddClimb();
    fillClimb('Second name');
    saveBtn().click();
    await until(() => location.hash === `#/session/${id}` && $$('.climb-row').length === climbs + 2);
    check('#53 the same climb logged again is a second row', climbsOf(id).length === climbs + 2, climbsOf(id).length);

    // A set, with another exercise logged before the retry.
    await newTraining('Squat', 'Bench Press');
    await setEntry(5, 225);
    logSetBtn().click();
    await until(() => /Squat: set 1 logged/.test(lastStatus()));
    const sid = db.sessions.at(-1).session_id;
    const logged = () => setsOf(sid).map(x => [x.exercise, x.reps, x.weight]);
    clear();
    window.__loseReplyNext = true;
    logSetBtn().click();
    await lost();
    exerciseRow('Bench Press').click();
    await setEntry(8, 135);
    logSetBtn().click();
    await until(() => /Bench Press: set 1 logged/.test(lastStatus()));
    exerciseRow('Squat').click();
    await setEntry(6, 230);
    logSetBtn().click();
    await until(() => /Squat: set 2 logged/.test(lastStatus()));
    eq('#53 set: one row per set, latest values', logged(), [['Squat', 5, 225], ['Squat', 6, 230], ['Bench Press', 8, 135]]);
    logSetBtn().click();
    await until(() => /Squat: set 3 logged/.test(lastStatus()));
    eq('#53 an identical set on purpose is a new row', logged().filter(x => x[0] === 'Squat'), [['Squat', 5, 225], ['Squat', 6, 230], ['Squat', 6, 230]]);

    // A set whose reply was lost still follows its session to a new date.
    await newTraining('Squat');
    saveBtn().click();
    await until(() => byText('button', START_CLIMBING));
    const day = db.sessions.at(-1).session_id;
    location.hash = `#/session/${day}`;
    await until(() => $('.training__add select:not([disabled])'));
    await addExercise('Squat');
    await setEntry(5, 225);
    clear();
    window.__loseReplyNext = true;
    logSetBtn().click();
    await lost();
    change($('input[type="date"]'), '2026-09-09');
    saveBtn().click();
    await until(() => byText('button', START_CLIMBING));
    eq('#53 set with a lost reply: moves with its session’s date', setsOf(day).map(x => x.date), ['2026-09-09']);
}

// #63: a slow set edit only finishes its own edit.
async function slowSetEdit() {
    for (const fails of [false, true]) {
        const what = fails ? 'failed' : 'finished';
        await newTraining('Squat', 'Bench Press');
        await setEntry(5, 225);
        logSetBtn().click();
        await until(() => /set 1 logged/.test(lastStatus()));
        const sid = db.sessions.at(-1).session_id;
        const edit = async (reps) => {
            $('.set-row').click();
            await setEntry(reps, 225, 'edit');
            if (fails) window.__failNext = 'edit failed';
            slowClick(byText('.set-edit button', 'Done'));
            await sleep(20);
        };
        await edit(6);
        exerciseRow('Bench Press').click();
        await setEntry(8, 135);
        await sleep(SLOW + 50);
        eq(`#63 ${what}: Bench Press keeps its values`, [openName(), $('.training__entry span.stepper__value')?.textContent, $('#weight-entry')?.value], ['Bench Press', '8', '135']);
        check(`#63 ${what}: the Squat set is ${fails ? 'unchanged' : 'saved'}`, setsOf(sid)[0].reps === (fails ? 5 : 6), setsOf(sid)[0].reps);

        // Another edit in progress: the same set, closed and opened again.
        exerciseRow('Squat').click();
        await edit(9);
        exerciseRow('Bench Press').click();
        exerciseRow('Squat').click();
        $('.set-row').click();
        await setEntry(11, 230, 'edit');
        await sleep(SLOW + 50);
        eq(`#63 ${what}: a newer edit of the set stays open`, [$('.set-edit span.stepper__value')?.textContent, $('#weight-edit')?.value, byText('.set-edit button', 'Done')?.disabled], ['11', '230', false]);

        byText('.set-edit button', 'Done')?.click();
        await until(() => !$('.set-edit'));

        // Opened again and changed while it saves: Done has to wait, so an older save can't land last (#93).
        await edit(12);
        exerciseRow('Bench Press').click();
        exerciseRow('Squat').click();
        $('.set-row').click();
        await setEntry(14, 230, 'edit');
        check(`#63 ${what}: a newer edit waits for the first save`, !!byText('.set-edit button', 'Saving…')?.disabled, $('.set-edit')?.textContent);
        await sleep(SLOW + 50);
        byText('.set-edit button', 'Done')?.click();
        await until(() => !$('.set-edit'));
        check(`#63 ${what}: the newer edit is the one stored`, setsOf(sid)[0].reps === 14 && !$('.set-edit'), setsOf(sid)[0].reps);

        // The same edit, changed while it saves.
        await edit(12);
        $('.set-edit [aria-label="More reps"]').click();
        await sleep(SLOW + 50);
        eq(`#63 ${what}: reps changed during the save aren’t lost`, [$('.set-edit span.stepper__value')?.textContent, byText('.set-edit button', 'Done')?.disabled], ['13', false]);
    }
}

// #87: what changes while a climb is saving isn't lost.
async function changedClimb() {
    const id = climbing[9];
    const list = () => $$('.climb-row__name').map(n => n.textContent);
    const back = () => until(() => location.hash === `#/session/${id}` && $('.climb-row'));
    const edits = {
        grade: [() => change($('#climb-grade'), 'V7'), c => c.grade === 'V7'],
        name: [() => type($('#climb-name'), 'Renamed'), c => c.boulder_name === 'Renamed'],
        'send status': [() => byText('.segmented__btn', 'Flash').click(), c => c.send_status === 'Flash'],
        attempts: [() => $('[aria-label^="More"]').click(), c => c.attempts > 1],
        project: [() => $('#climb-project').click(), c => c.is_project],
        highlight: [() => $('#climb-highlight').click(), c => c.performance_highlight],
        notes: [() => type($('#climb-notes'), 'typed while saving'), c => c.notes === 'typed while saving'],
    };
    await open(id);
    for (const [field, [edit, stored]] of Object.entries(edits)) {
        const count = climbsOf(id).length;
        await openAddClimb();
        fillClimb(`New ${field}`);
        clear();
        slowClick(saveBtn());
        await sleep(20);
        edit();
        await sleep(SLOW + 50);
        const climb = climbsOf(id).at(-1);
        check(`#87 new climb, ${field}: the form stays open as Edit Climb`, location.hash === `#/session/${id}/climb/${climb.climb_id}`
            && $('.topbar__title').textContent === 'Edit Climb' && saveBtn().textContent === 'Save Changes' && !saveBtn().disabled && !!byText('button', 'Delete Climb'),
            `${location.hash} ${saveBtn()?.textContent}`);
        check(`#87 new climb, ${field}: the message says so`, /logged, but not the changes/.test(lastStatus()), lastStatus());
        saveBtn()?.click();
        await back();
        check(`#87 new climb, ${field}: saving again stores it in the same climb`, climbsOf(id).length === count + 1 && stored(climb), JSON.stringify(climb));
        check(`#87 new climb, ${field}: listed once`, list().length === count + 1 && list().includes(climb.boulder_name), list().join());
    }

    // An existing climb.
    $$('.climb-row')[0].click();
    await until(() => $('#climb-grade'));
    const first = climbsOf(id)[0];
    const count = climbsOf(id).length;
    type($('#climb-name'), 'Once');
    slowClick(saveBtn());
    await sleep(20);
    type($('#climb-notes'), 'more');
    await sleep(SLOW + 50);
    check('#87 existing climb: the form stays open with the change', $('#climb-notes')?.value === 'more' && !saveBtn().disabled, location.hash);
    check('#87 existing climb: the message says so', /saved, but not the changes/.test(lastStatus()), lastStatus());
    asked = 0;
    $('.topbar__close')?.click();
    await back();
    check('#87 existing climb: closing asks about the change', asked === 1, asked);
    check('#87 existing climb: what was sent is stored', first.boulder_name === 'Once' && first.notes !== 'more' && list()[0] === 'Once', JSON.stringify(first));

    // An unnamed climb: named after its latest grade, and its saved name in the delete question.
    await openAddClimb();
    fillClimb('');
    slowClick(saveBtn());
    await sleep(20);
    change($('#climb-grade'), 'V8');
    await sleep(SLOW + 50);
    byText('button', 'Delete Climb')?.click();
    check('#87 unnamed climb: the delete question names it', /^Unnamed V3 \(V3\)/.test($('.sheet__text')?.textContent), $('.sheet__text')?.textContent);
    byText('.sheet button', 'Cancel')?.click();
    saveBtn()?.click();
    await back();
    eq('#87 unnamed climb: named after its latest grade', [climbsOf(id).at(-1).boulder_name, climbsOf(id).at(-1).grade], ['Unnamed V8', 'V8']);

    // Deleting it, from the form that stayed open.
    await openAddClimb();
    fillClimb('Short-lived');
    slowClick(saveBtn());
    await sleep(20);
    change($('#climb-grade'), 'V8');
    await sleep(SLOW + 50);
    byText('button', 'Delete Climb')?.click();
    byText('.sheet button', 'Delete Climb')?.click();
    await back();
    check('#87 the climb can be deleted straight away', climbsOf(id).length === count + 1 && !list().includes('Short-lived'), list().join());

    // A failed save, or a lost reply, keeps the change for the retry.
    for (const how of ['fails', 'loses its reply']) {
        const n = climbsOf(id).length;
        await openAddClimb();
        fillClimb('Retried');
        clear();
        if (how === 'fails') window.__failNext = 'Failed to fetch';
        else window.__loseReplyNext = true;
        slowClick(saveBtn());
        await sleep(20);
        type($('#climb-notes'), 'kept');
        await until(() => /Failed to fetch/.test(lastStatus()));
        saveBtn().click();
        await back();
        check(`#87 a save that ${how}: one climb, with the change`, climbsOf(id).length === n + 1 && climbsOf(id).at(-1).notes === 'kept', JSON.stringify(climbsOf(id).at(-1)));
    }

    // Nothing changed: it closes as usual, and the next form is a new climb.
    await openAddClimb();
    check('#87 the next Add Climb starts blank', $('#climb-name').value === '' && saveBtn().textContent === 'Log Climb' && !byText('button', 'Delete Climb'));
    $('.topbar__close').click();
    await back();
}

// #88: a session reopened during its own save shows what was saved.
async function reopened() {
    const message = () => $('.screen__body .empty, .screen__body .error-text')?.textContent || '';
    /** Goes Home and opens the session again, while whatever is running still runs. */
    const reopen = async (id) => {
        location.hash = '#/';
        await until(() => byText('button', START_CLIMBING));
        location.hash = `#/session/${id}`;
        await until(() => location.hash === `#/session/${id}` && !byText('button', START_CLIMBING));
        await sleep(20);
    };
    const shown = () => until(() => $('.rating'), 2000);

    for (const [kind, id, other] of [['climbing', climbing[10], climbing[11]], ['training', training[5], training[6]]]) {
        for (const fails of [false, true]) {
            await open(id);
            const old = row(id).rating;
            const want = old === 9 ? 8 : 9;
            rate(want);
            if (fails) window.__failNext = 'save failed';
            slowClick(saveBtn());
            await reopen(id);
            check(`#88 ${kind}: waits for the save`, /Loading/.test(message()), message());
            await shown();
            const now = fails ? old : want;
            check(`#88 ${kind}: shows the ${fails ? 'stored values after a failed save' : 'saved values'}`, rating() === now, `${rating()}, not ${now}`);
            type($('textarea'), `after ${fails}`);
            saveBtn().click();
            await until(() => byText('button', START_CLIMBING));
            eq(`#88 ${kind}: a later save keeps them`, [row(id).rating, row(id).notes], [now, `after ${fails}`]);
            await open(id);
            rate(1);   // different from both next time
            saveBtn().click();
            await until(() => byText('button', START_CLIMBING));
        }

        // Leaving while it waits: the other session isn't touched.
        await open(id);
        rate(6);
        slowClick(saveBtn());
        await reopen(id);
        await open(other);
        await sleep(SLOW + 50);
        check(`#88 ${kind}: leaving while it waits`, location.hash === `#/session/${other}` && rating() === row(other).rating, `${location.hash} ${rating()}`);

        // Reopened twice: an edit made once it's shown isn't loaded over.
        await open(id);
        slowClick(saveBtn());
        await reopen(id);
        await reopen(id);
        await shown();
        rate(10);
        await sleep(100);
        check(`#88 ${kind}: reopened twice, then edited`, rating() === 10, rating());

        // Deleting.
        await home();
        await open(other);
        byText('button', 'Delete Session').click();
        slowClick($('.sheet .btn--danger'));
        await reopen(other);
        await until(() => /doesn’t exist/.test(message()), 1000);
        check(`#88 ${kind}: reopened while it's being deleted, it's gone`, /doesn’t exist/.test(message()), message() || $('.topbar').textContent);
    }

    // A new date, whose sets move in a second step.
    const day = training[7];
    await open(day);
    change($('input[type="date"]'), '2026-08-08');
    await sleep(20);   // the "Last:" set
    slowClick(saveBtn());
    await reopen(day);
    window.__delayNext = SLOW;   // the next query: moving the sets
    await until(() => row(day).date === '2026-08-08');
    await sleep(50);
    check('#88 training: still waits while the sets move', /Loading/.test(message()) && setsOf(day)[0].date !== '2026-08-08', message());
    await shown();
    eq('#88 training: then shows the new date, with the sets moved', [$('input[type="date"]').value, ...new Set(setsOf(day).map(x => x.date))], ['2026-08-08', '2026-08-08']);

    // A set and a climb still being logged: shown, once.
    await newTraining('Squat');
    await setEntry(5, 225);
    slowClick(logSetBtn());
    await sleep(20);
    const [s] = window.__queries.slice(-1);
    check('#88 (data) Log Set is saving the new session', s.table === 'sessions' && s.op === 'upsert', JSON.stringify(s));
    location.hash = '#/';
    await until(() => byText('button', START_CLIMBING));
    await until(() => window.__queries.at(-1).table === 'sessions' && db.sessions.length && /set 1 logged/.test(lastStatus()));
    const fresh = db.sessions.at(-1).session_id;
    await open(fresh);
    rate(5);   // so Log Set saves the session first
    slowClick(logSetBtn());
    await reopen(fresh);
    await shown();
    eq('#88 a set still being logged is shown once', [$$('.set-row').length, setsOf(fresh).length], [2, 2]);

    const id = climbing[12];
    await open(id);
    const n = climbsOf(id).length;
    await openAddClimb();
    fillClimb('In flight');
    slowClick(saveBtn());
    await reopen(id);
    await shown();
    await sleep(50);
    eq('#88 a climb still being logged is shown once', [$$('.climb-row').length, climbsOf(id).length], [n + 1, n + 1]);

    // A save that doesn't come back: says so instead of loading for good.
    rate(row(id).rating === 3 ? 4 : 3);
    const late = rating();
    slowClick(saveBtn(), 20000);
    await reopen(id);
    await until(() => /still saving/.test(message()), 17000);
    check('#88 a save that takes too long: says so', /still saving/.test(message()), message());
    byText('button', 'Try again')?.click();
    await until(() => $('.rating'), 10000);
    check('#88 and Try again shows the saved values', rating() === late, rating());
}

// #93: a climb or set reopened during its own save never goes back to its old values.
async function reopenedInside() {
    const id = climbing[13];
    const climb = climbsOf(id)[0];
    const openFirst = async () => {
        $$('.climb-row')[0].click();
        await until(() => $('#climb-name'));
    };
    const close = async () => {
        $('.topbar__close').click();
        await until(() => location.hash === `#/session/${id}` && $('.climb-row'));
    };
    const release = async () => { window.__release(); await sleep(100); };
    await home();
    await open(id);
    for (const fails of [false, true]) {
        const what = fails ? 'failed save' : 'save';
        const before = climb.boulder_name;
        /** Starts saving a new name, then closes the form and opens it again. */
        const saveAndReopen = async (name) => {
            await openFirst();
            type($('#climb-name'), name);
            if (fails) window.__failNext = 'save failed';
            window.__holdNext = true;
            saveBtn().click();
            await sleep(20);
            await close();
            await openFirst();
        };

        await saveAndReopen(`Sent ${fails}`);
        check(`#93 climb, ${what}: reopened with the values being saved`, $('#climb-name').value === `Sent ${fails}`, $('#climb-name').value);
        check(`#93 climb, ${what}: can't be saved twice at once`, saveBtn().disabled, saveBtn().textContent);
        await release();
        if (fails) {
            check('#93 climb, failed save: stays open to try again', $('#climb-name')?.value === 'Sent true' && !saveBtn().disabled, location.hash);
            await close();
            await openFirst();
            check('#93 climb, failed save: after closing, the stored values are back', $('#climb-name').value === before, $('#climb-name').value);
            await close();
        } else {
            await until(() => $('.climb-row'));
            check('#93 climb, save: the list has the new name', $('.climb-row__name')?.textContent === 'Sent false', location.hash);
        }

        // Changed after reopening.
        await saveAndReopen(`Again ${fails}`);
        type($('#climb-notes'), `later ${fails}`);
        await release();
        check(`#93 climb, ${what}: a change made after reopening stays`, $('#climb-notes')?.value === `later ${fails}`, location.hash);
        saveBtn().click();
        await until(() => location.hash === `#/session/${id}` && $('.climb-row'));
        eq(`#93 climb, ${what}: saving again stores both`, [climb.boulder_name, climb.notes], [`Again ${fails}`, `later ${fails}`]);
        await sleep(20);
    }

    const day = training[8];
    const [set] = setsOf(day);
    const reps = () => Number($('.set-edit span.stepper__value')?.textContent) || null;
    for (const fails of [false, true]) {
        const what = fails ? 'failed save' : 'save';
        await home();
        await open(day);
        await addExercise(set.exercise === 'Bench Press' ? 'Squat' : 'Bench Press');
        const reopenSet = async () => {
            exerciseRow(set.exercise)?.click();
            $('.set-row').click();
            await sleep(20);
        };
        await reopenSet();
        const before = set.reps;
        await setEntry(before + 1, 200, 'edit');
        if (fails) window.__failNext = 'save failed';
        slowClick(byText('.set-edit button', 'Done'));
        await sleep(20);
        exerciseRow(set.exercise === 'Bench Press' ? 'Squat' : 'Bench Press').click();
        await reopenSet();
        eq(`#93 set, ${what}: reopened with the values being saved`, [reps(), $('#weight-edit').value], [before + 1, '200']);
        await sleep(SLOW + 50);
        if (fails) check('#93 set, failed save: stays open to try again', reps() === before + 1 && !byText('.set-edit button', 'Done').disabled, reps());
        else check('#93 set, save: closes, and the new values are stored', !$('.set-edit') && set.reps === before + 1, set.reps);
        exerciseRow(set.exercise === 'Bench Press' ? 'Squat' : 'Bench Press').click();
        await reopenSet();
        check(`#93 set, ${what}: then opens with the stored values`, reps() === set.reps && set.reps === before + (fails ? 0 : 1), reps());
    }
}

finish(async () => {
    await until(() => byText('button', START_CLIMBING));
    await otherSession();
    await leftTheScreen();
    await changedMeanwhile();
    await rightExercise();
    await retries();
    await slowSetEdit();
    await changedClimb();
    await reopened();
    await reopenedInside();
});
