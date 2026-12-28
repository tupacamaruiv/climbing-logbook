// Every Supabase call lives here (architecture rule 1). Screens and app.js call
// these functions and get plain camelCase objects back; they never build queries.
//
// Errors are thrown as DbError. `auth` is true when the failure means the
// sign-in has expired, so the caller can send the user back to the login screen.

import { createClient } from '@supabase/supabase-js';
import { SESSION_FIELDS, CLIMB_FIELDS, TRAINING_FIELDS, columns, fromRow, toRow } from './fields.js';

const SUPABASE_URL = 'https://albnsouvcxmchiqolggc.supabase.co';
// The anon (public) key, same as v1. NEVER put the service_role key here: it bypasses RLS.
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFsYm5zb3V2Y3htY2hpcW9sZ2djIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE4OTg1NTMsImV4cCI6MjA5NzQ3NDU1M30.Z70RvcnLCXv29fPCF0VZPMkGRePmFph8qlEq_d7cl_M';

// v1 and v2 share an origin, so they share supabase-js's stored sign-in:
// signing in to one signs in to the other.
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export class DbError extends Error {
    constructor(message, { auth = false, code = null } = {}) {
        super(message);
        this.name = 'DbError';
        this.auth = auth;
        this.code = code;
    }
}

function isAuthMessage(message) {
    const msg = (message || '').toLowerCase();
    return msg.includes('jwt') || msg.includes('refresh token') || msg.includes('not authenticated');
}

function fail(error, what) {
    throw new DbError(`${what}: ${error.message}`, {
        auth: isAuthMessage(error.message),
        code: error.code || null,
    });
}

/**
 * The stored sign-in, renewed first if it has expired: supabase-js's { data, error }.
 * After a failed renewal supabase-js repeats that failure for a minute without
 * trying again, so Try Again would keep failing after the connection is back.
 * lastRefreshFailure is private to supabase-js: check it when updating the version.
 */
function getSignIn() {
    forgetFailedRenewal();
    return sb.auth.getSession();
}

function forgetFailedRenewal() {
    if (navigator.onLine) sb.auth.lastRefreshFailure = null;
}

/**
 * True when the sign-in couldn't be renewed but is still stored, so trying
 * again can work: no connection, or another tab renewed it at the same moment.
 */
const canRenewLater = error => ['AuthRetryableFetchError', 'AuthRefreshDiscardedError'].includes(error?.name);

/**
 * Sends a query and returns its data; throws a DbError when it fails.
 * Every query goes through here. When an expired sign-in can't be renewed,
 * supabase-js sends the query anyway, as a visitor, and row-level security
 * answers with no rows and no error: real data would look empty. So nothing is
 * sent without a sign-in. (A query is only sent once it's awaited.)
 */
async function run(what, query) {
    const signIn = await getSignIn();
    if (canRenewLater(signIn.error)) {
        throw new DbError(`${what}: Can’t connect. Check your signal and try again.`);
    }
    if (!signIn.data.session) throw new DbError(`${what}: Not signed in`, { auth: true });
    const { data, error } = await query;
    if (error) fail(error, what);
    return data;
}

// ---- Row mapping (snake_case rows <-> camelCase objects, via fields.js) ----

const rowToSession = r => fromRow(SESSION_FIELDS, r);
const rowToClimb = r => fromRow(CLIMB_FIELDS, r);
const rowToSet = r => fromRow(TRAINING_FIELDS, r);

let lastId = 0;

/**
 * A new row ID in v1's style: 'S' + milliseconds for sessions, 'C' for climbs, 'T' for sets.
 * Never the same twice, because inserting an ID again overwrites its row.
 */
export function newId(prefix) {
    lastId = Math.max(Date.now(), lastId + 1);
    return prefix + lastId;
}

// ---- Auth ----

const toUser = session => (session ? { id: session.user.id, email: session.user.email } : null);

/**
 * Who's signed in, tried again from scratch: { user, cantConnect }. cantConnect
 * is true when there's a stored sign-in that can't be renewed right now.
 */
export async function getUser() {
    const { data, error } = await getSignIn();
    return { user: toUser(data.session), cantConnect: canRenewLater(error) };
}

