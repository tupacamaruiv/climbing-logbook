// Field descriptors (architecture rule 8): one definition of each table's
// fields, shared by db.js (row mapping) and the screens (checks before saving).
// Carried over from v1's ENTITY_FIELDS, plus the training (set) fields (M4).
//
// Each field has:
//   prop          the app-side name (camelCase)
//   col           the database column (snake_case)
// and optionally:
//   writable      false = read but never sent (created_at)
//   required      true, or (obj) => bool
//   requiredMsg   shown when a required field is empty
//   valid(v)      false for a bad value (empty values skip this check)
//   invalidMsg    shown when valid() fails
//
// Columns not listed here (media, updated_at) are never read or written, so v2 keeps
// whatever v1 stored in them.

import { isGrade } from './logic/grades.js';
import { MAX_REPS, MAX_WEIGHT } from './logic/steppers.js';

export const SEND_STATUSES = ['Flash', 'Send', 'Attempt', 'Gave Up'];

export const SESSION_FIELDS = [
    { prop: 'sessionId',   col: 'session_id',   required: true, requiredMsg: 'The session has no ID' },
    { prop: 'sessionType', col: 'session_type', required: true, requiredMsg: 'The session has no type',
      valid: v => v === 'climbing' || v === 'training', invalidMsg: 'Unknown session type' },
    { prop: 'date',        col: 'date',         required: true, requiredMsg: 'Choose a date',
      valid: v => /^\d{4}-\d{2}-\d{2}$/.test(v), invalidMsg: 'Choose a valid date' },
    { prop: 'location',    col: 'location',     required: s => s.sessionType === 'climbing',
      requiredMsg: 'Choose a location first' },
    { prop: 'rating',      col: 'rating',
      valid: v => Number.isInteger(v) && v >= 1 && v <= 10, invalidMsg: 'Rating must be 1–10' },
    { prop: 'notes',       col: 'notes' },
    { prop: 'createdAt',   col: 'created_at',   writable: false },
];

// In the order the Add Climb screen shows them, so the first problem reported
// is the highest one on the screen.
export const CLIMB_FIELDS = [
    { prop: 'climbId',     col: 'climb_id',     required: true, requiredMsg: 'The climb has no ID' },
    { prop: 'sessionId',   col: 'session_id',   required: true, requiredMsg: 'The climb has no session' },
    { prop: 'grade',       col: 'grade',        required: true, requiredMsg: 'Choose a grade',
      valid: isGrade, invalidMsg: 'Grade must be V0–V15' },
    { prop: 'boulderName', col: 'boulder_name', required: true, requiredMsg: 'The climb has no name' },
    { prop: 'sendStatus',  col: 'send_status',  required: true, requiredMsg: 'Choose a send status',
      valid: v => SEND_STATUSES.includes(v), invalidMsg: 'Unknown send status' },
    { prop: 'attempts',    col: 'attempts',     required: true, requiredMsg: 'Enter the attempts',
      valid: v => Number.isInteger(v) && v >= 1 && v <= 999, invalidMsg: 'Attempts must be 1 or more' },
    { prop: 'isProject',   col: 'is_project' },
    { prop: 'performanceHighlight', col: 'performance_highlight' },
    { prop: 'notes',       col: 'notes' },
    { prop: 'createdAt',   col: 'created_at',   writable: false },
];

// One row per logged set (decided 2026-12-25), so `sets` is always 1 for v2
// writes. Old v1 rows may have no reps; v2 asks for reps and weight on every
// set it saves (weight 0 = bodyweight).
export const TRAINING_FIELDS = [
    { prop: 'trainingId',  col: 'training_id',  required: true, requiredMsg: 'The set has no ID' },
    { prop: 'sessionId',   col: 'session_id',   required: true, requiredMsg: 'The set has no session' },
    { prop: 'date',        col: 'date',         required: true, requiredMsg: 'The set has no date',
      valid: v => /^\d{4}-\d{2}-\d{2}$/.test(v), invalidMsg: 'Choose a valid date' },
    { prop: 'exercise',    col: 'exercise',     required: true, requiredMsg: 'Choose an exercise' },
    { prop: 'sets',        col: 'sets' },
    { prop: 'reps',        col: 'reps',         required: true, requiredMsg: 'Enter the reps',
      valid: v => Number.isInteger(v) && v >= 1 && v <= MAX_REPS, invalidMsg: `Reps must be 1–${MAX_REPS}` },
    { prop: 'weight',      col: 'weight',       required: true, requiredMsg: 'Enter the weight (0 for bodyweight)',
      valid: v => Number.isFinite(v) && v >= 0 && v <= MAX_WEIGHT, invalidMsg: 'Enter a weight like 120 or 32.5' },
    { prop: 'performanceHighlight', col: 'performance_highlight' },
    { prop: 'notes',       col: 'notes' },
    { prop: 'createdAt',   col: 'created_at',   writable: false },
];

const isEmpty = v => v === null || v === undefined || v === '';

/** The first problem with obj as a message, or null when it can be saved. */
export function validate(fields, obj) {
    for (const f of fields) {
        const value = obj[f.prop];
        const required = typeof f.required === 'function' ? f.required(obj) : !!f.required;
        if (isEmpty(value)) {
            if (required) return f.requiredMsg;
            continue;
        }
        if (f.valid && !f.valid(value)) return f.invalidMsg;
    }
    return null;
}

/** The table's columns, for a query's select(). */
export const columns = fields => fields.map(f => f.col).join(', ');

/** Database row -> app object. Columns missing from the row come back as null. */
export function fromRow(fields, row) {
    const obj = {};
    for (const f of fields) obj[f.prop] = row[f.col] ?? null;
    return obj;
}

/** App object -> database row, with only the writable fields obj has. */
export function toRow(fields, obj) {
    const row = {};
    for (const f of fields) {
        if (f.writable === false || !(f.prop in obj)) continue;
        row[f.col] = isEmpty(obj[f.prop]) ? null : obj[f.prop];
    }
    return row;
}
