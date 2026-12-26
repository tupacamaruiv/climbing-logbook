// Startup, sign-in check and routing. app.js is the only place that wires
// state, db and screens together: screens get data and actions passed in,
// and only db.js talks to Supabase.

import * as state from './state.js';
import * as db from './db.js';
import * as router from './router.js';
import { SESSION_FIELDS, CLIMB_FIELDS, validate } from './fields.js';
import { localToday, climbName } from './logic/format.js';
import { notesForEditing, notesForSaving } from './logic/notes.js';
import { showStatus } from './components/status.js';
import * as loginScreen from './screens/login.js';
import * as homeScreen from './screens/home.js';
import * as climbingScreen from './screens/climbing-session.js';
import * as addClimbScreen from './screens/add-climb.js';
import * as placeholderScreen from './screens/placeholder.js';

const root = document.getElementById('app');

// Shared with v1 (same origin), so both remember the same last location.
const LAST_LOCATION_KEY = 'lastLocation';

// ---- Rendering ----

function render(s) {
    if (!s.authReady) return;   // keep the "Loading…" from index.html until auth is known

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
            }, homeActions);
            break;
        case 'sessions':
            placeholder('All Sessions', 'The full session list arrives in M5.');
            break;
        case 'newTraining':
            placeholder('Training Session', 'Logging a training session arrives in M4.');
            break;
        case 'newClimbing':
        case 'session':
            if (!s.climbing) break;
            if (s.climbing.sessionType === 'training') {
                placeholder('Training Session', 'Opening a training session arrives in M4.');
                break;
            }
            climbingScreen.render(root, {
                today: localToday(),
                session: s.climbing,
                locations: s.locations,
            }, climbingActions);
            break;
        case 'addClimb':
        case 'editClimb':
            if (s.addClimb) addClimbScreen.render(root, { form: s.addClimb }, addClimbActions);
            break;
    }
}

