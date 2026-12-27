import { fxDialog } from './efectos-ui.js';
import { fxOn } from './efectos.js';
import { $, h, toast, openDialog, cleanError } from './dom.js';
import { Engine, LAYERS } from './engine.js';
import { TRANSITIONS } from './transitions.js';
import { boxesFor } from './division.js';
import { TIMED, fields } from './titulos.js';
import { titleDialog } from './titulos-ui.js';
import { transitionsDialog } from './transiciones-ui.js';
import { MultiPanel } from './multi-ui.js';
import { ChatPanel } from './chat-ui.js';
import { DB_MIN, DB_MAX } from './audio.js';
import { clock } from './sources.js';
import { Capture, hardwareH264 } from './capture.js';
import { verticalDialog } from './lienzo-ui.js';
import { icon } from './icons.js';
import { PtzPanel } from './ptz-ui.js';
import { VirtualCamera } from './vcam.js';
import { cameraDialog } from './vcam-ui.js';
import { clipsDialog } from './clips-ui.js';
import { addDialog, editDialog, settingsDialog, pipDialog, pluginsDialog, dragPip } from './dialogs.js';

const desk = window.cabina;
const engine = new Engine($('pgm'), $('pvw'), $('pgmv'));
window.cabinaStream = engine.stream; // lo usa la ventana de salida externa
window.cabinaEngine = engine;
let settings = { height: 720, fps: 30, encoder: 'auto', streamKbps: 4500, recordKbps: 8000, audioKbps: 160, destinations: [], clipBuffer: 0, recordFormat: 'H', control: {} };
let sessionPath = null;
let filter = 'todo';
let restoring = false;
const caps = {}; // capturas activas: record, recordV, stream, streamV y buffer
const on = (kind) => !!(caps[kind] || caps[`${kind}V`]);
const since = { record: 0, stream: 0 };

/* ---------- Centro: transiciones ---------- */
const ftb = h('button', { class: 'ftb', onclick: () => engine.toggleBlack(), title: 'Fundir el programa a negro (N)' }, 'A negro');
const tbar = h('input', { type: 'range', id: 'tbar', min: 0, max: 1000, value: 0, 'aria-label': 'Palanca de transición', oninput: () => { engine.tbar(tbar.value / 1000); if (tbar.value >= 1000) tbar.value = 0; } });
const secs = (ms) => `${String(Math.round(ms / 100) / 10).replace('.', ',')} s`;
const keyBtns = engine.keys.map((_, i) => { const n = h('span'); const t = h('small'); const b = h('button', { class: 'trk', 'data-key': i, onclick: () => { const k = engine.keys[i]; engine.go(k.type, engine.pvwId, k.ms); }, oncontextmenu: (e) => { e.preventDefault(); transitionsDialog(engine); } }, n, t); b.sync = () => { const k = engine.keys[i]; n.textContent = TRANSITIONS[k.type]; t.textContent = secs(k.ms); b.title = `${TRANSITIONS[k.type]}, ${secs(k.ms)}${i ? '' : '. También es la transición de la palanca y de la tecla Intro'}`; }; return b; });
const clk = { rec: h('b', {}, '00:00'), live: h('b', {}, '00:00'), now: h('b', {}) };
$('center').append(
  h('div', { class: 'deck' }, h('button', { class: 'cut', onclick: () => engine.cut(), title: 'Cambiar sin transición (Espacio)' }, 'Corte'), keyBtns,
    h('button', { class: 'trcfg', onclick: () => transitionsDialog(engine), title: 'Elegir las transiciones, su duración y la cortinilla' }, icon('gear'), 'Transiciones'), ftb),
  h('div', { class: 'lever' }, tbar)
);
$('clocks').append(clk.now, h('span', { class: 'lamp', id: 'l-rec' }, 'Grabando', clk.rec), h('span', { class: 'lamp', id: 'l-live' }, 'En vivo', clk.live));

const setLabel = (el, ic, text, sub) => el.replaceChildren(...[ic && icon(ic), sub ? h('span', { class: 'duo' }, h('b', {}, text), h('small', {}, sub)) : text].filter(Boolean));
setLabel($('f-add'), 'plus', 'Añadir entrada'); $('s-menu').append(icon('down')); setLabel($('f-clip'), 'clip', 'Clip'); setLabel($('f-vert'), 'vertical', 'Vertical'); setLabel($('f-auto'), 'auto', 'Publicidad'); setLabel($('f-replay'), 'replay', 'Repetir jugada'); setLabel($('f-multi'), 'multi', 'Multistream'); $('f-chat').append(icon('chat'), 'Comentarios', h('i', { class: 'count', hidden: true })); setLabel($('f-ptz'), 'ptz', 'PTZ'); setLabel($('f-mixer'), 'mixer', 'Mezclador');
for (const [id, ic, title, text] of [['b-out', 'screen', 'Abrir el programa en otra pantalla o proyector'], ['b-photo', 'photo', 'Guardar una foto del programa'], ['b-folder', 'folder', 'Abrir la carpeta de grabaciones'], ['b-help', 'keys', 'Atajos de teclado'], ['b-plugins', 'plugin', 'Plugins de OBS y vMix'], ['b-settings', 'gear', 'Ajustes']]) {
  $('tools').append(h('button', { id, title, 'aria-label': title }, icon(ic), text));
}

/* ---------- Transporte de listas ---------- */
function transport(root, getId) {
  let src = null; let drag = false;
  const act = (fn) => () => { if (src) fn(src); };
  const play = h('button', { onclick: act((s) => s.toggle()), 'aria-label': 'Reproducir o pausar' }); let shown;
  const pos = h('span', { class: 't' }); const left = h('span', { class: 'left' });
  const bar = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posición', oninput: () => { drag = true; }, onchange: act((s) => { s.seek((bar.value / 1000) * s.duration); drag = false; }) });
  const all = [
    h('button', { onclick: act((s) => s.go(-1)), title: 'Anterior' }, icon('prev')), h('button', { onclick: act((s) => s.seek(s.time - 10)) }, '−10'), play,
    h('button', { onclick: act((s) => s.seek(s.time + 10)) }, '+10'), h('button', { onclick: act((s) => s.go(1)), title: 'Siguiente' }, icon('next')), pos, bar, left
  ];
  return () => {
    const s = engine.get(getId());
    const next = s?.type === 'lista' ? s : null;
    if (next !== src) { src = next; drag = false; root.replaceChildren(...(src ? all : [])); }
    if (!src) return;
    if (shown !== src.playing) { shown = src.playing; play.replaceChildren(icon(shown ? 'pause' : 'play')); }
    pos.textContent = `${src.items.length ? src.index + 1 : 0}/${src.items.length}   ${clock(src.time)} de ${clock(src.duration)}`;
    left.textContent = `−${clock(src.remaining)}`;
    if (!drag) bar.value = src.duration ? (src.time / src.duration) * 1000 : 0;
  };
}
const trPvw = transport($('pvw-tr'), () => engine.pvwId);
const trPgm = transport($('pgm-tr'), () => engine.airId);

