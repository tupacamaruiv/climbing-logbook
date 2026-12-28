// #78 and #79: what's shown at phone width.
import { check, eq, sleep, until, $, $$, byText, finish } from './helpers.js';

const db = window.__db;
const status = await import('../js/components/status.js');

// A small iPhone with Display Zoom on. Most are 375px or wider.
$('#app').style.width = '320px';

async function go(hash, ready) {
    location.hash = hash;
    await until(() => location.hash === hash && ready());
    await sleep(50);
}
const open = (session) => go(`#/session/${session.session_id}`, () => $('.bottom-bar'));
const thisYear = String(new Date().getFullYear());

async function trainingDates() {
    const text = () => $('.training__date .picker__text');
    const fits = () => text().scrollWidth <= text().clientWidth;
    const choose = (date) => {
        const input = $('.training__date input');
        input.value = date;
        input.dispatchEvent(new Event('change'));
    };

    const old = db.sessions.find(s => s.session_type === 'training' && s.date.startsWith('2025'));
    await open(old);
    check('#78 a 2025 training session shows its year', / 2025$|, 2025$/.test(text().textContent), text().textContent);

    choose('2025-10-24');
    eq('#78 the weekday, date and year', text().textContent, 'Fri, Oct 24, 2025');
    check('#78 the full date fits', fits(), `${text().scrollWidth} in ${text().clientWidth}`);

    choose(`${thisYear}-01-05`);
    check('#78 this year’s dates have no year', /^\w{3}, Jan 5$/.test(text().textContent), text().textContent);
}

/** Shows a message and checks it's clear of the bottom bar and still on the screen. */
function checkMessage(where) {
    status.showStatus('Squat: set 1 logged, but not the changes you made while it was saving');
    const message = $('.status__msg').getBoundingClientRect(), bar = $('.bottom-bar').getBoundingClientRect();
    check(`#79 ${where}: the message is above the bottom bar`, message.bottom <= bar.top && message.top > 0,
        `message ${message.top}-${message.bottom}, bar from ${bar.top}`);
}

async function messages() {
    const training = db.sessions.find(s => s.session_type === 'training');
    const climb = db.climbs[0];
    await open(training);
    checkMessage('training session');
    await open(db.sessions.find(s => s.session_id === climb.session_id));
    checkMessage('climbing session');
    await go(`#/session/${climb.session_id}/climb/new`, () => $('.add-climb'));
    checkMessage('Add Climb');
    await go(`#/session/${climb.session_id}/climb/${climb.climb_id}`, () => $('.add-climb'));
    checkMessage('Edit Climb');

    // Without a bottom bar, it stays at the bottom.
    await go('#/', () => byText('button', 'Start Climbing Session'));
    status.showStatus('Session saved');
    const gap = document.documentElement.clientHeight - $('.status__msg').getBoundingClientRect().bottom;
    check('#79 Home: the message is at the bottom', $$('.bottom-bar').length === 0 && Math.round(gap) === 20, `${gap}px`);
}

finish(async () => {
    window.confirm = () => true;
    await until(() => byText('button', 'Start Climbing Session'));
    await trainingDates();
    await messages();
});
