// Training set logic: where the Reps and Weight steppers start, weight
// steps and typed weights, and the text shown for sets and exercises.
// Plain functions, no page access (architecture rule 2).
//
// Decided 2026-12-25/26: a new set starts from the previous set in this
// session; an exercise's first set starts from its last logged set (from an
// earlier session), or blank if it has none. Weight moves in 1 lb steps and
// can be typed (e.g. 32.5).

import { formatShortDate } from './format.js';

export const MAX_REPS = 999;
export const MAX_WEIGHT = 2000;

/**
 * The entry a new set of `exercise` starts with.
 * sessionSets: the sets on screen, oldest first; last: the exercise's last
 * set from an earlier session ({ reps, weight }) or null.
 * Returns { reps: number | null, weight: string } (weight is text, as typed).
 */
export function startingEntry(exercise, sessionSets, last) {
    const mine = sessionSets.filter(s => s.exercise === exercise);
    const from = mine.length ? mine[mine.length - 1] : last;
    if (!from) return { reps: null, weight: '' };
    return { reps: from.reps ?? null, weight: formatWeight(from.weight) };
}

/** Reps after a +/- tap. From blank, + starts at 1. */
export function stepReps(reps, delta) {
    if (reps === null || reps === undefined) return delta > 0 ? 1 : null;
    return Math.min(MAX_REPS, Math.max(1, reps + delta));
}

/**
 * Typed weight text -> a number, or null when blank. NaN when it isn't a
 * weight (letters, negative, more than 2 decimals, over MAX_WEIGHT).
 * A comma counts as the decimal point.
 */
export function parseWeight(text) {
    const t = String(text ?? '').trim().replace(',', '.');
    if (!t) return null;
    if (!/^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(t)) return NaN;
    const n = Number(t);
    return n <= MAX_WEIGHT ? n : NaN;
}

/** Weight text after a +/- tap: 1 lb steps, never below 0. Blank (or unreadable) starts at 0. */
export function stepWeight(text, delta) {
    const n = parseWeight(text);
    const base = Number.isFinite(n) ? n : 0;
    const next = Math.min(MAX_WEIGHT, Math.max(0, Math.round((base + delta) * 100) / 100));
    return formatWeight(next);
}

/** 120 -> '120', 32.5 -> '32.5', null -> ''. Postgres numerics may arrive as strings. */
export function formatWeight(weight) {
    if (weight === null || weight === undefined || weight === '') return '';
    const n = Number(weight);
    return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '';
}

/** '12 reps' / '1 rep' / '– reps' (old v1 rows may have no reps). */
export function repsText(reps) {
    if (reps === null || reps === undefined) return '– reps';
    return reps === 1 ? '1 rep' : `${reps} reps`;
}

/** '110 lb' / '– lb'. */
export function weightText(weight) {
    const w = formatWeight(weight);
    return w === '' ? '– lb' : `${w} lb`;
}

const short = (v) => (v === null || v === undefined || v === '' ? '–' : formatWeight(v) || String(v));

/**
 * The collapsed card's summary: '2 × 5 @ 55 lb' when every set is the same,
 * otherwise '3 sets @ 110–125 lb', '3 × 10 @ 110–125 lb' or '3 sets @ 55 lb'.
 * 'No sets yet' for an exercise added but not logged.
 */
export function exerciseSummary(sets) {
    if (!sets.length) return 'No sets yet';
    const reps = sets.map(s => s.reps ?? null);
    const weights = sets.map(s => (s.weight === null || s.weight === undefined ? null : Number(s.weight)));
    const sameReps = reps.every(r => r === reps[0]);
    const count = sets.length === 1 ? '1 set' : `${sets.length} sets`;
    const repsPart = sameReps && reps[0] !== null ? `${sets.length} × ${reps[0]}` : count;
    const known = weights.filter(w => w !== null);
    let weightPart = '';
    if (known.length) {
        const min = Math.min(...known), max = Math.max(...known);
        weightPart = min === max ? ` @ ${short(min)} lb` : ` @ ${short(min)}–${short(max)} lb`;
    }
    return repsPart + weightPart;
}

/** 'Last: 10 @ 125 lb · Dec 16', or null when there is no earlier set. */
export function lastLine(last, todayIso) {
    if (!last) return null;
    return `Last: ${short(last.reps)} @ ${short(last.weight)} lb · ${formatShortDate(last.date, todayIso)}`;
}

/** Exercise names in the order they appear: logged ones by first set, then ones added but not logged yet. */
export function exerciseOrder(sets, pending) {
    const names = [];
    for (const s of sets) if (!names.includes(s.exercise)) names.push(s.exercise);
    for (const p of pending) if (!names.includes(p)) names.push(p);
    return names;
}