dragPip($('pgm'), engine, (x, y) => engine.pipAt(x, y));

/* ---------- Publicidad ---------- */
const adList = h('select', { onchange: () => { engine.ads.listId = adList.value; engine.changed(); }, 'aria-label': 'Lista de publicidad' });
const adCount = h('input', { type: 'number', min: 1, max: 20, value: 1, onchange: () => { engine.ads.count = Math.max(1, Number(adCount.value) || 1); engine.changed(); }, 'aria-label': 'Anuncios por pausa' });
const adEvery = h('input', { type: 'number', min: 1, max: 50, value: 3, onchange: () => { engine.ads.every = Math.max(1, Number(adEvery.value) || 1); engine.changed(); }, 'aria-label': 'Temas entre pausas' });
const adArm = h('button', { onclick: () => {
  if (!engine.ads.list) toast('Elige primero una lista de publicidad con archivos', true);
  else if (!engine.ads.armed && (!engine.ads.current || engine.ads.current === engine.ads.list)) toast('Al aire no hay ninguna lista de la que esperar el final. Usa «Ahora».', true);
  else { engine.ads.armed = !engine.ads.armed; engine.changed(); }
} }, 'Al acabar el tema');
const adNow = h('button', { onclick: () => engine.ads.launch() }, 'Ahora');
const adInfo = h('span', { class: 'count' });
const adAuto = h('button', { title: 'Repite la lista al aire e inserta la publicidad sola', onclick: () => { engine.ads.auto = !engine.ads.auto; engine.ads.played = 0; if (engine.ads.auto && !engine.ads.list) toast('Auto TV repetirá la lista al aire. Elige una lista de publicidad para insertar pausas.'); engine.changed(); } }, 'Auto TV');
$('ads').append(adList, adCount, 'anuncios', h('div', { class: 'join' }, adArm, adNow), adAuto, h('label', { class: 'auto-only' }, 'cada', adEvery, 'temas'), adInfo);

/* ---------- Entradas ---------- */
const TABS = [['todo', 'Todo'], ['camara', 'Cámaras'], ['llamada', 'Invitados'], ['mic', 'Micrófonos'], ['lista', 'Medios'], ['division', 'Escenas'], ['rotulo', 'Títulos'], ['web', 'Web y plugins']];
const TAB_OF = { motor: 'web', ndi: 'camara', flujo: 'camara', pantalla: 'camara', imagen: 'lista', fotos: 'lista', color: 'lista', chat: 'rotulo', set: 'division', retardo: 'lista', diapositivas: 'lista' };
$('tabs').append(...TABS.map(([k, n]) => h('button', { 'data-tab': k, onclick: () => { filter = k; render(); } }, n)));

const tiles = new Map();
function makeTile(s) {
  const num = h('b'); const name = h('span');
  const cv = h('canvas', { width: 320, height: 180, onclick: () => engine.setPreview(s.id), title: 'Enviar a previa' });
  const btn = (label, onclick, cls, title) => h('button', { onclick, class: cls, title }, label);
  const cut = btn('Corte', () => engine.cut(s.id), 'cutb', 'Sacar al aire directamente');
  const timed = s.type === 'rotulo';
  const act = s.type === 'lista' ? btn('', () => s.toggle()) : timed ? btn('Reloj', () => { s.run(); engine.changed(); }, '', 'Poner en marcha o pausar el reloj') : btn('Congelar', () => { s.toggleFreeze(); engine.changed(); }, '', 'Detener la imagen');
  const pages = s.type === 'diapositivas' || s.type === 'fotos'; const what = timed ? 'Texto' : s.type === 'fotos' ? 'Foto' : 'Diapositiva';
  const turn = (d) => { if (timed) s.useRow(s.row + d); else { s.go(d); engine.changed(); } };
  const rows = timed || pages ? h('div', { class: 'row rows' }, btn(icon('left'), () => turn(-1), '', `${what} anterior`), h('span'), btn(icon('right'), () => turn(1), '', `${what} siguiente`)) : null;
  // Cada recuadro de una pantalla dividida se amplía al programa entero con un toque.
  // Los de un set virtual son sus planos de cámara.
  const chips = s.type === 'division' || s.type === 'set' ? h('div', { class: 'row chips' }) : null;
  const layers = Array.from({ length: LAYERS }, (_, i) => btn(String(i + 1), () => engine.toggleLayer(i, s.id), '', `Capa ${i + 1} sobre el programa`));
  const pip = btn('PiP', () => engine.togglePip(s.id), 'pipb', 'Poner o quitar como recuadro dentro del programa');
  const pipCfg = btn(icon('gear'), () => pipDialog(engine, s), 'pipc', 'Configurar el recuadro PiP');
  pipCfg.setAttribute('aria-label', 'Configurar PiP');
  const snd = btn('Audio', () => { s.audio.mute = !s.audio.mute; engine.changed(); }, 'snd', 'Silenciar o activar');
  const fxb = s.fx ? h('button', { onclick: () => fxDialog(engine, s), class: 'fxb', title: 'Efectos: croma, color, enfoque…', 'aria-label': 'Efectos' }, 'FX') : null;
  const root = h('article', { class: 'tile' },
    h('header', {}, num, name,
      h('button', { onclick: () => engine.move(s.id, -1), 'aria-label': 'Mover antes', title: 'Mover antes', class: 'quiet' }, icon('left')), h('button', { onclick: () => engine.move(s.id, 1), 'aria-label': 'Mover después', title: 'Mover después', class: 'quiet' }, icon('right')),
      fxb, h('button', { onclick: () => editDialog(engine, s), 'aria-label': 'Ajustar entrada', class: 'edit' }, icon('gear')),
      h('button', { onclick: () => removeInput(s), 'aria-label': 'Quitar entrada' }, icon('close'))),
    cv,
    chips, rows,
    h('div', { class: 'row' }, s.type === 'mic' ? null : [cut, act], snd),
    s.type === 'mic' ? null : h('div', { class: 'row' }, h('div', { class: 'join lay' }, layers), h('div', { class: 'join' }, pip, pipCfg)));
  return { root, cv, ctx: cv.getContext('2d', { alpha: false }), sync(i) {
    num.textContent = i + 1; name.textContent = s.name; name.title = s.name;
    root.classList.toggle('is-pgm', engine.airId === s.id);
    root.classList.toggle('is-pvw', engine.pvwId === s.id && engine.airId !== s.id);
    if (s.type === 'lista') { setLabel(act, s.playing ? 'pause' : 'play', s.playing ? 'Pausa' : 'Play'); act.classList.toggle('on', s.playing); } else if (timed) {
      act.hidden = !s.doc.els.some((e) => TIMED.includes(e.source)); act.classList.toggle('on', s.running);
      rows.hidden = !s.rows.length; rows.children[1].textContent = `${s.row + 1 || '–'} de ${s.rows.length}`;
    } else act.classList.toggle('on', !!s.frozen);
    if (pages) rows.children[1].textContent = s.type === 'fotos' ? (s.items.length ? `${s.index + 1} de ${s.items.length}` : '–') : s.title;
    if (s.type === 'set') chips.replaceChildren(...s.shots.map((k, n) => h('button', { class: s.shot === n ? 'on' : '', 'data-shot': n, title: `Llevar la cámara del set a «${k.name}»`, onclick: () => s.go(n) }, k.name)));
    else if (chips) {
      const list = s.split.boxes.filter((b) => b.src && engine.get(b.src)); chips.hidden = !list.length;
      chips.replaceChildren(...list.map((b) => { const c = engine.get(b.src); return h('button', { class: engine.airId === c.id ? 'on' : '', 'data-box': c.id, title: `Ampliar «${c.name}» a pantalla completa, o volver a la pantalla dividida`, onclick: () => engine.expand(s.id, c.id) }, c.name); }));
    }
    layers.forEach((b, k) => b.classList.toggle('on', engine.layers[k].on && engine.layers[k].id === s.id));
    pip.classList.toggle('on', engine.hasPip(s.id)); fxb?.classList.toggle('on', fxOn(s.fx));
    snd.hidden = !s.hasAudio; snd.classList.toggle('off', s.audio.mute); setLabel(snd, s.audio.mute ? 'mute' : 'sound', ''); snd.setAttribute('aria-label', s.audio.mute ? 'Activar audio' : 'Silenciar');
    root.hidden = filter !== 'todo' && (TAB_OF[s.type] || s.type) !== filter;
  } };
}

