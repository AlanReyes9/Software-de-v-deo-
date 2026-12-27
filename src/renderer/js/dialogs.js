import { $, h, field, check, select, openDialog, setRail, toast, cleanError } from './dom.js';
import { icon } from './icons.js';
import { obsDialog } from './obs-ui.js';
import { inviteLink } from './calls.js';
import { PTZ_KINDS, PTZ_PORT } from './ptz-ui.js';
import { VFITS } from './sources.js';
import { splitDialog, splitPicker } from './division-ui.js';
import { titleDialog, titlePicker } from './titulos-ui.js';
import { hardwareH264 } from './capture.js';
import { fxDialog, fxLabel } from './efectos-ui.js';
import { setDialog, setPicker } from './sets-ui.js';
import { slideGrid } from './diapositivas-ui.js';
import { DELAY } from './retardo.js';
import { PIP_SHAPES, PIP_DEFAULT, drawPip, pipMove, pipRect } from './pip.js';

const desk = window.cabina;

async function devices() {
  if (!desk) {
    // En navegador los nombres de los dispositivos solo aparecen tras conceder permiso.
    for (const c of [{ video: true }, { audio: true }]) {
      try { (await navigator.mediaDevices.getUserMedia(c)).getTracks().forEach((t) => t.stop()); } catch { /* sin dispositivo */ }
    }
  }
  const all = await navigator.mediaDevices.enumerateDevices();
  const list = (k, name) => all.filter((d) => d.kind === k && d.deviceId && d.deviceId !== 'communications').map((d, i) => [d.deviceId, d.label || `${name} ${i + 1}`]);
  return { video: list('videoinput', 'Cámara'), audio: list('audioinput', 'Micrófono'), out: list('audiooutput', 'Salida') };
}

