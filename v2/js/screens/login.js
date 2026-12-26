// Sign-in screen.
//
// data:    { email, error, busy }
// actions: { signIn(email, password) }

import { h } from '../dom.js';
import { topbar } from '../components/topbar.js';

export function render(container, data, actions) {
    const email = h('input', {
        id: 'login-email', class: 'field__input', type: 'email', value: data.email,
        autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true,
    });
    const password = h('input', {
        id: 'login-password', class: 'field__input', type: 'password',
        autocomplete: 'current-password', required: true,
    });

    const form = h('form', {
        class: 'login__form',
        onSubmit: (e) => {
            e.preventDefault();
            actions.signIn(email.value.trim(), password.value);
        },
    },
        h('p', { class: 'login__intro' }, 'Sign in to your logbook.'),
        h('div', { class: 'field' },
            h('label', { class: 'field__label', for: 'login-email' }, 'Email'), email),
        h('div', { class: 'field' },
            h('label', { class: 'field__label', for: 'login-password' }, 'Password'), password),
        data.error && h('p', { class: 'error-text', role: 'alert' }, data.error),
        h('button', { type: 'submit', class: 'btn btn--primary', disabled: data.busy },
            data.busy ? 'Signing In…' : 'Sign In'),
    );

    container.replaceChildren(
        topbar({ title: 'Climbing Logger' }),
        h('div', { class: 'screen__body' }, form),
    );

    if (!data.busy) (data.email ? password : email).focus();
}
