import { Mixer } from './audio.js';
import { createSource } from './sources.js';
import { cleanKeys, cleanStinger, drawTransition, ease } from './transitions.js';
import { FULL, boxesFor, canMerge, mergePlan } from './division.js';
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
    this.live = new Set(); // todo lo que se ve al aire, también dentro de una pantalla dividida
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
    this.keys = cleanKeys(); // botones de transición; el primero manda también en la palanca
    this.stinger = cleanStinger();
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
  set verticalOn(v) { if (this.vOn === v) return; this.vOn = v; this.sizeVertical(); this.syncAir(); }
  setLayout(d) { this.layout = cleanLayout(d); this.sizeVertical(); this.changed(); }
  get style() { return this.keys[0].type; } set style(v) { this.keys[0].type = v; }
  get duration() { return this.keys[0].ms; } set duration(v) { this.keys[0].ms = v; }

  // Una entrada y todo lo que contiene, si es una pantalla dividida.
  family(id, out = new Set()) {
    const s = this.get(id);
    if (!s || out.has(id)) return out;
    out.add(id);
    if (s.split) for (const k of [s.split.backSrc, ...s.split.boxes.filter((b) => b.on).map((b) => b.src)]) this.family(k, out);
    return out;
  }
  // ¿Se puede meter la entrada src en la pantalla dividida id sin que se contenga a sí misma?
  nests(id, src) { return src !== id && !this.contains(src, id); }
  contains(id, what, seen = new Set()) {
    const s = this.get(id);
    if (!s?.split || seen.has(id)) return false;
    seen.add(id);
    return [s.split.backSrc, ...s.split.boxes.map((b) => b.src)].some((k) => k === what || this.contains(k, what, seen));
  }

  // Avisa a cada entrada cuando sale al aire o deja de verse: así arrancan y paran los vídeos.
  // Una lista colocada en el lienzo vertical se reproduce aunque no esté en el programa.
  syncAir() {
    this.vset = new Set(this.vOn ? this.layout.items.filter((i) => i.on && this.get(i.src)).map((i) => i.src) : []);
    const now = new Set();
    for (const id of [this.pgmId, this.trans?.to, ...this.vset, ...this.overlays.filter((l) => l.on).map((l) => l.id)]) this.family(id, now);
    const old = this.live;
    this.live = now;
    for (const id of now) if (!old.has(id)) this.get(id)?.onAir();
    for (const id of old) if (!now.has(id)) this.get(id)?.offAir();
  }
  // Entradas que alguien está viendo o a punto de ver: las demás pueden soltar memoria.
  wanted() {
    const out = new Set();
    for (const id of [this.pvwId, this.pgmId, this.trans?.from, this.trans?.to, this.trans?.over, this.ads.run?.list?.id, this.ads.run?.back?.id, ...this.vset, ...this.overlays.filter((l) => l.on).map((l) => l.id)]) this.family(id, out);
    // Un retardo sigue guardando lo que retrasa aunque nadie lo mire.
    for (const s of this.sources) if (s.type === 'retardo' && s.src) this.family(s.src, out);
    return out;
  }
  needed(id) { return this.wanted().has(id); }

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
  changed() { this.syncAir(); this.dispatchEvent(new Event('change')); }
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
    for (const x of this.sources) if (x.split) { for (const b of x.split.boxes) if (b.src === id) b.src = ''; if (x.split.backSrc === id) x.split.backSrc = ''; }
    if (this.stinger.src === id) this.stinger.src = '';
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

  cut(id = this.pvwId) {
    if (this.trans) this.finish();
    if (!id || id === this.pgmId) return;
    const old = this.pgmId;
    this.pgmId = id;
    if (this.pvwId === id) this.pvwId = old;
    this.syncAir();
    this.ads.check();
    this.changed();
  }

  // manual = true: la palanca controla el avance.
  go(type = this.style, id = this.pvwId, ms = this.duration, manual = false) {
    if (this.trans) this.finish();
    if (!id || id === this.pgmId) return false;
    this.trans = { type, from: this.pgmId, to: id, p: 0, start: performance.now(), ms: Math.max(50, ms), manual };
    const over = type === 'cortinilla' && this.get(this.stinger.src);
    if (over) {
      this.trans.over = over.id;
      // Una cortinilla de vídeo marca ella misma cuánto dura el cambio.
      if (over.type === 'lista') { if (over.duration && !manual) this.trans.ms = over.duration * 1000; over.wake(); over.seek(0); over.play(); }
    }
    this.syncAir();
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
    this.trans = null; this.release(); this.unstinger(t);
    this.syncAir();
    this.ads.check();
    this.changed();
  }
  finish() {
    const t = this.trans;
    this.trans = null; this.release(); this.unstinger(t);
    this.pgmId = t.to;
    if (this.pvwId === t.to) this.pvwId = t.from;
    this.changed();
  }
  unstinger(t) { const s = t.over && this.get(t.over); if (s?.type === 'lista') { s.pause(); s.seek(0); } }

  // Amplía a pantalla completa una de las entradas de la pantalla dividida, o vuelve a ella.
  expand(splitId, id = '') {
    const to = id && this.airId !== id ? id : splitId;
    const key = this.keys.find((k) => k.type === 'fusion');
    if (this.trans) this.finish();
    this.pvwId = to;
    return this.go('fusion', to, key?.ms || 800);
  }

  // Los lienzos auxiliares solo existen durante la transición.
  release() { for (const c of [this.a, this.b, this.va, this.vb]) c.width = c.height = 0; }

  toggleBlack() { this.black.on = !this.black.on; this.changed(); }
  toggleLayer(i, id) {
    const l = this.layers[i];
    if (l.on && l.id === id) l.on = false; else Object.assign(l, { id, on: true, level: l.on ? l.level : 0, since: performance.now() });
    this.changed();
  }

  hasPip(id) { return this.pips.some((l) => l.on && l.id === id); }
  togglePip(id) {
    const l = this.pips.find((x) => x.id === id);
    if (l) l.on = !l.on; else this.pips.push({ id, on: true, level: 0 });
    this.changed();
  }
  // Recuadro situado bajo un punto del programa (el de encima primero).
  pipAt(x, y) {
    const hit = this.pips.filter((l) => l.on).reverse().find((l) => { const r = pipRect(this.get(l.id).pip, this.w, this.h); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; });
    return hit ? this.get(hit.id) : null;
  }

  // Cuánto se oye en el aire cada entrada con "audio sigue al vídeo". Lo que está en las dos
  // escenas de una transición no baja de volumen.
  weights() {
    const w = new Map();
    const add = (id, v, how) => { for (const k of this.family(id)) w.set(k, how(w.get(k) || 0, v)); };
    const t = this.trans; const sum = (a, b) => Math.min(1, a + b);
    if (t) { add(t.from, 1 - t.p, sum); add(t.to, t.p, sum); if (t.over) add(t.over, 1, Math.max); } else add(this.pgmId, 1, Math.max);
    for (const l of this.overlays) if (l.level > 0) add(l.id, l.level, Math.max);
    return w;
  }
  air(id) { return this.weights().get(id) || 0; }

  // fill: color de fondo, o null para dejar ver lo que hay debajo. box: encuadre propio del lienzo vertical.
  scene(ctx, id, w, h, fill = '#000', box = null) {
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); }
    const s = this.get(id);
    if (!s) return;
    const was = s.box; // la misma entrada puede estar en varios recuadros anidados
    s.box = box;
    try { s.draw(ctx, w, h); } finally { s.box = was; }
  }

  // Un recuadro de una pantalla dividida, con su recorte, esquinas y borde.
  drawBox(ctx, b, w, h, alpha = 1) {
    const x = (b.x * w) / 100; const y = (b.y * h) / 100; const bw = Math.max(1, (b.w * w) / 100); const bh = Math.max(1, (b.h * h) / 100);
    const r = (Math.min(bw, bh) / 2) * (b.round / 100);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.save();
    ctx.beginPath(); if (r) ctx.roundRect(x, y, bw, bh, r); else ctx.rect(x, y, bw, bh);
    ctx.clip(); ctx.translate(x, y);
    this.scene(ctx, b.src, bw, bh, null, b);
    ctx.restore();
    if (b.border > 0.05) {
      const t = (b.border * Math.min(w, h)) / 720;
      ctx.lineWidth = t; ctx.strokeStyle = b.color;
      ctx.beginPath(); ctx.roundRect(x + t / 2, y + t / 2, Math.max(1, bw - t), Math.max(1, bh - t), Math.max(0, r - t / 2)); ctx.stroke();
    }
    ctx.restore();
  }
  // Una escena vista como lista de recuadros: una entrada normal es un único recuadro completo.
  parts(id, w, h, box) {
    const s = this.get(id);
    if (!s) return [];
    if (s.split && !s.scenic && !s.frozen) return boxesFor(s.split, w, h);
    return [{ ...FULL, src: id, ...(box ? { fit: box.fit, zoom: box.zoom, fx: box.fx, fy: box.fy } : {}) }];
  }
  drawBack(ctx, id, w, h, alpha = 1) {
    const s = this.get(id); if (!s?.split || s.scenic) return;
    ctx.save(); ctx.globalAlpha *= alpha;
    ctx.fillStyle = s.split.color; ctx.fillRect(0, 0, w, h);
    if (s.split.backSrc) this.scene(ctx, s.split.backSrc, w, h, null, { ...FULL, fit: 'llenar' });
    ctx.restore();
  }

  drawLayers(ctx, w, h, pips = true, layers = true) {
    if (pips) for (const l of this.pips) if (l.level > 0) drawPip(ctx, this.get(l.id), w, h, ease(l.level));
    if (layers) for (const l of this.layers) {
      const s = l.level > 0 && this.get(l.id);
      if (!s) continue;
      ctx.save();
      // Los títulos hacen su propia animación de entrada y salida; lo demás se funde.
      if (s.animated) { s.show = l.level; s.leaving = !l.on; } else ctx.globalAlpha = ease(l.level);
      if (s.layerPos !== 'completa') {
        const tall = h >= w;
        const k = Math.min(0.9, (s.layerSize / 100) * (tall ? 1.5 : 1)); const m = 0.03;
        const bh = baseHeight(w, h);
        const x = s.layerPos.includes('izq') ? w * m : w * (1 - k - m);
        const y = s.layerPos.includes('sup') ? h * (tall ? 0.07 : m) : (tall ? h * (this.layout.base / 100) : h * (1 - m)) - bh * k;
        ctx.translate(x, y); ctx.scale(k, k);
        s.draw(ctx, w, bh);
      } else s.draw(ctx, w, h);
      if (s.animated) { s.show = 1; s.leaving = false; }
      ctx.restore();
    }
  }

  onProgram(ctx, a, b, w, h, fill, box) {
    const t = this.trans;
    if (!t) { this.scene(ctx, this.pgmId, w, h, fill, box); return; }
    const p = t.manual ? t.p : ease(t.p);
    if (t.type === 'fusion') {
      const from = this.parts(t.from, w, h, box); const to = this.parts(t.to, w, h, box);
      if (canMerge(from, to)) {
        if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); }
        this.drawBack(ctx, t.from, w, h, this.get(t.to).split && !this.get(t.to).scenic ? 1 : 1 - p); this.drawBack(ctx, t.to, w, h, p);
        for (const i of mergePlan(from, to, p)) this.drawBox(ctx, i.box, w, h, i.alpha);
        return;
      }
    }
    for (const [c, id] of [[a, t.from], [b, t.to]]) {
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else if (!fill) c.getContext('2d').clearRect(0, 0, w, h);
      this.scene(c.getContext('2d'), id, w, h, fill, box);
    }
    drawTransition(ctx, t.type, a, b, t.type === 'cortinilla' ? t.p : p, w, h, { ...this.stinger, over: t.over && ((c) => this.scene(c, t.over, w, h, null)) });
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
    for (const l of this.overlays) l.level = Math.max(0, Math.min(1, l.level + (l.on ? dt : -dt) / ((this.get(l.id)?.fadeMs || 350) / 1000)));
    // Un título puede quitarse solo pasados unos segundos.
    this.layers.forEach((l, i) => { const hold = l.on && this.get(l.id)?.hold; if (hold && now - l.since > hold * 1000 + (this.get(l.id).fadeMs || 350)) this.toggleLayer(i, l.id); });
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
    const wanted = this.wanted(); const heard = this.weights();
    for (const s of this.sources) s.idle?.(!wanted.has(s.id), now);
    this.mixer.update((id) => heard.get(id) || 0, this.black.level);
    this.frames += 1;
    if (this.frames % 2 === 0) this.scene(this.vctx, this.pvwId, 960, 540);
    this.cost = this.cost * 0.95 + (performance.now() - now) * 0.05;
  }

  toJSON() {
    return {
      app: 'cabina', version: 1, inputs: this.sources.map((s) => s.toJSON()), pvw: this.pvwId,
      keys: this.keys.map((k) => ({ ...k })), stinger: { ...this.stinger }, ads: this.ads.toJSON(), vertical: structuredClone(this.layout), master: { db: this.mixer.master.db }
    };
  }
  async restore(data) {
    this.clear();
    const ids = [];
    // Cada entrada arranca por su cuenta: una cámara desconectada no bloquea el resto.
    const jobs = (data.inputs || []).map((cfg) => { const p = this.add(cfg).catch((e) => this.notify(e.message)); ids.push(cfg.id); return p; });
    this.pvwId = this.get(data.pvw) ? data.pvw : this.sources[0]?.id || null;
    this.keys = cleanKeys(data.keys || [{ type: data.style, ms: data.duration }]);
    this.stinger = cleanStinger(data.stinger);
    this.setLayout(data.vertical);
    Object.assign(this.ads, { armed: false, run: null, played: 0 }, data.ads);
    this.mixer.master.db = data.master?.db ?? 0;
    this.changed();
    await Promise.all(jobs);
  }
}
