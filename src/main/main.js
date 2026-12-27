import { app, BrowserWindow, dialog, ipcMain, protocol, session, desktopCapturer, safeStorage, screen, shell, systemPreferences, Menu, powerSaveBlocker, utilityProcess, MessageChannelMain, net } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Outputs } from './outputs.js';
import { serve, allowMedia, isAllowed, IMAGE_EXT, MEDIA_EXT, SLIDE_EXT } from './files.js';
import { Slides } from './presentaciones.js';
import { Clips } from './clips.js';
import { WebSources } from './web-sources.js';
import { Control } from './control.js';
import { Ptz, PROTOCOLS } from './ptz.js';
import { ObsEngine } from './obs-engine.js';
import { Chat, PLATFORMS } from './chat.js';
import { Flows } from './flujo.js';
import { CameraSetup } from './vcam-setup.js';
import crypto from 'node:crypto';
import { ENCODERS, buildUrl, safeFileName, stamp } from './ffmpeg-args.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const rendererRoot = path.join(here, '..', 'renderer');
// En Linux el binario estático falla al resolver direcciones de red: se prefiere el del sistema.
const systemFfmpeg = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((f) => process.platform === 'linux' && fs.existsSync(f));
const ffmpegPath = process.env.CABINA_FFMPEG || systemFfmpeg || createRequire(import.meta.url)('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');
const ORIGIN = 'cabina://app';
const LIBS = { pdfjs: path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')) };

if (process.env.CABINA_USER_DATA) app.setPath('userData', process.env.CABINA_USER_DATA);

protocol.registerSchemesAsPrivileged([
  { scheme: 'cabina', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);
// Un programa en vivo no puede pararse porque la ventana quede tapada o minimizada.
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win = null;
let quitting = false;
let chosenScreen = null;
let blocker = null;
const outputs = new Outputs(ffmpegPath);
const bufferDir = () => path.join(app.getPath('userData'), 'repeticion');
let clips = null;
const toUi = (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); };
const web = new WebSources(path.join(here, 'web-preload.cjs'), toUi);
const control = new Control();
const flows = new Flows(ffmpegPath);
// Las pruebas sustituyen las plataformas reales por servidores locales.
const chat = new Chat({ fetch: (u, o) => net.fetch(u, o), urls: process.env.CABINA_CHAT_PRUEBA ? JSON.parse(process.env.CABINA_CHAT_PRUEBA) : {} });
let obs = null;
const ptz = new Ptz();

/* ---------- Ajustes ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'ajustes.json');
const noGpuFile = () => path.join(app.getPath('userData'), 'sin-grafica');
const lastSessionFile = () => path.join(app.getPath('userData'), 'ultima-sesion.json');
const defaults = () => ({
  height: 720, fps: 30, encoder: 'auto', streamKbps: 4500, recordKbps: 8000, audioKbps: 160,
  folder: path.join(app.getPath('videos'), 'Cabina Studio'), destinations: [], chats: [], clipBuffer: 120, recordFormat: 'H', ndiOut: '', ndiName: 'Cabina Studio',
  vcam: { format: 'H', box: false },
  gpu: process.platform === 'darwin' ? 'integrada' : 'auto', memory: 'auto',
  control: { obs: false, vmix: false, lan: false, obsPort: 4455, vmixPort: 8088 }
});

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}
function loadSettings() {
  try { return { ...defaults(), ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return defaults(); }
}
const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
const sessionKeys = new Map(); // claves solo en memoria cuando el sistema no puede cifrarlas

function keyFor(d) {
  if (sessionKeys.has(d.id)) return sessionKeys.get(d.id);
  if (!d.secret) return '';
  try { return safeStorage.decryptString(Buffer.from(d.secret, 'base64')); } catch { return ''; }
}
// La contraseña del control se guarda cifrada; si no se puede, dura lo que dure la sesión.
let controlPassword = '';
function getControlPassword(s) {
  if (controlPassword) return controlPassword;
  try { controlPassword = safeStorage.decryptString(Buffer.from(s.controlSecret, 'base64')); } catch { controlPassword = crypto.randomBytes(9).toString('base64url'); }
  if (canEncrypt() && !s.controlSecret) writeAtomic(settingsFile(), JSON.stringify({ ...s, controlSecret: safeStorage.encryptString(controlPassword).toString('base64') }, null, 2));
  return controlPassword;
}
const publicSettings = ({ controlSecret, ...s }) => ({
  ...s, controlPassword: getControlPassword({ ...s, controlSecret }), controlErrors: control.errors, canEncrypt: canEncrypt(),
  destinations: s.destinations.map(({ secret, ...d }) => ({ ...d, hasKey: !!(secret || sessionKeys.get(d.id)) })), chats: s.chats.map(({ secret, ...c }) => c)
});
const clamp = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : def);

// Claves y tokens se guardan cifrados; si el equipo no puede cifrar, duran lo que dure la sesión.
function withSecret(out, key, before) {
  const prev = before.find((o) => o.id === out.id);
  if (key) {
    if (canEncrypt()) out.secret = safeStorage.encryptString(String(key).trim()).toString('base64');
    else sessionKeys.set(out.id, String(key).trim());
  } else if (prev?.secret) out.secret = prev.secret;
  return out;
}

function saveSettings(input) {
  const old = loadSettings();
  const next = {
    ...old,
    height: [480, 720, 1080].includes(Number(input.height)) ? Number(input.height) : old.height,
    fps: [25, 30, 50, 60].includes(Number(input.fps)) ? Number(input.fps) : old.fps,
    encoder: input.encoder === 'auto' || ENCODERS[input.encoder] ? input.encoder : old.encoder,
    streamKbps: clamp(input.streamKbps, 500, 20000, old.streamKbps),
    recordKbps: clamp(input.recordKbps, 1000, 60000, old.recordKbps),
    audioKbps: clamp(input.audioKbps, 64, 320, old.audioKbps),
    clipBuffer: [0, 60, 120, 300].includes(Number(input.clipBuffer)) ? Number(input.clipBuffer) : old.clipBuffer,
    gpu: ['auto', 'integrada', 'dedicada'].includes(input.gpu) ? input.gpu : old.gpu,
    memory: ['auto', 'ligera', 'normal'].includes(input.memory) ? input.memory : old.memory,
    recordFormat: ['H', 'V', 'HV'].includes(input.recordFormat) ? input.recordFormat : old.recordFormat,
    ndiOut: ['', 'H', 'V', 'HV'].includes(input.ndiOut) ? input.ndiOut : old.ndiOut,
    ndiName: String(input.ndiName || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 40) || old.ndiName,
    control: {
      obs: !!input.control?.obs, vmix: !!input.control?.vmix, lan: !!input.control?.lan,
      obsPort: clamp(input.control?.obsPort, 1024, 65535, 4455), vmixPort: clamp(input.control?.vmixPort, 1024, 65535, 8088)
    }
  };
  if (Array.isArray(input.destinations)) {
    next.destinations = input.destinations.map((d) => withSecret({ id: String(d.id), platform: String(d.platform || '').replace(/[^a-z]/g, '').slice(0, 20), name: String(d.name || 'Destino').slice(0, 60), server: String(d.server || '').trim(), format: d.format === 'V' ? 'V' : 'H', enabled: !!d.enabled }, d.key, old.destinations));
  }
  writeAtomic(settingsFile(), JSON.stringify(next, null, 2));
  return publicSettings(next);
}

/* ---------- Codificadores ---------- */
let encoderProbe = null;
function probeEncoders() {
  encoderProbe ??= Promise.all(Object.keys(ENCODERS).map((id) => new Promise((resolve) => {
    if (id === 'libx264') return resolve(id);
    // Que FFmpeg lo incluya no basta: se codifica una muestra para saber si la gráfica responde.
    const p = spawn(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=1280x720:r=30', '-frames:v', '5',
      '-pix_fmt', id === 'h264_qsv' ? 'nv12' : 'yuv420p', '-c:v', id, '-f', 'null', '-'], { windowsHide: true, stdio: 'ignore' });
    const t = setTimeout(() => p.kill('SIGKILL'), 10000);
    p.on('error', () => { clearTimeout(t); resolve(null); });
    p.on('close', (code) => { clearTimeout(t); resolve(code === 0 ? id : null); });
  }))).then((l) => l.filter(Boolean));
  return encoderProbe;
}
async function resolveEncoder(pref) {
  const ok = await probeEncoders();
  if (pref !== 'auto' && ok.includes(pref)) return pref;
  return ok.find((e) => e !== 'libx264') || 'libx264';
}

/* ---------- Sesiones ---------- */
function allowSessionMedia(data) {
  for (const i of data?.inputs || []) {
    for (const f of [i.path, i.back, i.front]) if (f) allowMedia(f);
    for (const it of i.items || []) allowMedia(it.path);
    for (const e of i.doc?.els || []) if (e.src) allowMedia(e.src);
  }
  return data;
}
function readSession(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data?.app !== 'cabina' || !Array.isArray(data.inputs)) throw new Error('El archivo no es una sesión de Cabina Studio');
  return allowSessionMedia(data);
}
const sessionFilter = [{ name: 'Sesión de Cabina Studio', extensions: ['cabina'] }];

