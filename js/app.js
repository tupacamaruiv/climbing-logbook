// Startup, sign-in check and routing. app.js is the only place that wires
// state, db and screens together: screens get data and actions passed in,
// and only db.js talks to Supabase.

import * as state from './state.js';
import * as db from './db.js';
import * as router from './router.js';
import { SESSION_FIELDS, CLIMB_FIELDS, TRAINING_FIELDS, validate } from './fields.js';
import { localToday, climbName } from './logic/format.js';
import { notesForEditing, notesForSaving } from './logic/notes.js';
import { startingEntry, stepReps, stepWeight, parseWeight, formatWeight } from './logic/steppers.js';
import { appendPage } from './logic/months.js';
import { typingIn } from './dom.js';
import { showStatus } from './components/status.js';
import * as loginScreen from './screens/login.js';
import * as connectScreen from './screens/connect.js';
import * as homeScreen from './screens/home.js';
import * as climbingScreen from './screens/climbing-session.js';
import * as addClimbScreen from './screens/add-climb.js';
import * as trainingScreen from './screens/training-session.js';
import * as sessionsScreen from './screens/sessions.js';

const root = document.getElementById('app');

// Shared with v1 (same origin), so both remember the same last location.
const LAST_LOCATION_KEY = 'lastLocation';

// ---- Rendering ----

function render(s) {
    if (!s.authReady) return;   // keep the "Loading…" from index.html until auth is known

    if (!s.user && s.cantConnect) {
        connectScreen.render(root, { busy: s.connecting }, { retry: reconnect });
        return;
    }

    if (!s.user) {
        loginScreen.render(root,
            { email: s.loginEmail, error: s.loginError, busy: s.signingIn },
            { signIn });
        return;
    }

    switch (s.route.name) {
        case 'home':
            homeScreen.render(root, {
                today: localToday(),
                locations: s.locations,
                selectedLocation: s.selectedLocation,
                recentSessions: s.recentSessions,
                error: s.homeError,
                locationsError: s.locationsError,
            }, homeActions);
            break;
        case 'sessions':
            if (s.sessionList) {
                sessionsScreen.render(root, { today: localToday(), list: s.sessionList }, sessionsActions);
            }
            break;
        case 'newTraining':
            if (s.training) renderTraining(s);
            break;
        case 'newClimbing':
            if (s.climbing) renderClimbing(s);
            break;
        case 'session':
            // A session opens as a climbing draft until it loads; a training one then moves to s.training.
            if (s.training) renderTraining(s);
            else if (s.climbing) renderClimbing(s);
            break;
        case 'addClimb':
        case 'editClimb':
            if (s.addClimb) addClimbScreen.render(root, { form: s.addClimb }, addClimbActions);
            break;
    }
}

function renderClimbing(s) {
    climbingScreen.render(root, {
        today: localToday(),
        session: s.climbing,
        locations: s.locations,
        locationsError: s.locationsError,
    }, climbingActions);
}

function renderTraining(s) {
    trainingScreen.render(root, {
        today: localToday(),
        session: s.training,
        exercises: s.exercises,
        exercisesError: s.exercisesError,
    }, trainingActions);
}

// ---- Sign-in ----

async function signIn(email, password) {
    if (state.get().signingIn) return;
    if (!email || !password) {
        state.set({ loginEmail: email, loginError: 'Enter both email and password.' });
        return;
    }
    state.set({ signingIn: true, loginEmail: email, loginError: null });
    try {
        await db.signIn(email, password);
        // onAuthChange takes it from here.
    } catch (err) {
        state.set({ loginError: `Sign-in failed: ${err.message}` });
    } finally {
        state.set({ signingIn: false });
    }
}

/** Try Again on the "Can't connect" screen. */
async function reconnect() {
    state.set({ connecting: true });
    try {
        onAuth(await db.getUser());
    } finally {
        state.set({ connecting: false });
    }
}

// ---- Home ----

/** The location chosen last on this device, or '' if there's none or it's no longer active. */
function lastLocation() {
    const { locations } = state.get();
    const last = localStorage.getItem(LAST_LOCATION_KEY) || '';
    return !locations || locations.includes(last) ? last : '';   // not loaded yet: loadLocations checks it
}

const homeActions = {
    selectLocation(name) {
        state.set({ selectedLocation: name });
        if (name) localStorage.setItem(LAST_LOCATION_KEY, name);
        else localStorage.removeItem(LAST_LOCATION_KEY);
    },
    startClimbing: () => router.go('newClimbing'),
    startTraining: () => router.go('newTraining'),
    openSession: (sessionId) => router.go('session', { sessionId }),
    viewAll: () => router.go('sessions'),
    retry: () => loadHome(),
    async signOut() {
        try {
            await db.signOut();
            showStatus('Signed out');
        } catch (err) {
            showStatus(err.message, 'error');
        }
    },
};

// ---- All Sessions ----
// 50 sessions a page, filtered in the query (decided 2026-12-26). Coming back
// from a session keeps the filter, the pages loaded and the scroll position,
// and quietly reloads those pages so edits show.

const PAGE_SIZE = 50;
let listRequest = 0;   // a newer request makes older answers stale

function newSessionList(filter) {
    return { filter, sessions: null, hasMore: false, loadingMore: false, stale: false, error: null };
}

function updateList(patch, opts) {
    state.set({ sessionList: { ...state.get().sessionList, ...patch } }, opts);
}

