// Enlace con el proceso NDI.
export class Ndi {
  constructor(engine) {
    this.engine = engine; this.port = null; this.asks = new Map(); this.n = 0; this.busy = {}; this.out = '';
    window.addEventListener('message', (e) => {
      if (e.source !== window || e.data !== 'ndi-port') return;
      this.connect(e.ports[0]);
    });
  }
  connect(port) {
    this.port?.close();
    this.port = port; this.busy = {}; this.error = '';
    port.onmessage = ({ data }) => this.on(data);
    // Tras un reinicio del proceso se vuelven a abrir las entradas y salidas.
    for (const s of this.engine.sources) if (s.type === 'ndi') s.request();
    if (this.out) this.apply();
  }
  async ensure() {
    if (this.port) return;
    if (!window.cabina) throw new Error('NDI requiere la aplicación de escritorio');
    this.starting ??= new Promise((ok, no) => {
      const t0 = Date.now();
      window.cabina.ndiStart().catch(no);
      const i = setInterval(() => { if (this.port) { clearInterval(i); ok(); } else if (Date.now() - t0 > 8000) { clearInterval(i); no(new Error('NDI no pudo iniciarse')); } }, 30);
    }).finally(() => { this.starting = null; });
    await this.starting;
  }
  send(m) { this.port?.postMessage(m); }

  on(m) {
    if (m.t === 'sources') { this.asks.get(m.n)?.(m.list); this.asks.delete(m.n); return; }
    if (m.t === 'sent') { this.busy[m.key] = false; return; }
    if (m.t === 'fatal') { this.error = m.error; this.engine.notify(`NDI: ${m.error}`); }
    const s = this.engine.get(m.id);
    if (m.t === 'video') { s?.video?.(m); this.send({ t: 'ack', id: m.id }); } else if (m.t === 'audio') s?.pcm?.(m);
    else if (m.t === 'lost' && s) { s.lost = true; this.engine.changed(); } else if (m.t === 'error') this.engine.notify(`NDI: ${m.error}`);
  }
  async sources() {
    await this.ensure();
    if (this.error) throw new Error(this.error);
    const n = ++this.n;
    return new Promise((ok, no) => { this.asks.set(n, ok); this.send({ t: 'sources', n }); setTimeout(() => { if (this.asks.delete(n)) no(new Error('NDI no responde')); }, 5000); });
  }

  // Avisa a las cámaras NDI de si están al aire o en previa (luz de aviso).
  tally() {
    for (const s of this.engine.sources) {
      if (s.type !== 'ndi') continue;
      const onProgram = this.engine.airId === s.id || this.engine.onOverlay(s.id); const onPreview = this.engine.pvwId === s.id;
      const key = `${onProgram}${onPreview}`;
      if (s.tallyKey !== key) { s.tallyKey = key; this.send({ t: 'tally', id: s.id, onProgram, onPreview }); }
    }
  }

  // which: '', 'H', 'V' o 'HV'
  async setOutput(which, name) {
    if (which === this.out && name === this.name) return;
    this.out = which; this.name = name;
    if (this.port) await this.apply(); else if (which) await this.ensure(); // al conectar se aplica solo
  }
  async apply() {
    const { out: which, name } = this; const job = (this.job = {});
    this.send({ t: 'sender', key: 'H', name: which.includes('H') ? name : '' });
    this.send({ t: 'sender', key: 'V', name: which.includes('V') ? `${name} vertical` : '' });
    this.tap?.port.postMessage(0); this.tap?.disconnect(); this.tap = null;
    if (!which) return;
    const { mixer } = this.engine;
    await mixer.worklets();
    if (job !== this.job) return;
    this.tap = new AudioWorkletNode(mixer.ctx, 'pcm-tap', { numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    mixer.black.connect(this.tap);
    this.tap.connect(mixer.silent); // sin destino, el navegador no lo ejecutaría
    this.tap.port.onmessage = (e) => this.send({ t: 'pcm', data: e.data, samples: 1024, rate: mixer.ctx.sampleRate });
  }
  async frame(key, canvas, now) {
    if (!this.port || !this.out.includes(key) || this.busy[key]) return;
    this.busy[key] = true;
    const f = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) });
    try {
      const w = canvas.width; const h = canvas.height; const data = new ArrayBuffer(w * h * 4);
      await f.copyTo(data, { format: 'RGBA', layout: [{ offset: 0, stride: w * 4 }] });
      this.send({ t: 'frame', key, w, h, fps: this.engine.fps, data });
    } catch (e) { this.busy[key] = false; if (!this.warned) { this.warned = true; this.engine.notify(`Salida NDI: ${e.message}`); } } finally { f.close(); }
  }
}
