// Reproductor de muestras que llegan por red (NDI) y toma de muestras del programa.
class Player extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 96000; // 2 s
    this.buf = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0; this.r = 0; this.rate = 48000; this.on = false;
    this.live = true;
    this.port.onmessage = ({ data }) => {
      if (!data) { this.live = false; return; }
      this.rate = data.rate;
      const ch = data.ch.map((b) => new Float32Array(b)); const n = ch[0].length;
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) this.buf[c][(this.w + i) % this.size] = ch[c][i];
      this.w += n;
      if (this.w - this.r > this.rate * 0.35) this.r = this.w - this.rate * 0.08; // demasiado retraso: se recupera
    };
  }
  process(_in, [out]) {
    const n = out[0].length; const target = this.rate * 0.08;
    if (!this.on && this.w - this.r >= target) this.on = true;
    if (!this.on) return this.live;
    // El reloj del emisor nunca coincide con el nuestro: se corrige la velocidad un 0,5 % como mucho.
    const fix = Math.max(-0.005, Math.min(0.005, ((this.w - this.r - target) / this.rate) * 0.05));
    const step = (this.rate / sampleRate) * (1 + fix);
    for (let i = 0; i < n; i++) {
      if (this.w - this.r < 2) { this.on = false; break; }
      const k = Math.floor(this.r); const f = this.r - k;
      for (let c = 0; c < out.length; c++) { const b = this.buf[c]; out[c][i] = b[k % this.size] * (1 - f) + b[(k + 1) % this.size] * f; }
      this.r += step;
    }
    return this.live;
  }
}

class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.b = new Float32Array(2048); this.live = true; this.port.onmessage = () => { this.live = false; }; }
  process([input]) {
    const len = input[0]?.length || 128;
    for (let c = 0; c < 2; c++) { const s = input[c] || input[0]; if (s) this.b.set(s, c * 1024 + this.n); }
    this.n += len;
    if (this.n >= 1024) { this.port.postMessage(this.b.buffer, [this.b.buffer]); this.b = new Float32Array(2048); this.n = 0; }
    return this.live;
  }
}
registerProcessor('pcm-player', Player);
registerProcessor('pcm-tap', Tap);