/** Loads the first page, or with refresh every page already shown, plus the next one if Show more is waiting for it. */
async function loadSessionList({ refresh = false } = {}) {
    const list = state.get().sessionList;
    const token = ++listRequest;
    if (refresh) updateList({ stale: true }, { quiet: true });
    else updateList({ error: null });
    try {
        const shown = refresh ? Math.max(PAGE_SIZE, list.sessions.length) : PAGE_SIZE;
        const limit = shown + (list.loadingMore ? PAGE_SIZE : 0);
        const page = await db.getSessions({ type: list.filter, offset: 0, limit });
        if (token !== listRequest) return;
        updateList({ sessions: page.sessions, hasMore: page.hasMore, loadingMore: false, stale: false });
    } catch (err) {
        if (token !== listRequest) return;
        handleDbError(err);
        updateList(refresh ? { loadingMore: false } : { error: err.message });
    }
}

/** After a session's save or delete: reloads the list on screen, which may have loaded just before it. */
function reloadShownList() {
    const { user, route, sessionList } = state.get();
    if (!user) return;
    if (route.name === 'home') loadRecentSessions();
    if (route.name === 'sessions') loadSessionList({ refresh: !!sessionList.sessions });
}

const sessionsActions = {
    back: () => router.go('home'),
    setFilter(filter) {
        listRequest++;
        state.set({ sessionList: newSessionList(filter) });
        window.scrollTo(0, 0);
        loadSessionList();
    },
    async showMore() {
        const list = state.get().sessionList;
        if (list.loadingMore || !list.hasMore) return;
        updateList({ loadingMore: true });
        // The next page can't be counted from an outdated list: reload it, with that page.
        if (list.stale) return loadSessionList({ refresh: true });
        const token = ++listRequest;
        try {
            const page = await db.getSessions({ type: list.filter, offset: list.sessions.length, limit: PAGE_SIZE });
            if (token !== listRequest) return;
            const now = state.get().sessionList;
            updateList({ sessions: appendPage(now.sessions, page.sessions), hasMore: page.hasMore, loadingMore: false });
        } catch (err) {
            if (token !== listRequest) return;
            updateList({ loadingMore: false });
            handleDbError(err);
        }
    },
    openSession: (sessionId) => router.go('session', { sessionId }),
    retry: () => loadSessionList(),
};

/**
 * Closes the session on screen. One opened from All Sessions goes back there
 * (Back and Save); one opened anywhere else goes to Home.
 */
function leaveSession() {
    const { climbing, training } = state.get();
    const { key, leaving } = training || climbing;
    if (leaving) return;   // a second tap, before the first one's Back has happened
    patchDraft(key, { leaving: true }, { quiet: true });
    router.leave(router.cameFrom('sessions') ? 'sessions' : 'home');
}

// ---- Unsaved changes ----
// Leaving with unsaved changes asks first (decided 2026-12-26), whether by the
// app's buttons, the browser's Back or a swipe.

const isClimbForm = (route) => route.name === 'addClimb' || route.name === 'editClimb';

/** What going to this route would lose, as a question, or null. No route = closing the page. */
function lossQuestion(to) {
    const { route, addClimb: f, climbing, training } = state.get();
    const s = training || climbing;
    const climb = isClimbForm(route) && !!f && !f.leaving && formChanged(f);
    // A session stays open under its own climbs' forms.
    const session = !!s && !s.leaving && (s.dirty || editChanged(s)) && to?.params.sessionId !== s.sessionId;
    if (climb && session) return 'Leave without saving your changes to this climb and its session?';
    if (session) return 'Leave without saving your changes to this session?';
    if (climb) return f.climbId ? 'Leave without saving your changes to this climb?' : 'Discard this climb?';
    return null;
}

/** False if leaving would lose something and the user chose to stay. */
function mayLeave(to) {
    const question = lossQuestion(to);
    return !question || confirm(question);
}

// Closing or reloading the page. The browser words this question itself, and
// iPhones may not ask. It listens only while something is unsaved, because
// listening can stop a browser from keeping the page ready for Back.
function warnBeforeClosing(e) {
    e.preventDefault();
    e.returnValue = '';   // for older browsers
}

function watchClosing() {
    if (lossQuestion()) window.addEventListener('beforeunload', warnBeforeClosing);
    else window.removeEventListener('beforeunload', warnBeforeClosing);
}

// ---- Any open session ----
// A save can finish after its session was closed and another one opened, so
// every draft has a `key` that is its own from the moment it's created.
// After an await, use these instead of whatever is on screen by then.

/** The open draft with this key as it is now, or null if it's no longer open. */
function openDraft(key) {
    const { climbing, training } = state.get();
    return [climbing, training].find(d => d?.key === key) || null;
}

/** Patches the draft with this key; does nothing if it's no longer open. */
function patchDraft(key, patch, opts) {
    const draft = openDraft(key);
    if (!draft) return;
    const slot = draft === state.get().training ? 'training' : 'climbing';
    state.set({ [slot]: { ...draft, ...patch } }, opts);
}

const EDITABLE = ['date', 'location', 'rating', 'notes'];

/** Whether anything in the session was changed since `sent`, the draft a save started from. */
function changedSince(sent) {
    const now = openDraft(sent.key);
    return !!now && EDITABLE.some(prop => now[prop] !== sent[prop]);
}

/**
 * After Save Session: leaves, unless something was changed while it was
 * saving. Then the session stays open, so the change can be saved too.
 */
function finishSave(sent, stillEditing = false) {
    const done = sent.isNew ? 'Session logged' : 'Session saved';
    const stay = onSession(sent.key) && (changedSince(sent) || stillEditing);
    showStatus(stay ? `${done}, but not the changes you made while it was saving` : done);
    if (!onSession(sent.key)) return;
    if (!stay) leaveSession();
    // The new session's address, like after its first Add Climb or Log Set.
    else if (sent.isNew) router.replace('session', { sessionId: openDraft(sent.key).sessionId });
}

/** True while the draft with this key is open and on screen (not under a climb's form, or being left). */
function onSession(key) {
    const draft = openDraft(key);
    return !!draft && !draft.leaving && ['session', 'newClimbing', 'newTraining'].includes(state.get().route.name);
}

