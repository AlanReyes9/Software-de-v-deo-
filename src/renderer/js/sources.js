import { cleanPip } from './pip.js';
import { Call, token } from './calls.js';
import { cleanPtz } from './ptz-ui.js';
import { boxesFor, cleanSplit } from './division.js';
import { extraSources } from './fuentes-extra.js';
import { cleanFx, drawFlat, dropFx, fxOn, withFx } from './efectos.js';
import { setSource } from './sets.js';
import { delaySource } from './retardo.js';
import { slideSource } from './diapositivas.js';
import { FONT, cleanDoc, drawTitle, fields, findField, fromOld, fromTemplate, clock } from './titulos.js';

export { clock };

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// En vertical cada entrada decide si llena el cuadro (recortando, con foco ajustable), si se ve
// completa sobre su propio fondo desenfocado o si solo se ajusta.
export const VFITS = { llenar: 'Llenar (recorta los lados)', desenfoque: 'Completa con fondo desenfocado', ajustar: 'Completa sin fondo' };
const blurs = new WeakMap();
function blurred(img, iw, ih, src) {
  let c = blurs.get(src);
  if (!c) { c = canvas(27, 48); blurs.set(src, c); }
  const s = Math.max(27 / iw, 48 / ih); // reducir y volver a ampliar desenfoca sin coste
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (27 - iw * s) / 2, (48 - ih * s) / 2, iw * s, ih * s);
  return c;
}
function place(ctx, img, iw, ih, w, h, src) {
  if (!iw || !ih) return;
  if (src.fx && fxOn(src.fx)) img = withFx(img, iw, ih, src);
  const tall = h >= w;
  const box = src.box; // encuadre propio dentro del lienzo vertical
  // Tamaño y encuadre de la imagen para un recuadro dado.
  const look = (b) => {
    const free = b && b.fit !== 'auto';
    const mode = free ? b.fit : tall ? src.vFit : src.fit;
    const s = mode === 'llenar' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    const k = (b ? b.zoom : 100) / 100;
    return { mode, dw: (mode === 'estirar' ? w : iw * s) * k, dh: (mode === 'estirar' ? h : ih * s) * k, fx: free ? b.fx / 100 : tall ? src.vFocus / 100 : 0.5, fy: free ? b.fy / 100 : 0.5 };
  };
  // En una fusión se pasa de un encuadre al otro sin saltos.
  let { mode, dw, dh, fx, fy } = look(box?.morph ? box.morph.b : box);
  if (box?.morph) {
    const a = look(box.morph.a); const { p } = box.morph;
    dw = a.dw + (dw - a.dw) * p; dh = a.dh + (dh - a.dh) * p; fx = a.fx + (fx - a.fx) * p; fy = a.fy + (fy - a.fy) * p;
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  if (src.mirror && img !== src.frozen) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  if (tall && mode === 'desenfoque' && dh < h - 1) {
    const g = ctx.imageSmoothingQuality;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(blurred(img, iw, ih, src), 0, 0, w, h);
    ctx.imageSmoothingQuality = g;
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(img, (w - dw) * (src.mirror ? 1 - fx : fx), (h - dh) * fy, dw, dh);
  ctx.restore();
}

function card(ctx, w, h, title, sub, color = '#8fa3b8') {
  ctx.fillStyle = '#1b1e24';
  ctx.fillRect(0, 0, w, h);
  const mid = h / 2;
  h = Math.min(h, (w * 9) / 16);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = `600 ${h * 0.075}px ${FONT}`;
  ctx.fillText(title, w / 2, mid - h * 0.03, w * 0.9);
  if (sub) { ctx.font = `${h * 0.045}px ${FONT}`; ctx.fillText(sub, w / 2, mid + h * 0.08, w * 0.9); }
}

const FLAT = new Set(['rotulo', 'division', 'set', 'color', 'chat']);
class Source {
  constructor(engine, cfg) {
    this.engine = engine;
    this.id = cfg.id || crypto.randomUUID();
    this.type = cfg.type;
    this.name = cfg.name || 'Entrada';
    this.fit = cfg.fit || 'ajustar';
    this.mirror = !!cfg.mirror;
    this.vFit = VFITS[cfg.vFit] ? cfg.vFit : { camara: 'llenar', ndi: 'llenar', llamada: 'llenar', flujo: 'desenfoque', fotos: 'desenfoque', diapositivas: 'desenfoque', retardo: 'desenfoque', lista: 'desenfoque', pantalla: 'desenfoque' }[cfg.type] || 'ajustar';
    this.vFocus = cfg.vFocus ?? 50;
    this.layerPos = cfg.layerPos || 'completa';
    this.layerSize = cfg.layerSize || 30;
    this.pip = cleanPip(cfg.pip);
    this.audio = { db: 0, mute: false, afv: true, ...cfg.audio, solo: false };
    if (cfg.type === 'camara' || cfg.type === 'ndi') this.ptz = cleanPtz(cfg.ptz);
    if (cfg.type !== 'mic') this.fx = cleanFx(cfg.fx);
    this.error = '';
    this.frozen = null;
    this.box = null;
  }
  get hasAudio() { return this.engine.mixer.channels.has(this.id); }
  get transparent() { return false; }
  async start() {}
  stop() { this.engine.mixer.remove(this.id); dropFx(this); }
  onAir() {}
  offAir() {}
  paint(ctx, w, h) { card(ctx, w, h, this.name); }
  draw(ctx, w, h) {
    if (this.frozen) place(ctx, this.frozen, this.frozen.width, this.frozen.height, w, h, this);
    else if (this.error) card(ctx, w, h, this.name, this.error, '#ff9d8a');
    // Lo que no es una única imagen (títulos, divididas, sets…) se dibuja entero y después recibe los efectos.
    else if (FLAT.has(this.type) && fxOn(this.fx)) drawFlat(ctx, w, h, this, (c) => this.paint(c, w, h));
    else this.paint(ctx, w, h);
  }
  toggleFreeze() {
    if (this.frozen) { this.frozen = null; return; }
    const c = canvas(this.engine.w, this.engine.h);
    // Se congela sin efectos: así se pueden seguir cambiando sobre la imagen detenida.
    const { fx } = this; this.fx = null;
    try { this.draw(c.getContext('2d'), c.width, c.height); } finally { this.fx = fx; }
    this.frozen = c;
  }
  base() {
    const { db, mute, afv } = this.audio;
    return { id: this.id, type: this.type, name: this.name, fit: this.fit, mirror: this.mirror, vFit: this.vFit, vFocus: this.vFocus, layerPos: this.layerPos, layerSize: this.layerSize, pip: { ...this.pip }, audio: { db, mute, afv }, ...(this.ptz ? { ptz: structuredClone(this.ptz) } : {}), ...(this.fx ? { fx: structuredClone(this.fx) } : {}) };
  }
  toJSON() { return this.base(); }
}

class LiveSource extends Source {
  attach(stream) {
    this.stream = stream;
    if (stream.getVideoTracks().length) {
      this.el = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
      this.el.play().catch(() => {});
    }
    if (stream.getAudioTracks().length) {
      this.engine.mixer.add(this.id, this.engine.mixer.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())), this.audio);
    }
    for (const t of stream.getTracks()) t.onended = () => { if (this.stream === stream) { this.error = 'Señal perdida: revisa la conexión'; this.engine.changed(); } };
  }
  stop() {
    super.stop();
    const s = this.stream;
    this.stream = null;
    s?.getTracks().forEach((t) => t.stop());
    if (this.el) { this.el.srcObject = null; this.el = null; }
  }
  paint(ctx, w, h) {
    if (this.el?.readyState >= 2) place(ctx, this.el, this.el.videoWidth, this.el.videoHeight, w, h, this);
    else card(ctx, w, h, this.name, 'Conectando…');
  }
}

