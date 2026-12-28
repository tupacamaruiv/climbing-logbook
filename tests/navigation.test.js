// The browser's Back and Forward, which the phone's Back button and back swipe
// use, and where screens lead. Each block names its GitHub issue.
//
// These use real history.back(), forward() and go(). They finish at their own
// pace, so wait for what they lead to (moved, or a screen), not for a time.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
const START_CLIMBING = 'Start Climbing Session', START_TRAINING = 'Start Training Session';

let asked = [];
let answer = true;   // what the user taps when asked
window.confirm = (text) => { asked.push(text); return answer; };

const saveBtn = () => $('.bottom-bar .btn--bar');
const addClimbBtn = () => $('.session__climbs-head button');
const backBtn = () => $('.topbar__back');
const closeBtn = () => $('.topbar__close');
const notes = () => $('#session-notes, #training-notes');
const lastStatus = () => $('#status').textContent;
const onHome = () => location.hash === '#/' && !!byText('button', START_CLIMBING);
const onList = () => location.hash === '#/sessions' && !!$('.sessions__month .session-row');
const at = (id) => location.hash === `#/session/${id}` && !!saveBtn() && !!$('.rating');
const row = (id) => db.sessions.find(s => s.session_id === id);
const climbsOf = (id) => db.climbs.filter(c => c.session_id === id);
const setsOf = (id) => db.training.filter(t => t.session_id === id);
const withRows = (type, rowsOf) => db.sessions.filter(s => s.session_type === type && rowsOf(s.session_id).length >= 2)
    .map(s => s.session_id).reverse();
const climbing = withRows('climbing', climbsOf), training = withRows('training', setsOf);