// ---- Climbing session ----
// Saving (decided 2026-12-26): nothing is written when Start is tapped. The
// session is saved the first time Add Climb is tapped (a climb needs a saved
// session to attach to) and again on Save Session. Climbs are optional, so
// Save Session works with none.

function newClimbingDraft(location) {
    return {
        key: Symbol('session'),
        sessionId: db.newId('S'),   // set before the first save, so a retry can't add a second row
        sessionType: 'climbing',
        isNew: true,
        startedHere: true,   // started from Home: keeps "Save Session" after its first save
        date: localToday(),
        location: location || null,
        rating: null,
        notes: notesForEditing(null),
        climbs: [],
        loading: false, loadError: null, notFound: false,
        dirty: false,
        saving: false,
        confirmingSessionDelete: false,
        deletingSession: false,
    };
}

function loadingDraft(sessionId) {
    return { ...newClimbingDraft(null), sessionId, isNew: false, startedHere: false, loading: true };
}

/** Patches the session on screen, if there still is one. */
function updateClimbing(patch, opts) {
    const c = state.get().climbing;
    if (c) state.set({ climbing: { ...c, ...patch } }, opts);
}

// Writes still running, as { sessionId, write }. A session closed during one
// can be opened again, and loading it then could get the values from before.
const writes = new Set();
const WRITE_WAIT = 15 * 1000;

/** Notes a write to a session, or to its climbs or sets, until it finishes. Returns the write. */
function writing(sessionId, write) {
    const entry = { sessionId, write };
    writes.add(entry);
    const done = () => writes.delete(entry);
    write.then(done, done);
    return write;
}

/** The same for a save or delete of the session itself, which also shows in the lists. */
async function writingSession(sessionId, write) {
    const result = await writing(sessionId, write);
    reloadShownList();
    return result;
}

/** Waits for a session's writes to finish. False when they're still running after WRITE_WAIT. */
async function writesDone(sessionId) {
    const running = () => [...writes].filter(w => w.sessionId === sessionId).map(w => w.write);
    let late = false;
    const timeout = new Promise(resolve => setTimeout(() => { late = true; resolve(); }, WRITE_WAIT));
    while (running().length && !late) {
        await Promise.race([Promise.allSettled(running()), timeout]);
        await new Promise(resolve => setTimeout(resolve));   // one write can start the next, as in Log Set
    }
    return !running().length;
}

// Climb forms and set edits being saved, by climb or set ID. Opening one again
// before its save finishes picks up here, not from the values it had before.
const savingEdits = new Map();

let sessionRequest = 0;   // a newer request makes older answers stale

async function loadSession(sessionId) {
    const token = ++sessionRequest;
    updateClimbing({ loading: true, loadError: null });
    const key = state.get().climbing?.key;
    const stale = () => token !== sessionRequest || !openDraft(key);   // moved on meanwhile, or loading again
    const ready = await writesDone(sessionId);
    if (stale()) return;
    if (!ready) {
        patchDraft(key, { loading: false, loadError: 'This session is still saving. Check your signal and try again.' });
        return;
    }
    try {
        const session = await db.getSession(sessionId);
        if (stale()) return;
        if (!session) {
            updateClimbing({ loading: false, notFound: true });
            return;
        }
        if (session.sessionType === 'training') {
            // The loading draft was a guess: hand the session to the training screen.
            state.set({ climbing: null, training: trainingFromSession(session) });
            loadExercises();
            openFirstExercise();
            return;
        }
        updateClimbing({
            ...session,
            notes: notesForEditing(session.notes),
            isNew: false, loading: false, dirty: false, saving: false,
        });
        loadLocations();
    } catch (err) {
        if (stale()) return;
        handleDbError(err);
        updateClimbing({ loading: false, loadError: err.message });
    }
}

/** Saves the session on screen (insert when new, update otherwise). Returns its ID, or null on failure. */
async function saveClimbing() {
    const c = state.get().climbing;
    if (!c || c.saving) return null;
    const session = {
        sessionId: c.sessionId,
        sessionType: 'climbing',
        date: c.date,
        location: c.location,
        rating: c.rating,
        notes: notesForSaving(c.notes),
    };
    const problem = validate(SESSION_FIELDS, session);
    if (problem) {
        showStatus(problem, 'error');
        return null;
    }
    updateClimbing({ saving: true });
    try {
        const saved = await writingSession(c.sessionId, c.isNew ? db.createSession(session) : db.updateSession(session));
        // Anything changed while the save was running keeps the session dirty.
        patchDraft(c.key, { isNew: false, dirty: changedSince(c), saving: false });
        return saved.sessionId;
    } catch (err) {
        patchDraft(c.key, { saving: false });
        handleDbError(err);
        return null;
    }
}

const climbingActions = {
    back() {
        if (mayLeave(router.HOME)) leaveSession();
    },
    setLocation: (location) => updateClimbing({ location, dirty: true }),
    setDate: (date) => updateClimbing({ date, dirty: true }),
    setRating: (rating) => updateClimbing({ rating, dirty: true }),
    setNotes: (notes) => updateClimbing({ notes, dirty: true }, { quiet: true }),
    retry: () => loadSession(state.get().climbing.sessionId),
    retryLocations: () => loadLocations(),
    async save() {
        const c = state.get().climbing;
        if (await saveClimbing()) finishSave(c);
    },
    async addClimb() {
        const c = state.get().climbing;
        let sessionId = c.sessionId;
        if (c.isNew || c.dirty) {
            sessionId = await saveClimbing();
            if (!sessionId || !onSession(c.key)) return;
            // #/climbing/new becomes #/session/<id>, so Back from Add Climb lands on the saved session.
            if (c.isNew) router.replace('session', { sessionId });
        }
        router.go('addClimb', { sessionId });
    },
    openClimb(climbId) {
        router.go('editClimb', { sessionId: state.get().climbing.sessionId, climbId });
    },
    askDeleteSession: () => updateClimbing({ confirmingSessionDelete: true }),
    cancelDeleteSession: () => updateClimbing({ confirmingSessionDelete: false }),
    confirmDeleteSession: () => deleteSessionOnScreen(state.get().climbing),
};