const MIC = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const deviceError = (e) => ({ NotFoundError: 'No se encuentra el dispositivo', OverconstrainedError: 'Dispositivo desconectado', NotAllowedError: 'Sin permiso para usarlo', NotReadableError: 'Lo está usando otro programa' }[e.name] || e.message);

class Camera extends LiveSource {
  constructor(e, c) { super(e, c); this.videoId = c.videoId || ''; this.audioId = c.audioId || ''; }
  async start() {
    this.stop(); this.error = '';
    const token = (this.token = {});
    const video = { width: { ideal: this.engine.w }, height: { ideal: this.engine.h }, frameRate: { ideal: this.engine.fps } };
    if (this.videoId) video.deviceId = { exact: this.videoId };
    if (this.ptz.proto === 'usb') Object.assign(video, { pan: true, tilt: true, zoom: true });
    const out = new MediaStream();
    try {
      (await navigator.mediaDevices.getUserMedia({ video })).getTracks().forEach((t) => out.addTrack(t));
    } catch (e) { this.error = deviceError(e); }
    // El micrófono se pide aparte: si falla, la cámara sigue funcionando.
    if (this.audioId) {
      try { (await navigator.mediaDevices.getUserMedia({ audio: { ...MIC, deviceId: { exact: this.audioId } } })).getTracks().forEach((t) => out.addTrack(t)); } catch (e) { this.engine.notify(`${this.name}: micrófono — ${deviceError(e)}`); }
    }
    if (token !== this.token || this.dead) { out.getTracks().forEach((t) => t.stop()); return; }
    this.attach(out);
  }
  stop() { this.token = null; super.stop(); }
  toJSON() { return { ...this.base(), videoId: this.videoId, audioId: this.audioId }; }
}