function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
}
function type(el, text) {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Moves in the history like the browser's buttons, and waits until the app has seen it. */
async function go(steps) {
    let events = 0;
    const count = () => { events++; };
    window.addEventListener('popstate', count);
    history.go(steps);
    await until(() => events);
    await sleep(50);
    // Cancelling moves back again.
    await until(() => !answer ? events > 1 : true, 1000);
    await sleep(50);
    window.removeEventListener('popstate', count);
}
const settle = () => sleep(100);

/** Home, as a new entry with All Sessions before it and nothing after it. */
async function home() {
    answer = true;
    location.hash = '#/sessions';
    await settle();
    location.hash = '#/';
    await until(onHome);
    await settle();
    asked = [];
}
async function start(button) {
    byText('button', button).click();
    await until(() => /new$/.test(location.hash) && saveBtn() && !$('select[disabled]'));
}
async function openHash(id) {
    location.hash = `#/session/${id}`;
    await until(() => at(id));
    await settle();
}
async function newClimbing() {
    await home();
    await start(START_CLIMBING);
    change($('.session__location select'), 'Test Wall');
}
async function addExercise(name) {
    change($('.training__add select'), name);
    await until(() => $('.training__name')?.textContent === name);
    await sleep(20);
}
function fillSet() {
    $('.training__entry [aria-label="More reps"]').click();
    type($('#weight-entry'), '100');
}
async function openAddClimb() {
    addClimbBtn().click();
    await until(() => /climb\/new$/.test(location.hash) && $('#climb-grade'));
    await settle();
}
/** Opens the top session in All Sessions, from Home. */
async function openFromList() {
    await home();
    byText('button', 'View All Sessions').click();
    await until(onList);
    $$('.session-row')[0].click();
    await until(() => /#\/session\//.test(location.hash) && saveBtn() && $('.rating'));
    await settle();
}

// #73: a new climbing session never shows the training session that was open.
async function noOldTraining() {
    await home();
    await openHash(training[0]);
    location.hash = '#/climbing/new';
    await until(() => addClimbBtn());
    change($('.session__location select'), 'Test Wall');
    await openAddClimb();
    closeBtn().click();
    await until(() => /^#\/session\/[^/]+$/.test(location.hash) && saveBtn());
    await settle();
    check('#73 after its first save it’s still the climbing session', !!addClimbBtn() && !$('.training') && location.hash !== `#/session/${training[0]}`, $('.topbar').textContent);
}

// #75: Back on Home never reopens the session just left, and the history doesn't grow.
async function backOnHome() {
    const leave = {
        Back: () => backBtn().click(),
        'Save Changes': () => saveBtn().click(),
        'Delete Session': () => { byText('button', 'Delete Session').click(); $('.sheet .btn--danger').click(); },
    };
    for (const [kind, ids] of [['climbing', climbing.slice(0, 3)], ['training', training.slice(1, 4)]]) {
        for (const [i, [how, tap]] of Object.entries(leave).entries()) {
            await home();   // the entry before Home is All Sessions
            await openHash(ids[i]);
            tap();
            await until(onHome);
            await settle();
            check(`#75 ${kind}, ${how}: goes Home`, onHome(), location.hash);
            await go(-1);
            check(`#75 ${kind}, ${how}: Back on Home doesn't reopen it`, location.hash === '#/sessions', location.hash);
        }
    }

    // New sessions, saved with Save Session, or first with Add Climb or Log Set.
    await newClimbing();
    saveBtn().click();
    await until(onHome);
    await go(-1);
    check('#75 new session: Back on Home doesn’t reopen it', location.hash === '#/sessions', location.hash);
    await newClimbing();
    await openAddClimb();
    closeBtn().click();
    await until(() => addClimbBtn());
    await settle();
    saveBtn().click();
    await until(onHome);
    await go(-1);
    check('#75 new session with Add Climb: Back on Home doesn’t reopen it', location.hash === '#/sessions', location.hash);

    // From All Sessions: back to the list, and Home is behind it.
    for (const [how, tap] of [['Back', () => backBtn().click()], ['Save Changes', () => saveBtn().click()]]) {
        await openFromList();
        tap();
        await until(onList);
        check(`#75 from All Sessions, ${how}: returns to the list`, onList(), location.hash);
        await settle();
        await go(-1);
        check(`#75 from All Sessions, ${how}: Back then goes Home`, onHome(), location.hash);
    }

    // Two quick taps on Back leave once.
    await home();
    await openHash(climbing[4]);
    const back = backBtn();
    back.click(); back.click();
    await until(onHome);
    await settle();
    check('#75 two quick taps on Back stop at Home', onHome(), location.hash);
}

// #75: opened from a bookmark or link, with nothing of the app's before it.
async function fromBookmark() {
    async function openFrame(hash) {
        $('iframe')?.remove();
        const frame = document.createElement('iframe');
        frame.src = `app.html${hash}`;
        document.body.append(frame);
        await new Promise(r => frame.addEventListener('load', r));
        const page = { win: frame.contentWindow, find: (s) => frame.contentDocument.querySelector(s), hash: () => frame.contentWindow.location.hash };
        await until(() => page.find('.rating, #climb-grade'));
        return page;
    }
    const id = climbing[5];
    let page = await openFrame(`#/session/${id}`);
    page.find('.topbar__back').click();
    await until(() => page.hash() === '#/');
    await settle();
    check('#75 session from a bookmark: Back goes Home, not out of the app', page.hash() === '#/' && !!page.find('.home__recent') && onHome(), `${page.hash()} ${location.hash}`);

    page = await openFrame(`#/session/${id}/climb/new`);
    page.find('.topbar__close').click();
    await until(() => page.hash() === `#/session/${id}` && page.find('.rating'));
    page.find('.bottom-bar .btn--bar').click();
    await until(() => page.hash() === '#/');
    await settle();
    check('#75 climb from a bookmark: closing it, then saving, goes Home', page.hash() === '#/' && !!page.find('.home__recent') && onHome(), `${page.hash()} ${location.hash}`);

    // A form reloaded in between: it still goes back to its session, and from there Home.
    page = await openFrame(`#/session/${id}`);
    page.find('.session__climbs-head button').click();
    await until(() => page.find('#climb-grade'));
    await settle();
    const length = history.length;
    page.win.location.reload();
    await until(() => !page.find('#climb-grade'), 1000);
    await until(() => page.find('#climb-grade'));
    page.find('.topbar__close').click();
    await until(() => page.hash() === `#/session/${id}` && page.find('.rating'));
    page.find('.topbar__back').click();
    await until(() => page.hash() === '#/');
    await settle();
    check('#75 climb’s form reloaded: closes to its session, then Home', page.hash() === '#/' && !!page.find('.home__recent') && history.length === length, `${page.hash()} ${history.length}/${length}`);
    $('iframe').remove();

    // A climb's form in between.
    await home();
    await openHash(id);
    await openAddClimb();
    closeBtn().click();
    await until(() => at(id));
    await settle();
    backBtn().click();
    await until(onHome);
    await go(-1);
    check('#75 after a climb’s form too', location.hash === '#/sessions', location.hash);
}

// #72: the first save of a new session keeps the scroll position.
async function keepsScroll() {
    document.body.style.paddingBottom = '3000px';
    await home();
    await start(START_TRAINING);
    for (const name of ['Squat', 'Bench Press', 'Deadlift']) await addExercise(name);
    fillSet();
    window.scrollTo(0, 240);
    $('.training__log').click();
    await until(() => /set 1 logged/.test(lastStatus()));
    check('#72 first Log Set: the page doesn’t move', /#\/session\//.test(location.hash) && window.scrollY === 240, window.scrollY);
    await home();
    check('#72 a new screen still starts at the top', window.scrollY === 0, window.scrollY);

    await newClimbing();
    window.scrollTo(0, 180);
    await openAddClimb();
    check('#72 Add Climb starts at the top', window.scrollY === 0, window.scrollY);
    closeBtn().click();
    await until(() => addClimbBtn());
    await settle();
    check('#72 first Add Climb: back where you were', window.scrollY === 180, window.scrollY);

    // Changed while saving: it stays on the screen, and in place.
    await newClimbing();
    window.scrollTo(0, 120);
    window.__holdNext = true;
    saveBtn().click();
    $$('.rating__btn')[3].click();
    await sleep(20);
    window.__release();
    await until(() => /not the changes/.test(lastStatus()));
    await settle();
    check('#72 Save Session that stays open: the page doesn’t move', /#\/session\//.test(location.hash) && window.scrollY === 120, window.scrollY);
    document.body.style.paddingBottom = '';
}

// #50: the browser's Back asks before it discards anything.
async function asksFirst() {
    /** Goes back (or elsewhere) with something unsaved: first cancelled, then confirmed. */
    async function guarded(what, { question, value, want, move = () => go(-1), dest = onHome, added = 0 }) {
        const hash = location.hash, length = history.length, y = window.scrollY;
        asked = [];
        answer = false;
        await move();
        check(`#50 ${what}: asks once`, asked.length === 1 && question.test(asked[0]), asked.join(' | ') || 'not asked');
        check(`#50 ${what}, cancelled: nothing moves`, location.hash === hash && history.length === length + added && window.scrollY === y, `${location.hash} ${history.length}/${length}`);
        check(`#50 ${what}, cancelled: what was typed is there`, value() === want, value());
        // The history still works: asked again, and this time leaves.
        asked = [];
        answer = true;
        await move();
        await until(dest);
        check(`#50 ${what}, confirmed: leaves, asking once`, dest() && asked.length === 1, `${location.hash} ${asked.length}`);
    }
    const session = /Leave without saving your changes to this session/;

    // New sessions.
    await newClimbing();
    type(notes(), 'half a note');
    await guarded('new climbing session', { question: session, value: () => notes()?.value, want: 'half a note' });
    await home();
    await start(START_TRAINING);
    type(notes(), 'half a note');
    await guarded('new training session', { question: session, value: () => notes()?.value, want: 'half a note' });

    // Past sessions, from Home and from All Sessions.
    for (const [kind, id] of [['climbing', climbing[6]], ['training', training[5]]]) {
        await home();
        await openHash(id);
        const n = row(id).rating === 7 ? 8 : 7;
        $$('.rating__btn')[n - 1].click();
        await guarded(`past ${kind} session`, { question: session, value: () => $('.rating__btn--on')?.textContent, want: String(n) });
        check(`#50 past ${kind} session: nothing was saved`, row(id).rating !== n);
    }
    await openFromList();
    type(notes(), 'from the list');
    await guarded('session from All Sessions', { question: session, value: () => notes()?.value, want: 'from the list', dest: onList });

    // A set being edited, in a session with nothing else unsaved.
    await home();
    await openHash(training[6]);
    $('.set-row').click();
    type($('#weight-edit'), '321');
    await guarded('set edit', { question: session, value: () => $('#weight-edit')?.value, want: '321' });

    // Climb forms.
    const id = climbing[7];
    await home();
    await openHash(id);
    await openAddClimb();
    type($('#climb-name'), 'Half a climb');
    await guarded('Add Climb', { question: /Discard this climb/, value: () => $('#climb-name')?.value, want: 'Half a climb', dest: () => at(id) });
    $$('.climb-row')[0].click();
    await until(() => $('#climb-name'));
    type($('#climb-notes'), 'more');
    await guarded('Edit Climb', { question: /changes to this climb/, value: () => $('#climb-notes')?.value, want: 'more', dest: () => at(id) });

    // Two steps at once, past an unsaved session under an unsaved form.
    type(notes(), 'under the form');
    $$('.climb-row')[0].click();
    await until(() => $('#climb-name'));
    await settle();
    asked = [];
    await go(-1);
    check('#50 back from an unchanged form doesn’t ask', at(id) && asked.length === 0 && notes().value === 'under the form', `${location.hash} ${asked}`);
    $$('.climb-row')[0].click();
    await until(() => $('#climb-name'));
    await settle();
    await guarded('two steps, unsaved session under a form', { question: session, value: () => !!$('#climb-name'), want: true, move: () => go(-2) });
    await openHash(id);
    type(notes(), 'under the form');
    $$('.climb-row')[0].click();
    await until(() => $('#climb-name'));
    type($('#climb-notes'), 'both');
    await guarded('two steps, both unsaved', { question: /this climb and its session/, value: () => $('#climb-notes')?.value, want: 'both', move: () => go(-2) });

    // A typed or pasted address.
    await home();
    await openHash(id);
    type(notes(), 'typed');
    await guarded('pasted address', { question: session, value: () => notes()?.value, want: 'typed',
        move: async () => { location.hash = `#/session/${training[7]}`; await settle(); await until(() => answer || location.hash === `#/session/${id}`); await settle(); },
        dest: () => at(training[7]), added: 1 });   // the browser has already added the address
}

// #50: cancelling keeps what's ahead in the history.
async function keepsForward() {
    const id = climbing[8];
    await home();
    await openHash(id);
    await openAddClimb();
    await go(-1);
    await until(() => at(id));
    type(notes(), 'keep me');
    answer = false;
    asked = [];
    await go(-1);
    check('#50 (data) asked and stayed', asked.length === 1 && at(id), `${asked.length} ${location.hash}`);
    answer = true;
    await go(1);
    await until(() => $('#climb-grade'));
    check('#50 cancelled: Forward still works', /climb\/new$/.test(location.hash) && asked.length === 1, `${location.hash} ${asked.length}`);
    await go(-1);
    check('#50 and the session under it is as it was', at(id) && notes().value === 'keep me', location.hash);

    // Two quick swipes back: one question, and still on the session.
    await home();
    await openHash(id);
    type(notes(), 'two swipes');
    answer = false;
    asked = [];
    history.back();
    history.back();
    await until(() => asked.length);
    await until(() => at(id));
    await settle();
    check('#50 two quick Backs, cancelled: asks once and stays', asked.length === 1 && at(id) && notes().value === 'two swipes', `${asked.length} ${location.hash}`);
    answer = true;
    await go(-1);
    check('#50 and Back works after that', onHome(), location.hash);

    // An entry from before this version isn't marked with its place.
    history.replaceState(null, '');
    await openHash(id);
    type(notes(), 'unmarked');
    answer = false;
    await go(-1);
    check('#50 back to an unmarked entry, cancelled: stays', at(id) && notes().value === 'unmarked', location.hash);
    answer = true;
    backBtn().click();
    await until(onHome);
    check('#50 and Back in the app still goes Home', onHome(), location.hash);

    // Forward to a new session.
    await home();
    await start(START_CLIMBING);
    await go(-1);
    await until(onHome);
    await go(-1);
    await until(() => location.hash === '#/sessions');
    asked = [];
    await go(2);
    await until(() => addClimbBtn());
    check('#50 forward to a new session: opens blank, without asking', location.hash === '#/climbing/new' && !asked.length, location.hash);
}

// #50: no question when nothing would be lost, and only one from the app's own buttons.
async function noExtraQuestions() {
    const id = climbing[9];
    await home();
    await openHash(id);
    await go(-1);
    check('#50 nothing changed: doesn’t ask', onHome() && !asked.length, asked.join());

    await openHash(id);
    type(notes(), 'in-app');
    answer = false;
    backBtn().click();
    await settle();
    check('#50 in-app Back, cancelled: asks once and stays', asked.length === 1 && at(id) && notes().value === 'in-app', `${asked.length} ${location.hash}`);
    answer = true;
    asked = [];
    backBtn().click();
    await until(onHome);
    await settle();
    check('#50 in-app Back: asks once', onHome() && asked.length === 1, asked.length);

    await openHash(id);
    await openAddClimb();
    type($('#climb-name'), 'x');
    asked = [];
    closeBtn().click();
    await until(() => at(id));
    await settle();
    check('#50 Close: asks once', asked.length === 1, asked.length);

    asked = [];
    type(notes(), 'saved now');
    saveBtn().click();
    await until(onHome);
    await settle();
    check('#50 Save Changes: doesn’t ask', onHome() && !asked.length && row(id).notes === 'saved now', asked.join());

    await openHash(id);
    await openAddClimb();
    change($('#climb-grade'), 'V3');
    byText('.segmented__btn', 'Send').click();
    saveBtn().click();
    await until(() => at(id));
    await settle();
    check('#50 Log Climb: doesn’t ask', at(id) && !asked.length, asked.join());

    type(notes(), 'doomed');
    byText('button', 'Delete Session').click();
    $('.sheet .btn--danger').click();
    await until(onHome);
    await settle();
    check('#50 Delete Session: doesn’t ask', onHome() && !asked.length && !row(id), asked.join());

    // Log Set and Add Climb on a new session with changes, then Back.
    await start(START_TRAINING);
    await addExercise('Squat');
    type(notes(), 'first save');
    fillSet();
    $('.training__log').click();
    await until(() => /set 1 logged/.test(lastStatus()));
    await go(-1);
    check('#50 after Log Set saved everything: doesn’t ask', onHome() && !asked.length, `${location.hash} ${asked}`);

    // An open set the user agreed to leave.
    await openHash(training[9]);
    $('.set-row').click();
    type($('#weight-edit'), '99');
    saveBtn().click();
    await until(onHome);
    await settle();
    check('#50 Save anyway with an open set: asks only that', asked.length === 1 && /Save the session anyway/.test(asked[0]), asked.join(' | '));

    // Changed while saving: still guarded.
    await newClimbing();
    window.__holdNext = true;
    saveBtn().click();
    $$('.rating__btn')[3].click();
    await sleep(20);
    window.__release();
    await until(() => /not the changes/.test(lastStatus()));
    await settle();
    const hash = location.hash;
    answer = false;
    await go(-1);
    check('#50 a session that stayed open after its save: Back asks', asked.length === 1 && location.hash === hash, `${asked.length} ${location.hash}`);
    answer = true;
}

// #50: leaving by Back while a save runs, and with the sign-in expired.
async function duringOther() {
    const id = climbing[10];
    await home();
    await openHash(id);
    $$('.rating__btn')[row(id).rating === 2 ? 2 : 1].click();
    const want = Number($('.rating__btn--on').textContent);
    window.__holdNext = true;
    saveBtn().click();
    await go(-1);
    await until(onHome);
    window.__release();
    await until(() => /Session saved/.test(lastStatus()));
    await settle();
    check('#50 Back during a save: stays on Home, and it’s saved', onHome() && row(id).rating === want, location.hash);

    // Back is cancelled while a new session's first save finishes.
    await newClimbing();
    type(notes(), 'first');
    window.__holdNext = true;
    addClimbBtn().click();
    await sleep(20);
    answer = false;
    window.confirm = (text) => { asked.push(text); window.__release(); return answer; };
    asked = [];
    await go(-1);
    await until(() => $('#climb-grade'));
    window.confirm = (text) => { asked.push(text); return answer; };
    answer = true;
    check('#50 Back cancelled during the first Add Climb: the form still opens', /^#\/session\/[^/]+\/climb\/new$/.test(location.hash) && asked.length === 1, `${location.hash} ${asked.length}`);
    await go(-1);
    check('#50 and Back from it is the session', /^#\/session\/[^/]+$/.test(location.hash) && notes().value === 'first', location.hash);
    await go(-1);
    check('#50 and then Home', onHome(), location.hash);

    // Signed out by an expired sign-in: the draft is behind the login screen.
    await openHash(id);
    type(notes(), 'expired');
    window.__token = 'rejected';
    saveBtn().click();
    await until(() => $('#login-email'));
    asked = [];
    answer = false;
    await go(-1);
    check('#50 on the login screen, Back asks about the draft behind it', asked.length === 1 && location.hash === `#/session/${id}` && !!$('#login-email'), `${asked.length} ${location.hash}`);
    answer = true;
    asked = [];
    $('#login-email').value = 'test@example.com';
    $('#login-password').value = 'made-up';
    $('button[type="submit"]').click();
    await until(() => saveBtn());
    check('#50 signing in again: the draft is there, nothing asked', notes().value === 'expired' && !asked.length, `${notes()?.value} ${asked}`);
}

// #50: closing or reloading the page.
async function closingThePage() {
    const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await home();
    check('#50 reload on Home: no warning', !warns());
    await openHash(climbing[11]);
    check('#50 reload, nothing changed: no warning', !warns());
    type(notes(), 'unsaved');
    check('#50 reload with unsaved notes: warns', warns());
    saveBtn().click();
    await until(onHome);
    check('#50 reload after saving: no warning', !warns());
    await openHash(climbing[11]);
    await openAddClimb();
    type($('#climb-name'), 'x');
    check('#50 reload with an unsaved climb: warns', warns());
    closeBtn().click();
    await until(() => at(climbing[11]));
    check('#50 reload after closing it: no warning', !warns());
}

finish(async () => {
    await until(() => byText('button', START_CLIMBING));
    await noOldTraining();
    await backOnHome();
    await fromBookmark();
    await keepsScroll();
    await asksFirst();
    await keepsForward();
    await noExtraQuestions();
    await duringOther();
    await closingThePage();
});
