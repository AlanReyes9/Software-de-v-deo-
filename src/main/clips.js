// Clips: repetición instantánea a partir de los últimos segundos, y recorte/exportación.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { concatArgs, clipArgs, safeFileName, stamp } from './ffmpeg-args.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Clips {
  constructor(ffmpeg, bufferDir, getFolder) {
    this.ffmpeg = ffmpeg; this.dir = bufferDir; this.getFolder = getFolder; this.keep = 0; this.saving = 0;
    setInterval(() => this.prune(), 5000).unref();
  }
  get folder() { return path.join(this.getFolder(), 'Clips'); }

  reset(seconds) {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.keep = seconds;
  }
  segments() { try { return fs.readdirSync(this.dir).filter((f) => /^seg_\d+\.ts$/.test(f)).sort(); } catch { return []; } }
  prune() {
    if (this.saving || !this.keep) return;
    for (const f of this.segments().slice(0, -(this.keep + 5))) fs.rm(path.join(this.dir, f), { force: true }, () => {});
  }

  run(args) {
    return new Promise((resolve, reject) => {
      const p = spawn(this.ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let log = '';
      p.stderr.on('data', (b) => { log = (log + b).slice(-2000); });
      p.on('error', reject);
      p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(log.trim().split('\n').pop() || `FFmpeg terminó con código ${c}`))));
    });
  }

  async save(seconds, name) {
    this.saving += 1;
    try {
      await sleep(1500); // lo que acaba de pasar todavía está atravesando el codificador
      const ready = this.segments().slice(0, -1).slice(-Math.max(1, Math.round(seconds))); // el último aún se escribe
      if (!ready.length) throw new Error('Todavía no hay imagen guardada para el clip. Espera unos segundos.');
      fs.mkdirSync(this.folder, { recursive: true });
      const list = path.join(this.dir, `lista_${Date.now()}_${Math.random().toString(36).slice(2)}.txt`);
      fs.writeFileSync(list, ready.map((f) => `file '${path.join(this.dir, f).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
      const out = this.free(`${safeFileName(name || 'Clip')}_${stamp()}`);
      try { await this.run(concatArgs(list, out)); } finally { fs.rmSync(list, { force: true }); }
      return out;
    } finally { this.saving -= 1; }
  }

  free(base) {
    let file = path.join(this.folder, `${base}.mp4`);
    for (let i = 2; fs.existsSync(file); i++) file = path.join(this.folder, `${base} (${i}).mp4`);
    return file;
  }

  list() {
    const read = (dir, clip) => {
      try {
        return fs.readdirSync(dir).filter((f) => /\.mp4$/i.test(f)).map((f) => {
          const p = path.join(dir, f); const st = fs.statSync(p);
          return { path: p, name: f.replace(/\.mp4$/i, ''), size: st.size, time: st.mtimeMs, clip };
        });
      } catch { return []; }
    };
    return [...read(this.folder, true), ...read(this.getFolder(), false)].sort((a, b) => b.time - a.time);
  }

  // Solo archivos que el propio programa lista; nunca una ruta cualquiera.
  check(file) {
    if (!this.list().some((c) => c.path === file)) throw new Error('Ese archivo ya no está en la carpeta de grabaciones');
    return file;
  }

  async export(o) {
    this.check(o.file);
    fs.mkdirSync(this.folder, { recursive: true });
    const out = this.free(safeFileName(o.name || 'Clip'));
    try { await this.run(clipArgs({ ...o, start: Number(o.start), end: Number(o.end) }, out)); } catch (e) { fs.rmSync(out, { force: true }); throw e; }
    return out;
  }
}
