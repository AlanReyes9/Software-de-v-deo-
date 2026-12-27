import { Mixer } from './audio.js';
import { createSource } from './sources.js';
import { drawTransition, ease } from './transitions.js';
import { Ads } from './ads.js';
import { Ndi } from './ndi.js';
import { drawPip, pipRect, baseHeight } from './pip.js';
import { PROGRAM, cleanLayout, itemRect, layoutSize } from './lienzo.js';

export const LAYERS = 4;

export class Engine extends EventTarget {
  constructor(program, preview, vertical) {
    super();
    this.program = program;
    this.pctx = program.getContext('2d', { alpha: false });
    this.preview = preview;
    this.vctx = preview.getContext('2d', { alpha: false });
    this.vertical = vertical; // salida 9:16, compuesta aparte a partir de las mismas entradas
    this.tctx = vertical.getContext('2d', { alpha: false });
    this.vOn = false;
    this.layout = cleanLayout();
    this.vset = new Set(); // entradas que se ven en el lienzo vertical por su cuenta
    this.va = document.createElement('canvas');
    this.vb = document.createElement('canvas');
    this.a = document.createElement('canvas');
    this.b = document.createElement('canvas');
    this.mixer = new Mixer();
    this.sources = [];
    this.layers = Array.from({ length: LAYERS }, () => ({ id: null, on: false, level: 0 }));
    this.pips = []; // recuadros PiP; se dibujan debajo de las capas para no tapar los rótulos
    this.pvwId = null; this.pgmId = null; this.trans = null;
    this.black = { on: false, level: 0 };
    this.style = 'mezclar'; this.duration = 700;
    this.ads = new Ads(this);
    this.ndi = new Ndi(this);
    this.frames = 0; this.late = 0; this.cost = 0;
    this.timer = new Worker('/js/timer.js');
    this.timer.onmessage = () => { try { this.tick(); } finally { this.timer.postMessage(0); } };
    this.setup(720, 30);
  }

  setup(height, fps) {
    this.h = height; this.w = Math.round((height * 16) / 9 / 2) * 2; this.fps = fps;
    this.program.width = this.w; this.program.height = this.h;
    this.sizeVertical();
    this.preview.width = 960; this.preview.height = 540;
    if (!this.videoTrack) this.createTrack();
    this.timer.postMessage(fps);
  }

  // El cuadro vertical solo ocupa memoria mientras se usa. Con una salida en marcha no cambia de tamaño.
  sizeVertical() {
    if (this.vLocked) return;
    const [w, h] = this.vOn ? layoutSize(this.layout.format, this.h) : [2, 2];
    if (this.vertical.width !== w || this.vertical.height !== h) { this.vertical.width = w; this.vertical.height = h; }
  }
  get verticalOn() { return this.vOn; }
  set verticalOn(v) { if (this.vOn === v) return; this.vOn = v; this.sizeVertical(); this.syncVertical(); }
  setLayout(d) { this.layout = cleanLayout(d); this.sizeVertical(); this.changed(); }
  // Una lista colocada en el lienzo vertical se reproduce aunque no esté en el programa.
  syncVertical() {
    const old = this.vset;
    const now = new Set(this.vOn ? this.layout.items.filter((i) => i.on && this.get(i.src)).map((i) => i.src) : []);
    const fresh = [...now].filter((id) => !old.has(id) && this.airId !== id && !this.onOverlay(id));
    this.vset = now;
    for (const id of fresh) this.get(id).onAir();
    for (const id of old) if (!now.has(id)) this.leave(id);
  }
  // Entradas que alguien está viendo o a punto de ver: las demás pueden soltar memoria.
  needed(id) { return this.pvwId === id || this.pgmId === id || this.trans?.from === id || this.trans?.to === id || this.onOverlay(id) || this.ads.run?.list?.id === id || this.ads.run?.back?.id === id; }

  createTrack() {
    const make = (cv) => {
      if (!('MediaStreamTrackGenerator' in window)) return [cv.captureStream(this.fps).getVideoTracks()[0], null];
      const t = new MediaStreamTrackGenerator({ kind: 'video' });
      return [t, t.writable.getWriter()];
    };
    const audio = this.mixer.dest.stream.getAudioTracks();
    [this.videoTrack, this.writer] = make(this.program);
    const [vt, vw] = make(this.vertical);
    this.vwriter = vw;
    this.stream = new MediaStream([this.videoTrack, ...audio]);
    this.vstream = new MediaStream([vt, ...audio]);
  }

