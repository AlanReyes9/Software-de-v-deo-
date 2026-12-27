// Entradas añadidas aparte: señal de red, pase de fotos y chat en pantalla.
import { DH, DW, FONT } from './titulos.js';

// Datos que necesita el navegador para abrir un MP4 por partes: el códec sale del propio encabezado.
export function mimeOf(b) {
  const find = (t) => { const c = [...t].map((x) => x.charCodeAt(0)); for (let i = 0; i < b.length - 8; i++) if (c.every((v, k) => b[i + k] === v)) return i; return -1; };
  const v = find('avcC'); const a = find('mp4a');
  const hex = (n) => n.toString(16).padStart(2, '0');
  const list = [v >= 0 && `avc1.${hex(b[v + 5])}${hex(b[v + 6])}${hex(b[v + 7])}`, a >= 0 && 'mp4a.40.2'].filter(Boolean);
  return list.length ? `video/mp4; codecs="${list.join(', ')}"` : '';
}
const join = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
const hasMoof = (b) => { for (let i = 4; i < b.length - 4; i++) if (b[i] === 109 && b[i + 1] === 111 && b[i + 2] === 111 && b[i + 3] === 102) return true; return false; };

// Reproduce el flujo que entrega FFmpeg, siempre pegado al directo.
export class FlowPlayer {
  constructor(url, el, on) { Object.assign(this, { url, el, on, quit: new AbortController() }); this.run(); }
  async run() {
    while (!this.dead) {
      try { await this.play(); } catch (e) { if (!this.dead) console.debug('flujo', e.message); }
      if (this.dead) return;
      this.on(false);
      await new Promise((r) => { setTimeout(r, 1500); });
    }
  }
  async play() {
    const r = await fetch(this.url, { signal: this.quit.signal });
    if (!r.ok) return;
    const read = r.body.getReader(); const { el } = this;
    let head = new Uint8Array(0);
    while (!hasMoof(head)) { const { value, done } = await read.read(); if (done) return; head = join(head, value); if (head.length > 4e6) throw new Error('formato desconocido'); }
    const mime = mimeOf(head);
    if (!mime || !MediaSource.isTypeSupported(mime)) throw new Error(`no se admite ${mime}`);
    const ms = new MediaSource(); const src = URL.createObjectURL(ms);
    el.src = src;
    try {
      await new Promise((ok) => { ms.addEventListener('sourceopen', ok, { once: true }); });
      const sb = ms.addSourceBuffer(mime);
      const put = (fn) => new Promise((ok, no) => { sb.addEventListener('updateend', ok, { once: true }); sb.addEventListener('error', () => no(new Error('datos dañados')), { once: true }); fn(); });
      await put(() => sb.appendBuffer(head));
      el.play().catch(() => {}); this.on(true);
      while (!this.dead) {
        const { value, done } = await read.read(); if (done) return;
        await put(() => sb.appendBuffer(value));
        const b = sb.buffered; if (!b.length) continue;
        const end = b.end(b.length - 1); const lag = end - el.currentTime;
        if (el.currentTime < b.start(b.length - 1) || lag > 3) el.currentTime = Math.max(b.start(b.length - 1), end - 0.6); // recupera el directo
        else el.playbackRate = lag > 1.2 ? 1.08 : 1;
        if (el.currentTime - b.start(0) > 20) await put(() => sb.remove(0, el.currentTime - 8));
      }
    } finally { read.cancel().catch(() => {}); URL.revokeObjectURL(src); }
  }
  stop() { this.dead = true; this.quit.abort(); this.el.pause(); this.el.removeAttribute('src'); this.el.load(); }
}

