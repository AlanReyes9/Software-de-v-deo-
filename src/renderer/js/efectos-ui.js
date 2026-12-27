// Efectos de una entrada: a la izquierda la imagen original y el resultado; a la derecha los ajustes, por secciones.
import { $, h, field, check, select, openDialog, toast } from './dom.js';
import { COLOR, CROP, DETAIL, KEY_COLORS, LOOKS, LUMA, TONES, applyLook, cleanFx, fxOn, guess, hex } from './efectos.js';

let clip = null; // efectos copiados de otra entrada
export function fxDialog(engine, s, back) {
  const W = 640; const H = 360; const f = () => s.fx;
  const view = (label) => { const c = h('canvas', { width: W, height: H, role: 'img', 'aria-label': label }); return [c, c.getContext('2d')]; };
  const [raw, rx] = view('Imagen original. Pulsa sobre la tela para tomar su color'); const [out, ox] = view('Resultado');
  raw.classList.add('dropper');
  const side = h('div', { class: 'f' });
  const touch = () => { f().on = true; draw(); engine.changed(); };
  // La entrada tal como llega, sin efectos.
  const source = () => { const was = f().on; f().on = false; try { engine.scene(rx, s.id, W, H); } finally { f().on = was; } };
  const take = (c) => { f().key.color = c; f().key.on = true; touch(); };
  raw.onclick = (e) => {
    const r = raw.getBoundingClientRect(); const x = Math.round(((e.clientX - r.left) / r.width) * W); const y = Math.round(((e.clientY - r.top) / r.height) * H);
    source(); const d = rx.getImageData(Math.max(0, x - 3), Math.max(0, y - 3), 7, 7).data; const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let n = 0; n < 3; n++) sum[n] += d[i + n] / (d.length / 4);
    take(hex(sum));
  };
  const range = (obj, n, label, lo, hi) => {
    const v = h('output', {}, String(Math.round(obj[n]))); const i = h('input', { type: 'range', min: lo, max: hi, value: obj[n], 'data-fx': n, title: lo < 0 ? 'Doble clic para volver a cero' : undefined, oninput: () => { obj[n] = Number(i.value); f().on = true; v.textContent = i.value; }, onchange: () => { mark(); engine.changed(); } });
    if (lo <= 0) i.ondblclick = () => { if (n in COLOR || n in DETAIL || n in CROP) { obj[n] = i.value = 0; v.textContent = '0'; engine.changed(); } };
    return h('label', { class: 'f rng' }, h('span', {}, label, v), i);
  };
  const ranges = (set) => h('div', { class: 'two' }, Object.entries(set).map(([n, [label, lo, hi]]) => range(f(), n, label, lo, hi)));
  const opened = new Set(['croma', ...(f().key.on ? [] : ['color'])]);
  const active = { croma: () => f().key.on, luz: () => !!f().luma, color: () => !!f().tone || Object.keys(COLOR).some((n) => f()[n]), detalle: () => Object.keys(DETAIL).some((n) => f()[n]), recorte: () => Object.keys(CROP).some((n) => f()[n]) };
  const mark = () => { for (const d of side.querySelectorAll('details')) d.classList.toggle('used', active[d.dataset.fxs]()); all.firstChild.checked = f().on; };
  const sec = (key, title, ...body) => h('details', { 'data-fxs': key, open: opened.has(key), ontoggle: (e) => { if (e.target.open) opened.add(key); else opened.delete(key); } }, h('summary', {}, title), h('div', { class: 'f' }, body));
  const all = check('Efectos activados', f().on, (v) => { f().on = v; engine.changed(); }); all.firstChild.id = 'fx-on';
  function draw() {
    const k = f().key;
    const on = check('Quitar el fondo de color', k.on, (v) => { k.on = v; touch(); }); on.firstChild.id = 'key-on';
    side.replaceChildren(
      sec('croma', 'Croma: quitar fondo verde o azul',
        h('div', { class: 'keyrow' }, on, h('label', { class: 'ck' }, 'Color', h('input', { type: 'color', id: 'key-color', value: k.color, oninput: (e) => { k.color = e.target.value; k.on = f().on = true; }, onchange: touch }))),
        h('div', { class: 'join' }, h('button', { 'data-color': 'verde', onclick: () => take(KEY_COLORS.verde) }, 'Verde'), h('button', { 'data-color': 'azul', onclick: () => take(KEY_COLORS.azul) }, 'Azul'),
          h('button', { id: 'key-auto', title: 'Toma el color de las esquinas de arriba', onclick: () => { source(); take(guess(raw, W, H)); } }, 'Detectar solo')),
        range(k, 'tol', 'Cuánto se quita', 0, 100), h('div', { class: 'two' }, range(k, 'soft', 'Suavidad del borde', 0, 100), range(k, 'spill', 'Quitar reflejo de la tela', 0, 100))),
      sec('luz', 'Hacer transparente lo negro o lo blanco', h('div', { class: 'two' }, field('Qué se quita', Object.assign(select(Object.entries(LUMA), f().luma, (v) => { f().luma = v; touch(); }), { id: 'fx-luma' })), range(f(), 'lumaTol', 'Cuánto', 0, 100))),
      sec('color', 'Color', h('div', { class: 'looks' }, Object.entries(LOOKS).map(([n, [label]]) => h('button', { 'data-look': n, onclick: () => { applyLook(f(), n); touch(); } }, label))), ranges(COLOR), field('Tono', Object.assign(select(Object.entries(TONES), f().tone, (v) => { f().tone = v; touch(); }), { id: 'fx-tone' }))),
      sec('detalle', 'Enfoque, desenfoque y viñeta', ranges(DETAIL)),
      sec('recorte', 'Recortar bordes (%)', ranges(CROP)));
    mark();
  }
  const put = (v) => { s.fx = cleanFx(v); draw(); engine.changed(); };
  const close = openDialog(`Efectos de «${s.name}»`, h('div', { class: 'edit2' },
    h('div', { class: 'f' }, h('figure', { class: 'fxv' }, out, h('figcaption', {}, 'Resultado')), h('figure', { class: 'fxv raw' }, raw, h('figcaption', {}, 'Original. Para el croma, pulsa sobre la tela y se toma su color'))),
    h('div', { class: 'f' }, all, side)
  ), [
    h('button', { onclick: () => { clip = structuredClone(s.fx); toast(`Efectos de «${s.name}» copiados`); paste.disabled = false; } }, 'Copiar efectos'),
    h('button', { id: 'fx-paste', disabled: !clip, onclick: () => put(clip) }, 'Pegar'), h('button', { id: 'fx-reset', onclick: () => put({}) }, 'Quitar todos'), h('span', { class: 'grow' }),
    h('button', { class: 'accent', onclick: () => (back ? back() : close()) }, back ? 'Volver' : 'Listo')], 'wide');
  const paste = $('dlg').querySelector('#fx-paste');
  draw();
  let n = 0;
  const timer = setInterval(() => {
    if (!raw.isConnected || !$('dlg').open) { clearInterval(timer); return; }
    if (n++ % 4 === 0) source(); // el original solo sirve de referencia: basta con verlo de vez en cuando
    // Los cuadros solo asoman donde la imagen es transparente.
    for (let y = 0; y < H; y += 20) for (let x = 0; x < W; x += 20) { ox.fillStyle = (x + y) % 40 ? '#6b7178' : '#8a9199'; ox.fillRect(x, y, 20, 20); }
    engine.scene(ox, s.id, W, H, null);
  }, 90);
}
export const fxLabel = (s) => (fxOn(s.fx) ? 'Ajustar efectos' : 'Efectos: croma, color, enfoque…');
