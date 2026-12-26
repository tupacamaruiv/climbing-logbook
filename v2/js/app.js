// Startup, sign-in check and routing. app.js is the only place that wires
// state, db and screens together: screens get data and actions passed in,
// and only db.js talks to Supabase.

import * as state from './state.js';
import * as db from './db.js';
import * as router from './router.js';
import { localToday } from './logic/format.js';
import { showStatus } from './components/status.js';
import * as loginScreen from './screens/login.js';
import * as homeScreen from './screens/home.js';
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
        case 'newClimbing':
            placeholder('Climbing Session', 'Logging a climbing session arrives in M3.');
            break;
        case 'newTraining':
            placeholder('Training Session', 'Logging a training session arrives in M4.');
            break;
        case 'session':
            placeholder('Session', 'Opening a past session arrives in M3 and M4.');
            break;
    }
}

function placeholder(title, text) {
    placeholderScreen.render(root, { title, text }, { back: () => router.go('home') });
}

// ---- Actions ----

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

function handleDbError(err) {
    if (err instanceof db.DbError && err.auth) {
        state.set({ loginError: 'Your sign-in has expired. Please sign in again.' });
        db.signOut().catch(() => {});   // fires onAuthChange(null) -> login screen
        return;
    }
    showStatus(err.message, 'error');
}

// ---- Startup ----

state.subscribe(render);

db.onAuthChange((user) => {
    const s = state.get();
    const wasSignedIn = !!s.user;
    state.set({ authReady: true, user });
    if (user && !wasSignedIn) {
        state.set({ loginError: null });
        if (state.get().route.name === 'home') loadHome();
    }
    if (!user && wasSignedIn) {
        // Forget what the last user saw.
        state.set({ locations: null, recentSessions: null, selectedLocation: '', homeError: null });
    }
});

router.start((route) => {
    const prev = state.get().route;
    state.set({ route });
    if (prev.name !== route.name || prev.params.sessionId !== route.params.sessionId) {
        window.scrollTo(0, 0);
    }
    // Coming back home refreshes Recent Sessions, so changes made elsewhere show up.
    if (route.name === 'home' && state.get().user && prev.name !== 'home') loadHome();
});