export function extraSources({ Source, place, card, mediaUrl }) {
  class Flow extends Source {
    constructor(e, c) { super(e, { ...c, fit: c.fit || 'ajustar' }); Object.assign(this, { address: c.address || '', listen: ['rtmp', 'srt'].includes(c.listen) ? c.listen : '', port: c.port || (c.listen === 'srt' ? 9000 : 1935) }); }
    async start() {
      this.close(); this.error = '';
      if (!window.cabina) { this.error = 'Las señales de red requieren la aplicación de escritorio'; return; }
      try { await window.cabina.flowOpen(this.id, { address: this.address, listen: this.listen, port: this.port }); } catch (e) { this.error = String(e.message).replace(/^.*Error: /, ''); return; }
      if (this.dead) { window.cabina.flowClose(this.id); return; }
      const { mixer } = this.engine;
      this.el = Object.assign(document.createElement('video'), { playsInline: true });
      mixer.add(this.id, mixer.ctx.createMediaElementSource(this.el), this.audio);
      this.player = new FlowPlayer(`/flujo?i=${this.id}`, this.el, (on) => { if (this.on !== on) { this.on = on; this.engine.changed(); } });
    }
    close() { this.player?.stop(); this.player = null; this.on = false; this.el = null; super.stop(); }
    stop() { this.close(); window.cabina?.flowClose(this.id); }
    paint(ctx, w, h) {
      if (this.on && this.el?.readyState >= 2) place(ctx, this.el, this.el.videoWidth, this.el.videoHeight, w, h, this);
      else card(ctx, w, h, this.name, this.listen ? `Esperando la señal en el puerto ${this.port}` : 'Conectando con la señal…');
    }
    toJSON() { const { address, listen, port } = this; return { ...this.base(), address, listen, port }; }
  }

  const FADE = 800;
  class Photos extends Source {
    constructor(e, c) {
      super(e, c);
      this.items = (c.items || []).map((i) => ({ name: i.name, path: i.path, url: i.url || mediaUrl(i.path) }));
      this.seconds = Math.min(600, Math.max(1, Number(c.seconds) || 5)); this.move = c.move ?? true;
      this.index = 0; this.at = performance.now(); this.cache = new Map();
    }
    get transparent() { return true; }
    img(i) {
      const it = this.items[(i + this.items.length) % this.items.length]; if (!it) return null;
      let r = this.cache.get(it.url);
      if (!r) {
        r = { img: null }; this.cache.set(it.url, r);
        // Solo se guardan la foto actual y las vecinas, al tamaño que hace falta.
        while (this.cache.size > 3) { const [k, old] = this.cache.entries().next().value; this.cache.delete(k); old.img?.close?.(); }
        const el = new Image(); el.src = it.url;
        el.decode().then(async () => { const k = Math.min(1, 1920 / Math.max(el.naturalWidth, el.naturalHeight)); r.img = await createImageBitmap(el, { resizeWidth: Math.max(1, Math.round(el.naturalWidth * k)), resizeHeight: Math.max(1, Math.round(el.naturalHeight * k)), resizeQuality: 'high' }); }).catch(() => { r.bad = true; });
      }
      return r;
    }
    go(d) { if (this.items.length) { this.from = this.index; this.index = (this.index + d + this.items.length) % this.items.length; this.at = performance.now(); } }
    onAir() { this.at = performance.now(); }
    paint(ctx, w, h) {
      if (!this.items.length) { card(ctx, w, h, this.name, 'Añade fotos en los ajustes de la entrada'); return; }
      const now = performance.now(); const cur = this.img(this.index);
      if (this.items.length > 1 && now - this.at > this.seconds * 1000 && (cur.img || cur.bad)) { const n = this.img(this.index + 1); if (n.img || n.bad) { this.go(1); } }
      const t = (now - this.at) / 1000; const p = Math.min(1, (t * 1000) / FADE);
      const one = (r, sec, a) => {
        if (!r?.img) return;
        ctx.save(); ctx.globalAlpha *= a;
        // Acercamiento lento, para que una foto fija no parezca una señal congelada.
        if (this.move) { ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); const k = 1 + 0.06 * Math.min(1, sec / this.seconds); ctx.translate(w / 2, h / 2); ctx.scale(k, k); ctx.translate(-w / 2, -h / 2); }
        place(ctx, r.img, r.img.width, r.img.height, w, h, this); ctx.restore();
      };
      const now2 = this.img(this.index);
      if (p < 1 && this.from !== undefined && this.from !== this.index) one(this.img(this.from), this.seconds, 1);
      one(now2, t, this.from === undefined ? 1 : p);
    }
    stop() { super.stop(); this.cache.forEach((r) => r.img?.close?.()); this.cache.clear(); }
    toJSON() { return { ...this.base(), items: this.items.map(({ name, path }) => ({ name, path })), seconds: this.seconds, move: this.move }; }
  }

  // Lista de los últimos comentarios, para dejarla fija en pantalla.
  class ChatFeed extends Source {
    constructor(e, c) {
      super(e, c);
      Object.assign(this, { max: Math.min(12, Math.max(1, c.max || 5)), size: Math.min(60, Math.max(14, c.size || 24)), side: c.side === 'der' ? 'der' : 'izq', only: c.only === 'destacados' ? 'destacados' : 'todos', color: c.color || '#8fc1ee', back: c.back ?? 70 });
    }
    get transparent() { return true; }
    list() { return (this.engine.comments || []).filter((m) => this.only === 'todos' || m.star).slice(-this.max); }
    paint(ctx, w, h) {
      const tall = h >= w; const k = tall ? w / 720 : h / DH; const W = tall ? 720 : DW; const H = h / k;
      const cw = tall ? 600 : 400; const x = this.side === 'der' ? W - cw - 40 : 40; const s = this.size; const pad = s * 0.55;
      let y = H * (tall ? 0.78 : 0.93); const now = performance.now();
      const list = this.list();
      if (!list.length && this.engine.pvwId === this.id && this.engine.airId !== this.id) { card(ctx, w, h, this.name, 'Aquí irán apareciendo los comentarios'); return; }
      ctx.save(); ctx.scale(k, k); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      const alpha = ctx.globalAlpha;
      for (const m of list.reverse()) {
        ctx.font = `450 ${s}px ${FONT}`;
        if (m.wrapped?.key !== `${s}|${cw}`) {
          const lines = []; let l = '';
          for (const word of m.text.split(' ')) { const n = l ? `${l} ${word}` : word; if (ctx.measureText(n).width <= cw - pad * 2) l = n; else { if (l) lines.push(l); l = word; while (ctx.measureText(l).width > cw - pad * 2 && l.length > 1) l = l.slice(0, -1); } }
          if (l) lines.push(l);
          m.wrapped = { key: `${s}|${cw}`, lines: lines.slice(0, 4) };
        }
        const { lines } = m.wrapped; const bh = pad * 1.6 + s * 0.85 + lines.length * s * 1.25;
        y -= bh + 8; if (y < 20) break;
        m.shown ??= now; const p = Math.min(1, (now - m.shown) / 300);
        ctx.globalAlpha = (alpha * p * this.back) / 100; ctx.fillStyle = '#10151c'; ctx.beginPath(); ctx.roundRect(x, y, cw, bh, 6); ctx.fill();
        ctx.globalAlpha = alpha * p; ctx.fillStyle = this.color; ctx.font = `650 ${s * 0.8}px ${FONT}`; ctx.fillText(m.name, x + pad, y + pad * 0.8 + s * 0.7, cw - pad * 2);
        ctx.fillStyle = '#fff'; ctx.font = `450 ${s}px ${FONT}`; lines.forEach((l, i) => ctx.fillText(l, x + pad, y + pad * 0.8 + s * 0.85 + (i + 0.95) * s * 1.25));
      }
      ctx.restore();
    }
    toJSON() { const { max, size, side, only, color, back } = this; return { ...this.base(), max, size, side, only, color, back }; }
  }
  return { flujo: Flow, fotos: Photos, chat: ChatFeed };
}