class Mic extends LiveSource {
  constructor(e, c) { super(e, { ...c, audio: { afv: false, ...c.audio } }); this.audioId = c.audioId || ''; }
  async start() {
    this.stop(); this.error = '';
    const token = (this.token = {});
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { ...MIC, ...(this.audioId ? { deviceId: { exact: this.audioId } } : {}) } });
      if (token !== this.token) { s.getTracks().forEach((t) => t.stop()); return; }
      this.attach(s);
    } catch (e) { this.error = deviceError(e); }
  }
  stop() { this.token = null; super.stop(); }
  paint(ctx, w, h) {
    card(ctx, w, h, this.name, 'Micrófono');
    const lv = this.engine.mixer.channels.get(this.id)?.meter.level[0] ?? -60;
    ctx.fillStyle = '#2fbf71';
    ctx.fillRect(w * 0.2, h * 0.68, w * 0.6 * Math.max(0, (lv + 60) / 60), h * 0.03);
  }
  toJSON() { return { ...this.base(), audioId: this.audioId }; }
}

class Screen extends LiveSource {
  constructor(e, c) { super(e, c); if (!c.stream) this.error = 'Vuelve a elegir la pantalla en los ajustes de la entrada'; this.pending = c.stream; }
  async start() { if (this.pending) { this.attach(this.pending); this.pending = null; } }
  replace(stream) { this.stop(); this.error = ''; this.attach(stream); }
}

const MAX_IMAGE = 2560;
class ImageSource extends Source {
  constructor(e, c) { super(e, c); this.path = c.path || ''; this.url = c.url || (c.path ? mediaUrl(c.path) : ''); }
  async start() {
    this.error = '';
    const img = new Image();
    img.src = this.url;
    try {
      await img.decode();
      this.iw = img.naturalWidth; this.ih = img.naturalHeight;
      // Una foto de cámara abierta ocupa más de 90 MB: se guarda al tamaño que hace falta.
      const k = MAX_IMAGE / Math.max(this.iw, this.ih);
      this.img = k < 1 ? await createImageBitmap(img, { resizeWidth: Math.max(1, Math.round(this.iw * k)), resizeHeight: Math.max(1, Math.round(this.ih * k)), resizeQuality: 'high' }) : img;
      if (this.dead) this.stop();
    } catch { this.error = 'No se puede abrir la imagen'; }
  }
  get transparent() { return true; }
  paint(ctx, w, h) { if (this.img) place(ctx, this.img, this.iw, this.ih, w, h, this); }
  stop() { super.stop(); this.img?.close?.(); this.img = null; }
  toJSON() { return { ...this.base(), path: this.path }; }
}

export const mediaUrl = (p) => `/media?f=${encodeURIComponent(p)}`;

