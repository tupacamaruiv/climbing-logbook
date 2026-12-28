// In-memory stand-in for @supabase/supabase-js, loaded through the import map.
// Data comes from window.__seed ({ sessions, climbs, training, locations, exercises }).
// Logs writes to window.__writes and every query to window.__queries, with the columns it asks for ('*' = all).
// window.__failNext = 'message' makes the next query fail; window.__delayNext = ms delays it.
// window.__holdNext = true makes the next query wait for window.__release(). Use it around history.back():
// the test browser's clock can skip ahead during one, so a delay may already be over.
// window.__denyDelete = true makes deletes match nothing, which isn't an error (as with row-level security).
// window.__loseReplyNext = true makes the next query run but report a dropped connection.
//
// Sign-in follows auth-js 2.110.2. window.__token is the stored sign-in's state:
//   'valid'     the access token works
//   'renewable' expired; refreshing it works
//   'offline'   expired; refreshing it fails on the network, and the sign-in stays stored
//   'rejected'  expired; the server refuses to refresh it, and the sign-in is removed
// window.__signOutOffline = true: the token is valid, but the server can't be told about a sign-out.
// The sign-in is removed all the same, and the error is still returned.
// A page starts signed in and valid, or as in its address: ?token=offline, or ?token=none.
// Like the real one, a query without a sign-in is still sent, as a visitor: it
// finds no rows and reports no error. __queries marks those with visitor: true.

const KEYS = { sessions: 'session_id', climbs: 'climb_id', training: 'training_id', locations: 'name', exercises: 'name' };
const db = {};
for (const t of Object.keys(KEYS)) db[t] = structuredClone((window.__seed || {})[t] || []);
window.__db = db;
window.__writes = [];
window.__queries = [];

function cmp(a, b) {
    if (a === b) return 0;
    if (a === null || a === undefined) return 1;
    if (b === null || b === undefined) return -1;
    return a < b ? -1 : 1;
}

class Query {
    constructor(table) {
        this.table = table; this.op = 'select'; this.filters = []; this.orders = [];
        this.lim = null; this.rng = null; this.one = null; this.payload = null; this.returning = false;
    }
    select(columns = '*') { this.columns = columns; if (this.op !== 'select') this.returning = true; return this; }
    insert(row) { this.op = 'insert'; this.payload = row; return this; }
    // Like PostgREST: only the columns sent change on a row that's already there.
    upsert(row, { onConflict } = {}) { this.op = 'upsert'; this.payload = row; this.onConflict = onConflict; return this; }
    update(patch) { this.op = 'update'; this.payload = patch; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(col, v) { this.filters.push(r => r[col] === v); this.desc = (this.desc || '') + ` ${col}=${v}`; return this; }
    lt(col, v) { this.filters.push(r => r[col] < v); return this; }
    order(col, { ascending = true } = {}) { this.orders.push([col, ascending]); return this; }
    limit(n) { this.lim = n; return this; }
    range(from, to) { this.rng = [from, to]; return this; }
    single() { this.one = 'single'; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    then(resolve, reject) { return this.run().then(resolve, reject); }

    async run() {
        const visitor = !(await auth.getSession()).data.session;
        window.__queries.push({ visitor, table: this.table, op: this.op, columns: this.columns, filter: (this.desc || '').trim(), range: this.rng, limit: this.lim });
        const delay = window.__delayNext || 0; window.__delayNext = 0;
        const message = window.__failNext; window.__failNext = null;
        const loseReply = window.__loseReplyNext; window.__loseReplyNext = false;
        const hold = window.__holdNext; window.__holdNext = false;
        await new Promise(r => (hold ? (window.__release = r) : setTimeout(r, delay || 5)));
        if (message) return { data: null, error: { message } };
        const reply = this.answer(visitor);
        return loseReply ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } } : reply;
    }