/**
 * Delete Session (decided 2026-12-26): one delete on sessions; the database
 * cascade removes its climbs or sets. Unsaved edits go with it.
 */
async function deleteSessionOnScreen(session) {
    if (!session || session.deletingSession) return;
    patchDraft(session.key, { deletingSession: true });
    try {
        await writingSession(session.sessionId, db.deleteSession(session.sessionId));
        patchDraft(session.key, { deletingSession: false, confirmingSessionDelete: false, dirty: false });
        showStatus('Session deleted');
        if (onSession(session.key)) leaveSession();
    } catch (err) {
        patchDraft(session.key, { deletingSession: false, confirmingSessionDelete: false });
        handleDbError(err);
    }
}

// ---- Training session ----
// Works like the climbing session (decided 2026-12-26): tapping Start writes
// nothing; the session is first saved on the first Log Set (a set needs a
// saved session to attach to) or on Save Session. Sets are optional, so a
// rating and Training Notes alone can be saved. Training Notes start blank.
//
// Exercises are added with Add Exercise. An exercise with no sets logged
// lives only on screen (`pending`) and is gone when you leave.

function newTrainingDraft() {
    return {
        key: Symbol('session'),
        sessionId: db.newId('S'),   // as in newClimbingDraft
        sessionType: 'training',
        isNew: true,
        startedHere: true,   // started from Home: keeps "Save Session" after its first save
        date: localToday(),
        savedDate: null,
        rating: null,
        notes: '',
        sets: [],
        pending: [],
        setIds: {},
        open: null,
        entry: { reps: null, weight: '' },
        entryTouched: false,
        last: {},
        editing: null,
        confirmingDelete: null,
        deleting: false,
        loading: false, loadError: null, notFound: false,
        dirty: false,
        saving: false,
        logging: false,
        confirmingSessionDelete: false,
        deletingSession: false,
    };
}

function trainingFromSession(session) {
    return {
        ...newTrainingDraft(),
        sessionId: session.sessionId,
        isNew: false,
        startedHere: false,
        date: session.date,
        savedDate: session.date,
        rating: session.rating,
        notes: session.notes || '',
        sets: session.sets,
    };
}

function updateTraining(patch, opts) {
    const t = state.get().training;
    if (t) state.set({ training: { ...t, ...patch } }, opts);
}

/** A past session opens with its first exercise's card, so its sets are one tap from editing. */
function openFirstExercise() {
    const t = state.get().training;
    if (t && t.sets.length) openExercise(t.sets[0].exercise);
}

/** Opens an exercise's card (collapsing the open one) and starts the next set's steppers. */
function openExercise(name) {
    const t = state.get().training;
    updateTraining({ open: name, editing: null, ...nextEntry({ ...t, open: name, entryTouched: false }, t.sets) });
    if (t.last[name] === undefined) loadLast(name);
}

/** The next set's steppers for the open exercise, now that the session has these sets. Values the user entered stay. */
function nextEntry(t, sets) {
    if (t.entryTouched) return {};
    const last = t.last[t.open];
    return {
        entry: startingEntry(t.open, sets, last && last !== 'loading' ? last : null),
        entryTouched: false,
    };
}

/** Fetches the exercise's "Last:" set; fills the steppers if nothing was tapped meanwhile. */
async function loadLast(name) {
    const t = state.get().training;
    const date = t.date;
    updateTraining({ last: { ...t.last, [name]: 'loading' } });
    try {
        const last = await db.getLastSet(name, date);
        const now = state.get().training;
        if (!now || now.date !== date) return;   // left, or the date changed (which reloads it)
        const patch = { last: { ...now.last, [name]: last } };
        if (now.open === name && !now.entryTouched && !now.sets.some(x => x.exercise === name)) {
            patch.entry = startingEntry(name, now.sets, last);
        }
        updateTraining(patch);
    } catch (err) {
        const now = state.get().training;
        if (now) {
            const { [name]: _, ...rest } = now.last;   // forget it, so reopening retries
            updateTraining({ last: rest });
        }
        handleDbError(err);
    }
}

/** Saves the session on screen (insert when new, update otherwise). Returns it as saved, or null on failure. */
async function saveTraining() {
    const t = state.get().training;
    if (!t || t.saving) return null;
    const session = {
        sessionId: t.sessionId,
        sessionType: 'training',
        date: t.date,
        location: null,
        rating: t.rating,
        notes: t.notes.trim() || null,
    };
    const problem = validate(SESSION_FIELDS, session);
    if (problem) {
        showStatus(problem, 'error');
        return null;
    }
    updateTraining({ saving: true });
    try {
        const saved = await writingSession(t.sessionId, t.isNew ? db.createSession(session) : db.updateSession(session));
        // Every set keeps its session's date, including one whose reply was lost, so it isn't in t.sets.
        // The sets' own dates count too: an earlier move may have failed before the session was closed.
        if (!t.isNew && (t.savedDate !== saved.date || t.sets.some(x => x.date !== saved.date))) {
            // Until the move is confirmed, the sets may be on either date, so the next save has to move them.
            patchDraft(t.key, { savedDate: null, dirty: true }, { quiet: true });
            await writing(saved.sessionId, db.moveSessionSets(saved.sessionId, saved.date));
            const now = openDraft(t.key);
            if (now) patchDraft(t.key, { sets: now.sets.map(x => ({ ...x, date: saved.date })) }, { quiet: true });
        }
        patchDraft(t.key, {
            isNew: false, savedDate: saved.date,
            dirty: changedSince(t), saving: false,
        });
        return saved;
    } catch (err) {
        patchDraft(t.key, { saving: false });
        handleDbError(err);
        return null;
    }
}

