// Editor de pantallas divididas: qué entrada va en cada recuadro, dónde y con qué tamaño.
import { $, h, field, check, select, openDialog, toast } from './dom.js';
import { icon } from './icons.js';
import { dragRect, ITEM_FITS } from './lienzo.js';
import { MAX_BOXES, SPLITS, cleanBox, splitBoxes } from './division.js';
import { fxDialog, fxLabel } from './efectos-ui.js';

const STORE = 'cabina.divisiones';
const own = () => { try { return JSON.parse(localStorage[STORE] || '[]').slice(0, 40); } catch { return []; } };
const NUMS = ['x', 'y', 'w', 'h'];
export const EDGES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function thumb(boxes) {
  return h('span', { class: 'mini', 'aria-hidden': 'true' }, boxes.map((b, i) => h('i', { style: `left:${b.x}%;top:${b.y}%;width:${b.w}%;height:${b.h}%` }, String(i + 1))));
}
const gallery = (onPick) => h('div', { class: 'gallery' },
  Object.entries(SPLITS).map(([k, [name, boxes]]) => h('button', { 'data-split': k, onclick: () => onPick(name, splitBoxes(k)) }, thumb(boxes), name)),
  own().map((t) => h('button', { onclick: () => onPick(t.name, t.boxes.map(cleanBox)) }, thumb(t.boxes), t.name)));

// Entradas con imagen que pueden ir en un recuadro; primero las que más se usan para esto.
export const usable = (engine, id = '') => engine.sources.filter((s) => s.type !== 'mic' && s.id !== id && !engine.contains(s.id, id));
const RANK = { set: 4, retardo: 4, diapositivas: 1, camara: 0, llamada: 0, ndi: 0, flujo: 1, pantalla: 1, lista: 2, division: 4, rotulo: 5, color: 5 };

export function splitPicker(engine, close) {
  return [h('p', { class: 'note' }, 'Elige una disposición. Se rellena con tus entradas y después puedes cambiar cada recuadro.'), gallery(async (name, boxes) => {
    const list = usable(engine).sort((a, b) => (RANK[a.type] ?? 3) - (RANK[b.type] ?? 3));
    boxes.forEach((b, i) => { b.src = list[i]?.id || ''; });
    close();
    splitDialog(engine, await engine.add({ type: 'division', name, split: { boxes } }));
  })];
}