/**
 * Calls `callback({ user, cantConnect })` (see getUser) now and on every change
 * (sign-in, sign-out, token refresh). Returns an unsubscribe function.
 *
 * supabase-js runs this callback while holding its auth lock, so the callback
 * is deferred: anything it triggers can call back into Supabase without
 * deadlocking.
 */
export function onAuthChange(callback) {
    const { data } = sb.auth.onAuthStateChange((event, session) => {
        setTimeout(async () => {
            // At startup, no session can also mean no connection. This repeats
            // what supabase-js just found, so it doesn't wait for the network.
            const { data: now, error } = event === 'INITIAL_SESSION' && !session
                ? await sb.auth.getSession() : { data: { session } };
            callback({ user: toUser(now.session), cantConnect: canRenewLater(error) });
        }, 0);
    });
    return () => data.subscription.unsubscribe();
}

export async function signIn(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new DbError(error.message, { code: error.code || null });
}

/**
 * Signs out this device only; supabase-js would sign out every device by default.
 * It tells the server too. Without a connection that's an error, whether or not
 * the sign-in was removed from this device, so what counts is whether it's still here.
 */
export async function signOut() {
    forgetFailedRenewal();
    const { error } = await sb.auth.signOut({ scope: 'local' });
    if (!error) return;
    const { data, error: renewal } = await sb.auth.getSession();
    if (data.session || canRenewLater(renewal)) {
        throw new DbError('Can’t connect, so you’re still signed in. Check your signal and try again.');
    }
}

// ---- Reads ----

/** Active location names, A-Z. */
export async function getLocations() {
    const data = await run('Failed to load locations', sb.from('locations')
        .select('name')
        .eq('active', true)
        .order('name'));
    return data.map(r => r.name);
}

/** The most recent sessions of both types, newest first. */
export async function getRecentSessions(limit = 5) {
    const data = await run('Failed to load sessions', sb.from('sessions')
        .select('session_id, session_type, date, location, created_at')
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit));
    return data.map(rowToSession);
}

/**
 * A page of sessions for All Sessions, newest first: { sessions, hasMore }.
 * type: 'all', 'climbing' or 'training'; the filter is part of the query, so
 * paging counts only that type. One extra row is fetched to tell whether
 * there's another page. session_id breaks ties so pages never overlap.
 */
export async function getSessions({ type = 'all', offset = 0, limit = 50 } = {}) {
    let query = sb.from('sessions')
        .select('session_id, session_type, date, location, created_at');
    if (type !== 'all') query = query.eq('session_type', type);
    const data = await run('Failed to load sessions', query
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('session_id', { ascending: false })
        .range(offset, offset + limit));   // inclusive: limit + 1 rows
    return {
        sessions: data.slice(0, limit).map(rowToSession),
        hasMore: data.length > limit,
    };
}

/**
 * One session with its climbs and its sets (each oldest first), or null if
 * it doesn't exist. A climbing session has no sets and a training session no
 * climbs; both are asked for at once so it's one round trip either way.
 */
export async function getSession(sessionId) {
    const [session, climbs, sets] = await Promise.all([
        run('Failed to load the session', sb.from('sessions').select(columns(SESSION_FIELDS)).eq('session_id', sessionId).maybeSingle()),
        run('Failed to load climbs', sb.from('climbs').select(columns(CLIMB_FIELDS)).eq('session_id', sessionId).order('created_at')),
        run('Failed to load sets', sb.from('training').select(columns(TRAINING_FIELDS)).eq('session_id', sessionId).order('created_at')),
    ]);
    if (!session) return null;
    return {
        ...rowToSession(session),
        climbs: climbs.map(rowToClimb),
        sets: sets.map(rowToSet),
    };
}

/** Active exercise names, A-Z. */
export async function getExercises() {
    const data = await run('Failed to load exercises', sb.from('exercises')
        .select('name')
        .eq('active', true)
        .order('name'));
    return data.map(r => r.name);
}

/**
 * The exercise's latest set before `beforeDate` ('YYYY-MM-DD'), as
 * { reps, weight, date }, or null if it has none (Theme C, "Last performance").
 * Goes by the set's own date, which always matches its session's date
 * (moveSessionSets keeps them in step).
 */
export async function getLastSet(exercise, beforeDate) {
    const data = await run('Failed to load the last set', sb.from('training')
        .select('reps, weight, date')
        .eq('exercise', exercise)
        .lt('date', beforeDate)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1));
    return data.length ? { reps: data[0].reps, weight: data[0].weight, date: data[0].date } : null;
}