/** Steps or types the next set's values ('entry') or the edited set's ('edit'). */
function patchValues(target, change) {
    const t = state.get().training;
    if (target === 'entry') return { entry: { ...t.entry, ...change(t.entry) }, entryTouched: true };
    return { editing: { ...t.editing, ...change(t.editing) } };
}

function editChanged(t) {
    const e = t.editing;
    if (!e) return false;
    const set = t.sets.find(x => x.trainingId === e.trainingId);
    return !!set && (e.reps !== (set.reps ?? null) || e.weight.trim() !== formatWeight(set.weight));
}

/** False if the set being edited was changed and the user chose to keep editing it. */
function mayCloseEdit(t) {
    return !editChanged(t) || confirm('Discard your changes to this set?');
}

function setValues(src) {
    return { reps: src.reps, weight: parseWeight(src.weight) };
}

/** The first problem with a set's reps and weight, or null. */
function setProblem(values) {
    if (Number.isNaN(values.weight)) return 'Enter a weight like 120 or 32.5';
    return validate(TRAINING_FIELDS.filter(f => f.prop === 'reps' || f.prop === 'weight'), values);
}

const trainingActions = {
    back() {
        if (mayLeave(router.HOME)) leaveSession();
    },
    setDate(date) {
        const t = state.get().training;
        if (date === t.date) return;
        // "Last:" means before the session's date, so it's fetched again.
        updateTraining({ date, dirty: true, last: {} });
        if (t.open) loadLast(t.open);
    },
    setRating: (rating) => updateTraining({ rating, dirty: true }),
    setNotes: (notes) => updateTraining({ notes, dirty: true }, { quiet: true }),
    retry: () => loadSession(state.get().training?.sessionId ?? state.get().climbing.sessionId),
    retryExercises: () => loadExercises(),

    addExercise(name) {
        const t = state.get().training;
        if (!mayCloseEdit(t)) return updateTraining({});   // draws the list again, with nothing picked
        if (!t.sets.some(x => x.exercise === name) && !t.pending.includes(name)) {
            updateTraining({ pending: [...t.pending, name] }, { quiet: true });
        }
        openExercise(name);
    },
    changeExercise(from, to) {
        const t = state.get().training;
        if (from === to) return;
        if (t.sets.some(x => x.exercise === from)) return;   // only an empty card can change
        const pending = t.pending.filter(p => p !== from && p !== to);
        updateTraining({ pending: t.sets.some(x => x.exercise === to) ? pending : [...pending, to] }, { quiet: true });
        openExercise(to);
    },
    removeExercise(name) {
        const t = state.get().training;
        if (t.sets.some(x => x.exercise === name)) return;
        updateTraining({ pending: t.pending.filter(p => p !== name), open: t.open === name ? null : t.open });
    },
    openExercise(name) {
        if (mayCloseEdit(state.get().training)) openExercise(name);
    },

    stepReps: (target, delta) => updateTraining(patchValues(target, v => ({ reps: stepReps(v.reps, delta) }))),
    stepWeight: (target, delta) => updateTraining(patchValues(target, v => ({ weight: stepWeight(v.weight, delta) }))),
    typeWeight: (target, text) => updateTraining(patchValues(target, () => ({ weight: text })), { quiet: true }),

    async logSet() {
        const t = state.get().training;
        if (t.logging || t.saving || !t.open) return;
        const exercise = t.open;   // like the values, as it was when Log Set was tapped
        const values = setValues(t.entry);
        const problem = setProblem(values);
        if (problem) {
            showStatus(problem, 'error');
            return;
        }
        // If the session is closed while this runs, the set is still logged: Log Set was tapped.
        let { sessionId, savedDate: date } = t;
        if (t.isNew || t.dirty) {
            const session = await saveTraining();
            if (!session) return;
            ({ sessionId, date } = session);
            // #/training/new becomes #/session/<id>, so a reload opens the saved session.
            if (t.isNew && onSession(t.key)) router.replace('session', { sessionId });
        }
        const trainingId = t.setIds[exercise] || db.newId('T');
        const set = {
            trainingId,
            sessionId,
            date,
            exercise,
            sets: 1,
            reps: values.reps,
            weight: values.weight,
            performanceHighlight: false,
            notes: null,
        };
        const invalid = validate(TRAINING_FIELDS, set);
        if (invalid) {
            showStatus(invalid, 'error');
            return;
        }
        patchDraft(t.key, { logging: true, setIds: { ...openDraft(t.key)?.setIds, [exercise]: trainingId } });
        try {
            const saved = await writing(sessionId, db.addSet(set));
            const after = openDraft(t.key) || t;
            const count = after.sets.filter(x => x.exercise === saved.exercise).length + 1;
            patchDraft(t.key, {
                sets: [...after.sets, saved],
                pending: after.pending.filter(p => p !== saved.exercise),
                setIds: { ...after.setIds, [exercise]: null },   // the next set is a new one
                logging: false,
                // These values are the last set now. Ones changed since Log Set was tapped are for the next.
                ...(after.entry === t.entry ? { entryTouched: false } : {}),
            });
            showStatus(`${saved.exercise}: set ${count} logged`);
        } catch (err) {
            patchDraft(t.key, { logging: false });
            handleDbError(err);
        }
    },

    editSet(trainingId) {
        const t = state.get().training;
        if (t.editing?.trainingId === trainingId) return;
        if (!mayCloseEdit(t)) return;
        const set = t.sets.find(x => x.trainingId === trainingId);
        if (!set) return;
        updateTraining({
            open: set.exercise,
            editing: savingEdits.get(trainingId) || { key: Symbol('edit'), trainingId, reps: set.reps ?? null, weight: formatWeight(set.weight), saving: false },
        });
    },
    async doneEdit() {
        const t = state.get().training;
        const e = t.editing;
        if (!e || e.saving) return;
        const finished = (now, sets) => ({ editing: null, ...nextEntry(now, sets) });
        if (!editChanged(t)) return updateTraining(finished(t, t.sets));
        const values = setValues(e);
        const problem = setProblem(values);
        if (problem) {
            showStatus(problem, 'error');
            return;
        }
        const sending = { ...e, saving: true };
        savingEdits.set(e.trainingId, sending);
        updateTraining({ editing: sending });
        try {
            const saved = await writing(t.sessionId, db.updateSet({ trainingId: e.trainingId, ...values }));
            const now = openDraft(t.key);
            showStatus('Set saved');
            if (!now) return;
            const sets = now.sets.map(x => (x.trainingId === saved.trainingId ? saved : x));
            // By now this edit may be closed, with another exercise or set open: leave that alone.
            // If its values were changed while it was saving, it stays open with them.
            const mine = now.editing?.key === e.key;
            const changed = mine && (now.editing.reps !== e.reps || now.editing.weight !== e.weight);
            patchDraft(t.key, {
                sets,
                ...(changed ? { editing: { ...now.editing, saving: false } } : mine ? finished(now, sets) : {}),
            });
        } catch (err) {
            const now = openDraft(t.key);
            if (now?.editing?.key === e.key) patchDraft(t.key, { editing: { ...now.editing, saving: false } });
            handleDbError(err);
        } finally {
            savingEdits.delete(e.trainingId);
        }
    },
    askDeleteSet: () => updateTraining({ confirmingDelete: state.get().training.editing?.trainingId || null }),
    cancelDeleteSet: () => updateTraining({ confirmingDelete: null }),
    async confirmDeleteSet() {
        const t = state.get().training;
        const id = t.confirmingDelete;
        if (!id || t.deleting) return;
        updateTraining({ deleting: true });
        try {
            await writing(t.sessionId, db.deleteSet(id));
            const now = openDraft(t.key);
            if (!now) return;
            const gone = now.sets.find(x => x.trainingId === id);
            const sets = now.sets.filter(x => x.trainingId !== id);
            // An exercise whose last set was deleted stays on screen as an empty card.
            const pending = gone && !sets.some(x => x.exercise === gone.exercise) && !now.pending.includes(gone.exercise)
                ? [...now.pending, gone.exercise] : now.pending;
            updateTraining({
                sets, pending, editing: null, confirmingDelete: null, deleting: false,
                ...nextEntry(now, sets),
            });
            showStatus('Set deleted');
        } catch (err) {
            patchDraft(t.key, { deleting: false, confirmingDelete: null });
            handleDbError(err);
        }
    },

    async save() {
        const t = state.get().training;
        if (editChanged(t) && !confirm('Your changes to the open set aren’t saved. Save the session anyway?')) return;
        if (!(await saveTraining())) return;
        // The question above covered the open set as it was then, not changes made since.
        const now = openDraft(t.key);
        finishSave(t, !!now && now.editing !== t.editing && editChanged(now));
    },

    askDeleteSession: () => updateTraining({ confirmingSessionDelete: true }),
    cancelDeleteSession: () => updateTraining({ confirmingSessionDelete: false }),
    confirmDeleteSession: () => deleteSessionOnScreen(state.get().training),
};

