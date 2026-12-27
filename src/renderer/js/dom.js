import { icon } from './icons.js';
export const $ = (id) => document.getElementById(id);

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

export const field = (label, control) => h('label', { class: 'f' }, h('span', {}, label), control);
export const check = (label, checked, onchange) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), label);
export const select = (options, value, onchange) => {
  const s = h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v }, t)));
  s.value = value;
  return s;
};

export function toast(msg, err = false) {
  const t = h('div', { class: `toast${err ? ' err' : ''}` }, msg);
  $('toasts').append(t);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => t.remove(), err ? 9000 : 4500);
}

// Columna de elección que acompaña a varios diálogos seguidos (la lista de tipos de «Añadir entrada»).
let rail = null;
export const setRail = (node) => { rail = node; };

export function openDialog(title, body, buttons = [], cls = '') {
  const d = $('dlg');
  d.className = rail ? 'railed' : cls;
  const close = () => { rail = null; d.close(); };
  const parts = () => [h('div', { class: 'db-body' }, [body].flat().filter(Boolean)), h('div', { class: 'df' }, buttons.length ? buttons : h('button', { class: 'accent', onclick: close }, 'Listo'))];
  d.replaceChildren(
    h('div', { class: 'dh' }, h('h2', {}, title), h('button', { onclick: close, 'aria-label': 'Cerrar' }, icon('close'))),
    ...(rail ? [h('div', { class: 'rail-in' }, rail, h('div', { class: 'pane' }, ...parts()))] : parts())
  );
  d.onclose = () => { if (!d.open) { rail = null; d.replaceChildren(); } };
  if (!d.open) d.showModal();
  return close;
}

export const cleanError = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
