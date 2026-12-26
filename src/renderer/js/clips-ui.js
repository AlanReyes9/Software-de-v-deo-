import { h, field, select, openDialog, toast, cleanError } from './dom.js';
import { icon } from './icons.js';
import { clock } from './sources.js';

const FORMATS = { horizontal: ['Horizontal 16:9', 16 / 9], vertical: ['Vertical 9:16, recorte', 9 / 16], 'vertical-fondo': ['Vertical 9:16, imagen completa', null], cuadrado: ['Cuadrado 1:1', 1] };
const tenth = (s) => `${clock(s)},${Math.floor((s % 1) * 10)}`;

export async function clipsDialog(engine, selected) {
  const desk = window.cabina;
  if (!desk) { toast('Los clips requieren la aplicación de escritorio.', true); return; }
  let list = await desk.listClips();
  let cur = null; let start = 0; let end = 0; let format = 'horizontal'; let focus = 50;

  const video = h('video', { playsInline: true, preload: 'auto' });
  const frame = h('div', { class: 'crop' });
  const view = h('div', { class: 'clip-view' }, video, frame);
  const items = h('div', { class: 'clip-list' });
  const name = h('input', { maxLength: 80, 'aria-label': 'Nombre del clip' });
  const track = h('div', { class: 'track' });
  const sel = h('div', { class: 'sel-range' }); const head = h('div', { class: 'head' });
  const hs = h('div', { class: 'grip', tabIndex: 0, role: 'slider', 'aria-label': 'Inicio del clip' }); const he = h('div', { class: 'grip', tabIndex: 0, role: 'slider', 'aria-label': 'Final del clip' });
  track.append(sel, head, hs, he);
  const times = h('span', { class: 'num' });
  const playB = h('button', { onclick: () => (video.paused ? play() : video.pause()) }, icon('play'), 'Ver selección');
  const focusIn = h('input', { type: 'range', min: 0, max: 100, value: 50, oninput: () => { focus = Number(focusIn.value); sync(); } });
  const focusF = field('Encuadre del recorte', focusIn);
  const go = h('button', { class: 'accent', id: 'clip-export', onclick: exportIt }, 'Exportar clip');
  const use = h('button', { onclick: () => { engine.add({ type: 'lista', name: cur.name, loop: false, items: [{ name: cur.name, path: cur.path }] }); toast(`«${cur.name}» añadido como entrada`); } }, icon('plus'), 'Usar en el programa');
  const del = h('button', { onclick: remove }, icon('trash'), 'Eliminar');

  function play() { if (video.currentTime < start || video.currentTime >= end - 0.05) video.currentTime = start; video.play().catch(() => {}); }
  function sync() {
    const d = video.duration || 1; const pc = (t) => `${(t / d) * 100}%`;
    hs.style.left = pc(start); he.style.left = pc(end); sel.style.left = pc(start); sel.style.width = pc(end - start); head.style.left = pc(video.currentTime);
    hs.setAttribute('aria-valuenow', start.toFixed(1)); he.setAttribute('aria-valuenow', end.toFixed(1));
    times.textContent = `${tenth(start)} a ${tenth(end)}, dura ${tenth(end - start)}`;
    playB.replaceChildren(icon(video.paused ? 'play' : 'pause'), video.paused ? 'Ver selección' : 'Pausa');
    const ar = FORMATS[format][1];
    focusF.hidden = !(ar && ar < 1.7);
    frame.hidden = focusF.hidden;
    const va = video.videoWidth / video.videoHeight || 16 / 9;
    if (!frame.hidden) { const w = Math.min(100, (ar / va) * 100); frame.style.width = `${w}%`; frame.style.left = `${((100 - w) * focus) / 100}%`; }
  }
  const setStart = (t) => { start = Math.max(0, Math.min(t, end - 0.5)); video.currentTime = start; sync(); };
  const setEnd = (t) => { end = Math.min(video.duration, Math.max(t, start + 0.5)); video.currentTime = end; sync(); };
  for (const [g, set, get] of [[hs, setStart, () => start], [he, setEnd, () => end]]) {
    g.onpointerdown = (e) => { g.setPointerCapture(e.pointerId); video.pause(); e.stopPropagation(); };
    g.onpointermove = (e) => { if (g.hasPointerCapture(e.pointerId)) { const b = track.getBoundingClientRect(); set(((e.clientX - b.left) / b.width) * video.duration); } };
    g.onkeydown = (e) => { const d = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key]; if (d) { set(get() + d); e.preventDefault(); } };
  }
  track.onpointerdown = (e) => { const b = track.getBoundingClientRect(); video.currentTime = ((e.clientX - b.left) / b.width) * video.duration; };
  // El rango se vigila por fotograma: "timeupdate" se pasa hasta 250 ms del final.
  const watch = () => { if (!video.isConnected) return; if (!video.paused && video.currentTime >= end) { video.pause(); video.currentTime = start; } requestAnimationFrame(watch); };
  video.ontimeupdate = video.onplay = video.onpause = sync;
  const ready = () => {
    // Las grabaciones fragmentadas no declaran su duración: ir al final obliga a calcularla.
    if (!Number.isFinite(video.duration)) { video.currentTime = 1e7; return; }
    if (!end) { end = video.duration; video.currentTime = 0; }
    sync();
  };
  video.onloadedmetadata = video.ondurationchange = ready;

  function choose(c) {
    cur = c; start = 0; end = 0;
    video.src = `/media?f=${encodeURIComponent(c.path)}`;
    name.value = `${c.name} corte`;
    draw();
  }
  function draw() {
    items.replaceChildren(...list.map((c) => h('button', { class: c === cur ? 'on' : '', onclick: () => choose(c) }, h('b', {}, c.name), h('small', {}, `${c.clip ? 'Clip' : 'Grabación'}, ${(c.size / 1e6).toFixed(c.size > 1e7 ? 0 : 1)} MB`))));
  }
  async function reload(path) { list = await desk.listClips(); const c = list.find((x) => x.path === path) || list[0]; if (c) choose(c); else close(); }
  async function exportIt() {
    go.disabled = true; go.textContent = 'Exportando…';
    try { const r = await desk.exportClip({ file: cur.path, start, end, format, focus, name: name.value }); toast(`Clip exportado: ${r.name}`); await reload(r.path); } catch (e) { toast(cleanError(e), true); }
    go.disabled = false; go.textContent = 'Exportar clip';
  }
  async function remove() {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.lastChild.textContent = '¿Enviar a la papelera?'; setTimeout(() => { del.dataset.sure = ''; del.lastChild.textContent = 'Eliminar'; }, 3000); return; }
    const path = cur.path; video.removeAttribute('src'); video.load();
    try { await desk.trashClip(path); await reload(); } catch (e) { toast(cleanError(e), true); }
  }

  const body = list.length ? h('div', { class: 'clips' }, items, h('div', { class: 'clip-edit' },
    view, track, h('div', { class: 'line' }, playB, h('button', { onclick: () => setStart(video.currentTime) }, 'Marcar inicio'), h('button', { onclick: () => setEnd(video.currentTime) }, 'Marcar final'), h('span', { class: 'grow' }), times),
    h('div', { class: 'two' }, field('Nombre', name), field('Formato', select(Object.entries(FORMATS).map(([k, [n]]) => [k, n]), format, (v) => { format = v; sync(); }))), focusF))
    : h('div', { class: 'empty' }, h('h2', {}, 'Todavía no hay clips'), h('p', {}, 'Pulsa «Clip» durante el programa para guardar lo que acaba de pasar, o graba y recorta aquí la grabación.'));
  const close = openDialog('Clips', body, list.length ? [del, use, h('span', { class: 'grow' }), h('button', { onclick: () => close() }, 'Cerrar'), go] : [h('button', { onclick: () => close() }, 'Cerrar')], 'wide');
  if (list.length) { choose(list.find((c) => c.path === selected) || list[0]); requestAnimationFrame(watch); }
}
