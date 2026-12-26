// Every Supabase call lives here (architecture rule 1). Screens and app.js call
// these functions and get plain camelCase objects back; they never build queries.
//
// Errors are thrown as DbError. `auth` is true when the failure means the
// sign-in has expired, so the caller can send the user back to the login screen.

import { createClient } from '@supabase/supabase-js';
import { SESSION_FIELDS, CLIMB_FIELDS, fromRow, toRow } from './fields.js';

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

/** A new row ID in v1's style: 'S' + milliseconds for sessions, 'C' for climbs. */
export function newId(prefix) {
    return prefix + Date.now();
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

export async function signOut() {
    const { error } = await sb.auth.signOut();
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

/** One session with its climbs (oldest first), or null if it doesn't exist. */
export async function getSession(sessionId) {
    const [session, climbs] = await Promise.all([
        sb.from('sessions').select('*').eq('session_id', sessionId).maybeSingle(),
        sb.from('climbs').select('*').eq('session_id', sessionId).order('created_at'),
    ]);
    if (session.error) fail(session.error, 'Failed to load the session');
    if (climbs.error) fail(climbs.error, 'Failed to load climbs');
    if (!session.data) return null;
    return { ...rowToSession(session.data), climbs: climbs.data.map(rowToClimb) };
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

/** Inserts a new session; returns it as saved. */
export async function createSession(session) {
    const { data, error } = await sb.from('sessions')
        .insert(toRow(SESSION_FIELDS, session))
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
        .insert(toRow(CLIMB_FIELDS, climb))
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

export async function deleteClimb(climbId) {
    const { error } = await sb.from('climbs').delete().eq('climb_id', climbId);
    if (error) fail(error, 'Couldn’t delete the climb');
}