  // Copia pequeña del programa que ven los invitados de las videollamadas.
  returnTrack() {
    if (!this.back) {
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
      this.back = { ctx: c.getContext('2d', { alpha: false }) };
      this.back.track = c.captureStream(15).getVideoTracks()[0];
    }
    return this.back.track.clone();
  }

  get(id) { return this.sources.find((s) => s.id === id) || null; }
  get airId() { return this.trans ? this.trans.to : this.pgmId; }
  changed() { this.syncVertical(); this.dispatchEvent(new Event('change')); }
  notify(msg) { this.dispatchEvent(new CustomEvent('notify', { detail: msg })); }

  async add(cfg) {
    const s = createSource(this, cfg);
    this.sources.push(s);
    if (!this.pvwId && s.type !== 'mic') this.pvwId = s.id;
    this.changed();
    await s.start();
    this.changed();
    return s;
  }
  remove(id) {
    const s = this.get(id);
    if (!s) return;
    if (this.trans && (this.trans.from === id || this.trans.to === id)) this.finish();
    s.dead = true;
    s.stop();
    this.sources = this.sources.filter((x) => x !== s);
    if (this.pvwId === id) this.pvwId = null;
    if (this.pgmId === id) this.pgmId = null;
    for (const l of this.layers) if (l.id === id) Object.assign(l, { id: null, on: false, level: 0 });
    this.pips = this.pips.filter((l) => l.id !== id);
    this.layout.items = this.layout.items.filter((i) => i.src !== id);
    if (this.ads.listId === id) this.ads.listId = '';
    this.changed();
  }
  clear() { [...this.sources].forEach((s) => this.remove(s.id)); }
  move(id, d) {
    const i = this.sources.findIndex((s) => s.id === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= this.sources.length) return;
    [this.sources[i], this.sources[j]] = [this.sources[j], this.sources[i]];
    this.changed();
  }

  setPreview(id) { this.pvwId = id; this.changed(); }

  get overlays() { return [...this.pips, ...this.layers]; }
  onOverlay(id) { return this.vset.has(id) || this.overlays.some((l) => l.on && l.id === id); }
  enter(id) { if (!this.onOverlay(id)) this.get(id)?.onAir(); }
  leave(id) { if (this.pgmId !== id && this.trans?.to !== id && !this.onOverlay(id)) this.get(id)?.offAir(); }

  cut(id = this.pvwId) {
    if (this.trans) this.finish();
    if (!id || id === this.pgmId) return;
    const old = this.pgmId;
    this.pgmId = id;
    if (this.pvwId === id) this.pvwId = old;
    this.enter(id);
    if (old) this.leave(old);
    this.ads.check();
    this.changed();
  }

  // manual = true: la palanca controla el avance.
  go(type = this.style, id = this.pvwId, ms = this.duration, manual = false) {
    if (this.trans) this.finish();
    if (!id || id === this.pgmId) return false;
    this.trans = { type, from: this.pgmId, to: id, p: 0, start: performance.now(), ms: Math.max(50, ms), manual };
    this.enter(id);
    this.ads.check();
    this.changed();
    return true;
  }
  tbar(p) {
    if (!this.trans?.manual && (p <= 0 || !this.go(this.style, this.pvwId, 1000, true))) return;
    if (p >= 1) this.finish();
    else if (p <= 0) this.cancel();
    else this.trans.p = p;
  }
  cancel() {
    const t = this.trans;
    if (!t) return;
    this.trans = null; this.release();
    this.leave(t.to);
    this.ads.check();
    this.changed();
  }
  finish() {
    const t = this.trans;
    this.trans = null; this.release();
    this.pgmId = t.to;
    if (this.pvwId === t.to) this.pvwId = t.from;
    if (t.from) this.leave(t.from);
    this.changed();
  }

  // Los lienzos auxiliares solo existen durante la transición.
  release() { for (const c of [this.a, this.b, this.va, this.vb]) c.width = c.height = 0; }

