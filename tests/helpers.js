// Shared by the test pages. run.py reads the PASS/FAIL lines from <pre id="results">
// and needs the final DONE line, so every test page ends with finish(run).

const out = [];
const results = document.createElement('pre');
results.id = 'results';
document.body.append(results);

export function check(name, ok, detail = '') {
    out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : '  -- ' + detail}`);
    results.textContent = out.join('\n');
}

export function eq(name, got, want) {
    const a = JSON.stringify(got), b = JSON.stringify(want);
    check(name, a === b, `got ${a} want ${b}`);
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** Waits until fn() is truthy (or ms pass) and returns its last value. */
export async function until(fn, ms = 3000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(20); }
    return fn();
}

export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];
export const byText = (sel, text) => $$(sel).find(el => el.textContent.trim() === text);

// An error the app doesn't catch fails the run.
window.addEventListener('error', e => check('no uncaught error', false, e.message));
window.addEventListener('unhandledrejection', e => check('no unhandled rejection', false, e.reason?.stack || e.reason));

export async function finish(run) {
    try {
        await run();
    } catch (e) {
        check('test ran to the end', false, e.stack);
    }
    const failed = out.filter(l => l.startsWith('FAIL')).length;
    out.push(`DONE ${out.length - failed} passed, ${failed} failed`);
    results.textContent = out.join('\n');
}