// Sirve también para los sets virtuales, que añaden lo suyo con extra: { title, left, right, over, render }.
export function splitDialog(engine, s, extra = null) {
  const L = s.split; let sel = (extra ? L.boxes.at(-1) : L.boxes[0])?.id || '';
  const touch = () => engine.changed();
  const cv = h('canvas', { width: 960, height: 540, 'aria-hidden': 'true' }); const ctx = cv.getContext('2d', { alpha: false });
  const box = h('div', { class: 'vbox', tabIndex: 0, role: 'group', 'aria-label': 'Recuadro seleccionado. Muévelo con las flechas' }, EDGES.map((e) => h('i', { class: `h-${e}`, 'data-edge': e })));
  const stage = h('div', { class: 'vstage flat' }, cv, box);
  const item = () => L.boxes.find((b) => b.id === sel);
  let nums = {};
  const place = () => {
    const b = item(); box.hidden = !b; if (!b) return;
    for (const [k, v] of [['left', b.x], ['top', b.y], ['width', b.w], ['height', b.h]]) box.style[k] = `${v}%`;
    for (const [k, el] of Object.entries(nums)) if (document.activeElement !== el) el.value = Math.round(b[k] * 10) / 10;
  };
  const apply = (r) => { const b = item(); if (b) { Object.assign(b, cleanBox({ ...b, ...r })); place(); } };

  const options = () => [['', 'Vacío'], ...usable(engine, s.id).map((x) => [x.id, x.name])];
  const list = h('div', { class: 'items vlist' }); const props = h('div', { class: 'f vprops' });
  const small = (text, label, fn, off) => h('button', { onclick: (e) => { e.stopPropagation(); fn(); }, title: label, 'aria-label': label, disabled: off }, text);
  function draw() {
    if (!item()) sel = L.boxes[0]?.id || '';
    const swap = (a, b) => { [L.boxes[a], L.boxes[b]] = [L.boxes[b], L.boxes[a]]; draw(); touch(); };
    list.replaceChildren(...L.boxes.map((b, i) => h('div', { class: b.id === sel ? 'on' : '', onclick: () => { if (sel !== b.id) { sel = b.id; draw(); } } },
      h('b', { class: 'num' }, String(i + 1)), Object.assign(select(options(), b.src, (v) => { b.src = v; sel = b.id; draw(); touch(); }), { ariaLabel: `Entrada del recuadro ${i + 1}`, className: 'src' }),
      small('↑', 'Llevar detrás', () => swap(i, i - 1), i === 0), small('↓', 'Traer delante', () => swap(i, i + 1), i === L.boxes.length - 1), small(icon('trash'), 'Quitar recuadro', () => { L.boxes.splice(i, 1); draw(); touch(); }))));

    const b = item(); nums = {};
    if (!b) { props.replaceChildren(h('p', { class: 'note' }, 'Añade un recuadro o elige una disposición.')); return place(); }
    const n = (k, label) => { const e = h('input', { type: 'number', step: 1, 'data-v': k, onchange: () => { if (e.value !== '') apply({ [k]: Number(e.value) }); touch(); } }); nums[k] = e; return field(label, e); };
    const slide = (k, label, min, max) => field(label, h('input', { type: 'range', min, max, value: b[k], 'data-v': k, oninput: (e) => { b[k] = Number(e.target.value); }, onchange: touch }));
    props.replaceChildren(
      h('div', { class: 'four' }, NUMS.map((k, i) => n(k, ['X %', 'Y %', 'Ancho %', 'Alto %'][i]))),
      h('div', { class: 'two' }, field('Encaje', select(Object.entries(ITEM_FITS), b.fit, (v) => { b.fit = v; touch(); })), slide('zoom', 'Acercar', 100, 500)),
      h('div', { class: 'two' }, slide('fx', 'Encuadre: izquierda a derecha', 0, 100), slide('fy', 'Encuadre: arriba a abajo', 0, 100)),
      h('div', { class: 'three' }, slide('round', 'Esquinas', 0, 100), slide('border', 'Borde', 0, 20), field('Color del borde', h('input', { type: 'color', value: b.color, oninput: (e) => { b.color = e.target.value; }, onchange: touch }))),
      ...[extra?.over && check('Delante de la mesa', b.over, (v) => { b.over = v; touch(); }), engine.get(b.src)?.fx && h('button', { id: 'box-fx', onclick: () => fxDialog(engine, engine.get(b.src), () => splitDialog(engine, s, extra)) }, icon('fx'), extra && !engine.get(b.src).fx.key.on ? 'Quitar el fondo verde o azul' : fxLabel(engine.get(b.src)))].filter(Boolean));
    place();
  }

  const at = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100]; };
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e); const edge = e.target.dataset?.edge || 'move';
    if (edge === 'move') { const hit = L.boxes.findLast((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); if (!hit) return; if (hit.id !== sel) { sel = hit.id; draw(); } }
    const lines = (a, b) => [0, 50, 100, ...L.boxes.filter((i) => i.id !== sel).flatMap((i) => [i[a], i[a] + i[b]])];
    drag = { edge, x, y, r: { ...item() }, lx: lines('x', 'w'), ly: lines('y', 'h') };
    stage.setPointerCapture(e.pointerId); box.focus({ preventScroll: true }); e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return; const [x, y] = at(e);
    const r = dragRect(drag.r, drag.edge, x - drag.x, y - drag.y, drag.lx, drag.ly, e.altKey ? 0 : 1.2);
    apply({ x: r.x, y: r.y, w: r.w, h: r.h });
  });
  for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, () => { if (drag) { drag = null; touch(); } });
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; const b = item();
    if (!d || !b) return; e.preventDefault(); e.stopPropagation(); const k = e.shiftKey ? 5 : 0.5;
    apply({ x: b.x + d[0] * k, y: b.y + d[1] * k }); touch();
  });

  const layouts = gallery((_n, boxes) => { const old = L.boxes.map((b) => b.src); L.boxes = boxes.map((b, i) => ({ ...b, src: old[i] || '' })); draw(); touch(); });
  const close = openDialog(`${extra?.title || 'Pantalla dividida'} «${s.name}»`, h('div', { class: 'edit2' },
    h('div', { class: 'f' }, stage, extra ? extra.left(() => { sel = L.boxes.at(-1)?.id || ''; draw(); }) : [h('h3', {}, 'Disposición'), layouts]),
    h('div', { class: 'f' }, field('Nombre', h('input', { value: s.name, maxLength: 60, oninput: (e) => { s.name = e.target.value || 'Entrada'; touch(); } })),
      h('h3', {}, 'Recuadros, de atrás a delante'), list,
      h('button', { id: 'box-add', onclick: () => { if (L.boxes.length >= MAX_BOXES) { toast(`Caben hasta ${MAX_BOXES} recuadros`); return; } const b = cleanBox({ x: 30, y: 30, w: 40, h: 40 }); L.boxes.push(b); sel = b.id; draw(); touch(); } }, icon('plus'), 'Añadir recuadro'),
      props, ...(extra ? extra.right() : [h('h3', {}, 'Fondo'),
      h('div', { class: 'two' }, field('Entrada de fondo', select([['', 'Solo color'], ...usable(engine, s.id).map((x) => [x.id, x.name])], L.backSrc, (v) => { L.backSrc = v; touch(); })), field('Color', h('input', { type: 'color', value: L.color, oninput: (e) => { L.color = e.target.value; }, onchange: touch }))),
      field('En la salida vertical', select([['apilar', 'Apilar los recuadros'], ['igual', 'Mantener esta disposición']], L.tall, (v) => { L.tall = v; touch(); }))])
    )), [
    !extra && h('button', { onclick: () => {
      const name = s.name.slice(0, 40); localStorage[STORE] = JSON.stringify([...own().filter((t) => t.name !== name), { name, boxes: L.boxes.map(({ src, id, ...b }) => b) }]);
      toast(`Disposición «${name}» guardada. Aparece al añadir otra pantalla dividida.`);
    } }, 'Guardar disposición'), h('span', { class: 'grow' }), h('button', { class: 'accent', onclick: () => close() }, 'Listo')], 'wide');
  draw();
  const timer = setInterval(() => { if (!stage.isConnected || !$('dlg').open) { clearInterval(timer); return; } if (extra) extra.render(ctx); else engine.scene(ctx, s.id, 960, 540); if (!drag) place(); }, 66);
}
