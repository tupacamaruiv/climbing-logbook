// Home. Each block names its GitHub issue.
import { check, sleep, until, $, byText, finish } from './helpers.js';

const picker = () => $('#home-location');
function choose(name) {
    picker().value = name;
    picker().dispatchEvent(new Event('change'));
}

// #58: a location chosen while Recent Sessions reloads stays chosen.
async function chosenWhileLoading() {
    await until(() => picker() && !picker().disabled && $('.session-row'));
    choose('Sample Gym');
    location.hash = '#/sessions';
    await until(() => $('.sessions__filter') && $('.session-row'));
    window.__delayNext = 300;
    location.hash = '#/';
    await until(() => picker());
    choose('Test Wall');
    await sleep(400);
    check('#58 the location stays as chosen', picker().value === 'Test Wall', picker().value);
    byText('button', 'Start Climbing Session').click();
    await until(() => $('.session__location select option:checked')?.value);
    check('#58 the new session starts there', $('.session__location select').value === 'Test Wall', $('.session__location select').value);
}

finish(chosenWhileLoading);