/** One climb, or null if it doesn't exist. */
export async function getClimb(climbId) {
    const data = await run('Failed to load the climb', sb.from('climbs').select(columns(CLIMB_FIELDS)).eq('climb_id', climbId).maybeSingle());
    return data ? rowToClimb(data) : null;
}

// ---- Writes ----
// Callers check the object with fields.validate() first, so they can show the
// message; the database's own constraints are the backstop.
//
// New rows are upserted on their ID. When an insert reached the database but
// its reply was lost, trying again with the same ID updates that row instead
// of adding a second one. Callers keep the ID until they get a reply.

/** Inserts a new session; returns it as saved. */
export async function createSession(session) {
    const data = await run('Save failed', sb.from('sessions')
        .upsert(toRow(SESSION_FIELDS, session), { onConflict: 'session_id' })
        .select(columns(SESSION_FIELDS))
        .single());
    return rowToSession(data);
}

/** Saves changes to an existing session (its ID and type never change); returns it as saved. */
export async function updateSession(session) {
    const row = toRow(SESSION_FIELDS, session);
    delete row.session_id;
    delete row.session_type;
    const data = await run('Save failed', sb.from('sessions')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('session_id', session.sessionId)
        .select(columns(SESSION_FIELDS))
        .single());
    return rowToSession(data);
}

/** Inserts a climb; returns it as saved. */
export async function addClimb(climb) {
    const data = await run('Couldn’t log the climb', sb.from('climbs')
        .upsert(toRow(CLIMB_FIELDS, climb), { onConflict: 'climb_id' })
        .select(columns(CLIMB_FIELDS))
        .single());
    return rowToClimb(data);
}

/** Saves changes to a climb (its ID and session never change); returns it as saved. */
export async function updateClimb(climb) {
    const row = toRow(CLIMB_FIELDS, climb);
    delete row.climb_id;
    delete row.session_id;
    const data = await run('Couldn’t save the climb', sb.from('climbs')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('climb_id', climb.climbId)
        .select(columns(CLIMB_FIELDS))
        .single());
    return rowToClimb(data);
}

/**
 * Deletes a row, and makes sure: a delete that matches nothing isn't an error.
 * That's fine when the row is gone, as when an earlier try worked but its
 * reply was lost.
 */
async function deleteRow(what, table, key, id) {
    const deleted = await run(what, sb.from(table).delete().eq(key, id).select(key));
    if (deleted.length) return;
    const left = await run(what, sb.from(table).select(key).eq(key, id));
    if (left.length) throw new DbError(`${what}: It’s still in your logbook. Try again.`);
}

/** Deletes a session; the database cascade deletes its climbs or sets with it. */
export async function deleteSession(sessionId) {
    await deleteRow('Couldn’t delete the session', 'sessions', 'session_id', sessionId);
}

export async function deleteClimb(climbId) {
    await deleteRow('Couldn’t delete the climb', 'climbs', 'climb_id', climbId);
}

/** Inserts a set; returns it as saved. */
export async function addSet(set) {
    const data = await run('Couldn’t log the set', sb.from('training')
        .upsert(toRow(TRAINING_FIELDS, set), { onConflict: 'training_id' })
        .select(columns(TRAINING_FIELDS))
        .single());
    return rowToSet(data);
}

/** Saves a set's reps and weight; returns it as saved. Other columns keep what's stored. */
export async function updateSet({ trainingId, reps, weight }) {
    const data = await run('Couldn’t save the set', sb.from('training')
        .update({ ...toRow(TRAINING_FIELDS, { reps, weight }), updated_at: new Date().toISOString() })
        .eq('training_id', trainingId)
        .select(columns(TRAINING_FIELDS))
        .single());
    return rowToSet(data);
}

export async function deleteSet(trainingId) {
    await deleteRow('Couldn’t delete the set', 'training', 'training_id', trainingId);
}

/**
 * Moves a session's sets to the session's new date. Every set keeps its
 * session's date (PART 2 of the migration relies on it).
 */
export async function moveSessionSets(sessionId, date) {
    await run('Couldn’t move the sets to the new date', sb.from('training')
        .update({ date, updated_at: new Date().toISOString() })
        .eq('session_id', sessionId));
}
