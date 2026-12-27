// Presentaciones: cada página del PDF es una diapositiva. Los archivos de PowerPoint se convierten antes a PDF.
let lib = null;
const pdfjs = () => (lib ??= import('/pdfjs/build/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs'; return m; }));

export async function openPdf(url) {
  const [m, r] = await Promise.all([pdfjs(), fetch(url)]);
  if (!r.ok) throw new Error('No se encuentra el archivo');
  const data = new Uint8Array(await r.arrayBuffer());
  const task = m.getDocument({ data, cMapUrl: '/pdfjs/cmaps/', standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/', verbosity: 0 });
  try { return await task.promise; } catch (e) { throw new Error(e.name === 'PasswordException' ? 'El PDF tiene contraseña' : 'No se puede leer la presentación', { cause: e }); }
}
export async function drawPage(doc, n, w, h) {
  const page = await doc.getPage(n + 1); const v = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(w / v.width, h / v.height) });
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(viewport.width)), height: Math.max(1, Math.round(viewport.height)) });
  await page.render({ canvas: c, viewport }).promise;
  page.cleanup();
  return c;
}

export function slideSource({ Source, place, card, mediaUrl }) {
  return class Slides extends Source {
    constructor(e, c) { super(e, c); this.path = c.path || ''; this.url = c.url || ''; this.index = Math.max(0, Math.floor(c.index) || 0); this.fade = Math.min(3000, Math.max(0, Number(c.fade ?? 400) || 0)); this.count = 0; this.pages = new Map(); }
    async start(again = false) {
      this.stopDoc(); this.error = ''; const job = (this.job = {});
      this.status = /\.pdf$/i.test(this.path) || !this.path ? 'Abriendo…' : 'Convirtiendo la presentación. La primera vez puede tardar un minuto…';
      try {
        if (!this.url && !window.cabina) throw new Error('Las presentaciones requieren la aplicación de escritorio');
        const url = this.url || mediaUrl(await window.cabina.slidesOpen(this.path, again));
        const doc = await openPdf(url);
        if (job !== this.job || this.dead) { doc.loadingTask.destroy(); return; }
        this.doc = doc; this.count = doc.numPages; this.index = Math.min(this.index, this.count - 1); this.from = undefined; this.page(this.index); this.page(this.index + 1);
      } catch (e) { if (job === this.job) this.error = String(e.message).replace(/^.*Error: /, ''); }
    }
    // Se guardan la diapositiva actual y las de al lado, ya dibujadas, para que el cambio sea inmediato.
    page(i) {
      if (!this.doc || i < 0 || i >= this.count) return null;
      let p = this.pages.get(i);
      if (!p) {
        p = { c: null }; this.pages.set(i, p); const { doc } = this;
        const k = this.engine.h >= 1080 ? 1920 : 1600;
        this.work = Promise.resolve(this.work).then(async () => { if (this.pages.get(i) === p && doc === this.doc) p.c = await drawPage(doc, i, k, (k * 9) / 16); }).catch(() => { p.bad = true; });
      }
      return p;
    }
    get title() { return this.count ? `${this.index + 1} de ${this.count}` : '–'; }
    jump(i) {
      i = Math.min(this.count - 1, Math.max(0, Math.floor(i)));
      if (!this.doc || i === this.index) return;
      this.from = this.index; this.index = i; this.at = null;
      const keep = new Set([this.from, i - 1, i, i + 1]);
      for (const k of this.pages.keys()) if (!keep.has(k)) this.pages.delete(k);
      this.page(i); this.page(i + 1); this.page(i - 1);
      this.engine.changed();
    }
    go(d) { this.jump(this.index + d); }
    paint(ctx, w, h) {
      if (!this.doc) { card(ctx, w, h, this.name, this.status); return; }
      const cur = this.page(this.index); const old = this.from === undefined ? null : this.pages.get(this.from);
      if (cur.bad) { card(ctx, w, h, this.name, `No se puede mostrar la diapositiva ${this.index + 1}`); return; }
      // La nueva entra cuando ya está dibujada; hasta entonces sigue la anterior.
      if (cur.c) this.at ??= performance.now();
      const p = !cur.c ? 0 : !old?.c || !this.fade ? 1 : Math.min(1, (performance.now() - this.at) / this.fade);
      if (p < 1 && old?.c) place(ctx, old.c, old.c.width, old.c.height, w, h, this);
      if (p > 0 && cur.c) { ctx.save(); ctx.globalAlpha *= p; place(ctx, cur.c, cur.c.width, cur.c.height, w, h, this); ctx.restore(); }
      if (!cur.c && !old?.c) card(ctx, w, h, this.name, 'Preparando la diapositiva…');
      if (p >= 1) this.from = undefined;
    }
    stopDoc() { this.job = null; this.doc?.loadingTask.destroy(); this.doc = null; this.pages.clear(); }
    stop() { super.stop(); this.stopDoc(); }
    toJSON() { return { ...this.base(), path: this.path, index: this.index, fade: this.fade }; }
  };
}