/* ---------- NDI ---------- */
let ndi = null;
let ndiFalls = [];
function startNdi() {
  ndi?.kill();
  const child = (ndi = utilityProcess.fork(path.join(here, 'ndi-worker.js'), [], { serviceName: 'Cabina NDI' }));
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage('port', [port1]);
  win.webContents.postMessage('ndi:port', null, [port2]);
  child.on('exit', () => {
    if (ndi !== child) return; // cierre pedido por nosotros
    ndi = null;
    if (quitting) return;
    ndiFalls = [...ndiFalls.filter((t) => Date.now() - t < 60000), Date.now()];
    if (ndiFalls.length > 3) toUi('notice', 'NDI falla repetidamente y se ha detenido. El resto del programa sigue funcionando.');
    else { toUi('notice', 'NDI se cerró inesperadamente. Reconectando…'); setTimeout(() => { if (!ndi && !quitting) startNdi(); }, 1000); }
  });
}

/* ---------- Cámara virtual ---------- */
let vcam = null;
let vcamSetup = null;
// Cada encendido usa un proceso nuevo: macOS solo ve en él las cámaras que existían al arrancar.
function startVcam() {
  vcam?.kill();
  const child = (vcam = utilityProcess.fork(path.join(here, 'vcam-worker.js'), [], { serviceName: 'Cabina Cámara' }));
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage('port', [port1]);
  win.webContents.postMessage('vcam:port', null, [port2]);
  child.on('exit', () => { if (vcam !== child) return; vcam = null; if (!quitting) toUi('vcam:fall'); });
}