function removeInput(s) {
  if (engine.airId !== s.id && !engine.onOverlay(s.id)) { engine.remove(s.id); return; }
  confirmBox('Esta entrada está al aire', `«${s.name}» se está viendo en el programa. Si la quitas, desaparecerá ahora mismo.`, 'Quitar', () => engine.remove(s.id));
}
function confirmBox(title, text, ok, fn) {
  const close = openDialog(title, h('p', {}, text), [h('button', { onclick: () => close() }, 'Cancelar'), h('button', { class: 'accent', id: 'ok', onclick: () => { close(); fn(); } }, ok)]);
}

/* ---------- Mezclador ---------- */
const strips = new Map();
function makeStrip(name, st, meter, isMaster) {
  const cv = h('canvas', { width: 18, height: 160 });
  const db = h('div', { class: 'db' }); const n = h('div', { class: 'n' }, name);
  const fader = h('input', { type: 'range', min: DB_MIN, max: DB_MAX, step: 0.5, value: st.db, 'aria-label': `Volumen de ${name}`, oninput: () => { st.db = Number(fader.value); sync(); dirty(); }, ondblclick: () => { st.db = 0; sync(); dirty(); } });
  const tog = (label, key, cls, title) => h('button', { class: cls, title, onclick: () => { st[key] = !st[key]; engine.changed(); }, 'data-k': key }, label);
  const btns = isMaster ? [tog('M', 'mute', 'm', 'Silenciar programa'), tog(icon('phones'), 'listen', '', 'Escuchar el programa en los audífonos')]
    : [tog('M', 'mute', 'm', 'Silenciar'), tog('S', 'solo', 's', 'Escuchar solo esta entrada en audífonos (no afecta al aire)'), tog('AFV', 'afv', '', 'El audio sigue al vídeo: solo suena cuando está al aire')];
  const root = h('div', { class: `strip${isMaster ? ' master' : ''}` }, n, h('div', { class: 'fad' }, cv, fader), db, h('div', { class: 'row' }, btns));
  function sync(label) {
    if (label) n.textContent = label;
    fader.value = st.db;
    db.textContent = st.db <= DB_MIN ? '−∞ dB' : `${st.db.toFixed(1)} dB`;
    btns.forEach((b) => b.classList.toggle('on', !!st[b.dataset.k]));
  }
  const ctx = cv.getContext('2d');
  const grad = ctx.createLinearGradient(0, 160, 0, 0);
  [[0, '#2f9e4f'], [0.7, '#2f9e4f'], [0.71, '#d9b02c'], [0.88, '#d9b02c'], [0.89, '#d13438'], [1, '#d13438']].forEach(([p, c]) => grad.addColorStop(p, c));
  return { root, sync, meter, draw(dt) {
    ctx.fillStyle = '#0b0c0e'; ctx.fillRect(0, 0, 8, 160); ctx.fillRect(10, 0, 8, 160);
    ctx.fillStyle = grad;
    meter.read(dt).forEach((v, i) => { const y = 160 * Math.min(1, (v - DB_MIN) / -DB_MIN); ctx.fillRect(i * 10, 160 - y, 8, y); });
  } };
}
const master = makeStrip('Máster', engine.mixer.master, engine.mixer.meter, true);
$('strips').append(master.root);

/* ---------- Pintado de la interfaz ---------- */
function arrange(root, wanted) {
  wanted.forEach((el, i) => { if (root.children[i] !== el) root.insertBefore(el, root.children[i] || null); });
  while (root.children.length > wanted.length) root.lastChild.remove();
}
const emptyMsg = h('div', { class: 'empty' }, h('p', {}, 'No hay entradas. Añade una cámara, un vídeo, la pantalla o un título.'), h('button', { onclick: () => addDialog(engine) }, icon('plus'), 'Añadir entrada'));

