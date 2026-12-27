// Titulador: galería de plantillas y editor (textos, diseño, animación y lista de textos).
import { $, h, field, check, select, openDialog, toast, cleanError } from './dom.js';
import { icon } from './icons.js';
import { dragRect } from './lienzo.js';
import { EDGES } from './division-ui.js';
import { ANIMS, CATEGORIES, DH, DW, FONTS, SOURCES, TIMED, TITLES, cleanEl, drawTitle, fields, fromTemplate, rowsFromCsv, toCsv } from './titulos.js';

const desk = window.cabina;
const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(cleanError(e), true); } };

function gallery(engine, onPick) {
  const draw = () => {
    root.querySelectorAll('canvas').forEach((c) => {
      const x = c.getContext('2d'); x.fillStyle = '#5c6f80'; x.fillRect(0, 0, c.width, c.height);
      drawTitle(x, fromTemplate(c.dataset.k), c.width, c.height, { now: 4000, elapsed: 0, show: 1 });
    });
  };
  const root = h('div', { class: 'f' }, Object.entries(CATEGORIES).map(([cat, name]) => [h('h3', {}, name), h('div', { class: 'gallery titles' },
    Object.entries(TITLES).filter(([, t]) => t[0] === cat).map(([k, t]) => h('button', { 'data-title': k, onclick: () => onPick(k, t[1]) }, h('canvas', { width: 320, height: 180, 'data-k': k }), t[1])))]));
  document.fonts.load('600 20px Archivo').then(draw, draw); draw();
  return root;
}

export function titlePicker(engine, close) {
  return gallery(engine, async (template, name) => { close(); titleDialog(engine, await engine.add({ type: 'rotulo', name, template })); });
}

let fontList = null;
async function fonts() {
  // Todas las tipografías instaladas en el equipo, si el sistema deja consultarlas.
  try { fontList ??= [...new Set((await window.queryLocalFonts()).map((f) => f.family))].sort(); } catch { fontList = []; }
  return [...new Set([...FONTS, ...fontList])].map((f) => [f, f]);
}

