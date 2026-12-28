// A small element builder used by screens and components.
//
//   h('button', { class: 'btn', onClick: go, disabled: busy }, 'Sign In')
//
// Children may be strings, numbers, nodes, arrays, or null/false (skipped).
// Strings always become text nodes, so database text can never be read as HTML.
// No inline styles: pass classes (architecture rule 5).

// Each element's event handlers, as { [event]: fn }, so show() can hand them to another element.
const handlers = new WeakMap();

export function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    handlers.set(el, {});
    for (const [key, value] of Object.entries(props || {})) {
        if (value === null || value === undefined || value === false) continue;
        if (key === 'style') throw new Error('Use classes, not inline styles');
        if (key.startsWith('on') && typeof value === 'function') {
            const event = key.slice(2).toLowerCase();
            handlers.get(el)[event] = value;
            el.addEventListener(event, (e) => handlers.get(el)[event]?.(e));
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

/** The text box being typed in, or null. */
export function typingIn() {
    const el = document.activeElement;
    return el?.matches('textarea, input[type="text"]') ? el : null;
}

/** The elements from a child of root down to el. */
function pathTo(root, el) {
    const path = [];
    for (let node = el; node !== root; node = node.parentNode) path.unshift(node);
    return path;
}

/**
 * Shows these nodes in the container instead of what's there, like
 * replaceChildren. But the text box being typed in stays, if the nodes have
 * one with its id: replacing it would close a phone's keyboard and lose the
 * cursor. So it and the elements around it are updated, and only the rest is
 * replaced.
 */
export function show(container, ...nodes) {
    const screen = document.createElement('div');
    screen.append(...nodes);
    const box = typingIn();
    const newBox = box?.id && container.contains(box) && screen.querySelector(`#${CSS.escape(box.id)}`);
    if (newBox) {
        const path = pathTo(container, box), newPath = pathTo(screen, newBox);
        if (path.length === newPath.length && path.every((el, i) => el.tagName === newPath[i].tagName)) {
            path.forEach((el, i) => update(el, newPath[i]));
            if (box.value !== newBox.value) box.value = newBox.value;   // setting it moves the cursor
            return;
        }
    }
    container.replaceChildren(...screen.childNodes);
}

/** Gives el the attributes, handlers and neighbours of its newer version. */
function update(el, newer) {
    for (const { name } of [...el.attributes]) if (!newer.hasAttribute(name)) el.removeAttribute(name);
    for (const { name, value } of newer.attributes) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    handlers.set(el, handlers.get(newer));

    const siblings = [...newer.parentNode.childNodes], at = siblings.indexOf(newer);
    for (const node of [...el.parentNode.childNodes]) if (node !== el) node.remove();
    el.before(...siblings.slice(0, at));
    el.after(...siblings.slice(at + 1));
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
