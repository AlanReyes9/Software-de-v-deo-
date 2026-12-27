// Construcción de argumentos de FFmpeg. Funciones puras, sin Electron, para poder probarlas.

import path from 'node:path';

export const ENCODERS = {
  libx264: { label: 'CPU (x264)', args: ['-preset', 'veryfast', '-profile:v', 'high'] },
  h264_nvenc: { label: 'NVIDIA NVENC', args: ['-preset', 'p4', '-rc', 'cbr', '-profile:v', 'high'] },
  h264_qsv: { label: 'Intel Quick Sync', args: ['-preset', 'veryfast'] },
  h264_amf: { label: 'AMD AMF', args: ['-quality', 'balanced', '-rc', 'cbr'] },
  h264_videotoolbox: { label: 'Apple VideoToolbox', args: ['-realtime', '1'] }
};

function encodeArgs({ encoder = 'libx264', fps = 30, videoKbps = 4500, audioKbps = 160, gopSeconds = 2, direct = false }) {
  const audio = ['-c:a', 'aac', '-b:a', `${audioKbps}k`, '-ar', '48000', '-ac', '2', '-af', 'aresample=async=1000'];
  // La gráfica ya entregó H.264 con el caudal pedido: se copia tal cual.
  if (direct) return ['-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', ...audio];
  const enc = ENCODERS[encoder] ? encoder : 'libx264';
  const gop = Math.round(fps * gopSeconds); // fotograma clave cada 2 s, lo que piden YouTube y Facebook
  return [
    '-map', '0:v:0', '-map', '0:a:0?',
    '-r', String(fps), '-fps_mode', 'cfr',
    '-c:v', enc, ...ENCODERS[enc].args,
    '-pix_fmt', enc === 'h264_qsv' ? 'nv12' : 'yuv420p',
    '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`, '-bufsize', `${videoKbps * 2}k`,
    '-g', String(gop),
    ...(enc === 'libx264' ? ['-keyint_min', String(gop), '-sc_threshold', '0'] : []),
    ...audio
  ];
}

const INPUT = ['-hide_banner', '-loglevel', 'warning', '-nostats', '-fflags', '+genpts', '-threads', '2', '-i', 'pipe:0'];

export function recordArgs(opts, file) {
  // MP4 fragmentado: si se va la luz o se cierra el programa, lo grabado sigue siendo reproducible.
  return [...INPUT, ...encodeArgs(opts),
    '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', '-y', file];
}

export function streamEncodeArgs(opts) {
  return [...INPUT, ...encodeArgs(opts), '-flush_packets', '1', '-f', 'mpegts', 'pipe:1'];
}

// Repetición: fragmentos de 1 s en disco; un clip se arma uniendo los últimos sin recodificar.
export function bufferArgs(opts, dir) {
  const args = encodeArgs({ ...opts, gopSeconds: 1 });
  if (!opts.direct && args.includes('libx264')) { args[args.indexOf('veryfast')] = 'ultrafast'; args.push('-tune', 'zerolatency'); }
  return [...INPUT, ...args, '-f', 'segment', '-segment_time', '1', '-segment_format', 'mpegts', path.join(dir, 'seg_%07d.ts')];
}

export function concatArgs(list, out) {
  return ['-hide_banner', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', '-y', out];
}

export const CLIP_FORMATS = ['horizontal', 'vertical', 'vertical-fondo', 'cuadrado'];
export function clipArgs({ file, start, end, format, focus = 50 }, out) {
  const f = Math.min(1, Math.max(0, Number(focus) / 100));
  const vf = {
    horizontal: '[0:v]null[v]',
    // Si el original ya es vertical, min() evita pedir un recorte más ancho que la imagen.
    vertical: `[0:v]crop='min(iw,ih*9/16)':ih:'(iw-ow)*${f}':0,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[v]`,
    'vertical-fondo': '[0:v]split[a][b];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=12:2,scale=1080:1920,setsar=1[f];[b]scale=1080:1920:force_original_aspect_ratio=decrease,setsar=1[p];[f][p]overlay=(W-w)/2:(H-h)/2[v]',
    cuadrado: `[0:v]crop='min(iw,ih)':'min(iw,ih)':'(iw-ow)*${f}':'(ih-oh)/2',scale=1080:1080,setsar=1[v]`
  }[format];
  if (!vf) throw new Error('Formato de clip desconocido');
  if (!(start >= 0 && end > start)) throw new Error('El final del clip debe ir después del inicio');
  return ['-hide_banner', '-v', 'error', '-ss', start.toFixed(3), '-t', (end - start).toFixed(3), '-i', file,
    '-filter_complex', vf, '-map', '[v]', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-y', out];
}

export function relayArgs(url) {
  return ['-hide_banner', '-loglevel', 'warning', '-nostats', '-progress', 'pipe:1',
    '-fflags', '+genpts', '-f', 'mpegts', '-i', 'pipe:0',
    '-c', 'copy', ...(/^srt:/i.test(url) ? ['-f', 'mpegts'] : ['-bsf:a', 'aac_adtstoasc', '-flvflags', 'no_duration_filesize', '-f', 'flv']), url];
}

export function buildUrl(server, key) {
  const s = String(server || '').trim();
  const k = String(key || '').trim();
  if (!/^(rtmps?|srt):\/\/[^\s/]+/i.test(s)) throw new Error('La dirección debe empezar por rtmp://, rtmps:// o srt://');
  if (/\s/.test(s) || /\s/.test(k)) throw new Error('La dirección o la clave contienen espacios');
  if (/^srt:/i.test(s)) return k ? `${s}${s.includes('?') ? '&' : '?'}streamid=${encodeURIComponent(k)}` : s;
  return k ? `${s.replace(/\/+$/, '')}/${k.replace(/^\/+/, '')}` : s;
}

// Las claves de emisión nunca deben aparecer en registros ni en pantalla.
export function redact(text, secrets) {
  let out = String(text);
  for (const s of secrets) if (s) out = out.split(s).join('•••');
  return out;
}

export function safeFileName(name) {
  return String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 120) || 'sin-nombre';
}

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