const destFor = (d) => {
  const key = keyFor(d);
  try { return { id: d.id, name: d.name, key, url: buildUrl(d.server, key) }; } catch (e) { throw new Error(`${d.name}: ${e.message}`); }
};
// Páginas oficiales donde cada plataforma da la clave de emisión.
const HELP = {
  youtube: 'https://www.youtube.com/live_dashboard', facebook: 'https://www.facebook.com/live/producer', twitch: 'https://dashboard.twitch.tv/settings/stream', kick: 'https://dashboard.kick.com/channel/stream',
  tiktok: 'https://www.tiktok.com/live/producer', instagram: 'https://www.instagram.com', x: 'https://studio.x.com', linkedin: 'https://www.linkedin.com/video/golive/'
};

/* ---------- IPC ---------- */
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (e.sender !== win?.webContents) throw new Error('Origen no autorizado');
    return fn(...args);
  });
}

function registerIpc() {
  handle('settings:get', () => publicSettings(loadSettings()));
  handle('settings:save', async (input) => {
    const before = JSON.stringify(loadSettings().control);
    saveSettings(input);
    if (JSON.stringify(loadSettings().control) !== before) await startControl();
    return publicSettings(loadSettings());
  });
  handle('settings:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    const s = loadSettings();
    if (!r.canceled) { s.folder = r.filePaths[0]; writeAtomic(settingsFile(), JSON.stringify(s, null, 2)); }
    return s.folder;
  });
  handle('gpu', () => { const f = app.getGPUFeatureStatus(); return { canvas: f['2d_canvas'], decode: f.video_decode, light: started.light, gpu: started.gpu }; });
  handle('encoders', async () => (await probeEncoders()).map((id) => ({ id, label: ENCODERS[id].label })));
  handle('media:pick', async (kind, multi) => {
    const r = await dialog.showOpenDialog(win, {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [kind === 'image' ? { name: 'Imágenes', extensions: IMAGE_EXT } : kind === 'slides' ? { name: 'Presentaciones', extensions: SLIDE_EXT } : { name: 'Vídeo y audio', extensions: MEDIA_EXT }]
    });
    return r.canceled ? [] : r.filePaths.filter(allowMedia).map((p) => ({ path: p, name: path.basename(p, path.extname(p)) }));
  });
  const slides = new Slides(path.join(app.getPath('userData'), 'diapositivas'));
  handle('slides:open', async (file, again) => {
    if (!isAllowed(file) || !SLIDE_EXT.includes(path.extname(file).slice(1).toLowerCase())) throw new Error('Archivo no autorizado');
    const pdf = await slides.open(file, again === true); allowMedia(pdf); return pdf;
  });
  handle('screens:list', async () => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } }).catch(() => []);
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') throw new Error('Permite Cabina Studio en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla, y vuelve a abrir el programa');
    return list.map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
  });
  handle('screens:choose', (id, audio) => { chosenScreen = { id: String(id), audio: !!audio }; });

  handle('output:start', async (kind, opts) => {
    if (!['record', 'recordV', 'stream', 'streamV', 'buffer'].includes(kind)) throw new Error('Salida desconocida');
    const vertical = kind.endsWith('V');
    const s = loadSettings();
    const base = { encoder: await resolveEncoder(s.encoder), fps: s.fps, audioKbps: s.audioKbps, direct: opts?.direct === true && !kind.startsWith('stream') };
    const label = base.direct ? 'tarjeta gráfica' : ENCODERS[base.encoder].label;
    if (kind === 'buffer') {
      if (outputs.active.has('buffer')) throw new Error('Esa salida ya está activa');
      clips.reset(s.clipBuffer);
      outputs.start(kind, { ...base, mode: 'buffer', videoKbps: s.recordKbps, dir: bufferDir() });
      return { encoder: label };
    }
    if (kind.startsWith('record')) {
      fs.mkdirSync(s.folder, { recursive: true });
      const file = path.join(s.folder, `${safeFileName(opts?.name || 'Programa')}_${vertical ? 'vertical_' : ''}${stamp()}.mp4`);
      outputs.start(kind, { mode: 'file', ...base, videoKbps: s.recordKbps, file });
    } else {
      const destinations = s.destinations.filter((d) => (opts?.only ? opts.only === d.id : d.enabled) && (d.format === 'V') === vertical).map(destFor);
      if (!destinations.length) throw new Error('No hay ningún destino activado. Añádelo en Multistream.');
      outputs.start(kind, { mode: 'stream', ...base, videoKbps: s.streamKbps, destinations });
    }
    if (blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep');
    return { encoder: label };
  });
  ipcMain.on('output:chunk', (e, kind, buf) => {
    if (e.sender === win?.webContents) outputs.write(kind, Buffer.from(buf));
  });
  handle('output:stop', (kind) => outputs.stop(kind));
  // Suma o quita un destino con la emisión en marcha. Devuelve cuántos quedan en esa salida.
  handle('output:dest', (id, on) => {
    const d = loadSettings().destinations.find((x) => x.id === id);
    if (!d) throw new Error('Ese destino ya no existe');
    return outputs.setDest(d.format === 'V' ? 'streamV' : 'stream', on ? destFor(d) : { id }, !!on);
  });
  handle('open:help', (which) => { const u = HELP[which]; if (u) shell.openExternal(u); });

  const storeChats = (fn) => { const s = loadSettings(); writeAtomic(settingsFile(), JSON.stringify({ ...s, chats: fn(s.chats) }, null, 2)); };
  const link = (c) => chat.connect({ ...c, token: keyFor(c) });
  handle('chat:start', () => { for (const c of loadSettings().chats) { try { link(c); } catch { /* conexión guardada que ya no vale */ } } return chat.list(); });
  handle('chat:connect', (c) => {
    if (!PLATFORMS[c?.platform]) throw new Error('Plataforma desconocida');
    const item = withSecret({ id: crypto.randomUUID(), platform: c.platform, target: String(c.target || '').trim().slice(0, 300) }, c.token, []);
    link(item); storeChats((l) => [...l, item]);
  });
  handle('chat:disconnect', (id) => { chat.disconnect(id); sessionKeys.delete(id); storeChats((l) => l.filter((c) => c.id !== id)); });
  handle('chat:photo', (id) => chat.photo(String(id)).catch(() => ''));
  chat.on('state', (l) => toUi('chat:state', l));
  chat.on('messages', (l) => toUi('chat:messages', l));

  handle('flow:open', (id, cfg) => flows.open(String(id), cfg || {}));
  handle('flow:close', (id) => flows.close(String(id)));
  handle('flow:addresses', () => flows.addresses());
  handle('csv:open', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Lista de textos', extensions: ['csv', 'txt'] }] });
    if (r.canceled) return null;
    const b = fs.readFileSync(r.filePaths[0]); if (b.length > 5e6) throw new Error('El archivo es demasiado grande');
    // Excel suele guardar en la codificación de Windows en vez de en UTF-8.
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
  });
  handle('csv:save', async (text, name) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: `${safeFileName(name || 'Textos')}.csv`, filters: [{ name: 'Lista de textos', extensions: ['csv'] }] });
    if (r.canceled) return ''; fs.writeFileSync(r.filePath, `\uFEFF${text}`); return r.filePath;
  });
  outputs.on('status', (st) => {
    if (win && !win.isDestroyed()) win.webContents.send('output:status', st);
    if (!outputs.busy.length && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
  });
  setInterval(() => outputs.tick(), 1000);

  handle('clip:save', async (seconds, name) => {
    if (!outputs.active.has('buffer')) throw new Error('La repetición está desactivada. Actívala en Ajustes.');
    const file = await clips.save(clamp(seconds, 3, 300, 30), name);
    allowMedia(file);
    return { path: file, name: path.basename(file, '.mp4') };
  });
  handle('clip:list', () => { const l = clips.list(); l.forEach((c) => allowMedia(c.path)); return l; });
  handle('clip:export', async (o) => { const file = await clips.export(o); allowMedia(file); return { path: file, name: path.basename(file, '.mp4') }; });
  handle('clip:trash', (file) => shell.trashItem(clips.check(file)));

  handle('web:open', (id, o) => web.open(String(id), { ...o, width: clamp(o.width, 100, 3840, 1280), height: clamp(o.height, 100, 3840, 720), fps: clamp(o.fps, 1, 60, 30), css: String(o.css || '') }));
  handle('web:close', (id) => web.close(id));
  handle('web:reload', (id) => web.reload(id));
  handle('web:audio', (id) => { chosenScreen = { web: String(id) }; });
  handle('web:pick', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Plugin web', extensions: ['html', 'htm'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('ndi:start', () => { ndiFalls = []; startNdi(); });
  handle('vcam:start', () => startVcam());
  handle('vcam:status', () => vcamSetup.status());
  handle('vcam:install', () => vcamSetup.install());
  handle('vcam:approve', () => shell.openExternal(parseInt(os.release(), 10) >= 24 ? 'x-apple.systempreferences:com.apple.LoginItems-Settings.extension' : 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Security'));
  handle('vcam:save', (v) => { writeAtomic(settingsFile(), JSON.stringify({ ...loadSettings(), vcam: { format: v?.format === 'V' ? 'V' : 'H', box: !!v?.box } }, null, 2)); });
  handle('ptz', (cfg, action, args) => {
    if (!PROTOCOLS[cfg?.proto]) throw new Error('Protocolo PTZ desconocido');
    return ptz.send(cfg, String(action), args || {});
  });
  handle('obs:status', () => obs.status());
  handle('obs:setup', () => obs.setup());
  handle('obs:start', (v) => obs.start({ width: clamp(v?.width, 320, 3840, 1280), height: clamp(v?.height, 180, 2160, 720), fps: clamp(v?.fps, 10, 60, 30) }));
  handle('obs:stop', () => obs.stop());
  handle('obs:restart', (visible) => obs.restart(!!visible));
  handle('obs:resend', () => obs.resend());
  handle('obs:install', async () => {
    const mac = process.platform === 'darwin';
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Plugins de OBS', extensions: mac ? ['plugin', 'pkg', 'zip', 'dll'] : process.platform === 'win32' ? ['dll', 'zip', 'exe'] : ['so', 'zip'] }] });
    return r.canceled ? null : obs.install(r.filePaths[0]);
  });
  handle('obs:import', () => obs.import());
  handle('obs:remove', (name) => obs.remove(name));
  handle('obs:content', () => obs.content());
  handle('obs:edit', (action, o) => obs.edit(String(action), o || {}));
  handle('obs:answer', (sdp) => obs.reply?.(sdp && String(sdp)));
  obs.on('offer', (sdp) => toUi('obs:offer', sdp));
  obs.on('notice', (m) => toUi('notice', m));
  ipcMain.handle('web:obs', (e) => {
    if (!web.owns(e.sender)) throw new Error('Origen no autorizado');
    const s = control.state;
    return { recording: !!s.recording, streaming: !!s.streaming, buffer: !!s.buffer, width: s.width, height: s.height, scene: s.inputs.find((i) => i.id === s.pgm)?.name || '', scenes: s.inputs.map((i) => i.name) };
  });
  ipcMain.on('control:state', (e, st) => { if (e.sender === win?.webContents) { control.update(st); web.update(st); } });
  control.on('command', (c) => toUi('control:command', c));

  handle('photo:save', (buf) => {
    const { folder } = loadSettings();
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, `Foto_${stamp()}.png`);
    fs.writeFileSync(file, Buffer.from(buf));
    return file;
  });
  handle('file:show', () => {
    const { folder } = loadSettings();
    fs.mkdirSync(folder, { recursive: true });
    return shell.openPath(folder);
  });

  handle('session:save', async (data, file, name) => {
    // Solo se sobrescribe sin preguntar un archivo de sesión ya elegido por el usuario.
    if (!file || !knownSessions.has(file)) {
      const r = await dialog.showSaveDialog(win, { defaultPath: `${safeFileName(name || 'Mi programa')}.cabina`, filters: sessionFilter });
      if (r.canceled) return null;
      file = r.filePath;
    }
    writeAtomic(file, JSON.stringify(data, null, 2));
    knownSessions.add(file);
    return { file, name: path.basename(file, '.cabina') };
  });
  handle('session:open', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: sessionFilter });
    if (r.canceled) return null;
    const file = r.filePaths[0];
    const data = readSession(file);
    knownSessions.add(file);
    return { file, name: path.basename(file, '.cabina'), data };
  });
  handle('session:autosave', (data) => writeAtomic(lastSessionFile(), JSON.stringify(data)));
  handle('session:last', () => { try { return readSession(lastSessionFile()); } catch { return null; } });

  handle('stats', async () => {
    const metrics = app.getAppMetrics();
    const cpu = metrics.reduce((a, m) => a + m.cpu.percentCPUUsage, 0);
    let disk = null;
    try { const st = await fs.promises.statfs(path.dirname(loadSettings().folder)); disk = (st.bavail * st.bsize) / 1e9; } catch { /* unidad no disponible */ }
    // Memoria de Cabina en MB, y la del equipo sin contar la caché que el sistema devuelve al instante.
    const own = metrics.reduce((a, m) => a + (m.memory.privateBytes || m.memory.workingSetSize), 0) / 1024;
    const mem = process.getSystemMemoryInfo();
    const free = Math.min(mem.total, mem.available || mem.free + (mem.fileBacked || 0) + (mem.purgeable || 0));
    return { cpu: Math.round(cpu), own: Math.round(own), ram: Math.round((1 - free / mem.total) * 100), disk };
  });
}
async function startControl() {
  const s = loadSettings();
  const errors = await control.apply({ ...s.control, password: getControlPassword(s) });
  for (const m of Object.values(errors)) toUi('notice', m);
}
const knownSessions = new Set();