// ---- Add Climb and Edit Climb ----
// One form for both. climbId null = a new climb (Log Climb); set = editing
// an existing one (Save Changes, Delete Climb).

const BLANK_CLIMB = {
    grade: '', boulderName: '', sendStatus: '', attempts: 1,
    isProject: false, performanceHighlight: false, notes: '',
};

/**
 * The form's editable values for a saved climb. v1 climbs may have empty grade, status or attempts.
 * The name an unnamed climb was given shows as blank, so saving names it after its grade again.
 */
function climbValues(climb) {
    const unnamed = climb.boulderName === climbName('', climb.grade);
    return {
        grade: climb.grade || '',
        boulderName: unnamed ? '' : climb.boulderName || '',
        sendStatus: climb.sendStatus || '',
        attempts: climb.attempts ?? 1,
        isProject: !!climb.isProject,
        performanceHighlight: !!climb.performanceHighlight,
        notes: climb.notes || '',
    };
}

/**
 * climb: the saved climb to edit, or null for a new one.
 */
function climbForm(sessionId, climb) {
    const values = climb ? climbValues(climb) : BLANK_CLIMB;
    return {
        key: Symbol('climb'),   // this form's own, like a session draft's
        sessionId,
        climbId: climb ? climb.climbId : null,
        newClimbId: db.newId('C'),   // kept for as long as the form is open, so a retry can't add a second row
        ...values,
        original: { ...values },   // to tell whether anything changed
        loading: false, loadError: null, notFound: false,
        saving: false, confirmingDelete: false, deleting: false,
    };
}

function updateForm(patch, opts) {
    const f = state.get().addClimb;
    if (f) state.set({ addClimb: { ...f, ...patch } }, opts);
}

/** True while the form with this key is on screen. Closing it leaves it in the state, so the route counts too. */
function onClimbForm(key) {
    const f = state.get().addClimb;
    return f?.key === key && !f.leaving && isClimbForm(state.get().route);
}

function formChanged(f) {
    return Object.keys(BLANK_CLIMB).some(key => {
        const a = f[key], b = f.original[key];
        return typeof a === 'string' ? a.trim() !== b.trim() : a !== b;
    });
}

/**
 * After Log Climb or Save Changes: leaves, unless something was changed while
 * it was saving. Then the form stays open as Edit Climb, so the change can be
 * saved too.
 */
