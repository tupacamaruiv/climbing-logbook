// Shared app state plus subscribe() (architecture rule 4).
//
// One plain object. set() merges a patch and tells every subscriber; screens
// never keep state of their own between renders, they get it passed in.

const listeners = new Set();

let state = {
    authReady: false,          // false until supabase-js reports the stored sign-in
    user: null,                // { id, email } or null
    cantConnect: false,        // at startup: there's a stored sign-in, but no connection to renew it
    connecting: false,         // trying that again
    route: { name: 'home', params: {} },

    // Login
    signingIn: false,
    loginEmail: '',
    loginError: null,

    // Home
    locations: null,           // null = not loaded yet
    selectedLocation: '',
    recentSessions: null,      // null = not loaded yet
    homeError: null,           // Recent Sessions failed to load
    locationsError: null,      // the locations failed to load

    // All Sessions (M5): { filter ('all' | 'climbing' | 'training'), sessions
    //   (newest first; null = first page not loaded), hasMore, loadingMore,
    //   stale (a refresh is running or failed, so it may be outdated), error }.
    //   null = not open yet.
    sessionList: null,

    // Climbing session screen (M3). The session on screen, saved or not:
    // { key (tells this draft from any other; never changes), sessionId,
    //   sessionType, isNew, date, location, rating, notes, climbs, loading,
    //   loadError, notFound, dirty, saving, leaving (being closed) }.
    //   null = none open.
    climbing: null,
    // Add Climb / Edit Climb form: { key, sessionId, climbId (null = new),
    //   newClimbId (the ID a new climb gets), grade, boulderName, sendStatus,
    //   attempts, isProject, performanceHighlight, notes, original, loading,
    //   loadError, notFound, saving, confirmingDelete, deleting,
    //   leaving (being closed) }.
    addClimb: null,

    // Training session screen (M4). { key, sessionId, sessionType, isNew, date,
    //   savedDate (the date its sets are on; null = not saved, or moving them
    //   failed), rating, notes, sets (oldest first), pending (exercises
    //   added but not logged), setIds { [exercise]: the ID of a set that
    //   hasn't been confirmed as logged, for trying again }, open (the
    //   exercise whose card is open), entry { reps, weight (text) } for the
    //   next set, entryTouched (the user changed it),
    //   last { [exercise]: { reps, weight, date } | null | 'loading' },
    //   editing { key (this edit's own), trainingId, reps, weight, saving } | null,
    //   confirmingDelete (a set's ID) | null, deleting, loading, loadError,
    //   notFound, dirty, saving, logging, leaving }. null = none open.
    training: null,
    exercises: null,           // active exercise names; null = not loaded yet
    exercisesError: null,
};

export function get() {
    return state;
}

/**
 * Merges patch into the state and re-renders.
 * { quiet: true } stores it without re-rendering: for text the user is typing,
 * which the page already shows (a re-render would move the cursor).
 */
export function set(patch, { quiet = false } = {}) {
    state = { ...state, ...patch };
    if (quiet) return;
    for (const fn of listeners) fn(state);
}

/** Calls fn(state) after every set(). Returns an unsubscribe function. */
export function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
