// Loads that fail or arrive late, damaged links, and scripts that can't be
// downloaded. Each block names its GitHub issue.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
window.confirm = () => true;

const climbsOf = (id) => db.climbs.filter(c => c.session_id === id);
const climbing = db.sessions.filter(s => s.session_type === 'climbing' && climbsOf(s.session_id).length >= 2).map(s => s.session_id);
const training = db.sessions.filter(s => s.session_type === 'training').map(s => s.session_id);
const row = (id) => db.sessions.find(s => s.session_id === id);

const saveBtn = () => $('.bottom-bar .btn--bar');
const rating = () => Number($('.rating__btn--on')?.textContent) || null;
const climbNameField = () => $('#climb-name')?.value;
const tryAgain = () => $$('button').find(b => /^Try again$/i.test(b.textContent));
const onLogin = () => !!$('#login-email');
const lastStatus = () => $('#status').textContent;
const clear = () => $('#status').replaceChildren();
const text = () => $('#app').textContent;
const climbHash = (c) => `#/session/${c.session_id}/climb/${c.climb_id}`;

async function home() {
    location.hash = '#/';
    await until(() => byText('button', 'Start Climbing Session'));
    await sleep(50);   // let Home's own queries finish
    clear();
}
/** Goes to an address and holds the first query it sends; with `fails`, that query fails once released. */
async function openHeld(hash, { fails = false } = {}) {
    window.__release = null;
    window.__holdNext = true;
    if (fails) window.__failNext = 'offline';
    location.hash = hash;
    await until(() => window.__release);
    return window.__release;
}
async function signIn() {
    $('#login-email').value = 'test@example.com';
    $('#login-password').value = 'made-up';
    $('button[type="submit"]').click();
    await until(() => !onLogin());
    await sleep(100);
}

/** The app in a frame. change: edits its HTML first; it can then only show that it failed to start. */
async function frame({ hash = '', query = '', change = null }) {
    $('iframe')?.remove();
    const el = document.createElement('iframe');
    if (change) el.srcdoc = change(await (await fetch('app.html')).text());
    else el.src = `app.html${query}${hash}`;
    document.body.append(el);
    await new Promise(r => el.addEventListener('load', r));
    const app = () => el.contentDocument.querySelector('#app');
    return {
        text: () => app().textContent,
        find: (s) => el.contentDocument.querySelector(s),
        button: (label) => [...app().querySelectorAll('button')].find(b => b.textContent === label),
    };
}

// #64: a load that fails late never touches what's on screen by then.
async function lateFailure() {
    const [a, b] = climbing;
    const [climbA, climbB] = [climbsOf(a)[0], climbsOf(b)[1]];
    for (const [what, first, second, shown] of [
        ['session', `#/session/${a}`, `#/session/${b}`, () => !!saveBtn() && rating() === row(b).rating],
        ['same session again', `#/session/${a}`, `#/session/${a}`, () => !!saveBtn() && rating() === row(a).rating],
        ['training session', `#/session/${a}`, `#/session/${training[1]}`, () => !!$('.training') && rating() === row(training[1]).rating],
        ['climb', climbHash(climbA), climbHash(climbB), () => climbNameField() === climbB.boulder_name],
        ['same climb again', climbHash(climbA), climbHash(climbA), () => climbNameField() === climbA.boulder_name],
    ]) {
        // It fails after the second one loaded.
        await home();
        let fail = await openHeld(first, { fails: true });
        await home();
        location.hash = second;
        await until(shown);
        fail();
        await sleep(50);
        check(`#64 ${what}: a late failure leaves it as it is`, shown() && !lastStatus(), `${text()} | ${lastStatus()}`);

        // It fails while the second one is still loading.
        await home();
        fail = await openHeld(first, { fails: true });
        await home();
        const load = await openHeld(second);
        fail();
        await sleep(50);
        check(`#64 ${what}: a late failure doesn’t stop its loading`, /Loading/.test(text()) && !tryAgain(), text());
        load();
        await until(shown);
        check(`#64 ${what}: and it opens`, shown(), text());
    }

    // An answer from before signing out doesn't replace what was typed after signing back in.
    await home();
    const late = await openHeld(`#/session/${a}`);
    window.__auth.signOut();
    await until(onLogin);
    await signIn();
    await until(saveBtn);
    const other = row(a).rating === 10 ? 9 : row(a).rating + 1;
    $$('.rating__btn')[other - 1].click();
    late();
    await sleep(50);
    eq('#64 a late answer doesn’t undo a change made since', rating(), other);
}