/* ---------- Ventanas ---------- */
function setupSession() {
  const ses = session.defaultSession;
  ses.protocol.handle('cabina', (req) => { const u = new URL(req.url); return u.pathname === '/flujo' ? flows.response(u.searchParams.get('i')) : serve(req, rendererRoot, LIBS); });
  const ok = new Set(['media', 'display-capture', 'fullscreen', 'speaker-selection', 'local-fonts']);
  const isOurs = (u) => String(u || '').startsWith(ORIGIN);
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(isOurs(wc?.getURL()) && ok.has(perm)));
  ses.setPermissionCheckHandler((_wc, perm, origin) => isOurs(origin) && ok.has(perm));
  ses.setDisplayMediaRequestHandler(async (_req, cb) => {
    const want = chosenScreen;
    chosenScreen = null;
    if (want?.web) { const f = web.frame(want.web); cb(f ? { video: f, audio: f } : null); return; }
    try {
      const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
      const video = want && list.find((s) => s.id === want.id);
      if (!video) return cb(null);
      cb({ video, ...(want.audio && process.platform !== 'linux' ? { audio: 'loopback' } : {}) });
    } catch { cb(null); }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 860, minWidth: 1100, minHeight: 680, backgroundColor: '#0b1017', title: 'Cabina Studio',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url !== `${ORIGIN}/salida.html`) return { action: 'deny' };
    const second = screen.getAllDisplays().find((d) => d.id !== screen.getDisplayMatching(win.getBounds()).id);
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        backgroundColor: '#000000', autoHideMenuBar: true, title: 'Salida de programa',
        ...(second ? { x: second.bounds.x, y: second.bounds.y, width: second.bounds.width, height: second.bounds.height, fullscreen: true } : { width: 960, height: 540 }),
        webPreferences: { preload: undefined, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
      }
    };
  });
  win.webContents.on('did-finish-load', () => startControl());
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (outputs.busy.length) {
      const what = [...new Set(outputs.busy.map((k) => k.replace('V', '')))].map((k) => (k === 'record' ? 'grabando' : 'emitiendo en vivo')).join(' y ');
      const r = dialog.showMessageBoxSync(win, {
        type: 'warning', buttons: ['Seguir en el programa', 'Detener y salir'], defaultId: 0, cancelId: 0,
        title: 'Cabina Studio', message: `Estás ${what}.`, detail: 'Si sales ahora, se detendrá y la grabación se guardará hasta este momento.'
      });
      if (r === 0) return;
    }
    quitting = true;
    web.closeAll(); ptz.close();
    const n = ndi; ndi = null; n?.kill();
    const v = vcam; vcam = null; v?.kill();
    chat.stopAll(); flows.stopAll();
    Promise.all([outputs.stopAll(), control.stop(), obs.stop()]).finally(() => { fs.rmSync(bufferDir(), { recursive: true, force: true }); app.quit(); });
  });
  win.loadURL(`${ORIGIN}/index.html`);
}