class Playlist extends Source {
  constructor(e, c) {
    super(e, c);
    this.items = (c.items || []).map((i) => ({ name: i.name, path: i.path, url: i.url || mediaUrl(i.path) }));
    this.index = Math.min(c.index || 0, Math.max(0, this.items.length - 1));
    this.loop = c.loop ?? true;
    this.autoplay = c.autoplay ?? true;
    this.rate = Math.min(2, Math.max(0.1, Number(c.rate) || 1)); // velocidad: por debajo de 1, cámara lenta
    this.replay = !!c.replay; // guarda la última repetición instantánea
    this.want = false;
    const el = (this.el = document.createElement('video'));
    el.preload = 'auto'; el.playsInline = true; this.setRate(this.rate);
    el.onended = () => this.ended();
    el.onerror = () => {
      if (!el.getAttribute('src')) return;
      this.itemError = 'No se puede reproducir este archivo';
      this.failures = (this.failures || 0) + 1;
      this.engine.notify(`${this.name}: no se puede reproducir «${this.items[this.index]?.name}»`);
      if (this.want) this.skipBroken();
    };
    el.onplaying = () => { this.failures = 0; this.itemError = ''; };
  }
  async start() {
    const { mixer } = this.engine;
    mixer.add(this.id, mixer.ctx.createMediaElementSource(this.el), this.audio);
    this.load(this.index);
  }
  stop() { this.want = false; this.el.onended = this.el.onerror = null; this.el.pause(); this.el.removeAttribute('src'); this.el.load(); super.stop(); }
  setRate(v) { this.rate = v; this.el.defaultPlaybackRate = v; this.el.playbackRate = v; }
  get playing() { return this.want; }
  get time() { return this.parked ? this.parked.time : this.el.currentTime || 0; }
  get duration() { return Number.isFinite(this.el.duration) ? this.el.duration : this.parked?.duration || 0; }
  get remaining() { return Math.max(0, this.duration - this.time); }
  // Un vídeo abierto retiene decenas de MB aunque esté en pausa. Si nadie lo ve se cierra, queda
  // su último fotograma y vuelve al mismo punto en cuanto se necesita.
  idle(unused, now) {
    if (!unused || this.want) { this.unusedAt = 0; if (this.asleep) this.wake(); return; }
    this.unusedAt ||= now;
    const { el } = this;
    if (this.asleep || now - this.unusedAt < 3000 || el.readyState < 2 || el.seeking || this.itemError || !this.items[this.index].url) return;
    this.parked = { time: el.currentTime, duration: this.duration, sound: !el.videoWidth };
    if (el.videoWidth) {
      const k = Math.min(1, 960 / Math.max(el.videoWidth, el.videoHeight));
      this.still = canvas(Math.round(el.videoWidth * k), Math.round(el.videoHeight * k));
      this.still.getContext('2d').drawImage(el, 0, 0, this.still.width, this.still.height);
    }
    this.asleep = true; this.hold = null;
    el.removeAttribute('src'); el.load();
  }
  wake() {
    if (!this.asleep) return;
    const { el, parked } = this;
    this.asleep = false; this.unusedAt = 0;
    el.src = this.items[this.index].url;
    el.currentTime = parked.time;
    el.addEventListener('loadeddata', () => { if (this.parked === parked) this.parked = null; }, { once: true });
  }
  load(i) {
    this.asleep = false; this.parked = null; this.still = null;
    if (!this.items.length) { this.el.pause(); this.el.removeAttribute('src'); this.want = false; return; }
    if (this.el.videoWidth && this.el.readyState >= 2) {
      // Se conserva el último fotograma para que no haya un parpadeo negro entre vídeos.
      this.hold = canvas(this.engine.w, this.engine.h);
      place(this.hold.getContext('2d'), this.el, this.el.videoWidth, this.el.videoHeight, this.hold.width, this.hold.height, this);
    }
    this.index = (i + this.items.length) % this.items.length;
    this.itemError = '';
    this.el.src = this.items[this.index].url;
    if (this.want) this.el.play().catch(() => {});
    this.engine.changed();
  }
  // Un archivo dañado se salta solo; si fallan todos, la lista se detiene.
  skipBroken() {
    const item = this.items[this.index];
    setTimeout(() => {
      if (!this.want || this.items[this.index] !== item || !this.itemError) return;
      if (this.engine.ads.run?.list === this) { if (this.engine.ads.itemEnded(this)) return; } else if (this.failures >= this.items.length) { this.pause(); return; }
      this.load(this.index + 1);
    }, 300);
  }
  play() {
    if (!this.items.length) return;
    this.want = true;
    this.wake();
    if (this.itemError) { this.skipBroken(); this.engine.changed(); return; }
    this.el.play().catch(() => {});
    this.engine.changed();
  }
  pause() { this.want = false; this.el.pause(); this.engine.changed(); }
  toggle() { if (this.want) this.pause(); else this.play(); }
  seek(t) {
    if (!this.duration) return;
    const to = Math.max(0, Math.min(this.duration - 0.05, t));
    this.unusedAt = 0;
    if (this.parked) this.parked.time = to;
    if (this.asleep) this.wake(); else this.el.currentTime = to;
  }
  go(d) { this.load(this.index + d); }
  ended() {
    const last = this.index === this.items.length - 1;
    if (this.engine.ads.itemEnded(this)) return;
    if (last && !this.loop && !this.engine.ads.auto) { this.want = false; this.load(0); return; }
    this.load(this.index + 1);
  }
  onAir() { if (this.autoplay) this.play(); }
  offAir() { if (this.autoplay) this.pause(); }
  paint(ctx, w, h) {
    const el = this.el;
    if (!this.items.length) card(ctx, w, h, this.name, this.replay ? 'Pulsa «Repetir jugada» para cargar lo que acaba de pasar' : 'Lista vacía: añade archivos en sus ajustes');
    else if (this.itemError) card(ctx, w, h, this.items[this.index].name, this.itemError, '#ff9d8a');
    else if (this.parked?.sound) this.paintAudio(ctx, w, h);
    else if (el.readyState >= 2 && el.videoWidth) { this.hold = this.still = null; place(ctx, el, el.videoWidth, el.videoHeight, w, h, this); }
    else if (el.readyState >= 1 && !el.videoWidth) this.paintAudio(ctx, w, h);
    else if (this.still) place(ctx, this.still, this.still.width, this.still.height, w, h, this);
    else if (this.hold && h < w) ctx.drawImage(this.hold, 0, 0, w, h);
    else if (this.hold) place(ctx, this.hold, this.hold.width, this.hold.height, w, h, { vFit: this.vFit, vFocus: this.vFocus, fit: 'ajustar', box: this.box });
  }
  paintAudio(ctx, w, h) {
    card(ctx, w, h, this.items[this.index].name, '');
    const lv = this.engine.mixer.channels.get(this.id)?.meter.level ?? [-60, -60];
    const amp = Math.max(0, (Math.max(...lv) + 50) / 50);
    ctx.fillStyle = '#35c3d6';
    for (let i = 0; i < 32; i++) {
      const v = 0.04 + amp * 0.2 * Math.abs(Math.sin(i * 1.7 + this.time * 5) * Math.cos(i * 0.6 - this.time * 3));
      ctx.fillRect(w * (0.2 + (i * 0.6) / 32), h * 0.75 - (h * v) / 2, (w * 0.6) / 48, h * v);
    }
  }
  toJSON() { return { ...this.base(), items: this.items.map(({ name, path }) => ({ name, path })), index: this.index, loop: this.loop, autoplay: this.autoplay, rate: this.rate, replay: this.replay }; }
}