export function titleDialog(engine, s, tab = 'textos') {
  const D = () => s.doc; const touch = () => engine.changed();
  let sel = ''; let nums = {};
  const cv = h('canvas', { width: 960, height: 540, 'aria-hidden': 'true' }); const ctx = cv.getContext('2d', { alpha: false });
  const box = h('div', { class: 'vbox', hidden: true, tabIndex: 0, role: 'group', 'aria-label': 'Elemento seleccionado. Muévelo con las flechas' }, EDGES.map((e) => h('i', { class: `h-${e}`, 'data-edge': e })));
  const stage = h('div', { class: 'vstage flat' }, cv, box);
  const page = h('div', { class: 'f tabpage' });
  const item = () => D().els.find((e) => e.id === sel);
  const place = () => {
    const e = tab === 'diseño' && item(); box.hidden = !e; if (!e) return;
    for (const [k, v] of [['left', (e.x / DW) * 100], ['top', (e.y / DH) * 100], ['width', (e.w / DW) * 100], ['height', (e.h / DH) * 100]]) box.style[k] = `${v}%`;
    for (const [k, el] of Object.entries(nums)) if (document.activeElement !== el) el.value = Math.round(e[k]);
  };
  const apply = (r) => { const e = item(); if (e) { Object.assign(e, cleanEl({ ...e, ...r })); place(); } };

  /* Textos: lo que se cambia durante el directo. */
  const clockBar = () => {
    const kinds = D().els.filter((e) => TIMED.includes(e.source)); if (!kinds.length) return null;
    const go = h('button', { onclick: () => { s.run(); label(); touch(); } }); const label = () => { go.textContent = s.running ? 'Pausar' : 'Poner en marcha'; }; label();
    return h('div', { class: 'line wrap' }, h('b', {}, 'Reloj'), go, h('button', { onclick: () => { s.reset(); touch(); } }, 'Volver al inicio'),
      kinds.some((e) => e.source === 'cuenta') && field('Minutos', h('input', { type: 'number', min: 0.1, max: 1440, step: 0.5, value: D().minutes, oninput: (e) => { const v = Number(e.target.value); if (v > 0) { D().minutes = v; touch(); } } })));
  };
  function texts() {
    const one = (e) => {
      const area = h('textarea', { rows: e.source === 'cinta' ? 4 : e.lines > 1 ? 3 : 1, value: e.value, 'data-f': e.name, oninput: () => { e.value = area.value; touch(); } });
      if (!e.number) return field(e.source === 'cinta' ? `${e.name} (una por renglón)` : e.name, area);
      const add = (d) => () => { e.value = String((parseInt(e.value, 10) || 0) + d); area.value = e.value; touch(); };
      return h('div', { class: 'f' }, h('span', {}, e.name), h('div', { class: 'line score' }, h('button', { onclick: add(-1), 'aria-label': `Restar en ${e.name}` }, '−'), area, h('button', { onclick: add(1), 'aria-label': `Sumar en ${e.name}` }, '+')));
    };
    const image = (e) => h('div', { class: 'line' }, h('span', { class: 'grow' }, e.name), h('button', { onclick: run(async () => { const f = (await (desk ? desk.pickMedia('image', false) : []))[0]; if (f) { e.src = f.path; touch(); } }) }, e.src ? 'Cambiar imagen' : 'Elegir imagen'), e.src && h('button', { onclick: () => { e.src = ''; touch(); show(); } }, 'Quitar'));
    return [...fields(D()).map(one), clockBar(), ...D().els.filter((e) => e.k === 'imagen').map(image)];
  }

  /* Diseño: colores, tipografía y elementos. */
  const color = (get, set) => h('input', { type: 'color', value: get, oninput: (e) => set(e.target.value), onchange: touch });
  function design() {
    const d = D(); const e = item(); nums = {};
    const n = (k, label) => { const el = h('input', { type: 'number', step: 1, 'data-v': k, onchange: () => { if (el.value !== '') apply({ [k]: Number(el.value) }); touch(); } }); nums[k] = el; return field(label, el); };
    const swap = (a, b) => { [d.els[a], d.els[b]] = [d.els[b], d.els[a]]; show(); touch(); };
    const small = (text, label, fn, off) => h('button', { onclick: (ev) => { ev.stopPropagation(); fn(); }, title: label, 'aria-label': label, disabled: off }, text);
    const add = (k, o) => { if (d.els.length >= 60) return; const el = cleanEl({ k, x: 440, y: 300, w: 400, h: 90, ...o }); d.els.push(el); sel = el.id; show(); touch(); };
    const family = h('select', { onchange: () => { d.font = family.value; touch(); } }, h('option', {}, d.font));
    fonts().then((l) => { family.replaceChildren(...l.map(([f]) => h('option', { value: f }, f))); if (!l.some(([f]) => f === d.font)) family.prepend(h('option', {}, d.font)); family.value = d.font; });
    const fill = e && h('div', { class: 'two' }, field('Color', select([['a', 'Principal'], ['b', 'Fondo'], ['t', 'Texto'], ['', 'Otro…']], ['a', 'b', 't'].includes(e.color) ? e.color : '', (v) => { e.color = v || (d.colors[e.color] ?? '#ffffff'); show(); touch(); })),
      e.color.startsWith('#') ? field('Otro color', color(e.color, (v) => { e.color = v; })) : field('Opacidad %', h('input', { type: 'range', min: 0, max: 100, value: e.alpha, oninput: (x) => { e.alpha = Number(x.target.value); }, onchange: touch })));
    return [
      h('div', { class: 'three' }, field('Principal', color(d.colors.a, (v) => { d.colors.a = v; })), field('Fondo', color(d.colors.b, (v) => { d.colors.b = v; })), field('Texto', color(d.colors.t, (v) => { d.colors.t = v; }))),
      field('Tipografía', family),
      h('div', { class: 'items vlist' }, d.els.map((x, i) => h('div', { class: x.id === sel ? 'on' : '' }, h('button', { class: 'pick', 'aria-pressed': String(x.id === sel), onclick: () => { sel = x.id; show(); } }, x.name),
        small('↑', 'Traer delante', () => swap(i, i + 1), i === d.els.length - 1), small('↓', 'Llevar detrás', () => swap(i, i - 1), i === 0), small(icon('trash'), 'Quitar', () => { d.els.splice(i, 1); show(); touch(); }))).reverse()),
      h('div', { class: 'line' }, h('button', { onclick: () => add('texto', { value: 'Texto nuevo', size: 40 }) }, '+ Texto'), h('button', { onclick: () => add('caja', { color: 'a' }) }, '+ Caja'), h('button', { onclick: () => add('imagen', { w: 200, h: 200 }) }, '+ Imagen')),
      e ? h('div', { class: 'f' }, field('Nombre del elemento', h('input', { value: e.name, maxLength: 40, onchange: (x) => { e.name = x.target.value || e.name; show(); touch(); } })),
        h('div', { class: 'four' }, n('x', 'X'), n('y', 'Y'), n('w', 'Ancho'), n('h', 'Alto')), e.k !== 'imagen' && fill,
        e.k === 'texto' && [
          h('div', { class: 'three' }, n('size', 'Tamaño'), field('Grosor', select([[400, 'Normal'], [550, 'Medio'], [700, 'Negrita'], [800, 'Muy gruesa']], [400, 550, 700, 800].reduce((a, b) => (Math.abs(b - e.weight) < Math.abs(a - e.weight) ? b : a)), (v) => { e.weight = Number(v); touch(); })), field('Alinear', select([['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']], e.align, (v) => { e.align = v; touch(); }))),
          h('div', { class: 'two' }, field('Contenido', select(Object.entries(SOURCES), e.source, (v) => { e.source = v; touch(); })), n('lines', 'Renglones como máximo')),
          h('div', { class: 'line wrap' }, check('Mayúsculas', e.caps, (v) => { e.caps = v; touch(); }), check('Cursiva', e.italic, (v) => { e.italic = v; touch(); }), check('Sombra', e.shadow, (v) => { e.shadow = v; touch(); }), check('Es un número (+/−)', e.number, (v) => { e.number = v; touch(); }))],
        e.k !== 'texto' && field('Redondear esquinas', h('input', { type: 'range', min: 0, max: 100, value: e.round, oninput: (x) => { e.round = Number(x.target.value); }, onchange: touch })),
        e.k === 'caja' && field('Tamaño', select([['', 'Fijo'], ['x', 'Se ajusta al ancho del texto'], ['xy', 'Se ajusta al ancho y al alto del texto']], e.hug || '', (v) => { if (v) e.hug = v; else delete e.hug; touch(); })),
        e.k === 'imagen' && field('Encaje', select([['ajustar', 'Imagen completa'], ['llenar', 'Llenar el recuadro']], e.fit, (v) => { e.fit = v; touch(); }))
      ) : h('p', { class: 'note' }, 'Toca un elemento en la imagen o en la lista para cambiarlo.')
    ];
  }

  /* Animación. */
  function motion() {
    const d = D(); const n = (k, min, max, step = 1) => h('input', { type: 'number', min, max, step, value: d[k], 'data-v': k, oninput: (e) => { const v = Number(e.target.value); if (e.target.value !== '' && v >= min && v <= max) { d[k] = v; touch(); } } });
    return [
      h('div', { class: 'two' }, field('Entrada', select(Object.entries(ANIMS), d.in, (v) => { d.in = v; test(); touch(); })), field('Salida', select(Object.entries(ANIMS), d.out, (v) => { d.out = v; test(true); touch(); }))),
      h('div', { class: 'two' }, field('Duración (milisegundos)', n('ms', 0, 5000, 50)), field('Quitar solo a los (segundos, 0 = nunca)', n('hold', 0, 3600))),
      h('div', { class: 'two' }, field('Velocidad de la cinta', h('input', { type: 'range', min: 30, max: 400, value: d.speed, oninput: (e) => { d.speed = Number(e.target.value); }, onchange: touch })), h('button', { class: 'low', onclick: () => test() }, icon('play'), 'Ver la animación')),
      check('Poner el reloj a cero y en marcha al salir al aire', d.auto, (v) => { d.auto = v; touch(); })
    ];
  }
  let demo = null; const test = (out) => { demo = { at: performance.now(), out: !!out }; };

  /* Lista: textos preparados, uno por fila, con importación desde una hoja de cálculo. */
  function rows() {
    const f = fields(D());
    const line = (r, i) => h('div', { class: i === s.row ? 'on' : '' }, h('b', { class: 'num' }, String(i + 1)), h('button', { class: 'pick', onclick: () => { s.useRow(i); show(); } }, f.map((e) => r.values[e.id]).filter(Boolean).join(', ') || r.name),
      h('button', { onclick: () => { r.values = Object.fromEntries(f.map((e) => [e.id, e.value])); show(); touch(); }, title: 'Sustituir esta fila por los textos actuales' }, 'Actualizar'),
      h('button', { onclick: () => { s.rows.splice(i, 1); if (s.row >= i) s.row -= 1; show(); touch(); }, 'aria-label': 'Quitar fila' }, icon('trash')));
    return [
      h('p', { class: 'note' }, 'Prepara aquí los nombres o textos del programa. Pulsa una fila para ponerla; si el título está al aire, cambia con su animación.'),
      h('div', { class: 'items vlist tallist' }, s.rows.length ? s.rows.map(line) : h('div', {}, h('span', {}, 'Todavía no hay filas.'))),
      h('div', { class: 'line wrap' }, h('button', { id: 'row-add', onclick: () => { s.rows.push({ name: f[0]?.value || 'Fila', values: Object.fromEntries(f.map((e) => [e.id, e.value])) }); s.row = s.rows.length - 1; show(); touch(); } }, '+ Guardar los textos actuales'),
        h('button', { disabled: !s.rows.length, onclick: () => { s.useRow(s.row - 1); show(); } }, 'Anterior'), h('button', { disabled: !s.rows.length, onclick: () => { s.useRow(s.row + 1); show(); } }, 'Siguiente')),
      desk && h('div', { class: 'line wrap' }, h('button', { onclick: run(async () => { const t = await desk.openCsv(); if (t === null) return; const l = rowsFromCsv(D(), t); s.rows.push(...l); s.rows.length = Math.min(s.rows.length, 1000); toast(`${l.length} filas importadas`); show(); touch(); }) }, 'Importar CSV'),
        h('button', { onclick: run(async () => { const p = await desk.saveCsv(toCsv(D(), s.rows), s.name); if (p) toast(`Lista guardada: ${p}`); }) }, 'Exportar CSV'))
    ];
  }

  function more() {
    return [field('Nombre de la entrada', h('input', { value: s.name, maxLength: 60, oninput: (e) => { s.name = e.target.value || 'Entrada'; touch(); } })), h('h3', {}, 'Cambiar de plantilla'),
      gallery(engine, (k) => { const old = fields(D()).map((e) => e.value); s.doc = fromTemplate(k); fields(s.doc).forEach((e, i) => { if (old[i] !== undefined && !e.number) e.value = old[i]; }); s.rows = []; s.row = -1; sel = ''; tab = 'textos'; show(); touch(); })];
  }

  const TABS = { textos: ['Textos', texts], 'diseño': ['Diseño', design], animacion: ['Animación', motion], lista: ['Lista', rows], plantilla: ['Plantilla', more] };
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([k, [n]]) => h('button', { role: 'tab', 'data-tab2': k, onclick: () => { tab = k; show(); } }, n)));
  function show() {
    for (const b of tabs.children) { const on = b.dataset.tab2 === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    page.replaceChildren(...TABS[tab][1]().flat().filter(Boolean)); place();
  }

  const at = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100]; };
  const pct = (e) => ({ x: (e.x / DW) * 100, y: (e.y / DH) * 100, w: (e.w / DW) * 100, h: (e.h / DH) * 100 });
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e); const edge = e.target.dataset?.edge || 'move';
    if (edge === 'move') { const hit = D().els.findLast((i) => { const b = pct(i); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }); if (!hit) return; if (hit.id !== sel || tab !== 'diseño') { sel = hit.id; tab = 'diseño'; show(); } }
    const lines = (a, b) => [0, 50, 100, ...D().els.filter((i) => i.id !== sel).map(pct).flatMap((i) => [i[a], i[a] + i[b]])];
    drag = { edge, x, y, r: pct(item()), lx: lines('x', 'w'), ly: lines('y', 'h') };
    stage.setPointerCapture(e.pointerId); box.focus({ preventScroll: true }); e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return; const [x, y] = at(e);
    if (!drag.on && Math.hypot(x - drag.x, y - drag.y) < 0.6) return; drag.on = true;
    const r = dragRect(drag.r, drag.edge, x - drag.x, y - drag.y, drag.lx, drag.ly, e.altKey ? 0 : 0.8);
    apply({ x: (r.x * DW) / 100, y: (r.y * DH) / 100, w: (r.w * DW) / 100, h: (r.h * DH) / 100 });
  });
  for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, () => { if (drag) { drag = null; touch(); } });
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; const i = item();
    if (!d || !i) return; e.preventDefault(); e.stopPropagation(); const k = e.shiftKey ? 10 : 1; apply({ x: i.x + d[0] * k, y: i.y + d[1] * k }); touch();
  });

  const layer = select([0, 1, 2, 3].map((i) => [String(i), `Capa ${i + 1}`]), String(Math.max(0, engine.layers.findIndex((l) => l.on && l.id === s.id))), () => {}); layer.setAttribute('aria-label', 'Capa');
  const air = h('button', { id: 'title-air', onclick: () => { const i = engine.layers.findIndex((l) => l.on && l.id === s.id); engine.toggleLayer(i >= 0 ? i : Number(layer.value), s.id); } });
  const close = openDialog(`Título «${s.name}»`, h('div', { class: 'edit2 titler' }, h('div', { class: 'f' }, stage, h('p', { class: 'note' }, 'La imagen de fondo es la del programa. Los cambios se ven al instante, también al aire.')), h('div', { class: 'f' }, tabs, page)),
    [air, layer, h('span', { class: 'grow' }), h('button', { class: 'accent', onclick: () => close() }, 'Listo')], 'wide');
  show();
  const timer = setInterval(() => {
    if (!stage.isConnected || !$('dlg').open) { clearInterval(timer); return; }
    const on = engine.layers.some((l) => l.on && l.id === s.id);
    air.textContent = on ? 'Quitar del aire' : 'Poner al aire'; air.classList.toggle('live', on);
    ctx.globalAlpha = 1;
    if (on && !demo) ctx.drawImage(engine.program, 0, 0, 960, 540);
    else {
      if (engine.pgmId && !engine.family(engine.airId).has(s.id)) engine.scene(ctx, engine.airId, 960, 540); else { ctx.fillStyle = '#5c6f80'; ctx.fillRect(0, 0, 960, 540); }
      if (demo) { const p = (performance.now() - demo.at) / Math.max(1, D().ms); s.show = demo.out ? 1 - Math.min(1, p) : Math.min(1, p); s.leaving = demo.out; if (p > (demo.out ? 1.6 : 1)) demo = null; }
      s.draw(ctx, 960, 540); s.show = 1; s.leaving = false;
    }
    if (!drag) place();
  }, 40);
}
