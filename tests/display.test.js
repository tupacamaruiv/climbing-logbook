// #78: what's shown at phone width.
import { check, eq, sleep, until, $, byText, finish } from './helpers.js';

const db = window.__db;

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

finish(async () => {
    window.confirm = () => true;
    await until(() => byText('button', 'Start Climbing Session'));
    await trainingDates();
});