class Title extends Source {
  constructor(e, c) {
    super(e, c);
    this.doc = c.doc ? cleanDoc(c.doc) : c.template ? fromTemplate(c.template) : fromOld(c);
    this.rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, 1000).map((r) => ({ name: String(r.name || ''), values: { ...r.values } }));
    this.row = -1; this.show = 1; this.leaving = false; this.flip = null;
    this.images = new Map();
    this.reset();
  }
  get transparent() { return true; }
  get animated() { return true; }
  get fadeMs() { return this.show === 1 && this.doc.in === 'corte' && this.doc.out === 'corte' ? 1 : Math.max(1, this.doc.ms); }
  get hold() { return this.doc.hold; }
  get text() { return fields(this.doc)[0]?.value ?? ''; } set text(v) { this.set('text', v); }
  get sub() { return fields(this.doc)[1]?.value ?? ''; } set sub(v) { this.set('sub', v); }
  set(key, v) { const f = findField(this.doc, key); if (f && !(key === 'sub' && !fields(this.doc)[1])) f.value = String(v).slice(0, 5000); }

  // Reloj propio de cuentas atrás y cronómetros.
  get running() { return this.since !== null; }
  get elapsed() { return (this.gone + (this.since === null ? 0 : performance.now() - this.since)) / 1000; }
  run(on = !this.running) { if (on === this.running) return; if (on) this.since = performance.now(); else { this.gone += performance.now() - this.since; this.since = null; } }
  reset() { const on = this.since != null; this.gone = 0; this.since = on ? performance.now() : null; }
  onAir() { if (this.doc.auto) { this.reset(); this.run(true); } }

  // Cambia los textos. Si el título se está viendo, sale con el texto viejo y entra con el nuevo.
  apply(values, images = {}) {
    const put = () => { for (const e of this.doc.els) { if (e.k === 'texto' && values[e.id] !== undefined) e.value = String(values[e.id]); if (e.k === 'imagen' && images[e.id] !== undefined) e.src = images[e.id]; } };
    this.flip?.put();
    this.flip = null;
    if (this.engine.live.has(this.id) && this.doc.ms > 50 && this.doc.in !== 'corte') this.flip = { at: performance.now(), put }; else put();
    this.engine.changed();
  }
  useRow(i) { if (!this.rows.length) return; this.row = (i + this.rows.length) % this.rows.length; this.apply(this.rows[this.row].values); }

  image(src) {
    if (!src) return null;
    let i = this.images.get(src);
    if (!i) {
      const el = new Image(); i = { el, ready: false };
      if (this.images.size > 20) this.images.delete(this.images.keys().next().value);
      this.images.set(src, i);
      el.onload = () => { i.w = el.naturalWidth; i.h = el.naturalHeight; i.ready = true; };
      el.src = /^(data|blob):/.test(src) ? src : mediaUrl(src);
    }
    return i.ready ? i : null;
  }
  paint(ctx, w, h) {
    const now = performance.now(); let { show, leaving } = this;
    if (this.flip) {
      const p = (now - this.flip.at) / this.doc.ms;
      if (p >= 1 && !this.flip.done) { this.flip.put(); this.flip.done = true; }
      if (p >= 2) this.flip = null; else if (show >= 1) { leaving = p < 1; show = p < 1 ? 1 - p : p - 1; }
    }
    drawTitle(ctx, this.doc, w, h, { now, elapsed: this.elapsed, show, leaving, base: this.engine.layout.base, image: (src) => this.image(src) });
  }
  toJSON() { return { ...this.base(), doc: structuredClone(this.doc), rows: structuredClone(this.rows) }; }
}

