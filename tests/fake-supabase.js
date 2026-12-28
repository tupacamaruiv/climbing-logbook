// In-memory stand-in for @supabase/supabase-js, loaded through the import map.
// Data comes from window.__seed ({ sessions, climbs, training, locations, exercises }).
// Logs writes to window.__writes and every query to window.__queries.
// window.__failNext = 'message' makes the next query fail; window.__delayNext = ms delays it.
// window.__loseReplyNext = true makes the next query run but report a dropped connection.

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
    select() { if (this.op !== 'select') this.returning = true; return this; }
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
        window.__queries.push({ table: this.table, op: this.op, filter: (this.desc || '').trim(), range: this.rng, limit: this.lim });
        const delay = window.__delayNext || 0; window.__delayNext = 0;
        const message = window.__failNext; window.__failNext = null;
        const loseReply = window.__loseReplyNext; window.__loseReplyNext = false;
        await new Promise(r => setTimeout(r, delay || 5));
        if (message) return { data: null, error: { message } };
        const reply = this.answer();
        return loseReply ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } } : reply;
    }

    answer() {
        const rows = db[this.table];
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
            const gone = rows.filter(match);
            db[this.table] = rows.filter(r => !match(r));
            if (this.table === 'sessions') {
                const ids = new Set(gone.map(r => r.session_id));
                db.climbs = db.climbs.filter(c => !ids.has(c.session_id));
                db.training = db.training.filter(c => !ids.has(c.session_id));
            }
            window.__writes.push({ table: this.table, op: 'delete', filter: this.desc });
            return { data: null, error: null };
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
        if (this.one === 'single') {
            return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'not one row' } };
        }
        if (this.one === 'maybe') return { data: out[0] || null, error: null };
        return { data: out, error: null };
    }
}

export function createClient() {
    const listeners = new Set();
    let session = window.__signedOut ? null : { user: { id: 'u1', email: 'test@example.com' } };
    const emit = (ev) => listeners.forEach(fn => fn(ev, session));
    return {
        from: (t) => new Query(t),
        auth: {
            onAuthStateChange(fn) {
                listeners.add(fn);
                setTimeout(() => fn('INITIAL_SESSION', session), 0);
                return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } };
            },
            async signInWithPassword({ email }) {
                session = { user: { id: 'u1', email } }; emit('SIGNED_IN'); return { error: null };
            },
            async signOut() { session = null; emit('SIGNED_OUT'); return { error: null }; },
        },
    };
}
