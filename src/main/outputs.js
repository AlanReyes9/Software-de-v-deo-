// Grabación y emisión. Cada salida recibe WebM/Matroska del renderizador por stdin de FFmpeg.
// Emisión: un único codificador produce MPEG-TS y cada destino tiene su propio proceso de
// reenvío, de modo que si un destino se cae se reconecta solo sin afectar a los demás.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { recordArgs, bufferArgs, streamEncodeArgs, relayArgs, redact } from './ffmpeg-args.js';

const MAX_PENDING = 24 * 1024 * 1024;
const STALL_MS = 15000;

function waitExit(proc, ms) {
  return new Promise((resolve) => {
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) return resolve();
    const t = setTimeout(() => proc.kill('SIGKILL'), ms);
    const done = () => { clearTimeout(t); resolve(); };
    proc.once('close', done);
    proc.once('error', done);
  });
}

class Relay {
  constructor(ffmpeg, dest, onChange) {
    this.ffmpeg = ffmpeg;
    this.dest = dest;
    this.onChange = onChange;
    this.state = 'conectando';
    this.error = '';
    this.kbps = 0;
    this.retries = 0;
    this.stopped = false;
    this.secrets = [dest.url, dest.key];
    this.connect();
  }

  connect() {
    if (this.stopped) return;
    const proc = spawn(this.ffmpeg, relayArgs(this.dest.url), { windowsHide: true });
    this.proc = proc;
    this.lastSize = 0;
    this.lastAdvance = Date.now();
    proc.stdin.on('error', () => {});
    proc.stdout.on('data', (b) => this.onProgress(proc, String(b)));
    proc.stderr.on('data', (b) => {
      const line = redact(b, this.secrets).trim().split('\n').pop();
      if (line) this.error = line.slice(0, 300);
    });
    let ended = false;
    const end = (err) => {
      if (ended) return;
      ended = true;
      if (this.proc !== proc) return;
      this.proc = null;
      if (err) this.error = err.message;
      if (this.stopped) return;
      this.retries += 1;
      this.kbps = 0;
      this.set('reconectando');
      this.timer = setTimeout(() => this.connect(), Math.min(30000, 1000 * 2 ** Math.min(this.retries, 5)));
    };
    proc.on('error', end);
    proc.on('close', () => end());
  }

  onProgress(proc, text) {
    if (proc !== this.proc) return;
    const m = [...text.matchAll(/total_size=(\d+)/g)].pop();
    if (!m) return;
    const size = Number(m[1]);
    const now = Date.now();
    if (size > this.lastSize) {
      const dt = (now - this.lastAdvance) / 1000;
      if (dt > 0.2) { const k = ((size - this.lastSize) * 8) / 1000 / dt; this.kbps = Math.round(this.kbps ? this.kbps * 0.7 + k * 0.3 : k); }
      this.lastSize = size;
      this.lastAdvance = now;
      // Los primeros bytes son la cabecera; se exige algo más antes de darlo por conectado.
      if (size > 20000 && this.state !== 'en vivo') {
        this.retries = 0;
        this.error = '';
        this.told = now;
        this.set('en vivo');
      } else if (now - (this.told || 0) > 2000) { this.told = now; this.onChange(); } // el caudal a la vista se mantiene al día
    }
  }

  write(chunk) {
    const p = this.proc;
    if (!p || !p.stdin.writable) return;
    // Red demasiado lenta o conexión muerta: se corta y se reconecta, sin acumular memoria.
    if (p.stdin.writableLength > MAX_PENDING || Date.now() - this.lastAdvance > STALL_MS) {
      this.error = 'La red no admite el caudal de subida; reconectando';
      p.kill('SIGKILL');
      return;
    }
    p.stdin.write(chunk);
  }