// Varias entradas a la vez en un mismo cuadro.
class Split extends Source {
  constructor(e, c) { super(e, c); this.split = cleanSplit(c.split); }
  paint(ctx, w, h) {
    const { engine } = this;
    if ((engine.depth || 0) > 3) return;
    engine.depth = (engine.depth || 0) + 1;
    try {
      engine.drawBack(ctx, this.id, w, h);
      for (const b of boxesFor(this.split, w, h)) engine.drawBox(ctx, b, w, h);
      if (!this.split.boxes.some((b) => b.src)) card(ctx, w, h, this.name, 'Elige qué entrada va en cada recuadro');
    } finally { engine.depth -= 1; }
  }
  toJSON() { return { ...this.base(), split: structuredClone(this.split) }; }
}

class Color extends Source {
  constructor(e, c) { super(e, c); this.color = c.color || '#0b3d91'; this.bars = !!c.bars; }
  paint(ctx, w, h) {
    if (this.bars) ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(Math.floor((i * w) / 7), 0, Math.ceil(w / 7) + 1, h); });
    else { ctx.fillStyle = this.color; ctx.fillRect(0, 0, w, h); }
  }
  toJSON() { return { ...this.base(), color: this.color, bars: this.bars }; }
}

// Convierte los píxeles BGRA premultiplicados del plugin en una imagen dibujable, en la gráfica.
let gl = null;
let noGl = false;

// Sin WebGL (equipos sin gráfica o con el controlador bloqueado) se convierte en la CPU.
export function unpremultiply(px) {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (!a) continue;
    const k = 255 / a;
    out[i] = px[i + 2] * k; out[i + 1] = px[i + 1] * k; out[i + 2] = px[i] * k; out[i + 3] = a;
  }
  return out;
}
function cpuImage(px, w, h) {
  const c = canvas(w, h);
  c.getContext('2d').putImageData(new ImageData(unpremultiply(px), w, h), 0, 0);
  return c;
}
function toImage(px, w, h) {
  if (noGl || gl?.g.isContextLost()) { noGl = true; return cpuImage(px, w, h); }
  if (!gl) {
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!g) { noGl = true; return cpuImage(px, w, h); }
    const sh = (t, src) => { const o = g.createShader(t); g.shaderSource(o, src); g.compileShader(o); return o; };
    const p = g.createProgram();
    g.attachShader(p, sh(g.VERTEX_SHADER, '#version 300 es\nout vec2 v;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);v=vec2(q.x,1.-q.y);gl_Position=vec4(q*2.-1.,0,1);}'));
    g.attachShader(p, sh(g.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;in vec2 v;uniform sampler2D t;out vec4 o;void main(){o=texture(t,v).bgra;}'));
    g.linkProgram(p); g.useProgram(p);
    g.bindTexture(g.TEXTURE_2D, g.createTexture());
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.NEAREST);
    for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
    gl = { c, g };
  }
  const { c, g } = gl;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  g.viewport(0, 0, w, h);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, px);
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  return c;
}