    answer(visitor) {
        if (visitor && this.op.endsWith('sert')) {
            return { data: null, error: { message: `new row violates row-level security policy for table "${this.table}"`, code: '42501' } };
        }
        const rows = visitor ? [] : db[this.table];
        const key = KEYS[this.table];
        const match = r => this.filters.every(f => f(r));
        let out;
        if (this.op === 'insert') {
            const row = { created_at: new Date().toISOString(), updated_at: null, ...this.payload };
            if (rows.some(r => r[key] === row[key])) return { data: null, error: { message: 'duplicate key', code: '23505' } };
            rows.push(row); out = [row];
            window.__writes.push({ table: this.table, op: 'insert', row: structuredClone(row) });
        } else if (this.op === 'upsert') {
            if (this.onConflict && this.onConflict !== key) return { data: null, error: { message: 'no unique constraint matching the ON CONFLICT specification', code: '42P10' } };
            let row = rows.find(r => r[key] === this.payload[key]);
            if (row) Object.assign(row, this.payload, { updated_at: new Date().toISOString() });
            else { row = { created_at: new Date().toISOString(), updated_at: null, ...this.payload }; rows.push(row); }
            out = [row];
            window.__writes.push({ table: this.table, op: 'upsert', row: structuredClone(row) });
        } else if (this.op === 'update') {
            out = rows.filter(match);
            for (const r of out) Object.assign(r, this.payload);
            window.__writes.push({ table: this.table, op: 'update', filter: this.desc, patch: structuredClone(this.payload) });
        } else if (this.op === 'delete') {
            const gone = window.__denyDelete ? [] : rows.filter(match);
            if (gone.length) db[this.table] = rows.filter(r => !gone.includes(r));
            if (this.table === 'sessions') {
                const ids = new Set(gone.map(r => r.session_id));
                db.climbs = db.climbs.filter(c => !ids.has(c.session_id));
                db.training = db.training.filter(c => !ids.has(c.session_id));
            }
            window.__writes.push({ table: this.table, op: 'delete', filter: this.desc });
            out = gone;
        } else {
            out = rows.filter(match);
            out.sort((a, b) => {
                for (const [col, asc] of this.orders) {
                    const c = cmp(a[col], b[col]);
                    if (c) return asc ? c : -c;
                }
                return 0;
            });
            if (this.rng) out = out.slice(this.rng[0], this.rng[1] + 1);
            if (this.lim !== null) out = out.slice(0, this.lim);
        }
        if (this.op !== 'select' && !this.returning && !this.one) return { data: null, error: null };
        out = structuredClone(out);
        if (this.columns !== '*') {
            const columns = this.columns.split(',').map(c => c.trim());
            out = out.map(r => Object.fromEntries(columns.map(c => [c, r[c] ?? null])));
        }
        if (this.one === 'single') {
            return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'not one row' } };
        }
        if (this.one === 'maybe') return { data: out[0] || null, error: null };
        return { data: out, error: null };
    }
}

window.__token = new URLSearchParams(location.search).get('token') || 'valid';
window.__signOuts = [];   // the scope of each sign-out

const COOLDOWN = 60 * 1000;   // after a failed refresh, how long the same failure is given again without trying
const listeners = new Set();
let session = window.__token === 'none' ? null : { user: { id: 'u1', email: 'test@example.com' } };
const emit = (ev) => listeners.forEach(fn => fn(ev, session));
const authError = (name, message) => Object.assign(new Error(message), { name });

function removeSession() {
    session = null;
    auth.lastRefreshFailure = null;
    emit('SIGNED_OUT');
}

let refreshing = null;   // calls made while a refresh runs share it
const refresh = () => refreshing ||= tryRefresh().finally(() => { refreshing = null; });

async function tryRefresh() {
    if (auth.lastRefreshFailure?.expiresAt > Date.now()) return auth.lastRefreshFailure.error;
    await new Promise(r => setTimeout(r, 20));
    if (window.__token === 'renewable') {
        window.__token = 'valid';
        auth.lastRefreshFailure = null;
        emit('TOKEN_REFRESHED');
        return null;
    }
    const error = window.__token === 'offline'
        ? authError('AuthRetryableFetchError', 'Failed to fetch')
        : authError('AuthApiError', 'Invalid Refresh Token: Refresh Token Not Found');
    if (window.__token === 'rejected') removeSession();
    auth.lastRefreshFailure = { error, expiresAt: Date.now() + COOLDOWN };
    return error;
}

const auth = {
    lastRefreshFailure: null,
    async getSession() {
        if (session && window.__token !== 'valid') {
            const error = await refresh();
            if (error) return { data: { session: null }, error };
        }
        return { data: { session }, error: null };
    },
    onAuthStateChange(fn) {
        listeners.add(fn);
        setTimeout(async () => fn('INITIAL_SESSION', (await auth.getSession()).data.session), 0);
        return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } };
    },
    async signInWithPassword({ email }) {
        session = { user: { id: 'u1', email } };
        window.__token = 'valid';
        emit('SIGNED_IN');
        return { error: null };
    },
    async signOut({ scope = 'global' } = {}) {
        window.__signOuts.push(scope);
        const { error } = await auth.getSession();
        if (error) return { error };   // if it can't be renewed for now, the sign-in stays stored
        removeSession();
        return { error: window.__signOutOffline ? authError('AuthRetryableFetchError', 'Failed to fetch') : null };
    },
};
window.__auth = auth;

export function createClient() {
    return { from: (t) => new Query(t), auth };
}