function finishClimb(sent, saved) {
    const done = `${saved.boulderName} ${sent.climbId ? 'saved' : 'logged'}`;
    const now = onClimbForm(sent.key) ? state.get().addClimb : null;
    const stay = !!now && formChanged({ ...now, original: sent });
    showStatus(stay ? `${done}, but not the changes you made while it was saving` : done);
    if (!now) return;
    if (!stay) return leaveClimbForm();
    updateForm({ climbId: saved.climbId, original: climbValues(saved), saving: false });
    if (!sent.climbId) router.replace('editClimb', { sessionId: saved.sessionId, climbId: saved.climbId });
}

function leaveClimbForm() {
    const { leaving, sessionId } = state.get().addClimb;
    if (leaving) return;   // as in leaveSession
    updateForm({ leaving: true }, { quiet: true });
    router.leave('session', { sessionId });
}

let climbRequest = 0;   // a newer request makes older answers stale

async function loadClimb(sessionId, climbId) {
    const token = ++climbRequest;
    updateForm({ loading: true, loadError: null });
    const { key } = state.get().addClimb;
    const stale = () => token !== climbRequest || !onClimbForm(key);   // as in loadSession
    try {
        const climb = await db.getClimb(climbId);
        if (stale()) return;
        if (!climb || climb.sessionId !== sessionId) {
            updateForm({ loading: false, notFound: true });
            return;
        }
        state.set({ addClimb: climbForm(sessionId, climb) });
    } catch (err) {
        if (stale()) return;
        handleDbError(err);
        updateForm({ loading: false, loadError: err.message });
    }
}

/**
 * Replaces, adds or removes a climb in the open session, if it's that session.
 * Under a climb's form the session isn't showing, so there's nothing to re-render.
 */
function patchSessionClimbs(sessionId, change) {
    const c = state.get().climbing;
    if (c && c.sessionId === sessionId && !c.loading) {
        updateClimbing({ climbs: change(c.climbs) }, { quiet: state.get().route.name !== 'session' });
    }
}

const addClimbActions = {
    retry() {
        const f = state.get().addClimb;
        loadClimb(f.sessionId, f.climbId);
    },
    close() {
        const { sessionId } = state.get().addClimb;
        if (mayLeave({ name: 'session', params: { sessionId } })) leaveClimbForm();
    },
    set: (patch) => updateForm(patch),
    setText: (patch) => updateForm(patch, { quiet: true }),
    async log() {
        const f = state.get().addClimb;
        if (f.saving || f.deleting) return;
        const editing = !!f.climbId;
        const climb = {
            climbId: editing ? f.climbId : f.newClimbId,
            sessionId: f.sessionId,
            grade: f.grade || null,
            boulderName: climbName(f.boulderName, f.grade),
            sendStatus: f.sendStatus || null,
            attempts: f.attempts,
            isProject: f.isProject,
            performanceHighlight: f.performanceHighlight,
            notes: f.notes.trim() || null,
        };
        const problem = validate(CLIMB_FIELDS, climb);
        if (problem) {
            showStatus(problem, 'error');
            return;
        }
        updateForm({ saving: true });
        if (editing) savingEdits.set(f.climbId, state.get().addClimb);
        try {
            const saved = await writing(f.sessionId, editing ? db.updateClimb(climb) : db.addClimb(climb));
            patchSessionClimbs(saved.sessionId, list => (editing
                ? list.map(c => (c.climbId === saved.climbId ? saved : c)) : [...list, saved]));
            finishClimb(f, saved);
        } catch (err) {
            if (onClimbForm(f.key)) updateForm({ saving: false });
            handleDbError(err);
        } finally {
            savingEdits.delete(f.climbId);
        }
    },
    askDelete: () => updateForm({ confirmingDelete: true }),
    cancelDelete: () => updateForm({ confirmingDelete: false }),
    async confirmDelete() {
        const f = state.get().addClimb;
        if (f.deleting) return;
        updateForm({ deleting: true });
        try {
            await writing(f.sessionId, db.deleteClimb(f.climbId));
            patchSessionClimbs(f.sessionId, list => list.filter(c => c.climbId !== f.climbId));
            showStatus(`${climbName(f.original.boulderName, f.original.grade)} deleted`);
            if (onClimbForm(f.key)) leaveClimbForm();
        } catch (err) {
            if (onClimbForm(f.key)) updateForm({ deleting: false, confirmingDelete: false });
            handleDbError(err);
        }
    },
};

// ---- Data loading ----

// Recent Sessions and the locations load apart, so one can fail without the other.
async function loadHome() {
    loadRecentSessions();
    await loadLocations();
    const { locations, selectedLocation } = state.get();
    if (locations && !selectedLocation) state.set({ selectedLocation: lastLocation() });
}

let recentRequest = 0;   // a newer request makes older answers stale

async function loadRecentSessions() {
    const token = ++recentRequest;
    state.set({ homeError: null });
    try {
        const recentSessions = await db.getRecentSessions(5);
        if (token === recentRequest) state.set({ recentSessions });
    } catch (err) {
        handleDbError(err);
        if (token === recentRequest) state.set({ homeError: err.message });
    }
}

async function loadLocations() {
    if (state.get().locations !== null) return;
    state.set({ locationsError: null });
    try {
        const locations = await db.getLocations();
        state.set({ locations });
        // A new session may have started with the last location before this list could tell it's no longer active.
        const c = state.get().climbing;
        if (c?.isNew && c.location && !locations.includes(c.location)) updateClimbing({ location: null });
    } catch (err) {
        handleDbError(err);
        state.set({ locationsError: err.message });
    }
}

async function loadExercises() {
    if (state.get().exercises !== null) return;
    state.set({ exercisesError: null });
    try {
        state.set({ exercises: await db.getExercises() });
    } catch (err) {
        handleDbError(err);
        state.set({ exercisesError: err.message });
    }
}

