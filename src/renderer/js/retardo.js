// Retardo de vídeo: otra entrada, o el programa entero, tal como estaba hace unos segundos.
// La espera se guarda comprimida: en bruto, 10 segundos ocuparían más de 1 GB.
export const DELAY = { min: 1, max: 120 };
export const cleanSeconds = (v) => Math.min(DELAY.max, Math.max(DELAY.min, Math.round((Number(v) || 5) * 10) / 10));

export function delaySource({ Source, place, card }) {
  return class Delay extends Source {
    constructor(e, c) { super(e, c); this.src = String(c.src || ''); this.seconds = cleanSeconds(c.seconds); this.taps = new Set(); } // src vacío: el programa
    async start() {
      this.reset(); this.error = '';
      if (!window.VideoEncoder) { this.error = 'Este equipo no puede guardar el retardo'; return; }
      const { mixer, fps } = this.engine; const h = Math.min(720, this.engine.h); const w = Math.round((h * 16) / 9 / 2) * 2;
      this.input = new GainNode(mixer.ctx); this.soundLine();
      this.view = Object.assign(document.createElement('canvas'), { width: w, height: h }); this.vx = this.view.getContext('2d', { alpha: false });
      const work = (this.work = new Worker('/js/retardo-worker.js'));
      work.postMessage({ size: [w, h, fps] });
      work.onmessage = ({ data: m }) => {
        if (work !== this.work) { m.frame?.close(); return; }
        if (m.frame) { this.frame?.close(); this.frame = m.frame; this.bytes = m.bytes; } else if (m.ready) this.codec = m.ready;
        else if (m.none) { this.reset(); this.error = 'Este equipo no puede guardar el retardo'; this.engine.changed(); } else { this.engine.notify(`${this.name}: ${m.error}`); this.reset(); setTimeout(() => { if (!this.dead) this.start(); }, 1000); }
      };
    }
    soundLine() {
      const { ctx } = this.engine.mixer; const old = this.wait;
      this.wait = new DelayNode(ctx, { delayTime: this.seconds, maxDelayTime: Math.min(179, this.seconds + 0.1) });
      if (old) this.input.disconnect(old);
      this.engine.mixer.add(this.id, this.input.connect(this.wait), this.audio);
    }
    set(seconds) {
      const s = cleanSeconds(seconds); if (s === this.seconds) return;
      this.seconds = s; if (!this.input) return;
      this.soundLine(); this.work?.postMessage({ jump: performance.now() - s * 1000 }); this.engine.changed();
    }
    use(src) { this.src = src; this.start().then(() => this.engine.changed()); }
    // Segundos que faltan para tener guardada toda la espera.
    get filling() { return Math.max(0, this.seconds - (performance.now() - (this.first ?? performance.now())) / 1000); }
    // Se llama una vez por fotograma: el retardo tiene que seguir guardando aunque nadie lo mire.
    idle(unused, now) {
      if (!this.codec) return;
      if (this.src && !this.engine.get(this.src)) { this.gone = true; return; }
      this.gone = false;
      const { width: w, height: h } = this.view;
      if (this.src) this.engine.scene(this.vx, this.src, w, h); else this.vx.drawImage(this.engine.program, 0, 0, w, h);
      this.first ??= now; const frame = new VideoFrame(this.view, { timestamp: Math.round(now * 1000) });
      this.work.postMessage({ frame, now, time: now - this.seconds * 1000 }, [frame]);
      if (this.engine.frames % 10 === 0) this.listen();
    }
    // Sonido de lo que se retrasa. Nunca se incluye a sí mismo ni a otros retardos: sería un eco sin fin.
    listen() {
      const { mixer, sources } = this.engine; const want = new Set(); const only = this.src && this.engine.family(this.src);
      for (const s of sources) { const ch = s.type !== 'retardo' && mixer.channels.get(s.id); if (ch && (!only || only.has(s.id))) want.add(this.src ? ch.fader : ch.gate); }
      for (const n of this.taps) if (!want.has(n)) { try { n.disconnect(this.input); } catch { /* ya no existe */ } this.taps.delete(n); }
      for (const n of want) if (!this.taps.has(n)) { n.connect(this.input); this.taps.add(n); }
    }
    paint(ctx, w, h) {
      const f = this.frame;
      if (this.gone) card(ctx, w, h, this.name, 'La entrada que retrasaba ya no existe: elige otra en sus ajustes');
      else if (f) place(ctx, f, f.displayWidth, f.displayHeight, w, h, this);
      else card(ctx, w, h, this.name, this.codec ? `Guardando: se verá en ${Math.ceil(this.filling)} s` : 'Preparando…');
    }
    reset() {
      this.work?.terminate(); this.work = null; this.codec = ''; this.first = null; this.bytes = 0; this.frame?.close(); this.frame = null; this.view = null;
      for (const n of this.taps) { try { n.disconnect(this.input); } catch { /* ya no existe */ } } this.taps.clear();
      super.stop(); this.wait = null; this.input = null;
    }
    stop() { this.reset(); }
    toJSON() { return { ...this.base(), src: this.src, seconds: this.seconds }; }
  };
}
