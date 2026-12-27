// Señales de red como entrada (RTMP, SRT, RTSP, HLS…). FFmpeg las convierte en un MP4 continuo que la
// interfaz reproduce como un vídeo más. Si ya viene en H.264 no se recodifica.
import { spawn } from 'node:child_process';
import os from 'node:os';

const SCHEMES = /^(rtmps?|srt|rtsp|https?|udp|rtp):\/\//i;
export function flowUrl(cfg) {
  if (cfg.listen) {
    const port = Math.round(Number(cfg.port)) || (cfg.listen === 'srt' ? 9000 : 1935);
    if (!(port >= 1024 && port <= 65535)) throw new Error('El puerto debe estar entre 1024 y 65535');
    return cfg.listen === 'srt' ? `srt://0.0.0.0:${port}?mode=listener&latency=200000` : `rtmp://0.0.0.0:${port}/live`;
  }
  const u = String(cfg.address || '').trim();
  if (!SCHEMES.test(u) || /\s/.test(u) || u.length > 2000) throw new Error('La dirección debe empezar por rtmp://, srt://, rtsp://, https:// o udp://');
  return u;
}
export function flowArgs(cfg, encoder = '') {
  const url = flowUrl(cfg);
  const web = /^https?:/i.test(url);
  return ['-hide_banner', '-loglevel', 'info', '-nostats', '-nostdin', '-fflags', '+genpts+nobuffer', '-analyzeduration', '2000000', '-probesize', '2000000',
    // La lista de protocolos impide que una dirección remota haga leer archivos del equipo.
    '-protocol_whitelist', 'rtmp,rtmps,tcp,tls,srt,udp,rtp,http,https,hls,crypto,data,httpproxy',
    ...(cfg.listen === 'rtmp' ? ['-listen', '1'] : []), ...(/^rtsp:/i.test(url) ? ['-rtsp_transport', 'tcp'] : []), ...(web ? ['-re'] : []), '-i', url,
    '-map', '0:v:0?', '-map', '0:a:0?', ...(encoder ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '30', '-crf', '20', '-vf', "scale='min(1920,iw)':-2"] : ['-c:v', 'copy']),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-af', 'aresample=async=1000',
    '-movflags', '+empty_moov+default_base_moof', '-frag_duration', '200000', '-flush_packets', '1', '-f', 'mp4', 'pipe:1'];
}

export class Flows {
  constructor(ffmpeg) { this.ffmpeg = ffmpeg; this.cfg = new Map(); this.procs = new Map(); }
  // Direcciones de este equipo en la red local, para escribirlas en el teléfono o el codificador.
  addresses() { return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address); }
  open(id, cfg) { flowUrl(cfg); this.close(id); this.cfg.set(id, { address: String(cfg.address || ''), listen: ['rtmp', 'srt'].includes(cfg.listen) ? cfg.listen : '', port: Number(cfg.port) || 0 }); }
  close(id) { this.cfg.delete(id); this.kill(id); }
  kill(id) { const p = this.procs.get(id); this.procs.delete(id); if (p) p.kill('SIGKILL'); }
  stopAll() { for (const id of [...this.procs.keys()]) this.kill(id); this.cfg.clear(); }

  async response(id) {
    const cfg = this.cfg.get(id);
    if (!cfg) return new Response('No encontrado', { status: 404 });
    this.kill(id);
    for (const encoder of ['', 'x264']) {
      const r = await this.start(id, cfg, encoder);
      if (r !== 'recodificar') return r;
    }
    return new Response('Sin señal', { status: 502 });
  }
  start(id, cfg, encoder) {
    return new Promise((resolve) => {
      const proc = spawn(this.ffmpeg, flowArgs(cfg, encoder), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.procs.set(id, proc);
      let log = ''; let redo = false; let begun = false;
      proc.stderr.on('data', (b) => {
        log = (log + b).slice(-6000);
        if (!encoder && !begun && !redo && /Input #0[\s\S]*Stream #0:\d.*Video: (?!h264)/.test(log)) { redo = true; proc.kill('SIGKILL'); }
      });
      proc.on('error', () => resolve(new Response('Sin señal', { status: 502 })));
      proc.on('close', () => { if (this.procs.get(id) === proc) this.procs.delete(id); if (!begun) resolve(redo ? 'recodificar' : new Response('Sin señal', { status: 502 })); });
      proc.stdout.once('readable', () => {
        if (redo || proc.stdout.readableLength === 0) return;
        begun = true;
        const body = new ReadableStream({
          start(c) { proc.stdout.on('data', (b) => { try { c.enqueue(new Uint8Array(b)); if (c.desiredSize <= 0) proc.stdout.pause(); } catch { proc.kill('SIGKILL'); } }); proc.on('close', () => { try { c.close(); } catch { /* ya cerrado */ } }); },
          pull() { proc.stdout.resume(); },
          cancel() { proc.kill('SIGKILL'); }
        }, new ByteLengthQueuingStrategy({ highWaterMark: 2 << 20 }));
        resolve(new Response(body, { status: 200, headers: { 'content-type': 'video/mp4', 'cache-control': 'no-store' } }));
      });
    });
  }
}