function handleDbError(err) {
    if (err instanceof db.DbError && err.auth) {
        state.set({ loginError: 'Your sign-in has expired. Please sign in again.' });
        db.signOut().catch(() => {});   // fires onAuthChange(null) -> login screen
        return;
    }
    showStatus(err.message, 'error');
}

// ---- Routing ----

/** The state a route starts with. Runs before the screen renders. */
function enterPatch(route, prev) {
    const s = state.get();
    const id = route.params.sessionId;
    switch (route.name) {
        case 'home':
            return { climbing: null, addClimb: null, training: null };
        case 'sessions': {
            const closed = { climbing: null, addClimb: null, training: null };
            if (prev.name === 'session' && s.sessionList?.sessions) return closed;
            listRequest++;
            return { ...closed, sessionList: newSessionList('all') };
        }
        case 'newTraining':
            return { training: newTrainingDraft(), climbing: null };
        case 'newClimbing':
            return { climbing: newClimbingDraft(s.selectedLocation || lastLocation()), training: null };
        case 'session':
            // Coming back from Add Climb keeps the session as it is on screen, unsaved edits included.
            if (s.training?.sessionId === id || s.climbing?.sessionId === id) return {};
            // The type isn't known until it loads; loadSession hands a training session over.
            return { climbing: loadingDraft(id), training: null };
        case 'addClimb':
        case 'editClimb': {
            if (route.name === 'addClimb') return { addClimb: climbForm(id, null) };
            // Edit: start from the climb on screen, or load it (a reload or a pasted link).
            const climbId = route.params.climbId;
            // A new climb that was just logged, with its form still open (finishClimb).
            if (prev.name === 'addClimb' && s.addClimb?.climbId === climbId) return {};
            const saving = savingEdits.get(climbId);
            if (saving?.sessionId === id) return { addClimb: saving };
            const climb = s.climbing?.sessionId === id && !s.climbing.loading
                ? s.climbing.climbs.find(c => c.climbId === climbId) : null;
            if (climb) return { addClimb: climbForm(id, climb) };
            return { addClimb: { ...climbForm(id, null), climbId, loading: true } };
        }
        default:
            return {};
    }
}

/** What a route loads from the database once signed in; after signing in again, also what failed to load before. */
function loadFor(route) {
    const s = state.get();
    switch (route.name) {
        case 'home':
            loadHome();
            break;
        case 'sessions':
            if (!s.sessionList) state.set({ sessionList: newSessionList('all') });
            loadSessionList({ refresh: !!state.get().sessionList.sessions });
            break;
        case 'newClimbing':
            loadLocations();
            break;
        case 'newTraining':
            loadExercises();
            break;
        case 'session':
            if (s.training) {
                loadExercises();
                break;
            }
            // Whether it needs the locations or the exercises isn't known until it loads; loadSession gets them.
            if (s.climbing?.loading || s.climbing?.loadError) loadSession(route.params.sessionId);
            else loadLocations();
            break;
        case 'editClimb':
            if (s.addClimb?.loading || s.addClimb?.loadError) loadClimb(route.params.sessionId, route.params.climbId);
            break;
    }
}

let sessionScrollY = 0;
let listScrollY = 0;

router.start((route) => {
    const prev = state.get().route;
    if (isClimbForm(route) && prev.name === 'session') sessionScrollY = window.scrollY;
    if (route.name === 'session' && prev.name === 'sessions') listScrollY = window.scrollY;

    // A new session that just got its address (router.replace) stays where it is on the page.
    const { climbing, training } = state.get();
    const justSaved = route.name === 'session' && ['newClimbing', 'newTraining'].includes(prev.name)
        && (training || climbing)?.sessionId === route.params.sessionId;

    state.set({ route, ...enterPatch(route, prev) });

    const sameRoute = prev.name === route.name && prev.params.sessionId === route.params.sessionId
        && prev.params.climbId === route.params.climbId;
    if (isClimbForm(prev) && route.name === 'session') window.scrollTo(0, sessionScrollY);
    else if (prev.name === 'session' && route.name === 'sessions') window.scrollTo(0, listScrollY);
    else if (!sameRoute && !justSaved && !(isClimbForm(prev) && isClimbForm(route))) window.scrollTo(0, 0);

    if (state.get().user && !sameRoute) loadFor(route);
}, mayLeave);

// ---- Startup ----

state.subscribe(render);
state.subscribe(watchClosing);
document.addEventListener('input', watchClosing);   // typed text is stored without telling subscribers

// Tapping anything else ends the typing, so the phone's keyboard closes. show()
// keeps the text box, and iPhones don't move the focus to a tapped button.
document.addEventListener('click', (e) => {
    const box = typingIn();
    if (box && !box.contains(e.target)) box.blur();
}, true);

function onAuth({ user, cantConnect }) {
    const s = state.get();
    if (s.authReady && s.user?.id === user?.id && s.cantConnect === cantConnect) return;   // only the token changed
    const wasSignedIn = !!s.user;
    if (cantConnect && wasSignedIn) return;   // connected in the meantime
    state.set({ authReady: true, user, cantConnect });
    if (user && !wasSignedIn) {
        state.set({ loginError: null });
        loadFor(state.get().route);
    }
    if (!user && wasSignedIn) {
        // Forget what the last user saw. An open session and Add Climb form are
        // kept: an expired sign-in lands here mid-session, and signing back in
        // should bring back what was typed (Sign Out itself is only on Home,
        // where neither is open).
        listRequest++;   // an answer still on its way isn't stored
        state.set({ locations: null, exercises: null, recentSessions: null, selectedLocation: '', homeError: null,
                    sessionList: null });
    }
}

db.onAuthChange(onAuth);