export async function pickFiles(kind, multi) {
  if (desk) return desk.pickMedia(kind, multi);
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', multiple: multi, accept: kind === 'image' ? 'image/*' : kind === 'slides' ? '.pdf' : 'video/*,audio/*' });
    i.onchange = () => resolve([...i.files].map((f) => ({ name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f), path: '' })));
    i.oncancel = () => resolve([]);
    i.click();
  });
}

const KINDS = [
  ['camara', 'Cámara', 'cam'], ['llamada', 'Videollamada', 'user'], ['ndi', 'NDI', 'network'], ['flujo', 'Señal de red', 'live'], ['mic', 'Audio', 'mic'], ['pantalla', 'Pantalla o ventana', 'screen'],
  ['lista', 'Vídeo o lista', 'film'], ['repeticion', 'Repetición', 'replay'], ['imagen', 'Imagen', 'image'], ['fotos', 'Fotos', 'photos'], ['diapositivas', 'PowerPoint o PDF', 'slides'], ['color', 'Color o barras', 'bars'],
  ['division', 'Pantalla dividida', 'split'], ['set', 'Set virtual', 'set'], ['retardo', 'Retardo de vídeo', 'delay'], ['rotulo', 'Título', 'title'], ['chat', 'Chat en pantalla', 'chat'], ['web', 'Navegador web', 'web'], ['motor', 'Plugins de OBS', 'plugin']
];

const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(cleanError(e), true); } };

export function addDialog(engine, first = 'camara') {
  const list = h('nav', { class: 'rail', 'aria-label': 'Tipo de entrada' }, KINDS.map(([t, n, i]) => h('button', { 'data-type': t, onclick: () => pick(t) }, icon(i), n)));
  const mark = (type) => { for (const b of list.children) { const on = b.dataset.type === type; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); } };
  const close = () => { setRail(null); $('dlg').close(); };
  const pane = (title, body, buttons = [h('button', { onclick: () => close() }, 'Cancelar')]) => openDialog(`Añadir entrada: ${title}`, body, buttons);
  const pick = run(async (type) => {
    mark(type); setRail(list);
    if (type === 'lista') {
      pane('vídeo o lista', filesHint('Elige uno o varios vídeos o canciones. Con varios archivos se crea una lista de reproducción.', type));
      const items = await pickFiles('media', true);
      if (items.length) { close(); await engine.add({ type, name: items.length === 1 ? items[0].name : 'Lista', items }); }
    } else if (type === 'imagen') {
      pane('imagen', filesHint('Una imagen PNG, JPG o WebP. La transparencia se respeta, así que sirve para logos.', type));
      const [f] = await pickFiles('image', false);
      if (f) { close(); await engine.add({ type, ...f }); }
    } else if (type === 'fotos') {
      pane('fotos', filesHint('Elige varias fotos y se irán pasando solas con un fundido.', type));
      const items = await pickFiles('image', true);
      if (items.length) { close(); await engine.add({ type, name: 'Fotos', items }); }
    } else if (type === 'color') {
      close(); editDialog(engine, await engine.add({ type, name: 'Color' }));
    } else if (type === 'chat') {
      close(); editDialog(engine, await engine.add({ type, name: 'Chat en pantalla' }));
    } else if (type === 'repeticion') {
      close();
      const old = engine.sources.find((s) => s.replay);
      if (old) { toast('Ya tienes una entrada de repetición'); return; }
      const s = await engine.add({ type: 'lista', name: 'Repetición', items: [], replay: true, rate: 0.5, loop: false });
      editDialog(engine, s);
    } else if (type === 'division') pane('pantalla dividida', splitPicker(engine, close));
    else if (type === 'set') pane('set virtual', setPicker(engine, close));
    else if (type === 'retardo') delayPane(engine, pane, close);
    else if (type === 'diapositivas') {
      pane('PowerPoint o PDF', filesHint('Elige una presentación. Los archivos de PowerPoint se convierten con el PowerPoint, Keynote o LibreOffice que tengas instalado; un PDF se abre directamente. Las animaciones dentro de cada diapositiva no se conservan.', type));
      const [f] = await pickFiles('slides', false);
      if (f) { close(); await engine.add({ type, ...f }); }
    } else if (type === 'rotulo') pane('título', titlePicker(engine, close));
    else if (type === 'flujo') await flowDialog(engine);
    else if (type === 'pantalla') await screenDialog(engine);
    else if (type === 'web') webDialog(engine);
    else if (type === 'motor') { setRail(null); await obsDialog(engine); }
    else if (type === 'ndi') await ndiDialog(engine);
    else if (type === 'llamada') { close(); callDialog(engine, await engine.add({ type, name: `Invitado ${engine.sources.filter((s) => s.type === 'llamada').length + 1}` })); }
    else await liveDialog(engine, type);
  });
  const filesHint = (text, type) => [h('p', { class: 'note' }, text), h('button', { class: 'pickb', onclick: () => pick(type) }, icon('folder'), 'Elegir archivos…')];
  return pick(first);
}

// Señal que llega por la red: se abre una dirección o se espera a que otro equipo la envíe.
async function flowDialog(engine, s) {
  const cfg = { address: s?.address || '', listen: s?.listen || '', port: s?.port || 1935 };
  const ips = desk ? await desk.flowAddresses() : []; const box = h('div', { class: 'f gap' });
  const draw = () => {
    const url = () => { const ip = ips[0] || 'IP-de-este-equipo'; return cfg.listen === 'srt' ? `srt://${ip}:${cfg.port}` : `rtmp://${ip}:${cfg.port}/live`; };
    const out = h('input', { readOnly: true, value: url(), onfocus: () => out.select() });
    box.replaceChildren(...(cfg.listen ? [
      field('Puerto', h('input', { type: 'number', min: 1024, max: 65535, value: cfg.port, oninput: (e) => { cfg.port = Number(e.target.value); out.value = url(); } })), field('Dirección que debes escribir en el otro equipo o en la aplicación del teléfono', out),
      h('p', { class: 'note' }, `Los dos equipos deben estar en la misma red.${ips.length > 1 ? ` Este equipo también responde en ${ips.slice(1).join(', ')}.` : ''} Si el cortafuegos pregunta, permite la conexión.`)
    ] : [field('Dirección', h('input', { id: 'flow-url', value: cfg.address, placeholder: 'rtsp://192.168.1.60/stream', oninput: (e) => { cfg.address = e.target.value.trim(); } })), h('p', { class: 'note' }, 'Admite RTMP, SRT, RTSP (cámaras IP), HLS (.m3u8), UDP y RTP.')]));
  };
  draw();
  const name = h('input', { value: s?.name || 'Señal de red', maxLength: 60 });
  const close = openDialog(s ? `Señal de «${s.name}»` : 'Añadir entrada: señal de red', [
    field('Cómo llega', select([['', 'Abrir una dirección'], ['rtmp', 'Recibir por RTMP (teléfono, dron, otro programa)'], ['srt', 'Recibir por SRT']], cfg.listen, (v) => { cfg.listen = v; cfg.port = v === 'srt' ? 9000 : 1935; draw(); })), box, field('Nombre', name)
  ], [h('button', { onclick: () => close() }, 'Cancelar'), h('button', { class: 'accent', id: 'ok', onclick: run(async () => {
    if (!cfg.listen && !cfg.address) throw new Error('Escribe la dirección de la señal');
    if (s) { Object.assign(s, cfg, { name: name.value || s.name }); await s.start(); engine.changed(); if (s.error) throw new Error(s.error); } else {
      const n = await engine.add({ type: 'flujo', ...cfg, name: name.value || 'Señal de red' });
      if (n.error) { const { error } = n; engine.remove(n.id); throw new Error(error); }
    }
    close();
  }) }, s ? 'Aplicar' : 'Añadir')]);
}

const NDI_NOTE = 'NDI® es una marca registrada de Vizrt NDI AB. Más información en ndi.video';

async function ndiDialog(engine, source) {
  const list = h('div', { class: 'items', id: 'ndi-list' });
  const cfg = { low: !!source?.low }; let shown = null;
  const use = (name) => run(async () => {
    close();
    if (source) { Object.assign(source, { source: name, low: cfg.low }); await source.start(); engine.changed(); } else await engine.add({ type: 'ndi', name: name.replace(/^.*\((.*)\)$/, '$1') || name, source: name, low: cfg.low });
  });
  const draw = (names) => {
    const key = names.join('\n');
    if (key === shown) return;
    shown = key;
    list.replaceChildren(...(names.length ? names.map((n) => h('div', {}, h('span', {}, n), h('button', { class: 'accent', onclick: use(n) }, 'Usar'))) : [h('div', {}, h('span', {}, 'Buscando fuentes en la red…'))]));
  };
  draw([]);
  const close = openDialog(source ? 'Cambiar fuente NDI' : 'Añadir fuente NDI', [
    h('p', { class: 'note' }, 'Las cámaras y programas NDI de tu red aparecen aquí solos. Si falta alguno, comprueba que esté en la misma red y que el cortafuegos permita Cabina Studio.'),
    list, check('Usar la versión de baja resolución (ahorra red y procesador)', cfg.low, (v) => { cfg.low = v; }), h('p', { class: 'note' }, NDI_NOTE)
  ], [h('button', { onclick: () => close() }, 'Cancelar')]);
  const look = async () => {
    try { while (list.isConnected && list.closest('dialog').open) { const names = await engine.ndi.sources(); draw(names); await new Promise((r) => { setTimeout(r, 1000); }); } } catch (e) { if (list.isConnected) list.replaceChildren(h('div', {}, h('span', {}, cleanError(e)))); }
  };
  look();
}

export function callDialog(engine, s) {
  const link = h('input', { readOnly: true, id: 'call-link', onfocus: () => link.select() });
  const state = h('p', { class: 'note' });
  const show = () => { link.value = inviteLink(s); };
  show();
  const timer = setInterval(() => {
    if (!link.isConnected) { clearInterval(timer); return; }
    state.textContent = s.connected ? 'El invitado está conectado.' : s.status || 'Esperando a que el invitado abra el enlace.';
  }, 300);
  const close = openDialog(`Invitado «${s.name}»`, [
    h('p', { class: 'note' }, 'Envía este enlace al invitado. Lo abre en Chrome, Edge o Safari, permite cámara y micrófono y pulsa para empezar. Verá el programa en su pantalla y oirá todo menos su propia voz.'),
    field('Enlace del invitado', link),
    h('div', { class: 'two' },
      h('button', { class: 'accent', id: 'call-copy', onclick: run(async () => { await navigator.clipboard.writeText(link.value); toast('Enlace copiado'); }) }, 'Copiar enlace'),
      h('button', { onclick: run(async () => { await s.renew(); show(); toast('El enlace anterior ya no sirve'); }) }, 'Crear otro enlace')),
    field('Nombre', h('input', { value: s.name, maxLength: 60, oninput: (e) => { s.name = e.target.value; show(); engine.changed(); } })),
    state,
    h('p', { class: 'note' }, 'Usa un enlace distinto para cada invitado y recomiéndale audífonos. La llamada va directa entre los dos equipos y usa el servicio gratuito VDO.Ninja para conectarlos, así que necesita internet. Quien tenga el enlace puede entrar: no lo publiques.')
  ], [h('button', { class: 'accent', onclick: () => close() }, 'Listo')]);
}

// Alta de plugins web. Con transparencia se usan sobre el programa, en una capa.
function webDialog(engine) {
  const cfg = { type: 'web', address: '', width: 1280, height: 720, sound: false };
  const addr = h('input', { placeholder: 'https://… o archivo .html', oninput: () => { cfg.address = addr.value.trim(); } });
  const name = h('input', { value: 'Plugin web', maxLength: 60 });
  const size = (k) => h('input', { type: 'number', min: 100, max: 3840, value: cfg[k], oninput: (e) => { cfg[k] = Number(e.target.value) || cfg[k]; } });
  const close = openDialog('Añadir plugin web', [
    h('p', { class: 'note' }, 'Pega la misma dirección que usarías como «Navegador» en OBS o «Web Browser» en vMix: StreamElements, Streamlabs, H2R Graphics, Singular, SPX, marcadores…'),
    field('Dirección', addr),
    desk && h('button', { onclick: run(async () => { const f = await desk.webPick(); if (f) { cfg.address = addr.value = f; name.value = f.split(/[\\/]/).pop().replace(/\.html?$/i, ''); } }) }, 'Elegir archivo HTML…'),
    field('Nombre', name),
    h('div', { class: 'two' }, field('Ancho de la página', size('width')), field('Alto de la página', size('height'))),
    check('Enviar su sonido al mezclador', false, (v) => { cfg.sound = v; })
  ], [h('button', { onclick: () => close() }, 'Cancelar'), h('button', { class: 'accent', id: 'ok', onclick: run(async () => {
    if (!cfg.address) throw new Error('Escribe la dirección del plugin');
    const s = await engine.add({ ...cfg, name: name.value || 'Plugin web' });
    if (s.error) { const { error } = s; engine.remove(s.id); throw new Error(error); }
    close();
  }) }, 'Añadir')]);
}

export function pluginsDialog(engine, settings, onSaved) {
  const c = structuredClone(settings.control);
  const port = (k) => h('input', { type: 'number', min: 1024, max: 65535, value: c[k], oninput: (e) => { c[k] = Number(e.target.value); } });
  const pass = h('input', { type: 'password', readOnly: true, value: settings.controlPassword || '' });
  const webs = engine.sources.filter((s) => s.type === 'web');
  const err = (k) => settings.controlErrors?.[k] && h('p', { class: 'note bad' }, settings.controlErrors[k]);
  const close = openDialog('Plugins y control externo', [
    h('h3', {}, 'Plugins web (OBS y vMix)'),
    h('p', { class: 'note' }, 'Los overlays web funcionan aquí igual que en OBS y vMix.'),
    webs.length ? h('div', { class: 'items' }, webs.map((s) => h('div', {}, h('span', {}, s.name), h('button', { onclick: () => desk.webReload(s.id) }, 'Recargar'), h('button', { onclick: () => editDialog(engine, s) }, 'Ajustar')))) : null,
    h('button', { onclick: () => webDialog(engine), id: 'web-add' }, 'Añadir plugin web'),
    h('h3', {}, 'Plugins instalables de OBS'),
    h('p', { class: 'note' }, 'Instala plugins nativos de OBS (.dll en Windows, .pkg o .plugin en Mac) y usa sus fuentes y filtros como una entrada más.'),
    h('button', { onclick: run(() => obsDialog(engine)), id: 'obs-open' }, 'Instalar y usar plugins de OBS'),
    h('h3', {}, 'Mandos y programas de control'),
    h('p', { class: 'note' }, 'Cabina responde como si fuera OBS o vMix, para usar Stream Deck, Bitfocus Companion, Touch Portal o un móvil. Admite las funciones principales, no todas.'),
    h('div', { class: 'two' }, h('div', { class: 'f' }, check('Protocolo de OBS (WebSocket)', c.obs, (v) => { c.obs = v; }), field('Puerto', port('obsPort')), err('obs')), h('div', { class: 'f' }, check('Protocolo de vMix (API web)', c.vmix, (v) => { c.vmix = v; }), field('Puerto', port('vmixPort')), err('vmix'))),
    h('div', { class: 'two' }, field('Contraseña para el protocolo de OBS', pass), h('button', { class: 'low', onclick: () => { pass.type = pass.type === 'password' ? 'text' : 'password'; } }, 'Mostrar u ocultar')),
    check('Permitir otros equipos de la red local', c.lan, (v) => { c.lan = v; }),
    h('p', { class: 'note' }, 'El protocolo de vMix no usa contraseña: si permites la red local, cualquiera conectado a ella podrá manejar el programa.')
  ], [h('button', { onclick: () => close() }, 'Cancelar'), h('button', { class: 'accent', id: 'ok', disabled: !desk, onclick: run(async () => { await onSaved({ ...settings, control: c }); close(); }) }, 'Guardar')]);
}

async function liveDialog(engine, type) {
  const dev = await devices();
  const cam = type === 'camara';
  const cfg = { type, videoId: dev.video[0]?.[0] || '', audioId: cam ? '' : dev.audio[0]?.[0] || '' };
  if (cam ? !dev.video.length : !dev.audio.length) {
    const quit = openDialog(cam ? 'Añadir cámara' : 'Añadir micrófono', h('p', { class: 'note' }, cam ? 'No se detecta ninguna cámara. Conéctala y pulsa «Buscar otra vez». Si la usa otro programa, ciérralo.' : 'No se detecta ningún micrófono. Conéctalo y pulsa «Buscar otra vez».'),
      [h('button', { onclick: () => quit() }, 'Cancelar'), h('button', { class: 'accent', onclick: () => liveDialog(engine, type) }, 'Buscar otra vez')]);
    return;
  }
  const label = (l, id) => l.find(([v]) => v === id)?.[1];
  const body = [
    cam && field('Cámara', select(dev.video, cfg.videoId, (v) => { cfg.videoId = v; })),
    field('Micrófono', select(cam ? [['', 'Sin audio'], ...dev.audio] : dev.audio, cfg.audioId, (v) => { cfg.audioId = v; }))
  ].filter(Boolean);
  const close = openDialog(cam ? 'Añadir cámara' : 'Añadir micrófono', body, [
    h('button', { onclick: () => close() }, 'Cancelar'),
    h('button', { class: 'accent', id: 'ok', onclick: run(async () => { close(); await engine.add({ ...cfg, name: (cam ? label(dev.video, cfg.videoId) : label(dev.audio, cfg.audioId)) || 'Entrada' }); }) }, 'Añadir')
  ]);
}

async function screenDialog(engine, source) {
  const use = async (name, audio) => {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: engine.fps }, audio: audio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false });
    if (source) { source.replace(stream); engine.changed(); } else await engine.add({ type: 'pantalla', name, stream });
  };
  if (!desk) { await use('Pantalla', true); return; }
  const list = await desk.screens();
  if (!list.length) { toast('No hay pantallas disponibles', true); return; }
  let sel = list[0]; let audio = false;
  const grid = h('div', { class: 'screens' }, list.map((s) => h('button', { class: s === sel ? 'on' : '', onclick: (e) => { sel = s; grid.querySelector('.on')?.classList.remove('on'); e.currentTarget.classList.add('on'); } }, h('img', { src: s.thumb, alt: '' }), s.name)));
  const close = openDialog('Capturar pantalla o ventana', [grid, check('Incluir el sonido del equipo (Windows y macOS 14.2 o posterior; usa audífonos para evitar eco)', false, (v) => { audio = v; })], [
    h('button', { onclick: () => close() }, 'Cancelar'),
    h('button', { class: 'accent', id: 'ok', onclick: run(async () => { close(); await desk.chooseScreen(sel.id, audio); await use(sel.name, audio); }) }, 'Usar')
  ]);
}

const delaySrc = (engine, s) => [['', 'Todo el programa'], ...engine.sources.filter((x) => x.id !== s?.id && !['mic', 'retardo'].includes(x.type)).map((x) => [x.id, x.name])];
const delayTime = (value, onchange) => h('input', { type: 'number', id: 'delay-s', min: DELAY.min, max: DELAY.max, step: 0.5, value, onchange });
function delayPane(engine, pane, close) {
  const cfg = { src: engine.pvwId && delaySrc(engine).some(([v]) => v === engine.pvwId) ? engine.pvwId : '', seconds: 5 };
  pane('retardo de vídeo', [h('p', { class: 'note' }, 'Muestra otra entrada, con su sonido, unos segundos más tarde. Sirve para repetir una jugada sin cortar o para igualar una cámara que llega antes que las demás.'),
    h('div', { class: 'two' }, field('Qué se retrasa', Object.assign(select(delaySrc(engine), cfg.src, (v) => { cfg.src = v; }), { id: 'delay-src' })), field('Segundos de retardo', delayTime(cfg.seconds, (e) => { cfg.seconds = Number(e.target.value); })))
  ], [h('button', { onclick: () => close() }, 'Cancelar'), h('button', { class: 'accent', id: 'ok', onclick: run(async () => { close(); await engine.add({ type: 'retardo', name: `Retardo de ${engine.get(cfg.src)?.name || 'programa'}`.slice(0, 60), ...cfg }); }) }, 'Añadir')]);
}

export async function editDialog(engine, s) {
  if (s.type === 'set') { setDialog(engine, s); return; }
  if (s.type === 'division') { splitDialog(engine, s); return; }
  if (s.type === 'rotulo') { titleDialog(engine, s); return; }
  const touch = () => engine.changed();
  const set = (k, num) => (v) => { s[k] = num ? Number(v) : v; touch(); };
  const input = (k, props = {}) => h('input', { value: s[k], oninput: (e) => { s[k] = e.target.value; touch(); }, ...props });
  const body = [field('Nombre', input('name', { maxLength: 60 }))];

  if (s.type === 'camara' || s.type === 'mic') {
    const dev = await devices();
    const known = (l, id) => (id && !l.some(([v]) => v === id) ? [[id, 'Dispositivo desconectado'], ...l] : l);
    if (s.type === 'camara') body.push(field('Cámara', select(known(dev.video, s.videoId), s.videoId, (v) => { s.videoId = v; s.start().then(touch); })));
    body.push(field('Micrófono', select(known(s.type === 'camara' ? [['', 'Sin audio'], ...dev.audio] : dev.audio, s.audioId), s.audioId, (v) => { s.audioId = v; s.start().then(touch); })));
    body.push(h('button', { onclick: () => s.start().then(touch) }, 'Volver a conectar'));
  }
  if (s.type === 'llamada') body.push(h('button', { onclick: () => callDialog(engine, s) }, 'Ver enlace del invitado'));
  if (s.type === 'motor') body.push(h('button', { onclick: run(() => obsDialog(engine)) }, 'Plugins, fuentes y filtros'));
  if (s.type === 'ndi') body.push(field('Fuente NDI', h('input', { value: s.source, readOnly: true })), h('button', { onclick: run(() => ndiDialog(engine, s)) }, 'Cambiar fuente o calidad'));
  if (s.ptz) {
    const p = s.ptz; const net = h('div', { class: 'two' });
    const fill = () => net.replaceChildren(...(!p.proto || p.proto === 'usb' ? [] : [
      field('Dirección IP de la cámara', h('input', { value: p.host, placeholder: '192.168.1.50', id: 'ptz-host', oninput: (e) => { p.host = e.target.value.trim(); touch(); } })),
      field('Puerto', h('input', { type: 'number', min: 1, max: 65535, value: p.port || PTZ_PORT[p.proto], id: 'ptz-port', oninput: (e) => { p.port = Number(e.target.value) || 0; touch(); } }))]));
    fill();
    body.push(field('Control PTZ (mover y acercar la cámara)', Object.assign(select(PTZ_KINDS.filter(([k]) => k !== 'usb' || s.type === 'camara'), p.proto, (v) => {
      const usb = p.proto === 'usb' || v === 'usb';
      p.proto = v; p.port = 0; fill(); touch();
      if (usb) s.start().then(touch);
    }), { id: 'ptz-proto' })), net);
  }
  if (s.type === 'pantalla') body.push(h('button', { onclick: run(() => screenDialog(engine, s)) }, 'Elegir otra pantalla o ventana'));
  if (s.type === 'retardo') body.push(h('div', { class: 'two' }, field('Qué se retrasa', select(delaySrc(engine, s), s.src, (v) => s.use(v))), field('Segundos de retardo', delayTime(s.seconds, (e) => { s.set(e.target.value); e.target.value = s.seconds; }))),
    h('p', { class: 'note' }, `De ${DELAY.min} a ${DELAY.max} segundos. Mientras esta entrada exista, Cabina guarda la imagen sin parar, así que quítala cuando no la uses.`));
  if (s.type === 'diapositivas') body.push(slideGrid(s, run));
  if (s.type === 'imagen') body.push(h('button', { onclick: run(async () => { const [f] = await pickFiles('image', false); if (f) { s.path = f.path; s.url = f.url || `/media?f=${encodeURIComponent(f.path)}`; await s.start(); touch(); } }) }, 'Cambiar imagen'));
  if (s.type === 'color') body.push(check('Barras de color', s.bars, set('bars')), field('Color', input('color', { type: 'color' })));
  if (s.type === 'flujo') body.push(h('button', { onclick: run(() => flowDialog(engine, s)) }, 'Cambiar dirección o forma de recepción'));
  if (s.type === 'chat') {
    body.push(h('p', { class: 'note' }, 'Muestra los últimos comentarios sobre el programa. Ponlo en una capa con los botones 1 a 4 de su entrada. Conecta tus chats en el panel Comentarios.'),
      h('div', { class: 'two' }, field('Qué comentarios', select([['todos', 'Todos'], ['destacados', 'Solo los que marques con la estrella']], s.only, set('only'))), field('Lado', select([['izq', 'Izquierda'], ['der', 'Derecha']], s.side, set('side')))),
      h('div', { class: 'two' }, field('Cuántos a la vez', h('input', { type: 'number', min: 1, max: 12, value: s.max, oninput: (e) => { s.max = Math.min(12, Math.max(1, Number(e.target.value) || 5)); touch(); } })), field('Tamaño de letra', h('input', { type: 'range', min: 14, max: 60, value: s.size, oninput: (e) => { s.size = Number(e.target.value); }, onchange: touch }))),
      h('div', { class: 'two' }, field('Color de los nombres', input('color', { type: 'color' })), field('Opacidad del fondo', h('input', { type: 'range', min: 0, max: 100, value: s.back, oninput: (e) => { s.back = Number(e.target.value); }, onchange: touch }))));
  }
  if (s.type === 'fotos') {
    const list = h('div', { class: 'items' });
    const draw = () => list.replaceChildren(...s.items.map((it, i) => h('div', {}, h('span', {}, `${i + 1}. ${it.name}`), h('button', { onclick: () => { s.items.splice(i, 1); s.index = 0; s.from = undefined; draw(); touch(); }, 'aria-label': 'Quitar' }, icon('trash')))));
    draw();
    body.push(list, h('button', { onclick: run(async () => { const l = await pickFiles('image', true); s.items.push(...l.map((x) => ({ ...x, url: x.url || `/media?f=${encodeURIComponent(x.path)}` }))); draw(); touch(); }) }, 'Añadir fotos'),
      field('Segundos por foto', h('input', { type: 'number', min: 1, max: 600, value: s.seconds, oninput: (e) => { s.seconds = Math.min(600, Math.max(1, Number(e.target.value) || 5)); touch(); } })), check('Acercamiento lento', s.move, set('move')));
  }
  if (s.type === 'lista') {
    const list = h('div', { class: 'items' });
    const swap = (i, j) => {
      const cur = s.items[s.index];
      [s.items[i], s.items[j]] = [s.items[j], s.items[i]];
      s.index = s.items.indexOf(cur); draw(); touch();
    };
    const drop = (i) => {
      s.items.splice(i, 1);
      if (i < s.index) s.index -= 1; else if (i === s.index) s.load(Math.min(i, Math.max(0, s.items.length - 1)));
      draw(); touch();
    };
    const draw = () => list.replaceChildren(...s.items.map((it, i) => h('div', { class: i === s.index ? 'cur' : '' },
      h('span', {}, `${i + 1}. ${it.name}`),
      h('button', { onclick: () => { s.load(i); draw(); } }, 'Ir'),
      h('button', { disabled: i === 0, onclick: () => swap(i, i - 1), 'aria-label': 'Subir' }, '↑'),
      h('button', { disabled: i === s.items.length - 1, onclick: () => swap(i, i + 1), 'aria-label': 'Bajar' }, '↓'),
      h('button', { onclick: () => drop(i), 'aria-label': 'Quitar' }, '✕'))));
    draw();
    if (s.replay) body.push(h('p', { class: 'note' }, 'Pulsa «Repetir jugada», abajo en la barra, y aquí se carga lo que acaba de pasar en el programa, listo para emitir a cámara lenta.'));
    body.push(list, h('button', { onclick: run(async () => {
      const files = await pickFiles('media', true);
      const was = s.items.length;
      s.items.push(...files.map((f) => ({ ...f, url: f.url || `/media?f=${encodeURIComponent(f.path)}` })));
      if (!was && files.length) s.load(0);
      draw(); touch();
    }) }, '+ Añadir archivos'),
    field('Velocidad', select([['0.25', 'Cámara lenta, 25 %'], ['0.5', 'Cámara lenta, 50 %'], ['0.75', 'Cámara lenta, 75 %'], ['1', 'Normal'], ['1.5', 'Rápida, 150 %'], ['2', 'Doble']], String(s.rate), (v) => { s.setRate(Number(v)); touch(); })),
    check('Repetir la lista al terminar', s.loop, set('loop')),
    check('Reproducir al salir al aire y pausar al quitarla', s.autoplay, set('autoplay')));
  }
  if (s.type === 'web') {
    body.push(field('Dirección', h('input', { value: s.address, onchange: (e) => { s.address = e.target.value.trim(); s.start().then(touch); } })),
      field('CSS adicional', h('textarea', { rows: 2, value: s.css, onchange: (e) => { s.css = e.target.value; s.start().then(touch); } })),
      check('Enviar su sonido al mezclador', s.sound, (v) => { s.sound = v; s.start().then(touch); }),
      h('button', { onclick: () => desk?.webReload(s.id) }, 'Recargar página'));
  }
  if (!['mic', 'chat', 'color'].includes(s.type)) {
    const focus = h('input', { type: 'range', min: 0, max: 100, value: s.vFocus, oninput: (e) => { s.vFocus = Number(e.target.value); touch(); } });
    body.push(h('div', { class: 'two' }, field('En la salida vertical', select(Object.entries(VFITS), s.vFit, set('vFit'))), field('Encuadre vertical (izquierda a derecha)', focus)));
    body.push(h('div', { class: 'two' },
      field('Encuadre', select([['ajustar', 'Ajustar (se ve completo)'], ['llenar', 'Llenar (recorta bordes)'], ['estirar', 'Estirar']], s.fit, set('fit'))),
      field('Orientación', select([['', 'Normal'], ['1', 'Espejo']], s.mirror ? '1' : '', (v) => { s.mirror = !!v; }))));
  }
  if (!['mic', 'chat'].includes(s.type)) {
    body.push(h('div', { class: 'two' },
      field('Al usarla como capa', select([['completa', 'Pantalla completa'], ['sup-izq', 'Arriba a la izquierda'], ['sup-der', 'Arriba a la derecha'], ['inf-izq', 'Abajo a la izquierda'], ['inf-der', 'Abajo a la derecha']], s.layerPos, set('layerPos'))),
      field('Tamaño de la capa (%)', h('input', { type: 'number', min: 5, max: 90, value: s.layerSize, oninput: (e) => { s.layerSize = Math.max(5, Math.min(90, Number(e.target.value) || 30)); } }))));
  }
  if (s.fx) body.push(h('button', { id: 'fx-open', onclick: () => fxDialog(engine, s, () => editDialog(engine, s)) }, icon('fx'), fxLabel(s)));
  if (s.type !== 'mic') body.push(h('button', { onclick: () => pipDialog(engine, s) }, 'Configurar imagen dentro de imagen (PiP)'));
  openDialog(`Ajustar «${s.name}»`, body);
}

// Arrastre de un recuadro PiP sobre un lienzo que muestra el programa completo.
export function dragPip(canvas, engine, find, done) {
  const at = (e) => {
    const b = canvas.getBoundingClientRect(); // el lienzo conserva 16:9 con bandas
    const k = Math.min(b.width / engine.w, b.height / engine.h);
    return [(e.clientX - b.left - (b.width - engine.w * k) / 2) / k, (e.clientY - b.top - (b.height - engine.h * k) / 2) / k];
  };
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e); const s = find(x, y);
    if (!s) return;
    const r = pipRect(s.pip, engine.w, engine.h);
    drag = { s, dx: x - r.x, dy: y - r.y };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (drag) { pipMove(drag.s.pip, x - drag.dx, y - drag.dy, engine.w, engine.h); done?.(); }
    canvas.style.cursor = drag || find(x, y) ? 'move' : '';
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { if (drag) { drag = null; engine.changed(); } });
}

export function pipDialog(engine, s) {
  const p = s.pip;
  const cv = h('canvas', { width: 640, height: 360, class: 'pip-view' });
  const ctx = cv.getContext('2d', { alpha: false });
  const range = (k, min, max) => h('input', { type: 'range', min, max, 'data-pip': k, oninput: (e) => { p[k] = Number(e.target.value); engine.changed(); } });
  const ctl = { x: range('x', 0, 100), y: range('y', 0, 100), size: range('size', 10, 80), border: range('border', 0, 20) };
  const color = h('input', { type: 'color', oninput: (e) => { p.color = e.target.value; engine.changed(); } });
  const shape = select(Object.entries(PIP_SHAPES), p.shape, (v) => { p.shape = v; engine.changed(); });
  const shadow = h('input', { type: 'checkbox', onchange: (e) => { p.shadow = e.target.checked; engine.changed(); } });
  const sync = () => { for (const k in ctl) ctl[k].value = p[k]; color.value = p.color; shape.value = p.shape; shadow.checked = p.shadow; };
  sync();
  const presets = [['↖', 0, 0, 'Arriba a la izquierda'], ['↑', 50, 0, 'Arriba'], ['↗', 100, 0, 'Arriba a la derecha'], ['←', 0, 50, 'Izquierda'], ['●', 50, 50, 'Centro'], ['→', 100, 50, 'Derecha'], ['↙', 0, 100, 'Abajo a la izquierda'], ['↓', 50, 100, 'Abajo'], ['↘', 100, 100, 'Abajo a la derecha']];
  const toggle = h('button', { class: 'accent', id: 'pip-toggle', onclick: () => { engine.togglePip(s.id); label(); } });
  const label = () => { toggle.textContent = engine.hasPip(s.id) ? 'Quitar del aire' : 'Poner al aire'; };
  label();
  dragPip(cv, engine, (x, y) => { const r = pipRect(p, engine.w, engine.h); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h ? s : null; }, sync);
  const close = openDialog(`PiP de «${s.name}»`, [
    cv, h('p', { class: 'note' }, 'Arrastra el recuadro para colocarlo. Si ya está al aire, los cambios se ven en el programa al instante.'),
    h('div', { class: 'two' },
      h('div', { class: 'f' }, h('span', {}, 'Posición rápida'), h('div', { class: 'nine' }, presets.map(([t, x, y, title]) => h('button', { title, 'aria-label': title, onclick: () => { p.x = x; p.y = y; sync(); engine.changed(); } }, t)))),
      h('div', { class: 'f' }, field('Tamaño', ctl.size), field('Horizontal', ctl.x), field('Vertical', ctl.y))),
    h('div', { class: 'two' }, field('Forma', shape), field('Grosor del borde', ctl.border)),
    h('div', { class: 'two' }, field('Color del borde', color), h('label', { class: 'ck' }, shadow, 'Sombra'))
  ], [
    h('button', { onclick: () => { Object.assign(p, PIP_DEFAULT); sync(); engine.changed(); } }, 'Restablecer'), toggle,
    h('button', { onclick: () => close() }, 'Listo')
  ]);
  const timer = setInterval(() => {
    if (!cv.isConnected || !cv.closest('dialog').open) { clearInterval(timer); return; }
    ctx.globalAlpha = 1;
    if (engine.hasPip(s.id)) ctx.drawImage(engine.program, 0, 0, 640, 360);
    else {
      // Al aire si lo hay; si no, la entrada en previa sirve de fondo de referencia.
      if (engine.pgmId) ctx.drawImage(engine.program, 0, 0, 640, 360); else engine.scene(ctx, engine.pvwId === s.id ? null : engine.pvwId, 640, 360);
      drawPip(ctx, s, 640, 360);
    }
  }, 66);
}

export async function settingsDialog(engine, settings, busy, onSaved) {
  const s = structuredClone(settings);
  const dev = await devices();
  const num = (k, min, max) => h('input', { type: 'number', value: s[k], min, max, oninput: (e) => { s[k] = Number(e.target.value); } });
  const gpu = desk ? await desk.gpu().catch(() => null) : null;
  const gpuName = (() => { const g = document.createElement('canvas').getContext('webgl'); const x = g?.getExtension('WEBGL_debug_renderer_info'); const n = x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : ''; g?.getExtension('WEBGL_lose_context')?.loseContext(); return /ANGLE \([^,]*, (?:ANGLE Metal Renderer: )?([^,]+)/.exec(n)?.[1] || n || 'no detectada'; })();
  const yes = (v) => (/^enabled/.test(v || '') ? 'sí' : 'no');
  const encodes = await hardwareH264(engine.w, engine.h, engine.fps).catch(() => false);
  const encs = desk ? await desk.encoders() : [{ id: 'libx264', label: 'Navegador' }];
  const folder = h('input', { value: s.folder || 'Descargas del navegador', readOnly: true });
  const body = [
    h('h3', {}, 'Vídeo'),
    busy && h('p', { class: 'note' }, 'Mientras grabas o emites no se puede cambiar la resolución ni los fotogramas.'),
    h('div', { class: 'two' },
      field('Resolución', Object.assign(select([['480', '854 × 480'], ['720', '1280 × 720 (HD)'], ['1080', '1920 × 1080 (Full HD)']], String(s.height), (v) => { s.height = Number(v); }), { disabled: busy })),
      field('Fotogramas por segundo', Object.assign(select([25, 30, 50, 60].map((n) => [String(n), String(n)]), String(s.fps), (v) => { s.fps = Number(v); }), { disabled: busy }))),
    field('Codificador', select([['auto', 'Automático (gráfica si está disponible)'], ...encs.map((e) => [e.id, e.label])], s.encoder, (v) => { s.encoder = v; })),
    h('div', { class: 'two' }, field('Caudal de emisión (kbps)', num('streamKbps', 500, 20000)), field('Caudal de grabación (kbps)', num('recordKbps', 1000, 60000))),
    desk && h('h3', {}, 'Rendimiento'),
    desk && h('div', { class: 'two' },
      field('Tarjeta gráfica', select([['integrada', 'Integrada'], ['dedicada', 'Dedicada'], ['auto', 'La que elija el sistema']], s.gpu, (v) => { s.gpu = v; })),
      field('Uso de memoria', select([['auto', 'Automático'], ['ligera', 'Ligero'], ['normal', 'Normal']], s.memory, (v) => { s.memory = v; }))),
    gpu && h('p', { class: 'note', id: 'gpu-info' }, `En uso: ${gpuName}. Compone la imagen: ${yes(gpu.canvas)}. Reproduce vídeos: ${yes(gpu.decode)}. Codifica al grabar y emitir: ${encodes ? 'sí' : 'no'}. Los cambios de esta sección se aplican al volver a abrir Cabina.`),
    h('h3', {}, 'Audio'),
    field('Salida de audífonos', select([['', 'Predeterminada'], ...dev.out.filter(([v]) => v !== 'default')], localStorage.sink || '', (v) => { localStorage.sink = v; engine.mixer.ctx.setSinkId?.(v).catch((e) => toast(e.message, true)); })),
    h('h3', {}, 'Grabaciones'),
    h('div', { class: 'two' }, folder, desk && h('button', { onclick: run(async () => { s.folder = folder.value = await desk.chooseFolder(); }) }, 'Cambiar carpeta')),
    h('div', { class: 'two' },
      field('Qué se graba', select([['H', 'Horizontal'], ['V', 'Vertical'], ['HV', 'Horizontal y vertical']], s.recordFormat, (v) => { s.recordFormat = v; })),
      field('Repetición para clips', select([['0', 'Desactivada'], ['60', 'Último minuto'], ['120', 'Últimos 2 minutos'], ['300', 'Últimos 5 minutos']], String(s.clipBuffer), (v) => { s.clipBuffer = Number(v); }))),
    h('h3', {}, 'Salida NDI'),
    h('div', { class: 'two' },
      field('Enviar el programa por la red', Object.assign(select([['', 'Desactivada'], ['H', 'Horizontal'], ['V', 'Vertical'], ['HV', 'Horizontal y vertical']], s.ndiOut || '', (v) => { s.ndiOut = v; }), { disabled: !desk, id: 'ndi-out' })),
      field('Nombre en la red', h('input', { value: s.ndiName || '', maxLength: 40, id: 'ndi-name', oninput: (e) => { s.ndiName = e.target.value; } }))),
    h('p', { class: 'note' }, `Otros equipos de tu red podrán ver el programa con OBS, vMix o NDI Tools. ${NDI_NOTE}`)
  ];
  // Cada título abre una sección; el índice de la izquierda lleva a ella.
  const nav = h('nav', { 'aria-label': 'Secciones' }); const pages = h('div'); let page;
  for (const el of body.filter(Boolean)) {
    if (el.tagName === 'H3') { const sec = h('section'); page = sec; pages.append(sec); nav.append(h('button', { onclick: () => sec.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, el.textContent)); }
    page.append(el);
  }
  const close = openDialog('Ajustes', h('div', { class: 'sections' }, nav, pages), [
    h('button', { onclick: () => close() }, 'Cancelar'),
    h('button', { class: 'accent', id: 'ok', onclick: run(async () => { await onSaved(s); close(); }) }, 'Guardar ajustes')
  ], 'mid');
}