class Web extends Source {
  constructor(e, c) {
    super(e, c);
    Object.assign(this, { address: c.address || '', width: c.width || 1280, height: c.height || 720, css: c.css || '', sound: !!c.sound });
  }
  get transparent() { return true; }
  async start() {
    super.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.view = null; this.error = '';
    if (!window.cabina) { this.error = 'Los plugins web requieren la aplicación de escritorio'; return; }
    try {
      await window.cabina.webOpen(this.id, { address: this.address, width: this.width, height: this.height, fps: this.engine.fps, css: this.css });
      if (this.dead) { window.cabina.webClose(this.id); return; }
      if (this.sound) await this.listen();
    } catch (e) { this.error = String(e.message).replace(/^.*Error: /, ''); }
  }
  async listen() {
    try {
      await window.cabina.webAudio(this.id);
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      this.stream = s;
      if (s.getAudioTracks().length) this.engine.mixer.add(this.id, this.engine.mixer.ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())), this.audio);
    } catch (e) { this.engine.notify(`${this.name}: no se pudo capturar el sonido (${e.message})`); }
  }
  stop() { super.stop(); this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; window.cabina?.webClose(this.id); }
  frame(r, px) {
    if (!this.view || this.view.width !== r.w || this.view.height !== r.h) { this.view = canvas(r.w, r.h); this.vx = this.view.getContext('2d'); }
    this.vx.clearRect(r.x, r.y, r.width, r.height);
    this.vx.drawImage(toImage(px, r.width, r.height), r.x, r.y);
  }
  paint(ctx, w, h) { if (this.view) place(ctx, this.view, this.view.width, this.view.height, w, h, this); }
  toJSON() { const { address, width, height, css, sound } = this; return { ...this.base(), address, width, height, css, sound }; }
}

class NdiSource extends Source {
  constructor(e, c) { super(e, c); this.source = c.source || ''; this.low = !!c.low; }
  async start() {
    this.close(); this.error = '';
    const { mixer, ndi } = this.engine;
    try {
      await ndi.ensure();
      await mixer.worklets();
      if (this.dead) return;
      this.node = new AudioWorkletNode(mixer.ctx, 'pcm-player', { numberOfInputs: 0, outputChannelCount: [2] });
      mixer.add(this.id, this.node, this.audio);
      this.request();
    } catch (e) { this.error = String(e.message); }
  }
  request() { this.tallyKey = ''; if (this.source) this.engine.ndi.send({ t: 'open', id: this.id, name: this.source, low: this.low }); }
  close() {
    this.engine.ndi.send({ t: 'close', id: this.id });
    this.node?.port.postMessage(null); this.node = null;
    this.img?.close(); this.img = null; this.lost = false;
  }
  stop() { this.close(); super.stop(); }
  video(m) {
    if (this.dead) return;
    this.img?.close();
    this.img = new VideoFrame(m.data, { format: m.alpha ? 'RGBA' : 'RGBX', codedWidth: m.w, codedHeight: m.h, timestamp: 0 });
    this.alpha = m.alpha;
    this.ratio = m.aspect > 0 ? m.aspect : m.w / m.h;
    if (this.lost) { this.lost = false; this.engine.changed(); }
  }
  pcm(m) { this.node?.port.postMessage(m, m.ch); }
  get transparent() { return !!this.alpha; }
  paint(ctx, w, h) {
    if (this.img && !this.lost) place(ctx, this.img, this.img.codedHeight * this.ratio, this.img.codedHeight, w, h, this);
    else card(ctx, w, h, this.name, this.lost ? 'Señal NDI perdida. Reconectando…' : 'Esperando la señal NDI…');
  }
  toJSON() { return { ...this.base(), source: this.source, low: this.low }; }
}

