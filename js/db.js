// Every Supabase call lives here (architecture rule 1). Screens and app.js call
// these functions and get plain camelCase objects back; they never build queries.
//
// Errors are thrown as DbError. `auth` is true when the failure means the
// sign-in has expired, so the caller can send the user back to the login screen.

import { createClient } from '@supabase/supabase-js';
import { SESSION_FIELDS, CLIMB_FIELDS, TRAINING_FIELDS, fromRow, toRow } from './fields.js';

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

/**
 * Calls `callback(user | null)` with the current user now and on every change
 * (sign-in, sign-out, token refresh). Returns an unsubscribe function.
 *
 * supabase-js runs this callback while holding its auth lock, so the callback
 * is deferred: anything it triggers can call back into Supabase without
 * deadlocking.
 */
export function onAuthChange(callback) {
    const { data } = sb.auth.onAuthStateChange((_event, session) => {
        const user = session ? { id: session.user.id, email: session.user.email } : null;
        setTimeout(() => callback(user), 0);
    });
    return () => data.subscription.unsubscribe();
}

export async function signIn(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new DbError(error.message, { code: error.code || null });
}

/** Signs out this device only; supabase-js would sign out every device by default. */
export async function signOut() {
    const { error } = await sb.auth.signOut({ scope: 'local' });
    if (error) fail(error, 'Sign out failed');
}

// ---- Reads ----

/** Active location names, A-Z. */
export async function getLocations() {
    const { data, error } = await sb.from('locations')
        .select('name')
        .eq('active', true)
        .order('name');
    if (error) fail(error, 'Failed to load locations');
    return data.map(r => r.name);
}

/** The most recent sessions of both types, newest first. */
export async function getRecentSessions(limit = 5) {
    const { data, error } = await sb.from('sessions')
        .select('session_id, session_type, date, location, created_at')
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit);
    if (error) fail(error, 'Failed to load sessions');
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
    const { data, error } = await query
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('session_id', { ascending: false })
        .range(offset, offset + limit);   // inclusive: limit + 1 rows
    if (error) fail(error, 'Failed to load sessions');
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
        sb.from('sessions').select('*').eq('session_id', sessionId).maybeSingle(),
        sb.from('climbs').select('*').eq('session_id', sessionId).order('created_at'),
        sb.from('training').select('*').eq('session_id', sessionId).order('created_at'),
    ]);
    if (session.error) fail(session.error, 'Failed to load the session');
    if (climbs.error) fail(climbs.error, 'Failed to load climbs');
    if (sets.error) fail(sets.error, 'Failed to load sets');
    if (!session.data) return null;
    return {
        ...rowToSession(session.data),
        climbs: climbs.data.map(rowToClimb),
        sets: sets.data.map(rowToSet),
    };
}

/** Active exercise names, A-Z. */
export async function getExercises() {
    const { data, error } = await sb.from('exercises')
        .select('name')
        .eq('active', true)
        .order('name');
    if (error) fail(error, 'Failed to load exercises');
    return data.map(r => r.name);
}

/**
 * The exercise's latest set before `beforeDate` ('YYYY-MM-DD'), as
 * { reps, weight, date }, or null if it has none (Theme C, "Last performance").
 * Goes by the set's own date, which always matches its session's date
 * (moveSessionSets keeps them in step).
 */
export async function getLastSet(exercise, beforeDate) {
    const { data, error } = await sb.from('training')
        .select('reps, weight, date')
        .eq('exercise', exercise)
        .lt('date', beforeDate)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1);
    if (error) fail(error, 'Failed to load the last set');
    return data.length ? { reps: data[0].reps, weight: data[0].weight, date: data[0].date } : null;
}

/** One climb, or null if it doesn't exist. */
export async function getClimb(climbId) {
    const { data, error } = await sb.from('climbs').select('*').eq('climb_id', climbId).maybeSingle();
    if (error) fail(error, 'Failed to load the climb');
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
    const { data, error } = await sb.from('sessions')
        .upsert(toRow(SESSION_FIELDS, session), { onConflict: 'session_id' })
        .select()
        .single();
    if (error) fail(error, 'Save failed');
    return rowToSession(data);
}

/** Saves changes to an existing session (its ID and type never change); returns it as saved. */
export async function updateSession(session) {
    const row = toRow(SESSION_FIELDS, session);
    delete row.session_id;
    delete row.session_type;
    const { data, error } = await sb.from('sessions')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('session_id', session.sessionId)
        .select()
        .single();
    if (error) fail(error, 'Save failed');
    return rowToSession(data);
}

/** Inserts a climb; returns it as saved. */
export async function addClimb(climb) {
    const { data, error } = await sb.from('climbs')
        .upsert(toRow(CLIMB_FIELDS, climb), { onConflict: 'climb_id' })
        .select()
        .single();
    if (error) fail(error, 'Couldn’t log the climb');
    return rowToClimb(data);
}

/** Saves changes to a climb (its ID and session never change); returns it as saved. */
export async function updateClimb(climb) {
    const row = toRow(CLIMB_FIELDS, climb);
    delete row.climb_id;
    delete row.session_id;
    const { data, error } = await sb.from('climbs')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('climb_id', climb.climbId)
        .select()
        .single();
    if (error) fail(error, 'Couldn’t save the climb');
    return rowToClimb(data);
}

/** Deletes a session; the database cascade deletes its climbs or sets with it. */
export async function deleteSession(sessionId) {
    const { error } = await sb.from('sessions').delete().eq('session_id', sessionId);
    if (error) fail(error, 'Couldn’t delete the session');
}

export async function deleteClimb(climbId) {
    const { error } = await sb.from('climbs').delete().eq('climb_id', climbId);
    if (error) fail(error, 'Couldn’t delete the climb');
}

/** Inserts a set; returns it as saved. */
export async function addSet(set) {
    const { data, error } = await sb.from('training')
        .upsert(toRow(TRAINING_FIELDS, set), { onConflict: 'training_id' })
        .select()
        .single();
    if (error) fail(error, 'Couldn’t log the set');
    return rowToSet(data);
}

/** Saves a set's reps and weight; returns it as saved. Other columns keep what's stored. */
export async function updateSet({ trainingId, reps, weight }) {
    const { data, error } = await sb.from('training')
        .update({ ...toRow(TRAINING_FIELDS, { reps, weight }), updated_at: new Date().toISOString() })
        .eq('training_id', trainingId)
        .select()
        .single();
    if (error) fail(error, 'Couldn’t save the set');
    return rowToSet(data);
}

export async function deleteSet(trainingId) {
    const { error } = await sb.from('training').delete().eq('training_id', trainingId);
    if (error) fail(error, 'Couldn’t delete the set');
}

/**
 * Moves a session's sets to the session's new date. Every set keeps its
 * session's date (PART 2 of the migration relies on it).
 */
export async function moveSessionSets(sessionId, date) {
    const { error } = await sb.from('training')
        .update({ date, updated_at: new Date().toISOString() })
        .eq('session_id', sessionId);
    if (error) fail(error, 'Couldn’t move the sets to the new date');
}