function placeholder(title, text) {
    placeholderScreen.render(root, { title, text }, { back: () => router.go('home') });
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

// ---- Home ----

const homeActions = {
    selectLocation(name) {
        state.set({ selectedLocation: name });
        if (name) localStorage.setItem(LAST_LOCATION_KEY, name);
    },
    startClimbing: () => router.go('newClimbing'),
    startTraining: () => router.go('newTraining'),
    openSession: (sessionId) => router.go('session', { sessionId }),
    viewAll: () => router.go('sessions'),
    async signOut() {
        try {
            await db.signOut();
            showStatus('Signed out');
        } catch (err) {
            showStatus(err.message, 'error');
        }
    },
};

// ---- Climbing session ----
// Saving (decided 2026-12-26): nothing is written when Start is tapped. The
// session is saved the first time Add Climb is tapped (a climb needs a saved
// session to attach to) and again on Save Session. Climbs are optional, so
// Save Session works with none.

function newClimbingDraft(location) {
    return {
        sessionId: null,
        sessionType: 'climbing',
        isNew: true,
        date: localToday(),
        location: location || null,
        rating: null,
        notes: notesForEditing(null),
        climbs: [],
        loading: false, loadError: null, notFound: false,
        dirty: false,
        saving: false,
    };
}

function loadingDraft(sessionId) {
    return { ...newClimbingDraft(null), sessionId, isNew: false, loading: true };
}

/** Patches the session on screen, if there still is one. */
function updateClimbing(patch, opts) {
    const c = state.get().climbing;
    if (c) state.set({ climbing: { ...c, ...patch } }, opts);
}

async function loadSession(sessionId) {
    updateClimbing({ loading: true, loadError: null });
    try {
        const session = await db.getSession(sessionId);
        if (state.get().climbing?.sessionId !== sessionId) return;   // moved on meanwhile
        if (!session) {
            updateClimbing({ loading: false, notFound: true });
            return;
        }
        updateClimbing({
            ...session,
            notes: notesForEditing(session.notes),
            isNew: false, loading: false, dirty: false, saving: false,
        });
    } catch (err) {
        handleDbError(err);
        updateClimbing({ loading: false, loadError: err.message });
    }
}

/** Saves the session on screen (insert when new, update otherwise). Returns its ID, or null on failure. */
async function saveClimbing() {
    const c = state.get().climbing;
    if (!c || c.saving) return null;
    const session = {
        sessionId: c.isNew ? db.newId('S') : c.sessionId,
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
        const saved = c.isNew ? await db.createSession(session) : await db.updateSession(session);
        // Anything typed while the save was running keeps the session dirty.
        const typedMeanwhile = state.get().climbing?.notes !== c.notes;
        updateClimbing({ sessionId: saved.sessionId, isNew: false, dirty: typedMeanwhile, saving: false });
        return saved.sessionId;
    } catch (err) {
        updateClimbing({ saving: false });
        handleDbError(err);
        return null;
    }
}

const climbingActions = {
    back() {
        const c = state.get().climbing;
        if (c?.dirty && !confirm('Leave without saving your changes to this session?')) return;
        router.go('home');
    },
    setLocation: (location) => updateClimbing({ location, dirty: true }),
    setDate: (date) => updateClimbing({ date, dirty: true }),
    setRating: (rating) => updateClimbing({ rating, dirty: true }),
    setNotes: (notes) => updateClimbing({ notes, dirty: true }, { quiet: true }),
    retry: () => loadSession(state.get().climbing.sessionId),
    async save() {
        const c = state.get().climbing;
        const wasNew = c.isNew;
        if (!(await saveClimbing())) return;
        showStatus(wasNew ? 'Session logged' : 'Session saved');
        router.go('home');
    },
    async addClimb() {
        const c = state.get().climbing;
        let sessionId = c.sessionId;
        if (c.isNew || c.dirty) {
            sessionId = await saveClimbing();
            if (!sessionId) return;
            // #/climbing/new becomes #/session/<id>, so Back from Add Climb lands on the saved session.
            if (c.isNew) router.replace('session', { sessionId });
        }
        router.go('addClimb', { sessionId });
    },
    openClimb(climbId) {
        router.go('editClimb', { sessionId: state.get().climbing.sessionId, climbId });
    },
};

// ---- Add Climb and Edit Climb ----
// One form for both. climbId null = a new climb (Log Climb); set = editing
// an existing one (Save Changes, Delete Climb).

const BLANK_CLIMB = {
    grade: '', boulderName: '', sendStatus: '', attempts: 1,
    isProject: false, performanceHighlight: false, notes: '',
};

/** The form's editable values for a saved climb. v1 climbs may have empty grade, status or attempts. */
function climbValues(climb) {
    return {
        grade: climb.grade || '',
        boulderName: climb.boulderName || '',
        sendStatus: climb.sendStatus || '',
        attempts: climb.attempts ?? 1,
        isProject: !!climb.isProject,
        performanceHighlight: !!climb.performanceHighlight,
        notes: climb.notes || '',
    };
}

/**
 * climb: the saved climb to edit, or null for a new one.
 * returnBack: true when opened from the session, so leaving is history.back().
 */
function climbForm(sessionId, climb, returnBack) {
    const values = climb ? climbValues(climb) : BLANK_CLIMB;
    return {
        sessionId,
        climbId: climb ? climb.climbId : null,
        ...values,
        original: { ...values },   // to tell whether anything changed
        loading: false, loadError: null, notFound: false,
        saving: false, confirmingDelete: false, deleting: false,
        returnBack,
    };
}

function updateForm(patch, opts) {
    const f = state.get().addClimb;
    if (f) state.set({ addClimb: { ...f, ...patch } }, opts);
}

function formChanged(f) {
    return Object.keys(BLANK_CLIMB).some(key => {
        const a = f[key], b = f.original[key];
        return typeof a === 'string' ? a.trim() !== b.trim() : a !== b;
    });
}

function leaveClimbForm() {
    const f = state.get().addClimb;
    if (f.returnBack) history.back();
    else router.replace('session', { sessionId: f.sessionId });
}

async function loadClimb(sessionId, climbId) {
    try {
        const climb = await db.getClimb(climbId);
        const f = state.get().addClimb;
        if (!f || f.climbId !== climbId) return;   // moved on meanwhile
        if (!climb || climb.sessionId !== sessionId) {
            updateForm({ loading: false, notFound: true });
            return;
        }
        state.set({ addClimb: climbForm(sessionId, climb, f.returnBack) });
    } catch (err) {
        handleDbError(err);
        updateForm({ loading: false, loadError: err.message });
    }
}

/** Replaces, adds or removes a climb in the session on screen, if it's that session. */
function patchSessionClimbs(sessionId, change) {
    const c = state.get().climbing;
    if (c && c.sessionId === sessionId && !c.loading) {
        updateClimbing({ climbs: change(c.climbs) }, { quiet: true });
    }
}

const addClimbActions = {
    close() {
        const f = state.get().addClimb;
        if (f.loading || f.notFound || f.loadError) return leaveClimbForm();
        const question = f.climbId ? 'Leave without saving your changes to this climb?' : 'Discard this climb?';
        if (formChanged(f) && !confirm(question)) return;
        leaveClimbForm();
    },
    set: (patch) => updateForm(patch),
    setText: (patch) => updateForm(patch, { quiet: true }),
    async log() {
        const f = state.get().addClimb;
        if (f.saving || f.deleting) return;
        const editing = !!f.climbId;
        const climb = {
            climbId: editing ? f.climbId : db.newId('C'),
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
        try {
            if (editing) {
                const saved = await db.updateClimb(climb);
                patchSessionClimbs(saved.sessionId, list => list.map(c => (c.climbId === saved.climbId ? saved : c)));
                showStatus(`${saved.boulderName} saved`);
            } else {
                const saved = await db.addClimb(climb);
                patchSessionClimbs(saved.sessionId, list => [...list, saved]);
                showStatus(`${saved.boulderName} logged`);
            }
            leaveClimbForm();
        } catch (err) {
            updateForm({ saving: false });
            handleDbError(err);
        }
    },
    askDelete: () => updateForm({ confirmingDelete: true }),
    cancelDelete: () => updateForm({ confirmingDelete: false }),
    async confirmDelete() {
        const f = state.get().addClimb;
        if (f.deleting) return;
        updateForm({ deleting: true });
        try {
            await db.deleteClimb(f.climbId);
            patchSessionClimbs(f.sessionId, list => list.filter(c => c.climbId !== f.climbId));
            showStatus(`${f.original.boulderName} deleted`);
            leaveClimbForm();
        } catch (err) {
            updateForm({ deleting: false, confirmingDelete: false });
            handleDbError(err);
        }
    },
};

// ---- Data loading ----

async function loadHome() {
    const s = state.get();
    state.set({ homeError: null });
    try {
        const [locations, recentSessions] = await Promise.all([
            s.locations === null ? db.getLocations() : Promise.resolve(s.locations),
            db.getRecentSessions(5),
        ]);
        const last = localStorage.getItem(LAST_LOCATION_KEY) || '';
        const selected = s.selectedLocation || (locations.includes(last) ? last : '');
        state.set({ locations, recentSessions, selectedLocation: selected });
    } catch (err) {
        handleDbError(err);
        state.set({ homeError: err.message });
    }
}

async function loadLocations() {
    if (state.get().locations !== null) return;
    try {
        state.set({ locations: await db.getLocations() });
    } catch (err) {
        handleDbError(err);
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
            return { climbing: null, addClimb: null };
        case 'newClimbing': {
            const last = localStorage.getItem(LAST_LOCATION_KEY) || '';
            return { climbing: newClimbingDraft(s.selectedLocation || last) };
        }
        case 'session':
            // Coming back from Add Climb keeps the session as it is on screen, unsaved edits included.
            return s.climbing?.sessionId === id ? {} : { climbing: loadingDraft(id) };
        case 'addClimb':
        case 'editClimb': {
            const fromSession = prev.name === 'session' && prev.params.sessionId === id;
            if (route.name === 'addClimb') return { addClimb: climbForm(id, null, fromSession) };
            // Edit: start from the climb on screen, or load it (a reload or a pasted link).
            const climbId = route.params.climbId;
            const climb = s.climbing?.sessionId === id && !s.climbing.loading
                ? s.climbing.climbs.find(c => c.climbId === climbId) : null;
            if (climb) return { addClimb: climbForm(id, climb, fromSession) };
            return { addClimb: { ...climbForm(id, null, fromSession), climbId, loading: true } };
        }
        default:
            return {};
    }
}

/** What a route loads from the database once signed in. */
function loadFor(route) {
    const s = state.get();
    switch (route.name) {
        case 'home':
            loadHome();
            break;
        case 'newClimbing':
            loadLocations();
            break;
        case 'session':
            loadLocations();
            if (s.climbing?.loading) loadSession(route.params.sessionId);
            break;
        case 'editClimb':
            if (s.addClimb?.loading) loadClimb(route.params.sessionId, route.params.climbId);
            break;
    }
}

let sessionScrollY = 0;

router.start((route) => {
    const prev = state.get().route;
    const isClimbForm = (r) => r.name === 'addClimb' || r.name === 'editClimb';
    if (isClimbForm(route) && prev.name === 'session') sessionScrollY = window.scrollY;

    state.set({ route, ...enterPatch(route, prev) });

    const sameRoute = prev.name === route.name && prev.params.sessionId === route.params.sessionId
        && prev.params.climbId === route.params.climbId;
    if (isClimbForm(prev) && route.name === 'session') window.scrollTo(0, sessionScrollY);
    else if (!sameRoute) window.scrollTo(0, 0);

    if (state.get().user && !sameRoute) loadFor(route);
});

// ---- Startup ----

state.subscribe(render);

db.onAuthChange((user) => {
    const s = state.get();
    const wasSignedIn = !!s.user;
    state.set({ authReady: true, user });
    if (user && !wasSignedIn) {
        state.set({ loginError: null });
        loadFor(state.get().route);
    }
    if (!user && wasSignedIn) {
        // Forget what the last user saw. An open session and Add Climb form are
        // kept: an expired sign-in lands here mid-session, and signing back in
        // should bring back what was typed (Sign Out itself is only on Home,
        // where neither is open).
        state.set({ locations: null, recentSessions: null, selectedLocation: '', homeError: null });
    }
});
