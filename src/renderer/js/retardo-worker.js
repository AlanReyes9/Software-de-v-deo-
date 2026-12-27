// Guarda comprimida la imagen del retardo. Va en un hilo aparte: con la interfaz ocupada, los avisos del
// codificador llegaban tarde y el retardo se alargaba.
const KEY_EVERY = 1; // segundos entre fotogramas completos

async function pickCodec(width, height, framerate) {
  const bitrate = Math.round(width * height * framerate * 0.12);
  const base = { width, height, framerate, bitrate, latencyMode: 'realtime' };
  for (const c of [{ codec: 'avc1.42002a', hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } }, { codec: 'vp8' }, { codec: 'avc1.42002a', avc: { format: 'annexb' } }]) {
    const cfg = { ...base, ...c };
    const [e, d] = await Promise.all([VideoEncoder.isConfigSupported(cfg), VideoDecoder.isConfigSupported({ codec: c.codec, codedWidth: width, codedHeight: height })].map((p) => p.catch(() => null)));
    if (e?.supported && d?.supported) return cfg;
  }
  return null;
}

// Fila de fotogramas comprimidos que salen descomprimidos cuando les toca.
class DelayLine {
  constructor(cfg, onError) {
    this.cfg = cfg; this.onError = onError; this.queue = []; this.ready = []; this.lastKey = -Infinity; this.bytes = 0;
    this.enc = new VideoEncoder({ output: (chunk) => { this.queue.push(chunk); this.bytes += chunk.byteLength; }, error: (e) => this.fail(e) });
    this.enc.configure(cfg);
    this.dec = new VideoDecoder({ output: (f) => { if (this.closed) f.close(); else this.ready.push(f); }, error: (e) => this.fail(e) });
    this.dec.configure({ codec: cfg.codec, codedWidth: cfg.width, codedHeight: cfg.height, optimizeForLatency: true });
  }
  fail(e) { if (!this.closed) { this.close(); this.onError(e); } }
  push(f, now) {
    if (this.closed || this.enc.encodeQueueSize > 3) { f.close(); return; } // un equipo apurado pierde fotogramas, no memoria
    const keyFrame = now - this.lastKey >= KEY_EVERY * 1000; if (keyFrame) this.lastKey = now;
    this.enc.encode(f, { keyFrame }); f.close();
  }
  // Fotograma nuevo que corresponde a ese instante del pasado, si lo hay.
  at(time) {
    if (this.closed) return null;
    const t = time * 1000; let frame = null;
    while (this.queue.length && this.queue[0].timestamp <= t + 100000 && this.dec.decodeQueueSize < 8) { const c = this.queue.shift(); this.bytes -= c.byteLength; this.dec.decode(c); }
    while (this.ready.length && this.ready[0].timestamp <= t) { frame?.close(); frame = this.ready.shift(); }
    return frame;
  }
  // Al acortar la espera se salta al último fotograma completo anterior al nuevo instante.
  jump(time) {
    const i = this.queue.findLastIndex((c) => c.type === 'key' && c.timestamp <= time * 1000);
    if (i > 0) for (const c of this.queue.splice(0, i)) this.bytes -= c.byteLength;
  }
  close() {
    if (this.closed) return; this.closed = true;
    for (const c of [this.enc, this.dec]) if (c.state !== 'closed') c.close();
    this.ready.forEach((f) => f.close()); this.ready = []; this.queue = []; this.bytes = 0;
  }
}

let line = null;
onmessage = async ({ data: m }) => {
  if (m.size) {
    const cfg = await pickCodec(...m.size).catch(() => null);
    if (cfg) line = new DelayLine(cfg, (e) => postMessage({ error: e.message }));
    postMessage(cfg ? { ready: cfg.codec } : { none: true });
  } else if (m.jump !== undefined) line?.jump(m.jump);
  else if (m.frame) {
    if (!line) { m.frame.close(); return; }
    line.push(m.frame, m.now); const f = line.at(m.time);
    if (f) postMessage({ frame: f, bytes: line.bytes }, [f]);
  }
};