// #68: a damaged link opens Home.
async function damagedLink() {
    for (const hash of ['#/session/%E0', '#/session/%', '#/session/S1000/climb/%E0%A4']) {
        const page = await frame({ hash });
        await until(() => page.button('Start Climbing Session'), 1000);
        check(`#68 ${hash} opens Home`, !!page.button('Start Climbing Session'), page.text());
    }
    const page = await frame({ hash: '#/session/%E0', query: '?token=none' });
    await until(() => page.find('#login-email'), 1000);
    check('#68 signed out: the login form', !!page.find('#login-email'), page.text());
    $('iframe').remove();

    // Followed while the app is open.
    await home();
    location.hash = `#/session/${climbing[0]}`;
    await until(saveBtn);
    location.hash = '#/session/%E0';
    await until(() => byText('button', 'Start Climbing Session'), 1000);
    check('#68 in the open app: goes Home', !!byText('button', 'Start Climbing Session'), text());
}

// #69: signing back in loads what the expired sign-in couldn't, and Edit Climb can be tried again.
async function afterSigningIn() {
    const climb = climbsOf(climbing[2])[0];
    for (const [what, hash, shown] of [
        ['session', `#/session/${climbing[2]}`, () => !!saveBtn() && rating() === row(climbing[2]).rating],
        ['training session', `#/session/${training[2]}`, () => !!$('.training')],
        ['Edit Climb', climbHash(climb), () => climbNameField() === climb.boulder_name],
    ]) {
        await home();
        window.__failNext = 'JWT expired';
        location.hash = hash;
        await until(onLogin);
        await sleep(50);
        await signIn();
        await until(shown, 1000);
        check(`#69 ${what}: signing back in opens it`, shown() && !tryAgain(), text());
    }

    await home();
    window.__failNext = 'offline';
    location.hash = climbHash(climb);
    await until(() => $('.error-text'));
    check('#69 Edit Climb: a failed load offers Try Again', !!tryAgain(), text());
    window.__failNext = 'still offline';
    tryAgain()?.click();
    await until(() => /still offline/.test($('.error-text')?.textContent), 1000);
    check('#69 Edit Climb: failing again keeps Try Again', /still offline/.test(text()) && !!tryAgain(), text());
    tryAgain()?.click();
    await until(() => climbNameField(), 1000);
    check('#69 Edit Climb: Try Again opens it', climbNameField() === climb.boulder_name, text());
    await home();
}

// #82: a script that can't be downloaded says so, with a Reload button.
async function failedScript() {
    const map = (edit) => (html) => html.replace(/(<script type="importmap">)(.*?)(<\/script>)/s, (_, open, json, close) => {
        const data = JSON.parse(json);
        edit(data);
        return open + JSON.stringify(data) + close;
    });
    for (const [what, change] of [
        ['app.js', (html) => html.replace(/src="js\/app\.js[^"]*"/, 'src="js/missing.js"')],
        ['one of its modules', map(d => { d.imports['./js/logic/grades.js'] = './js/missing.js'; })],
        ['supabase-js', map(d => { d.imports['@supabase/supabase-js'] = './js/missing.js'; })],
        ['a file with the wrong hash', map(d => {
            const file = './js/state.js?wrong-hash';   // its own address: the browser remembers that it failed
            d.imports['./js/state.js'] = file;
            d.integrity = { [file]: `sha384-${'A'.repeat(64)}` };
        })],
    ]) {
        const page = await frame({ change });
        await until(() => page.button('Reload'), 1000);
        check(`#82 ${what}: says it couldn’t load`, /Couldn’t load/.test(page.text()) && !/Loading/.test(page.text()), page.text());
        check(`#82 ${what}: offers Reload`, !!page.button('Reload'), page.text());
    }
    const page = await frame({});
    await until(() => page.button('Start Climbing Session'), 1000);
    check('#82 nothing missing: starts as usual', !!page.button('Start Climbing Session') && !page.button('Reload'), page.text());
    $('iframe').remove();
}

finish(async () => {
    await until(() => byText('button', 'Start Climbing Session'));
    await lateFailure();
    await damagedLink();
    await afterSigningIn();
    await failedScript();
});
