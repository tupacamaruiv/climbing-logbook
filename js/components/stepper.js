// A big -/+ stepper. Used for Add Climb's attempts (M3) and the training
// reps and weight (M4).
//
// Layouts:
//   'row'     (default) a card: label on the left, value between the buttons
//   'column'  label on top, big value, buttons under it (training set entry)
//   'compact' a row with smaller buttons, no card (editing a logged set)
//
// The value is either a number (shown as text, '–' when null) or, with
// `input`, a text box the user can type into (training weight, e.g. 32.5).

import { h, icon } from '../dom.js';

const MINUS = 'M5 12h14';
const PLUS = 'M12 5v14M5 12h14';

/**
 * value: a number or null; onChange(newValue), clamped to min..max.
 * Or, for values that aren't plain integers: onStep(delta) and canDecrease(value).
 * input: { id, onInput(text), label } to make the value a typed text box (value is then its text).
 * Typing doesn't re-render the screen, so the minus button is kept up to date here.
 */
export function stepper({
    label, value, min = 0, max = Infinity, step = 1, onChange = null,
    onStep = null, canDecrease = null, input = null,
    layout = 'row', noun = label.toLowerCase(), lessLabel = null, moreLabel = null,
}) {
    const stepBy = onStep || ((delta) => onChange(Math.min(max, Math.max(min, (value ?? min) + delta))));
    const decreaseOk = canDecrease || ((v) => v !== null && v > min);
    const increaseOk = onStep ? true : (value === null || value < max);

    const valueEl = input
        ? h('input', {
            id: input.id, class: 'stepper__value stepper__input mono', type: 'text',
            inputmode: 'decimal', autocomplete: 'off', value: value ?? '',
            'aria-label': input.label || label,
            onInput: (e) => {
                input.onInput(e.target.value);
                minus.disabled = !decreaseOk(e.target.value);
            },
        })
        : h('span', { class: 'stepper__value mono', 'aria-live': 'polite' }, value ?? '–');

    const minus = h('button', {
        type: 'button', class: 'stepper__btn', 'aria-label': lessLabel || `Fewer ${noun}`,
        disabled: !decreaseOk(value), onClick: () => stepBy(-step),
    }, icon(MINUS));
    const plus = h('button', {
        type: 'button', class: 'stepper__btn', 'aria-label': moreLabel || `More ${noun}`,
        disabled: !increaseOk, onClick: () => stepBy(step),
    }, icon(PLUS));

    if (layout === 'column') {
        return h('div', { class: 'stepper stepper--column' },
            input ? h('label', { class: 'stepper__label', for: input.id }, label)
                : h('span', { class: 'stepper__label' }, label),
            valueEl,
            h('div', { class: 'stepper__controls' }, minus, plus),
        );
    }
    return h('div', { class: ['stepper', layout === 'compact' ? 'stepper--compact' : 'card'] },
        h('span', { class: 'stepper__label' }, label),
        h('div', { class: 'stepper__controls' }, minus, valueEl, plus),
    );
}
