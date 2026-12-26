// Shared app state plus subscribe() (architecture rule 4).
//
// One plain object. set() merges a patch and tells every subscriber; screens
// never keep state of their own between renders, they get it passed in.

const listeners = new Set();

let state = {
    authReady: false,          // false until supabase-js reports the stored sign-in
    user: null,                // { id, email } or null
    route: { name: 'home', params: {} },

    // Login
    signingIn: false,
    loginEmail: '',
    loginError: null,

    // Home
    locations: null,           // null = not loaded yet
    selectedLocation: '',
    recentSessions: null,      // null = not loaded yet
    homeError: null,
};

export function get() {
    return state;
}

export function set(patch) {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
}

/** Calls fn(state) after every set(). Returns an unsubscribe function. */
export function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