class Guest extends LiveSource {
  constructor(e, c) {
    super(e, c);
    this.guestId = c.guestId || `cab_${token(16)}`; this.returnId = c.returnId || `ret_${token(16)}`; this.secret = c.secret || token(16);
    this.status = '';
  }
  async start() {
    this.end();
    const { mixer } = this.engine;
    this.back = new MediaStream([this.engine.returnTrack(), mixer.addReturn(this.id)]);
    this.call = new Call({
      guestId: this.guestId, returnId: this.returnId, secret: this.secret, returnStream: this.back,
      onStream: (s) => {
        if (this.dead) return;
        super.stop();
        if (this.ear) { this.ear.srcObject = null; this.ear = null; }
        if (s) {
          // Chromium solo entrega el sonido remoto si también lo consume un elemento.
          if (!s.getVideoTracks().length) { this.ear = Object.assign(new Audio(), { muted: true, srcObject: s }); this.ear.play().catch(() => {}); }
          this.attach(s);
          s.getTracks().forEach((t) => { t.onended = null; }); // la reconexión la gestiona la llamada
        }
        this.engine.changed();
      },
      onState: (t) => { this.status = t; this.engine.changed(); }
    });
  }
  renew() { this.guestId = `cab_${token(16)}`; this.returnId = `ret_${token(16)}`; this.secret = token(16); return this.start(); }
  get connected() { return !!this.stream; }
  end() {
    this.call?.close(); this.call = null;
    this.engine.mixer.removeReturn(this.id);
    this.back?.getTracks().forEach((t) => t.stop()); this.back = null;
    super.stop();
  }
  stop() { this.end(); }
  paint(ctx, w, h) {
    if (this.el) super.paint(ctx, w, h);
    else card(ctx, w, h, this.name, this.stream ? 'Conectado sin cámara' : this.status || 'Esperando al invitado…');
  }
  toJSON() { const { guestId, returnId, secret } = this; return { ...this.base(), guestId, returnId, secret }; }
}

// Escena del motor OBS, donde se ejecutan los plugins nativos.
class Motor extends LiveSource {
  async start() {
    this.stopStream(); this.error = '';
    if (!window.cabina) { this.error = 'Los plugins de OBS requieren la aplicación de escritorio'; return; }
    const { w: width, h: height, fps } = this.engine;
    try { await window.cabina.obsStart({ width, height, fps }); } catch (e) { this.error = String(e.message).replace(/^.*Error: /, ''); }
    if (this.dead) window.cabina.obsStop();
  }
  async offer(sdp) {
    this.pc?.close();
    const pc = (this.pc = new RTCPeerConnection());
    const got = new MediaStream();
    pc.ontrack = ({ track, receiver }) => { receiver.jitterBufferTarget = 60; got.addTrack(track); };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') { this.stopStream(); this.error = ''; this.attach(got); got.getTracks().forEach((t) => { t.onended = null; }); this.engine.changed(); }
      if (pc.connectionState === 'failed') window.cabina.obsResend(); // el motor vuelve a emitir solo
    };
    // El cifrado lo inicia OBS: su biblioteca no admite el saludo fragmentado de Chromium.
    await pc.setRemoteDescription({ type: 'offer', sdp: sdp.replaceAll('a=setup:actpass', 'a=setup:active') });
    await pc.setLocalDescription(await pc.createAnswer());
    if (pc.iceGatheringState !== 'complete') await new Promise((r) => { pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') r(); }); setTimeout(r, 2500); });
    this.sdp = { offer: sdp, answer: pc.localDescription.sdp };
    return pc.localDescription.sdp;
  }
  stopStream() { super.stop(); }
  stop() { this.pc?.close(); this.pc = null; this.stopStream(); window.cabina?.obsStop(); }
  paint(ctx, w, h) { if (this.el?.readyState >= 2) super.paint(ctx, w, h); else card(ctx, w, h, this.name, this.error || 'Iniciando el motor OBS…'); }
}

const TYPES = { motor: Motor, ndi: NdiSource, llamada: Guest, web: Web, camara: Camera, mic: Mic, pantalla: Screen, lista: Playlist, imagen: ImageSource, rotulo: Title, division: Split, color: Color, ...extraSources({ Source, place, card, mediaUrl }), set: setSource({ Source, card, mediaUrl }), retardo: delaySource({ Source, place, card }), diapositivas: slideSource({ Source, place, card, mediaUrl }) };
export const createSource = (engine, cfg) => {
  if (!TYPES[cfg.type]) throw new Error(`Tipo de entrada desconocido: ${cfg.type}`);
  return new TYPES[cfg.type](engine, cfg);
};