  toggleBlack() { this.black.on = !this.black.on; this.changed(); }
  toggleLayer(i, id) {
    const l = this.layers[i];
    if (l.on && l.id === id) { l.on = false; this.leave(id); } else {
      const old = l.on ? l.id : null;
      const isNew = this.pgmId !== id && !this.onOverlay(id);
      Object.assign(l, { id, on: true, level: old ? l.level : 0 });
      if (isNew) this.get(id)?.onAir();
      if (old) this.leave(old);
    }
    this.changed();
  }

  hasPip(id) { return this.pips.some((l) => l.on && l.id === id); }
  togglePip(id) {
    const l = this.pips.find((x) => x.id === id);
    const visible = this.airId === id || this.onOverlay(id);
    if (l?.on) { l.on = false; this.leave(id); } else {
      if (l) l.on = true; else this.pips.push({ id, on: true, level: 0 });
      if (!visible) this.get(id)?.onAir();
    }
    this.changed();
  }
  // Recuadro situado bajo un punto del programa (el de encima primero).
  pipAt(x, y) {
    const hit = this.pips.filter((l) => l.on).reverse().find((l) => { const r = pipRect(this.get(l.id).pip, this.w, this.h); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; });
    return hit ? this.get(hit.id) : null;
  }

  // Cuánto se oye en el aire cada entrada con "audio sigue al vídeo".
  air(id) {
    let v = 0;
    const t = this.trans;
    if (t) { if (t.to === id) v = t.p; if (t.from === id) v = Math.max(v, 1 - t.p); } else if (this.pgmId === id) v = 1;
    for (const l of this.overlays) if (l.id === id) v = Math.max(v, l.level);
    return v;
  }