const ptzPanel = new PtzPanel($('ptz'), engine, (s) => editDialog(engine, s));
$('f-ptz').onclick = () => { ptzPanel.toggle(); $('f-ptz').classList.toggle('on', !$('ptz').hidden); };

let queued = false;
let dirtyFlag = false;
const dirty = () => { dirtyFlag = true; };
engine.addEventListener('change', () => { dirty(); if (!queued) { queued = true; queueMicrotask(() => { queued = false; render(); }); } });
engine.addEventListener('notify', (e) => toast(e.detail, true));

function render() {
  for (const [id] of tiles) if (!engine.get(id)) tiles.delete(id);
  engine.sources.forEach((s, i) => { if (!tiles.has(s.id)) tiles.set(s.id, makeTile(s)); tiles.get(s.id).sync(i); });
  arrange($('tiles'), engine.sources.length ? engine.sources.map((s) => tiles.get(s.id).root) : [emptyMsg]);
  const chans = engine.sources.filter((s) => s.hasAudio);
  for (const [id] of strips) if (!chans.some((s) => s.id === id)) strips.delete(id);
  for (const s of chans) {
    const { meter } = engine.mixer.channels.get(s.id);
    if (strips.get(s.id)?.meter !== meter) strips.set(s.id, makeStrip(s.name, s.audio, meter, false));
    strips.get(s.id).sync(s.name);
  }
  arrange($('strips'), [master.root, ...chans.map((s) => strips.get(s.id).root)]);
  master.sync();
  const label = (id) => { const i = engine.sources.findIndex((s) => s.id === id); return i < 0 ? 'Vacío' : `${i + 1}  ${engine.sources[i].name}`; };
  $('pvw-name').textContent = label(engine.pvwId); $('pgm-name').textContent = label(engine.airId);
  document.querySelectorAll('.fmt').forEach((e) => { e.textContent = `${engine.h}p${engine.fps}`; });
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === filter));
  keyBtns.forEach((b) => b.sync());
  ftb.classList.toggle('on', engine.black.on);
  ptzPanel.sync(); engine.ndi.tally();
  const { ads } = engine;
  adList.replaceChildren(h('option', { value: '' }, 'Elegir lista…'), ...engine.sources.filter((s) => s.type === 'lista').map((s) => h('option', { value: s.id }, s.name)));
  adList.value = ads.listId;
  if (document.activeElement !== adCount) adCount.value = ads.count;
  if (document.activeElement !== adEvery) adEvery.value = ads.every;
  adArm.classList.toggle('armed', ads.armed);
  adNow.disabled = !!ads.run;
  $('f-auto').classList.toggle('on', ads.auto || ads.armed || !$('ads').hidden); adAuto.classList.toggle('on', ads.auto); $('ads').classList.toggle('is-auto', ads.auto);
  sendState();
}

