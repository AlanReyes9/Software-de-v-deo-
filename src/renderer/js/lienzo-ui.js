// Editor del lienzo vertical: colocar, cambiar de tamaño y encuadrar cada elemento viendo el resultado real.
import { h, field, check, select, openDialog, toast } from './dom.js';
import { icon } from './icons.js';
import { FORMATS, ITEM_FITS, TEMPLATES, PROGRAM, cleanItem, dragRect, itemRect, template } from './lienzo.js';
import { pipRect, pipMoveVertical } from './pip.js';

const EDGES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CAMS = ['camara', 'llamada', 'ndi'];

export function verticalDialog(engine, onClose) {
  const L = () => engine.layout;
  let sel = L().items.at(-1)?.id || '';
  const undo = [];
  let saved = '';
  const state = () => JSON.stringify([L(), engine.sources.map((s) => [s.id, s.pip.v || null])]);
  saved = state();
  // Cada gesto o cambio terminado es un paso que se puede deshacer.
  const commit = () => { const now = state(); if (now === saved) return; undo.push(saved); if (undo.length > 40) undo.shift(); saved = now; undoB.disabled = false; engine.changed(); };

  const cv = h('canvas', { 'aria-hidden': 'true' });
  const ctx = cv.getContext('2d', { alpha: false });
  const box = h('div', { class: 'vbox', tabIndex: 0, role: 'group', 'aria-label': 'Elemento seleccionado. Muévelo con las flechas' }, EDGES.map((e) => h('i', { class: `h-${e}`, 'data-edge': e })));
  const guideX = h('b', { class: 'gx', hidden: true }); const guideY = h('b', { class: 'gy', hidden: true });
  const stage = h('div', { class: 'vstage' }, cv, guideX, guideY, box);
  const list = h('div', { class: 'items vlist' });
  const props = h('div', { class: 'f vprops' });
  const name = (src) => (src === PROGRAM ? 'Programa' : engine.get(src)?.name || '—');
  const item = () => L().items.find((i) => i.id === sel);
  const pips = () => (L().pips ? engine.pips.filter((l) => l.on) : []);
  const pip = () => (sel.startsWith('pip:') ? engine.get(sel.slice(4)) : null);
  const size = () => [engine.vertical.width, engine.vertical.height];

  // Rectángulo del elemento elegido, en % del lienzo.
  const rect = () => {
    const i = item(); if (i) return i;
    const s = pip(); if (!s || !pips().some((l) => l.id === s.id)) return null;
    const [w, hh] = size(); const r = pipRect(s.pip, w, hh);
    return { x: (r.x / w) * 100, y: (r.y / hh) * 100, w: (r.w / w) * 100, h: (r.h / hh) * 100 };
  };
  const apply = (r, resized) => {
    const i = item();
    if (i) { Object.assign(i, cleanItem({ ...i, ...r })); return; }
    const s = pip(); if (!s) return;
    const [w, hh] = size();
    const now = pipRect(s.pip, w, hh);
    const scale = resized ? (r.w / 100) * w / now.w : 1;
    pipMoveVertical(s.pip, (r.x / 100) * w, (r.y / 100) * hh, w, hh, resized ? (s.pip.v?.size ?? s.pip.size) * scale : 0);
  };
  const place = () => {
    const r = rect(); box.hidden = !r; if (!r) return;
    box.classList.toggle('is-pip', !!pip());
    for (const [k, v] of [['left', r.x], ['top', r.y], ['width', r.w], ['height', r.h]]) box.style[k] = `${v}%`;
    for (const [k, el] of Object.entries(nums)) if (document.activeElement !== el) el.value = Math.round(r[k] * 10) / 10;
  };

  let nums = {};
  function drawProps() {
    nums = {};
    const i = item(); const s = pip();
    if (!i && !s) { props.replaceChildren(h('p', { class: 'note' }, 'Elige un elemento de la lista o tócalo en el lienzo.')); return; }
    const n = (k, label) => { const e = h('input', { type: 'number', step: 1, 'data-v': k, onchange: () => { if (e.value !== '') apply({ ...rect(), [k]: Number(e.value) }, k === 'w'); place(); commit(); } }); nums[k] = e; return field(label, e); };
    if (s) {
      props.replaceChildren(h('h3', {}, `PiP: ${s.name}`), h('div', { class: 'four' }, n('x', 'X %'), n('y', 'Y %'), n('w', 'Ancho %')),
        h('p', { class: 'note' }, 'Esta posición solo cambia en vertical. La forma y el borde son los del PiP.'),
        h('button', { onclick: () => { delete s.pip.v; place(); commit(); } }, 'Usar la posición del horizontal'));
      place(); return;
    }
    const slide = (k, label, min, max) => field(label, h('input', { type: 'range', min, max, value: i[k], 'data-v': k, oninput: (e) => { i[k] = Number(e.target.value); }, onchange: commit }));
    const srcs = [[PROGRAM, 'Programa (lo que esté al aire)'], ...engine.sources.filter((x) => x.type !== 'mic').map((x) => [x.id, x.name])];
    const fill = (r) => () => { Object.assign(i, r); place(); commit(); };
    props.replaceChildren(
      h('h3', {}, name(i.src)),
      h('div', { class: 'two' }, field('Contenido', select(srcs, i.src, (v) => { i.src = v; draw(); commit(); })), field('Encaje', select(Object.entries(ITEM_FITS), i.fit, (v) => { i.fit = v; drawProps(); commit(); }))),
      h('div', { class: 'four' }, n('x', 'X %'), n('y', 'Y %'), n('w', 'Ancho %'), n('h', 'Alto %')),
      h('div', { class: 'line wrap' }, h('button', { onclick: fill({ x: 0, y: 0, w: 100, h: 100 }) }, 'Todo el lienzo'), h('button', { onclick: fill({ x: 0, y: 0, w: 100, h: 50 }) }, 'Mitad de arriba'), h('button', { onclick: fill({ x: 0, y: 50, w: 100, h: 50 }) }, 'Mitad de abajo'), h('button', { onclick: () => { i.x = (100 - i.w) / 2; i.y = (100 - i.h) / 2; place(); commit(); } }, 'Centrar')),
      h('div', { class: 'two' }, slide('zoom', 'Acercar', 100, 500), slide('round', 'Redondear esquinas', 0, 100)),
      i.fit !== 'auto' && h('div', { class: 'two' }, slide('fx', 'Encuadre: izquierda a derecha', 0, 100), slide('fy', 'Encuadre: arriba a abajo', 0, 100)) || ''
    );
    place();
  }
  let seen = '';
  const outside = () => [...pips().map((l) => l.id), ...L().items.map((i) => i.id)].join();
  function draw() {
    seen = outside();
    const items = L().items;
    if (!rect()) sel = items.at(-1)?.id || '';
    const small = (ic, label, fn, off) => h('button', { onclick: (e) => { e.stopPropagation(); fn(); }, 'aria-label': label, title: label, disabled: off }, typeof ic === 'string' ? ic : icon(ic[0]));
    const swap = (a, b) => { [items[a], items[b]] = [items[b], items[a]]; draw(); commit(); };
    const row = (id, text, ...btns) => h('div', { class: sel === id ? 'on' : '' }, h('button', { class: 'pick', 'aria-pressed': String(sel === id), onclick: () => { sel = id; draw(); } }, text), btns);
    list.replaceChildren(
      ...pips().map((l) => row(`pip:${l.id}`, `PiP: ${name(l.id)}`)).reverse(),
      ...items.map((i, k) => row(i.id, name(i.src),
        h('input', { type: 'checkbox', checked: i.on, title: 'Mostrar', 'aria-label': `Mostrar ${name(i.src)}`, onchange: (e) => { i.on = e.target.checked; commit(); } }),
        small('↑', 'Traer delante', () => swap(k, k + 1), k === items.length - 1), small('↓', 'Llevar detrás', () => swap(k, k - 1), k === 0),
        small(['trash'], 'Quitar', () => { items.splice(k, 1); draw(); commit(); }))).reverse()
    );
    if (!list.children.length) list.append(h('div', {}, h('span', {}, 'Lienzo vacío: añade un elemento.')));
    drawProps();
  }

  // Arrastre con ratón, dedo o lápiz: mueve el elemento o tira de uno de sus bordes.
  const at = (e) => { const b = cv.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * 100, ((e.clientY - b.top) / b.height) * 100]; };
  const hit = (x, y) => {
    const [w, hh] = size(); const inside = (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const p = pips().slice().reverse().find((l) => { const r = pipRect(engine.get(l.id).pip, w, hh); return inside({ x: (r.x / w) * 100, y: (r.y / hh) * 100, w: (r.w / w) * 100, h: (r.h / hh) * 100 }); });
    return p ? `pip:${p.id}` : L().items.slice().reverse().find((i) => i.on && inside(i))?.id;
  };
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e);
    const edge = e.target.dataset?.edge || 'move';
    if (edge === 'move') { const id = hit(x, y); if (!id) return; if (id !== sel) { sel = id; draw(); } }
    const lines = (a, b) => [0, 50, 100, ...L().items.filter((i) => i.on && i.id !== sel).flatMap((i) => [i[a], i[a] + i[b]])];
    drag = { edge, x, y, r: { ...rect() }, lx: lines('x', 'w'), ly: lines('y', 'h') };
    stage.setPointerCapture(e.pointerId); box.focus({ preventScroll: true }); e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = at(e);
    const free = e.altKey ? 0 : 1.5; // Alt desactiva el imán
    const r = dragRect(drag.r, drag.edge, x - drag.x, y - drag.y, drag.lx, drag.ly, free);
    apply(r, drag.edge !== 'move');
    const now = rect(); const on = (v, l) => l.find((k) => Math.abs(k - v) < 0.02);
    const gx = [now.x, now.x + now.w, now.x + now.w / 2].map((v) => on(v, drag.lx)).find((v) => v !== undefined);
    const gy = [now.y, now.y + now.h, now.y + now.h / 2].map((v) => on(v, drag.ly)).find((v) => v !== undefined);
    guideX.hidden = gx === undefined; guideX.style.left = `${gx}%`; guideY.hidden = gy === undefined; guideY.style.top = `${gy}%`;
    place();
  });
  for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, () => { if (!drag) return; drag = null; guideX.hidden = guideY.hidden = true; commit(); });
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Delete' && item()) { L().items = L().items.filter((i) => i.id !== sel); draw(); commit(); return; }
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const k = e.shiftKey ? 5 : 0.5; const r = rect();
    apply({ ...r, x: r.x + d[0] * k, y: r.y + d[1] * k }); place(); commit();
  });

  const undoB = h('button', { id: 'v-undo', disabled: true, onclick: () => {
    const back = undo.pop(); if (!back) return;
    const [layout, vs] = JSON.parse(back);
    for (const [id, v] of vs) { const s = engine.get(id); if (s) { if (v) s.pip.v = v; else delete s.pip.v; } }
    engine.setLayout(layout); saved = state(); undoB.disabled = !undo.length; controls(); draw();
  } }, 'Deshacer');
  const useTemplate = (key) => {
    const cam = engine.sources.find((s) => CAMS.includes(s.type) && s.id !== engine.airId) || engine.sources.find((s) => CAMS.includes(s.type));
    const t = template(key, L().format, cam?.id || '');
    if (!cam && ['arriba', 'camara', 'circulo'].includes(key)) toast('Añade una cámara y vuelve a elegir la plantilla: por ahora queda solo el programa.');
    engine.setLayout({ ...L(), ...t }); sel = ''; controls(); draw(); commit();
  };
  const top = h('div', { class: 'f' });
  const controls = () => top.replaceChildren(
    h('div', { class: 'two' },
      field('Plantilla', select([['', 'Elegir…'], ...Object.entries(TEMPLATES)], '', (v) => { if (v) useTemplate(v); })),
      field('Formato', Object.assign(select(Object.entries(FORMATS).map(([k, [t]]) => [k, t]), L().format, (v) => { engine.setLayout({ ...L(), format: v }); draw(); commit(); }), { disabled: engine.vLocked, title: engine.vLocked ? 'No se puede cambiar mientras grabas o emites en vertical' : '' }))),
    h('div', { class: 'two' },
      field('Fondo', select([['color', 'Color'], ['desenfoque', 'Programa desenfocado']], L().back, (v) => { L().back = v; commit(); })),
      field('Color de fondo', h('input', { type: 'color', value: L().color, oninput: (e) => { L().color = e.target.value; }, onchange: commit }))),
    h('div', { class: 'two' }, check('Mostrar los PiP', L().pips, (v) => { L().pips = v; draw(); commit(); }), check('Mostrar capas y rótulos', L().layers, (v) => { L().layers = v; commit(); })),
    field('Altura de los rótulos', h('input', { type: 'range', min: 30, max: 100, value: L().base, oninput: (e) => { L().base = Number(e.target.value); }, onchange: commit }))
  );
  const adder = select([['', '+ Añadir elemento…'], [PROGRAM, 'Programa'], ...engine.sources.filter((s) => s.type !== 'mic').map((s) => [s.id, s.name])], '', (v) => {
    adder.value = ''; if (!v) return;
    if (L().items.length >= 20) { toast('El lienzo admite hasta 20 elementos'); return; }
    const i = cleanItem({ src: v, x: 20, y: 30, w: 60, h: 34, fit: ['rotulo', 'web', 'imagen'].includes(engine.get(v)?.type) ? 'ajustar' : 'llenar' });
    L().items.push(i); sel = i.id; draw(); commit();
  });
  adder.id = 'v-add'; adder.setAttribute('aria-label', 'Añadir elemento');

  controls();
  const close = openDialog('Lienzo vertical', h('div', { class: 'vedit' }, h('div', { class: 'vwrap' }, stage), h('div', { class: 'vside' }, top, h('h3', {}, 'Elementos, de delante a atrás'), list, adder, props,
    h('p', { class: 'note' }, 'Los cambios se ven al instante, también al aire. El sonido es siempre el del programa.'))),
  [undoB, h('span', { class: 'grow' }), h('button', { class: 'accent', onclick: () => close() }, 'Listo')], 'wide');
  draw();
  const timer = setInterval(() => {
    if (!stage.isConnected || !stage.closest('dialog').open) { clearInterval(timer); commit(); onClose?.(); return; }
    const [w, hh] = size();
    if (w < 3) return;
    const cw = 400; const ch = Math.round((cw * hh) / w);
    if (cv.height !== ch || cv.width !== cw) { cv.width = cw; cv.height = ch; stage.style.aspectRatio = `${w}/${hh}`; stage.style.setProperty('--r', w / hh); }
    ctx.drawImage(engine.vertical, 0, 0, cw, ch);
    // Los PiP y las entradas también cambian desde fuera (teclado, mandos externos).
    if (!drag && seen !== outside()) draw(); else place();
  }, 50);
}
