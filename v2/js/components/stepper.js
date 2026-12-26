// A big -/+ stepper in a card: label on the left, value between the buttons.
// Used for Add Climb's attempts (M3) and the training reps and weight (M4).

import { h, icon } from '../dom.js';

const MINUS = 'M5 12h14';
const PLUS = 'M12 5v14M5 12h14';

/** value: a number; onChange(newValue). The value never goes below min or above max. */
export function stepper({ label, value, min = 0, max = Infinity, step = 1, onChange, noun = label.toLowerCase() }) {
    const set = (v) => onChange(Math.min(max, Math.max(min, v)));
    return h('div', { class: 'stepper card' },
        h('span', { class: 'stepper__label' }, label),
        h('div', { class: 'stepper__controls' },
            h('button', {
                type: 'button', class: 'stepper__btn', 'aria-label': `Fewer ${noun}`,
                disabled: value <= min, onClick: () => set(value - step),
            }, icon(MINUS)),
            h('span', { class: 'stepper__value mono', 'aria-live': 'polite' }, value),
            h('button', {
                type: 'button', class: 'stepper__btn', 'aria-label': `More ${noun}`,
                disabled: value >= max, onClick: () => set(value + step),
            }, icon(PLUS)),
        ),
    );
}