let lastUi = performance.now(); let n = 0;
const span = (ms) => clock(ms / 1000);
setInterval(() => {
  const now = performance.now(); const dt = (now - lastUi) / 1000; lastUi = now;
  if (!$('mixer').hidden) { master.draw(dt); strips.forEach((s) => s.draw(dt)); }
  trPvw(); trPgm();
  const { ads } = engine; const cur = ads.current;
  adInfo.textContent = ads.run ? `En pausa · quedan ${ads.run.left}` : cur && cur !== ads.list ? `≈ ${clock(cur.remaining)}` : '';
  if (engine.trans && !engine.trans.manual) tbar.value = engine.trans.p * 1000; else if (!engine.trans) tbar.value = 0;
  // Miniaturas por turnos, para no cargar el equipo con muchas entradas.
  const list = engine.sources.filter((s) => !tiles.get(s.id)?.root.hidden);
  const per = Math.max(1, Math.ceil(list.length / 4));
  for (let i = 0; i < Math.min(per, list.length); i++) { const s = list[(n * per + i) % list.length]; const t = tiles.get(s.id); if (t) engine.scene(t.ctx, s.id, 320, 180); }
  n += 1;
  $('l-rec').hidden = !on('record'); $('l-live').hidden = !on('stream');
  clk.rec.textContent = on('record') ? span(Date.now() - since.record) : '00:00';
  clk.live.textContent = on('stream') ? span(Date.now() - since.stream) : '00:00';
  clk.now.textContent = new Date().toLocaleTimeString('es', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}, 50);

let lastFrames = 0; let lastStat = performance.now();
setInterval(async () => {
  const st = desk ? await desk.stats().catch(() => null) : null;
  const now = performance.now(); const fps = Math.round(((engine.frames - lastFrames) * 1000) / (now - lastStat));
  lastFrames = engine.frames; lastStat = now;
  $('stats').title = st ? `Cabina usa unos ${st.own} MB. Todos los programas juntos ocupan el ${st.ram}% de la memoria del equipo, sin contar la caché que el sistema libera cuando hace falta.` : '';
  const stat = (k, v, bad) => h('span', { class: bad ? 'bad' : '' }, k, h('b', {}, v));
  $('stats').replaceChildren(...[stat('fps ', String(fps), fps < engine.fps * 0.8), st && stat('CPU ', `${st.cpu}%`, st.cpu > 85), st && stat('Cabina ', `${(st.own / 1000).toFixed(1).replace('.', ',')} GB`), st && stat('Equipo ', `${st.ram}%`, st.ram > 90), st?.disk != null && stat('Libre ', `${st.disk.toFixed(0)} GB`, st.disk < 5)].filter(Boolean));
}, 2000);

/* ---------- Grabar, emitir y repetición ---------- */
const btnOf = { record: $('f-rec'), stream: $('f-live') };
let multi = null; const states = () => [...(destState.stream || []), ...(destState.streamV || [])];
const textOf = { record: ['Grabar', 'Detener grabación'], stream: ['Emitir en vivo', 'Detener emisión'] };
const destState = {};
const SHAPE = { H: 'Horizontal', V: 'Vertical', HV: 'Horizontal y vertical' };
function labelOutput(kind) {
  const act = settings.destinations.filter((d) => d.enabled);
  const sub = kind === 'record' ? SHAPE[settings.recordFormat] : act.length === 1 ? act[0].name : act.length ? `${act.length} destinos` : 'Sin destino';
  setLabel(btnOf[kind], kind === 'record' ? 'rec' : 'live', textOf[kind][on(kind) ? 1 : 0], sub);
}
function showOutput(kind) {
  btnOf[kind].classList.toggle('on', on(kind));
  labelOutput(kind);
  if (kind === 'stream') showDests();
  syncVertical(); sendState();
}

// Resumen junto al botón; el detalle está en el panel Multistream.
function showDests() {
  const l = on('stream') ? states() : []; const ok = l.filter((d) => d.state === 'en vivo'); const bad = l.find((d) => d.state === 'reconectando');
  $('dests').replaceChildren(...(l.length ? [h('button', { class: `dest ${ok.length === l.length ? 'ok' : bad ? 'bad' : ''}`, title: bad ? `${bad.name}: ${bad.error || bad.state}` : 'Ver destinos', onclick: () => dock('multi', true) }, ok.length ? `${ok.length} de ${l.length} en vivo` : bad ? `${bad.name} no conecta, reintentando` : 'Conectando…')] : []));
  multi?.sync();
}

// El cuadro vertical solo se compone cuando alguien lo ve o lo usa.
let verticalView = false;
let editing = false;
let camOpen = false; // el cuadro de la cámara enseña las dos formas
const vcam = (engine.vcam = new VirtualCamera(engine, () => {
  const b = $('f-cam'); b.classList.toggle('on', vcam.on);
  setLabel(b, 'cam', 'Cámara virtual', vcam.on ? `Encendida, ${vcam.format === 'V' ? 'vertical' : 'horizontal'}` : 'Apagada');
  syncVertical();
}));
$('f-cam').onclick = () => { camOpen = true; syncVertical(); cameraDialog(engine, vcam, () => desk?.vcamSave({ format: vcam.format, box: vcam.box }), () => { camOpen = false; syncVertical(); }); };
desk?.onVcamFall(() => { if (vcam.on) { vcam.stop(); toast('La cámara virtual se cerró. Vuelve a encenderla.', true); } });
function syncVertical() {
  engine.vLocked = !!(caps.recordV || caps.streamV);
  engine.sizeVertical();
  engine.verticalOn = verticalView || editing || !!(caps.recordV || caps.streamV) || engine.ndi.out.includes('V') || vcam.vertical || camOpen;
  $('v-edit').disabled = editing;
  $('vert').hidden = !engine.verticalOn; $('stage').classList.toggle('has-vert', engine.verticalOn);
  $('stage').style.setProperty('--vr', engine.verticalOn ? engine.vertical.width / engine.vertical.height : 0.5625);
  $('f-vert').classList.toggle('on', engine.verticalOn);
}

const kindsFor = (kind) => {
  if (kind === 'record') return [...settings.recordFormat].map((f) => (f === 'V' ? 'recordV' : 'record'));
  const act = settings.destinations.filter((d) => d.enabled);
  const k = [act.some((d) => d.format !== 'V') && 'stream', act.some((d) => d.format === 'V') && 'streamV'].filter(Boolean);
  return k.length ? k : ['stream'];
};

// Grabación y clips: con codificador automático la gráfica codifica una sola vez. La emisión pasa
// siempre por FFmpeg, que garantiza el caudal constante y el rango de color que piden las plataformas.
async function directMode(kind) {
  if (!desk || kind.startsWith('stream')) return false;
  if (window.cabinaDirect !== undefined) return window.cabinaDirect; // pruebas
  if (settings.encoder !== 'auto') return false;
  const v = kind.endsWith('V');
  return hardwareH264(v ? engine.vertical.width : engine.w, v ? engine.vertical.height : engine.h, engine.fps);
}
async function startOne(kind, only = '') {
  const direct = await directMode(kind);
  const r = desk ? await desk.startOutput(kind, { name: $('s-name').value, direct, only }) : null;
  try {
    caps[kind] = new Capture(kind.endsWith('V') ? engine.vstream : engine.stream, kind, kind.startsWith('stream') ? settings.streamKbps : settings.recordKbps, (m) => { toast(m, true); if (kind === 'buffer') stopOne(kind); else stopOutput(kind.replace('V', '')).then(() => showOutput(kind.replace('V', ''))); }, direct);
  } catch (e) { if (desk) await desk.stopOutput(kind); throw e; }
  return r;
}
async function stopOne(kind) {
  const cap = caps[kind];
  if (!cap) return null;
  await cap.stop();
  const r = desk ? await desk.stopOutput(kind) : cap.download($('s-name').value || 'programa');
  if (caps[kind] === cap) caps[kind] = null;
  return r;
}

async function startOutput(kind) {
  if (kind === 'stream' && !desk) { toast('La emisión en vivo solo funciona en la aplicación de escritorio.', true); return; }
  if (kind === 'stream') { await multi.flush(); if (!settings.destinations.some((d) => d.enabled)) { dock('multi', true); throw new Error('Añade un destino en el panel Multistream y actívalo'); } }
  const kinds = kindsFor(kind);
  if (kinds.some((k) => k.endsWith('V'))) { engine.verticalOn = true; engine.vLocked = true; }
  let r;
  try { for (const k of kinds) r = await startOne(k); } catch (e) { await Promise.all(kinds.map(stopOne)); throw e; }
  since[kind] = Date.now();
  if (r) toast(`${kind === 'record' ? 'Grabando' : 'Emitiendo'} con ${r.encoder}`);
}
async function stopOutput(kind) {
  setLabel(btnOf[kind], null, 'Finalizando…');
  const files = (await Promise.all([kind, `${kind}V`].map(stopOne))).filter((r) => r?.file);
  for (const r of files) toast(`Grabación guardada: ${r.file}`);
}
async function toggleOutput(kind) {
  if (btnOf[kind].disabled) return;
  btnOf[kind].disabled = true;
  try { await (on(kind) ? stopOutput(kind) : startOutput(kind)); } catch (e) { toast(cleanError(e), true); }
  btnOf[kind].disabled = false;
  showOutput(kind);
}
// Arranca o para un solo destino, con los demás en marcha o no.
async function oneDest(id, start) {
  if (!desk) throw new Error('La emisión en vivo solo funciona en la aplicación de escritorio.');
  const kind = settings.destinations.find((d) => d.id === id)?.format === 'V' ? 'streamV' : 'stream';
  if (btnOf.stream.disabled) throw new Error('Espera a que termine la acción anterior');
  btnOf.stream.disabled = true;
  try {
    if (!start) { if (!(await desk.setDest(id, false))) await stopOne(kind); } else if (caps[kind]) await desk.setDest(id, true);
    else {
      if (kind === 'streamV') { engine.verticalOn = true; engine.vLocked = true; }
      const first = !on('stream'); await startOne(kind, id); if (first) since.stream = Date.now();
    }
  } finally { btnOf.stream.disabled = false; showOutput('stream'); }
}
$('v-edit').onclick = () => { editing = true; syncVertical(); verticalDialog(engine, () => { editing = false; syncVertical(); }); };
$('f-rec').onclick = () => toggleOutput('record');
const askLive = () => (on('stream') ? confirmBox('¿Terminar la emisión?', 'Los espectadores dejarán de ver el programa.', 'Terminar', () => toggleOutput('stream')) : toggleOutput('stream'));
$('f-live').onclick = askLive;
$('f-vert').onclick = () => { if (caps.recordV || caps.streamV || engine.ndi.out.includes('V') || vcam.vertical) { toast('La salida vertical está en uso'); return; } verticalView = !verticalView; syncVertical(); };

async function syncBuffer(restart = false) {
  if (!desk) return;
  if (caps.buffer && (restart || !settings.clipBuffer)) await stopOne('buffer');
  if (!caps.buffer && settings.clipBuffer) await startOne('buffer').catch((e) => toast(`Repetición para clips: ${cleanError(e)}`, true));
  sendState();
}
async function makeClip(seconds = Number($('f-clip-s').value)) {
  if (!desk) { toast('Los clips requieren la aplicación de escritorio.', true); return; }
  if (!caps.buffer) { toast('La repetición está desactivada. Actívala en Ajustes, en «Repetición para clips».', true); return; }
  $('f-clip').disabled = true;
  try {
    const c = await desk.saveClip(Math.min(seconds, settings.clipBuffer), 'Clip');
    toast(h('span', {}, `Clip guardado: ${c.name} `, h('button', { onclick: () => clipsDialog(engine, c.path) }, 'Editar')));
  } catch (e) { toast(cleanError(e), true); }
  $('f-clip').disabled = false;
}
// Repetición instantánea: guarda lo que acaba de pasar y lo deja en previa a cámara lenta.
async function replay(seconds = Number($('f-clip-s').value)) {
  if (!caps.buffer) throw new Error('La repetición está desactivada. Actívala en Ajustes, en «Repetición para clips».');
  $('f-replay').disabled = true;
  try {
    const c = await desk.saveClip(Math.min(seconds, settings.clipBuffer), 'Repetición');
    const s = engine.sources.find((x) => x.replay) || await engine.add({ type: 'lista', name: 'Repetición', items: [], replay: true, rate: 0.5, loop: false });
    s.items = [{ name: c.name, path: c.path, url: `/media?f=${encodeURIComponent(c.path)}` }]; s.load(0);
    if (engine.live.has(s.id)) s.play(); else engine.setPreview(s.id);
    toast('Jugada lista en previa');
  } finally { $('f-replay').disabled = false; }
}
$('f-replay').onclick = () => replay().catch((e) => toast(cleanError(e), true));
$('f-clip').onclick = () => makeClip();
$('f-clips').onclick = () => clipsDialog(engine).catch((e) => toast(cleanError(e), true));

desk?.onStatus((s) => {
  const base = s.kind.replace('V', '');
  if (s.state === 'error') {
    const cap = caps[s.kind]; caps[s.kind] = null; cap?.stop();
    if (s.kind === 'buffer') { toast(`La repetición para clips se detuvo: ${s.error}`, true); return; }
    toast(`${base === 'record' ? 'La grabación' : 'La emisión'} se detuvo: ${s.error}`, true);
    showOutput(base);
  }
  if (base !== 'stream') return;
  destState[s.kind] = s.state === 'activo' ? s.destinations : [];
  showDests();
});

async function syncNdi() {
  await engine.ndi.setOutput(settings.ndiOut || '', settings.ndiName).catch((e) => toast(`Salida NDI: ${cleanError(e)}`, true));
  syncVertical();
}

/* ---------- Plugins web y control externo ---------- */
desk?.onWebFrame((id, r, px) => engine.get(id)?.frame?.(r, px));
desk?.onWebState((id, err) => { const s = engine.get(id); if (s) { s.error = err; engine.changed(); } });
desk?.onObsOffer(async (sdp) => {
  const s = engine.sources.find((x) => x.type === 'motor');
  desk.obsAnswer(s ? await s.offer(sdp).catch(() => null) : null);
});
desk?.onNotice((m) => toast(m, true));

let lastState = '';
function sendState() {
  if (!desk) return;
  const st = {
    inputs: engine.sources.map((s) => ({ id: s.id, name: s.name, type: s.type, audio: s.hasAudio, db: s.audio.db, mute: s.audio.mute, solo: s.audio.solo, playing: !!s.playing, time: s.time || 0, duration: s.duration || 0, index: s.index || 0, text: s.text, sub: s.sub, fields: s.type === 'rotulo' ? fields(s.doc).map((f) => [f.name, f.value]) : undefined })),
    pgm: engine.airId, pvw: engine.pvwId, layers: engine.layers.map((l) => (l.on ? l.id : null)), pips: engine.pips.filter((l) => l.on).map((l) => l.id),
    black: engine.black.on, style: engine.style, transitions: Object.keys(TRANSITIONS), duration: engine.duration, fps: engine.fps, width: engine.w, height: engine.h,
    recording: on('record'), streaming: on('stream'), recordSince: on('record') ? since.record : 0, streamSince: on('stream') ? since.stream : 0, buffer: !!caps.buffer,
    master: { db: engine.mixer.master.db, mute: engine.mixer.master.mute }
  };
  const j = JSON.stringify(st);
  if (j !== lastState) { lastState = j; desk.sendState(st); }
}
setInterval(sendState, 500);

const COMMANDS = {
  cut: (c) => engine.cut(c.id), preview: (c) => { if (engine.get(c.id)) engine.setPreview(c.id); },
  auto: (c) => engine.go(c.type || engine.style, c.id || engine.pvwId, c.ms || engine.duration),
  style: (c) => { if (TRANSITIONS[c.value]) engine.style = c.value; }, duration: (c) => { if (c.value >= 50 && c.value <= 20000) engine.duration = c.value; },
  layer: (c) => { const l = engine.layers[c.i]; if (c.on === false) { if (l.on) engine.toggleLayer(c.i, l.id); } else if (engine.get(c.id) && !(c.on && l.on && l.id === c.id)) engine.toggleLayer(c.i, c.id); },
  black: () => engine.toggleBlack(),
  mute: (c) => { (c.master ? engine.mixer.master : engine.get(c.id).audio).mute = c.on; },
  volume: (c) => { (c.master ? engine.mixer.master : engine.get(c.id).audio).db = Math.max(DB_MIN, Math.min(DB_MAX, c.db)); },
  media: (c) => { const s = engine.get(c.id); if (s?.type === 'lista') ({ play: () => s.play(), pause: () => s.pause(), toggle: () => s.toggle(), restart: () => { s.seek(0); s.play(); }, next: () => s.go(1), prev: () => s.go(-1) })[c.action]?.(); },
  text: (c) => { const s = engine.get(c.id); if (s?.type === 'rotulo') s.set(String(c.field).replace(/\.Text$/i, ''), String(c.value).slice(0, 2000)); },
  clock: (c) => { const s = engine.get(c.id); if (s?.type === 'rotulo') { if (c.action === 'reset') { s.reset(); s.run(false); } else s.run(c.action === 'start' ? true : undefined); } },
  row: (c) => { const s = engine.get(c.id); if (s?.type === 'rotulo') s.useRow(s.row + c.d); },
  slide: (c) => { const s = engine.get(c.id); if (['diapositivas', 'fotos'].includes(s?.type)) s.go(c.d); },
  // Elige por número: diapositiva, plano del set, texto de un título o elemento de una lista.
  pick: (c) => { const s = engine.get(c.id); ({ diapositivas: () => s.jump(c.i), set: () => s.go(c.i), rotulo: () => c.i < s.rows.length && s.useRow(c.i), lista: () => c.i < s.items.length && s.load(c.i) })[s?.type]?.(); },
  replay: (c) => replay(c.seconds).catch((e) => toast(cleanError(e), true)),
  record: (c) => { if (c.on === undefined || c.on !== on('record')) toggleOutput('record'); }, stream: (c) => { if (c.on === undefined || c.on !== on('stream')) toggleOutput('stream'); },
  clip: (c) => makeClip(c.seconds), photo: () => $('b-photo').click()
};
desk?.onCommand((c) => { try { COMMANDS[c.cmd]?.(c); engine.changed(); } catch (e) { toast(cleanError(e), true); } });

/* ---------- Barra superior ---------- */
const guard = (fn) => async () => { try { await fn(); } catch (e) { toast(cleanError(e), true); } };
const airing = () => engine.pgmId && (on('record') || on('stream'));
const replaceSession = (fn) => () => (airing() ? confirmBox('Estás al aire', 'Cambiar de sesión quitará todas las entradas del programa en curso.', 'Cambiar', guard(fn)) : guard(fn)());

async function restore(data, name) {
  restoring = true;
  try { await engine.restore(data); if (name) $('s-name').value = name; } finally { restoring = false; }
}
async function save(as) {
  const data = { ...engine.toJSON(), name: $('s-name').value };
  if (!desk) {
    toast('Guardar sesiones solo está disponible en la aplicación de escritorio.', true);
    return;
  }
  const r = await desk.saveSession(data, as ? null : sessionPath, $('s-name').value);
  if (r) { sessionPath = r.file; toast(`Sesión guardada: ${r.name}`); }
}
$('s-new').onclick = () => confirmBox('Nueva sesión', 'Se quitarán todas las entradas actuales. Guarda antes si quieres conservarlas.', 'Empezar de cero', () => { engine.clear(); sessionPath = null; $('s-name').value = 'Mi programa'; });
$('s-open').onclick = replaceSession(async () => { const r = await desk?.openSession(); if (r) { sessionPath = r.file; await restore(r.data, r.data.name || r.name); } });
$('s-save').onclick = guard(() => save(false));
$('s-saveas').onclick = guard(() => save(true));
for (const b of $('session').children) b.addEventListener('click', () => $('session').hidePopover());
$('s-last').onclick = replaceSession(async () => { const d = await desk?.lastSession(); if (d) { sessionPath = null; await restore(d, d.name); } else toast('Todavía no hay una sesión anterior.'); });
setInterval(() => {
  // Copia automática; una sesión vacía no pisa la última útil.
  if (!desk || !dirtyFlag || restoring || !engine.sources.length) return;
  dirtyFlag = false;
  desk.autosave({ ...engine.toJSON(), name: $('s-name').value }).catch((e) => toast(cleanError(e), true));
}, 3000);

$('b-photo').onclick = guard(async () => {
  const blob = await new Promise((r) => engine.program.toBlob(r, 'image/png'));
  if (desk) toast(`Foto guardada: ${await desk.savePhoto(await blob.arrayBuffer())}`);
  else { const a = h('a', { href: URL.createObjectURL(blob), download: 'foto.png' }); a.click(); }
});
$('b-folder').onclick = guard(() => desk?.showFile());
$('b-out').onclick = () => { if (!window.open('/salida.html', 'salida', 'width=960,height=540')) toast('No se pudo abrir la ventana de salida', true); };
$('b-settings').onclick = guard(() => settingsDialog(engine, settings, !!(on('record') || on('stream')), async (s) => {
  if (desk) settings = await desk.saveSettings({ ...s, destinations: settings.destinations }); else settings = s;
  multi.draw();
  const video = settings.height !== engine.h || settings.fps !== engine.fps;
  if (video) { await stopOne('buffer'); engine.setup(settings.height, settings.fps); }
  await syncNdi();
  await syncBuffer(true);
  showOutput('record'); showOutput('stream');
  engine.changed();
  toast('Ajustes guardados');
}));
$('b-plugins').onclick = () => pluginsDialog(engine, settings, async (s) => {
  settings = await desk.saveSettings({ ...s, destinations: settings.destinations }); multi.draw();
  toast('Plugins y control guardados');
});
$('b-help').onclick = () => openDialog('Atajos de teclado', h('div', { class: 'f' }, [['1 – 9', 'Poner la entrada en previa'], ['Espacio', 'Corte'], ['Intro', 'Primera transición'], ['Av Pág / Re Pág', 'Diapositiva siguiente o anterior'], ['F1 – F4', 'Quitar o poner la capa 1–4 con la entrada en previa'], ['N', 'Fundido a negro'], ['R', 'Iniciar o detener la grabación'], ['C', 'Guardar un clip de lo que acaba de pasar'], ['J', 'Repetir la jugada a cámara lenta'], ['Doble clic', 'En el programa, ampliar un recuadro de la pantalla dividida']].map(([k, d]) => h('div', { class: 'two' }, h('b', {}, k), h('span', {}, d)))));

/* ---------- Barra inferior ---------- */
$('f-add').onclick = () => addDialog(engine);
$('f-auto').onclick = () => { $('ads').hidden = !$('ads').hidden; engine.changed(); };
$('f-mixer').onclick = () => { $('mixer').hidden = !$('mixer').hidden; $('f-mixer').classList.toggle('on', !$('mixer').hidden); };
$('f-mixer').classList.add('on');

for (const [id, t] of [['chat', 'Comentarios'], ['multi', 'Multistream'], ['vert', 'Salida vertical'], ['auto', 'Publicidad y Auto TV'], ['ptz', 'Cámaras PTZ'], ['mixer', 'Mezclador']]) { $(`f-${id}`).title ||= t; $(`f-${id}`).setAttribute('aria-label', t); }

/* ---------- Panel lateral ---------- */
multi = new MultiPanel($('p-multi'), {
  settings: () => settings, live: () => on('stream'), states: () => (on('stream') ? states() : []), one: oneDest, all: askLive,
  save: async (destinations) => { if (!desk) return; const s = await desk.saveSettings({ ...settings, destinations }); for (const d of settings.destinations) { const n = s.destinations.find((x) => x.id === d.id); if (n) d.hasKey = n.hasKey; } labelOutput('stream'); }
});
const chat = new ChatPanel($('p-chat'), engine);
chat.onStyle = (s) => titleDialog(engine, s, 'plantilla');
const DOCK = { chat: 'Comentarios', multi: 'Multistream' };
let docked = '';
function dock(name, force) {
  docked = docked === name && !force ? '' : name;
  $('side').hidden = !docked; localStorage.panel = docked;
  for (const k in DOCK) { $(`p-${k}`).hidden = k !== docked; $(`f-${k}`).classList.toggle('on', k === docked); $(`side-${k}`).classList.toggle('on', k === docked); }
  if (docked === 'chat') { chat.unread = 0; chat.onCount(0); chat.bottom(); }
}
chat.onCount = (n) => { const c = $('f-chat').querySelector('.count'); if (docked === 'chat') chat.unread = n = 0; c.hidden = !n; c.textContent = n > 99 ? '99+' : n; };
for (const k in DOCK) { $('side-tabs').append(h('button', { id: `side-${k}`, onclick: () => dock(k, true) }, DOCK[k])); $(`f-${k}`).onclick = () => dock(k); }
$('side-tabs').append(h('span', { class: 'grow' }), h('button', { 'aria-label': 'Cerrar panel', onclick: () => dock(docked) }, icon('close')));
if (DOCK[localStorage.panel]) dock(localStorage.panel);

// Doble clic en un recuadro del programa: lo amplía. Otro doble clic vuelve a la pantalla dividida.
$('pgm').addEventListener('dblclick', (e) => {
  const b = $('pgm').getBoundingClientRect(); const x = ((e.clientX - b.left) / b.width) * 100; const y = ((e.clientY - b.top) / b.height) * 100;
  const s = engine.get(engine.airId);
  if (s?.split) { const hit = boxesFor(s.split, 16, 9).findLast((k) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h); if (hit) { engine.lastSplit = s.id; engine.expand(s.id, hit.src); } } else if (engine.get(engine.lastSplit)?.split.boxes.some((k) => k.src === s?.id)) engine.expand(engine.lastSplit);
});

// Los mandos de presentaciones envían Av Pág y Re Pág: mandan sobre la que está al aire o, si no hay, en previa.
const slidesNow = () => [...engine.family(engine.airId), ...engine.live, ...engine.family(engine.pvwId)].map((id) => engine.get(id)).find((s) => s?.type === 'diapositivas');
document.addEventListener('keydown', (e) => {
  if ($('dlg').open || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target;
  if (t.matches?.('textarea,select,input:not([type=range])')) return;
  const onButton = t.matches?.('button');
  const num = /^[1-9]$/.test(e.key) && engine.sources[Number(e.key) - 1];
  const layer = /^F([1-4])$/.exec(e.key);
  if (num) engine.setPreview(num.id);
  else if (layer) { const i = layer[1] - 1; const l = engine.layers[i]; if (l.on) engine.toggleLayer(i, l.id); else if (engine.pvwId) engine.toggleLayer(i, engine.pvwId); } else if (e.key === ' ' && !onButton) engine.cut();
  else if (e.key === 'PageDown' || e.key === 'PageUp') { const s = slidesNow(); if (!s) return; s.go(e.key === 'PageDown' ? 1 : -1); engine.changed(); } else if (e.key === 'Enter' && !onButton) engine.go();
  else if (e.key.toLowerCase() === 'n') engine.toggleBlack();
  else if (e.key.toLowerCase() === 'r' && !btnOf.record.disabled) toggleOutput('record');
  else if (e.key.toLowerCase() === 'j' && !$('f-replay').disabled) $('f-replay').click();
  else if (e.key.toLowerCase() === 'c' && !$('f-clip').disabled) makeClip();
  else return;
  e.preventDefault();
});
// Tras un clic, el foco no se queda en el botón: así Espacio e Intro siempre conmutan.
document.addEventListener('click', (e) => { if (e.detail > 0 && !$('dlg').open) e.target.closest?.('button')?.blur(); });
let byPointer = false;
document.addEventListener('pointerdown', () => { byPointer = true; }, true);
document.addEventListener('keydown', () => { byPointer = false; }, true);
$('dlg').addEventListener('close', () => { if (byPointer) document.activeElement?.blur(); }); // el diálogo devuelve el foco al botón que lo abrió
document.addEventListener('pointerdown', () => engine.mixer.ctx.resume(), { once: true });
navigator.mediaDevices?.addEventListener('devicechange', () => {
  for (const s of engine.sources) if (s.error && (s.type === 'camara' || s.type === 'mic')) s.start().then(() => engine.changed());
});

if (desk) settings = await desk.getSettings();
multi.draw();
engine.setup(settings.height, settings.fps);
vcam.set(settings.vcam?.format || 'H', !!settings.vcam?.box);
if (localStorage.sink) engine.mixer.ctx.setSinkId?.(localStorage.sink).catch(() => { localStorage.removeItem('sink'); });
showOutput('record'); showOutput('stream');
render();
if (desk) syncNdi();
syncBuffer();
