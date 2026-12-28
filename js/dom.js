// A small element builder used by screens and components.
//
//   h('button', { class: 'btn', onClick: go, disabled: busy }, 'Sign In')
//
// Children may be strings, numbers, nodes, arrays, or null/false (skipped).
// Strings always become text nodes, so database text can never be read as HTML.
// No inline styles: pass classes (architecture rule 5).

export function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
        if (value === null || value === undefined || value === false) continue;
        if (key === 'style') throw new Error('Use classes, not inline styles');
        if (key.startsWith('on') && typeof value === 'function') {
            el.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key === 'class') {
            el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
        } else if (key === 'value') {
            el.value = value;
        } else if (value === true) {
            el.setAttribute(key, '');
        } else {
            el.setAttribute(key, String(value));
        }
    }
    append(el, children);
    return el;
}

function append(el, children) {
    for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        if (Array.isArray(child)) append(el, child);
        else el.append(child instanceof Node ? child : String(child));
    }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A stroke icon from one path, e.g. icon('M15 18l-6-6 6-6') for a back chevron. */
export function icon(d, size = 24) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [k, v] of Object.entries({
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) svg.setAttribute(k, String(v));
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
}
