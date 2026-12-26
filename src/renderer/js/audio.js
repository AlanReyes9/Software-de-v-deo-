export const DB_MIN = -60;
export const DB_MAX = 6;
export const dbToGain = (db) => (db <= DB_MIN ? 0 : 10 ** (db / 20));
export const gainToDb = (g) => (g <= 0 ? -Infinity : 20 * Math.log10(g));

class Meter {
  constructor(ctx, node) {
    const split = ctx.createChannelSplitter(2);
    // Fuerza estéreo para que un micrófono mono marque en ambos lados.
    this.up = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
    node.connect(this.up).connect(split);
    this.taps = [0, 1].map((ch) => {
      const a = new AnalyserNode(ctx, { fftSize: 2048 });
      split.connect(a, ch);
      return a;
    });
    this.buf = new Float32Array(2048);
    this.level = [DB_MIN, DB_MIN];
  }

  read(dt) {
    this.taps.forEach((a, ch) => {
      a.getFloatTimeDomainData(this.buf);
      let peak = 0;
      for (let i = 0; i < this.buf.length; i++) { const v = Math.abs(this.buf[i]); if (v > peak) peak = v; }
      this.level[ch] = Math.max(DB_MIN, gainToDb(peak), this.level[ch] - 30 * dt);
    });
    return this.level;
  }
  close() { this.up.disconnect(); }
}

export class Mixer {
  constructor() {
    this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    const c = this.ctx;
    this.bus = c.createGain();
    this.fader = c.createGain();
    this.limiter = new DynamicsCompressorNode(c, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.2 });
    this.black = c.createGain(); // sigue al fundido a negro
    this.dest = c.createMediaStreamDestination();
    this.phones = c.createGain(); // solo escucha local, nunca sale al aire
    this.phones.gain.value = 0;
    this.solo = c.createGain();
    this.bus.connect(this.fader).connect(this.limiter).connect(this.black).connect(this.dest);
    this.black.connect(this.phones).connect(c.destination);
    this.solo.connect(c.destination);
    // Una fuente silenciosa constante evita que la pista de audio se quede sin muestras.
    const keep = new ConstantSourceNode(c, { offset: 0 });
    keep.connect(this.bus);
    keep.start();
    this.meter = new Meter(c, this.black);
    this.master = { db: 0, mute: false, listen: false };
    this.channels = new Map();
    this.returns = new Map();
    this.silent = c.createGain(); this.silent.gain.value = 0;
    this.silent.connect(c.destination);
  }

  worklets() { return (this.loading ??= this.ctx.audioWorklet.addModule('/js/pcm-worklet.js')); }

  // Mezcla de programa sin el canal indicado: es lo que oye un invitado, para que no se escuche a sí mismo.
  addReturn(id) {
    this.removeReturn(id);
    const c = this.ctx;
    const input = c.createGain();
    const limiter = new DynamicsCompressorNode(c, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.2 });
    const dest = c.createMediaStreamDestination();
    input.connect(limiter).connect(dest);
    for (const [k, ch] of this.channels) if (k !== id) ch.gate.connect(input);
    this.returns.set(id, { input, dest });
    return dest.stream.getAudioTracks()[0];
  }
  removeReturn(id) {
    const r = this.returns.get(id);
    if (!r) return;
    for (const [k, ch] of this.channels) if (k !== id) ch.gate.disconnect(r.input);
    r.input.disconnect();
    this.returns.delete(id);
  }

  add(id, node, state) {
    this.remove(id);
    const c = this.ctx;
    const fader = c.createGain();
    const gate = c.createGain();
    const pfl = c.createGain();
    gate.gain.value = 0;
    pfl.gain.value = 0;
    node.connect(fader);
    fader.connect(gate).connect(this.bus);
    fader.connect(pfl).connect(this.solo);
    for (const [k, r] of this.returns) if (k !== id) gate.connect(r.input);
    this.channels.set(id, { node, fader, gate, pfl, state, meter: new Meter(c, fader) });
  }

  remove(id) {
    const ch = this.channels.get(id);
    if (!ch) return;
    ch.node.disconnect(); ch.fader.disconnect(); ch.gate.disconnect(); ch.pfl.disconnect(); ch.meter.close();
    this.channels.delete(id);
  }

  // air(id) devuelve cuánto está en el aire cada entrada (0-1); black, la opacidad del negro.
  update(air, black) {
    const t = this.ctx.currentTime;
    const set = (param, v) => param.setTargetAtTime(v, t, 0.012);
    let anySolo = false;
    for (const [id, ch] of this.channels) {
      const s = ch.state;
      set(ch.fader.gain, dbToGain(s.db));
      set(ch.gate.gain, s.mute ? 0 : s.afv ? air(id) : 1);
      set(ch.pfl.gain, s.solo ? 1 : 0);
      if (s.solo) anySolo = true;
    }
    const level = this.master.mute ? 0 : dbToGain(this.master.db);
    set(this.fader.gain, level);
    for (const r of this.returns.values()) set(r.input.gain, level * (1 - black));
    set(this.black.gain, 1 - black);
    set(this.phones.gain, this.master.listen && !anySolo ? 1 : 0);
  }
}
