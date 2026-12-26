import { Mixer } from './audio.js';
import { createSource } from './sources.js';
import { drawTransition, ease } from './transitions.js';
import { Ads } from './ads.js';
import { Ndi } from './ndi.js';
import { drawPip, pipRect, baseHeight } from './pip.js';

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
    this.verticalOn = false;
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
    for (const c of [this.program, this.a, this.b]) { c.width = this.w; c.height = this.h; }
    for (const c of [this.vertical, this.va, this.vb]) { c.width = this.h; c.height = this.w; }
    this.preview.width = 960; this.preview.height = 540;
    if (!this.videoTrack) this.createTrack();
    this.timer.postMessage(fps);
  }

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
  changed() { this.dispatchEvent(new Event('change')); }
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
  onOverlay(id) { return this.overlays.some((l) => l.on && l.id === id); }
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
    this.trans = null;
    this.leave(t.to);
    this.ads.check();
    this.changed();
  }
  finish() {
    const t = this.trans;
    this.trans = null;
    this.pgmId = t.to;
    if (this.pvwId === t.to) this.pvwId = t.from;
    if (t.from) this.leave(t.from);
    this.changed();
  }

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

  scene(ctx, id, w, h) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    this.get(id)?.draw(ctx, w, h);
  }

  drawLayers(ctx, w, h) {
    for (const l of this.pips) if (l.level > 0) drawPip(ctx, this.get(l.id), w, h, ease(l.level));
    for (const l of this.layers) {
      const s = l.level > 0 && this.get(l.id);
      if (!s) continue;
      ctx.save();
      ctx.globalAlpha = ease(l.level);
      if (s.layerPos !== 'completa') {
        const tall = h > w;
        const k = Math.min(0.9, (s.layerSize / 100) * (tall ? 1.5 : 1)); const m = 0.03;
        const bh = baseHeight(w, h);
        const x = s.layerPos.includes('izq') ? w * m : w * (1 - k - m);
        const y = s.layerPos.includes('sup') ? h * (tall ? 0.07 : m) : (tall ? h * 0.8 : h * (1 - m)) - bh * k;
        ctx.translate(x, y); ctx.scale(k, k);
        s.draw(ctx, w, bh);
      } else s.draw(ctx, w, h);
      ctx.restore();
    }
  }

  compose(ctx, a, b, w, h) {
    ctx.globalAlpha = 1;
    if (this.trans) {
      const t = this.trans;
      this.scene(a.getContext('2d'), t.from, w, h);
      this.scene(b.getContext('2d'), t.to, w, h);
      drawTransition(ctx, t.type, a, b, t.manual ? t.p : ease(t.p), w, h);
    } else this.scene(ctx, this.pgmId, w, h);
    this.drawLayers(ctx, w, h);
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

    this.compose(ctx, this.a, this.b, w, h);
    this.emit(this.writer, this.program, now);
    if (this.verticalOn) {
      this.compose(this.tctx, this.va, this.vb, h, w);
      this.emit(this.vwriter, this.vertical, now);
      this.ndi.frame('V', this.vertical, now);
    }
    this.ndi.frame('H', this.program, now);
    if (this.back && this.frames % 2 === 0) this.back.ctx.drawImage(this.program, 0, 0, 640, 360);
    this.mixer.update((id) => this.air(id), this.black.level);
    this.frames += 1;
    if (this.frames % 2 === 0) this.scene(this.vctx, this.pvwId, 960, 540);
    this.cost = this.cost * 0.95 + (performance.now() - now) * 0.05;
  }

  toJSON() {
    return {
      app: 'cabina', version: 1, inputs: this.sources.map((s) => s.toJSON()), pvw: this.pvwId,
      style: this.style, duration: this.duration, ads: this.ads.toJSON(), master: { db: this.mixer.master.db }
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
    Object.assign(this.ads, { armed: false, run: null, played: 0 }, data.ads);
    this.mixer.master.db = data.master?.db ?? 0;
    this.changed();
    await Promise.all(jobs);
  }
}