  set(state) { this.state = state; this.onChange(); }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    const p = this.proc;
    if (p) { p.stdin.end(); await waitExit(p, 4000); }
    this.state = 'detenido';
  }

  info() {
    return { id: this.dest.id, name: this.dest.name, state: this.state, error: this.error, kbps: this.kbps, retries: this.retries };
  }
}

export class Outputs extends EventEmitter {
  constructor(ffmpeg) { super(); this.ffmpeg = ffmpeg; this.active = new Map(); }

  start(kind, opts) {
    if (this.active.has(kind)) throw new Error('Esa salida ya está activa');
    const args = opts.mode === 'file' ? recordArgs(opts, opts.file) : opts.mode === 'buffer' ? bufferArgs(opts, opts.dir) : streamEncodeArgs(opts);
    const proc = spawn(this.ffmpeg, args, { windowsHide: true });
    const out = { kind, proc, file: opts.file, startedAt: Date.now(), relays: [], stopping: false, log: '', failed: '' };
    this.active.set(kind, out);
    proc.stdin.on('error', () => {});
    proc.stderr.on('data', (b) => { out.log = (out.log + b).slice(-4000); });
    if (opts.mode === 'stream') {
      out.relays = opts.destinations.map((d) => new Relay(this.ffmpeg, d, () => this.report(kind)));
      proc.stdout.on('data', (chunk) => out.relays.forEach((r) => r.write(chunk)));
    } else proc.stdout.resume();
    const fail = (msg) => {
      if (out.stopping || this.active.get(kind) !== out) return;
      out.failed = msg;
      this.active.delete(kind);
      out.relays.forEach((r) => r.stop());
      this.emit('status', { kind, state: 'error', error: msg, file: out.file });
    };
    proc.on('error', (e) => fail(e.message));
    proc.on('close', (code) => fail(out.log.trim().split('\n').pop() || `FFmpeg terminó con código ${code}`));
    this.report(kind);
  }

  // Añade o quita un destino sin tocar a los demás.
  setDest(kind, dest, on) {
    const out = this.active.get(kind);
    if (!out || out.stopping) return 0;
    const old = out.relays.find((r) => r.dest.id === dest.id);
    out.relays = out.relays.filter((r) => r !== old);
    if (on) out.relays.push(new Relay(this.ffmpeg, dest, () => this.report(kind)));
    old?.stop();
    this.report(kind);
    return out.relays.length;
  }

  write(kind, chunk) {
    const out = this.active.get(kind);
    if (!out || !out.proc.stdin.writable) return;
    if (out.proc.stdin.writableLength > MAX_PENDING * 4) {
      // Quitar datos sueltos corrompería el contenedor: es preferible parar y avisar.
      out.log = 'El equipo no alcanza a codificar en tiempo real. Baja la resolución o usa la tarjeta gráfica.';
      out.proc.kill('SIGKILL');
      return;
    }
    out.proc.stdin.write(chunk);
  }

  async stop(kind) {
    const out = this.active.get(kind);
    if (!out) return null;
    if (out.stopping) return out.stopping;
    out.stopping = (async () => {
      out.proc.stdin.end();
      await waitExit(out.proc, 20000);
      await Promise.all(out.relays.map((r) => r.stop()));
      this.active.delete(kind);
      this.emit('status', { kind, state: 'detenido', file: out.file });
      return { file: out.file };
    })();
    return out.stopping;
  }

  report(kind) {
    // El primer aviso puede llegar mientras se construyen los reenvíos.
    const out = this.active.get(kind);
    if (!out || out.stopping) return;
    this.emit('status', {
      kind, state: 'activo', file: out.file, startedAt: out.startedAt,
      destinations: out.relays.map((r) => r.info())
    });
  }

  // La repetición trabaja en segundo plano: no cuenta como estar grabando o emitiendo.
  get busy() { return [...this.active.keys()].filter((k) => k !== 'buffer'); }
  tick() { for (const k of this.active.keys()) this.report(k); }
  stopAll() { return Promise.all([...this.active.keys()].map((k) => this.stop(k))); }
}