  // fill: color de fondo, o null para dejar ver lo que hay debajo. box: encuadre propio del lienzo vertical.
  scene(ctx, id, w, h, fill = '#000', box = null) {
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); }
    const s = this.get(id);
    if (!s) return;
    s.box = box;
    try { s.draw(ctx, w, h); } finally { s.box = null; }
  }

  drawLayers(ctx, w, h, pips = true, layers = true) {
    if (pips) for (const l of this.pips) if (l.level > 0) drawPip(ctx, this.get(l.id), w, h, ease(l.level));
    if (layers) for (const l of this.layers) {
      const s = l.level > 0 && this.get(l.id);
      if (!s) continue;
      ctx.save();
      ctx.globalAlpha = ease(l.level);
      if (s.layerPos !== 'completa') {
        const tall = h >= w;
        const k = Math.min(0.9, (s.layerSize / 100) * (tall ? 1.5 : 1)); const m = 0.03;
        const bh = baseHeight(w, h);
        const x = s.layerPos.includes('izq') ? w * m : w * (1 - k - m);
        const y = s.layerPos.includes('sup') ? h * (tall ? 0.07 : m) : (tall ? h * (this.layout.base / 100) : h * (1 - m)) - bh * k;
        ctx.translate(x, y); ctx.scale(k, k);
        s.draw(ctx, w, bh);
      } else s.draw(ctx, w, h);
      ctx.restore();
    }
  }

  onProgram(ctx, a, b, w, h, fill, box) {
    const t = this.trans;
    if (!t) { this.scene(ctx, this.pgmId, w, h, fill, box); return; }
    for (const [c, id] of [[a, t.from], [b, t.to]]) {
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else if (!fill) c.getContext('2d').clearRect(0, 0, w, h);
      this.scene(c.getContext('2d'), id, w, h, fill, box);
    }
    drawTransition(ctx, t.type, a, b, t.manual ? t.p : ease(t.p), w, h);
  }

  compose(ctx, w, h) {
    ctx.globalAlpha = 1;
    this.onProgram(ctx, this.a, this.b, w, h);
    this.drawLayers(ctx, w, h);
    this.drawBlack(ctx, w, h);
  }

  composeVertical(ctx, w, h) {
    const { layout } = this;
    ctx.globalAlpha = 1;
    ctx.fillStyle = layout.color; ctx.fillRect(0, 0, w, h);
    if (layout.back === 'desenfoque') {
      this.soft ||= Object.assign(document.createElement('canvas'), { width: 36, height: 64 }).getContext('2d', { alpha: false });
      this.scene(this.soft, this.airId, 36, 64, layout.color, { fit: 'llenar', zoom: 100, fx: 50, fy: 50 });
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(this.soft.canvas, 0, 0, w, h); ctx.imageSmoothingQuality = 'low';
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, w, h);
    }
    let first = layout.back === 'color';
    for (const i of layout.items) {
      if (!i.on) continue;
      const r = itemRect(i, w, h);
      ctx.save();
      ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, (Math.min(r.w, r.h) / 2) * (i.round / 100)); ctx.clip();
      ctx.translate(r.x, r.y);
      const fill = first ? layout.color : null;
      if (i.src === PROGRAM) this.onProgram(ctx, this.va, this.vb, r.w, r.h, fill, i); else this.scene(ctx, i.src, r.w, r.h, fill, i);
      ctx.restore();
      first = false;
    }
    this.drawLayers(ctx, w, h, layout.pips, layout.layers);
    this.drawBlack(ctx, w, h);
  }

  drawBlack(ctx, w, h) {
    if (this.black.level > 0) { ctx.globalAlpha = this.black.level; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
  }

  emit(writer, cv, now) {
    if (!writer) return;
    if (writer.desiredSize > 0) {
      const frame = new VideoFrame(cv, { timestamp: Math.round(now * 1000) });
      writer.write(frame).catch(() => frame.close());
    } else this.late += 1;
  }

  tick() {
    const now = performance.now();
    const dt = Math.min(0.25, (now - (this.last || now)) / 1000);
    this.last = now;
    const { w, h, pctx: ctx } = this;
    if (this.trans && !this.trans.manual) {
      this.trans.p = (now - this.trans.start) / this.trans.ms;
      if (this.trans.p >= 1) this.finish();
    }
    for (const l of this.overlays) l.level = Math.max(0, Math.min(1, l.level + (l.on ? dt : -dt) / 0.35));
    if (this.pips.some((l) => !l.on && l.level === 0)) this.pips = this.pips.filter((l) => l.on || l.level > 0);
    this.black.level = Math.max(0, Math.min(1, this.black.level + (this.black.on ? dt : -dt) / 0.8));

    this.compose(ctx, w, h);
    this.emit(this.writer, this.program, now);
    if (this.verticalOn) {
      this.composeVertical(this.tctx, this.vertical.width, this.vertical.height);
      this.emit(this.vwriter, this.vertical, now);
      this.ndi.frame('V', this.vertical, now);
    }
    this.ndi.frame('H', this.program, now);
    this.vcam?.frame(now);
    if (this.back && this.frames % 2 === 0) this.back.ctx.drawImage(this.program, 0, 0, 640, 360);
    for (const s of this.sources) s.idle?.(!this.needed(s.id), now);
    this.mixer.update((id) => this.air(id), this.black.level);
    this.frames += 1;
    if (this.frames % 2 === 0) this.scene(this.vctx, this.pvwId, 960, 540);
    this.cost = this.cost * 0.95 + (performance.now() - now) * 0.05;
  }

  toJSON() {
    return {
      app: 'cabina', version: 1, inputs: this.sources.map((s) => s.toJSON()), pvw: this.pvwId,
      style: this.style, duration: this.duration, ads: this.ads.toJSON(), vertical: structuredClone(this.layout), master: { db: this.mixer.master.db }
    };
  }
  async restore(data) {
    this.clear();
    const ids = [];
    // Cada entrada arranca por su cuenta: una cámara desconectada no bloquea el resto.
    const jobs = (data.inputs || []).map((cfg) => { const p = this.add(cfg).catch((e) => this.notify(e.message)); ids.push(cfg.id); return p; });
    this.pvwId = this.get(data.pvw) ? data.pvw : this.sources[0]?.id || null;
    this.style = data.style || 'mezclar';
    this.duration = data.duration || 700;
    this.setLayout(data.vertical);
    Object.assign(this.ads, { armed: false, run: null, played: 0 }, data.ads);
    this.mixer.master.db = data.master?.db ?? 0;
    this.changed();
    await Promise.all(jobs);
  }
}