// Ajustes que Chromium solo lee al arrancar. El modo ligero reduce sus cachés de imágenes, que
// con vídeo en movimiento llegan a cientos de MB sin aportar nada: cada fotograma se usa una vez.
const started = { gpu: loadSettings().gpu, light: false };
if (started.gpu === 'integrada') app.commandLine.appendSwitch('force_low_power_gpu');
if (started.gpu === 'dedicada') app.commandLine.appendSwitch('force_high_performance_gpu');
{
  const m = loadSettings().memory;
  started.light = m === 'ligera' || (m === 'auto' && os.totalmem() < 17.5 * 2 ** 30);
  // Sin gráfica que componga, Chromium retiene hasta 512 MB de fotogramas ya usados y fija ese límite
  // antes de ejecutar este archivo: hay que volver a abrir el programa con la opción puesta.
  if (started.light && !app.commandLine.hasSwitch('enable-low-end-device-mode')) {
    const allowed = process.env.CABINA_USER_DATA ? process.env.CABINA_REABRIR : app.isPackaged; // las pruebas siguen a un único proceso
    if (allowed && fs.existsSync(noGpuFile())) {
      app.relaunch({ args: [...process.argv.slice(1), '--enable-low-end-device-mode'] });
      app.exit(0);
    }
    app.commandLine.appendSwitch('enable-low-end-device-mode');
  }
}
app.on('gpu-info-update', () => {
  const soft = /^(disabled|unavailable)/.test(app.getGPUFeatureStatus()['2d_canvas']);
  try { if (soft) fs.writeFileSync(noGpuFile(), ''); else fs.rmSync(noGpuFile(), { force: true }); } catch { /* solo afecta al consumo */ }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    clips = new Clips(ffmpegPath, bufferDir(), () => loadSettings().folder);
    obs = new ObsEngine(path.join(app.getPath('userData'), 'motor-obs'));
    vcamSetup = new CameraSetup(app.getPath('userData'), obs);
    web.setup();
    setupSession();
    registerIpc();
    probeEncoders();
    createWindow();
    if (process.platform === 'darwin') for (const m of ['camera', 'microphone']) await systemPreferences.askForMediaAccess(m).catch(() => {});
  });
  app.on('window-all-closed', () => app.quit());
}
