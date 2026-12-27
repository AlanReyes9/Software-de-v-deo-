// Servidor interno cabina://app/ — interfaz y medios desde el mismo origen (así el lienzo no
// queda "contaminado" y se puede grabar), con peticiones por rango para poder saltar en los vídeos.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { SLIDE_EXT } from './presentaciones.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.pdf': 'application/pdf'
};
export const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
export { SLIDE_EXT };
export const MEDIA_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac'];

const allowed = new Set();

// Solo se sirven archivos multimedia que el usuario eligió o que figuran en una sesión que abrió.
export function allowMedia(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return false;
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!IMAGE_EXT.includes(ext) && !MEDIA_EXT.includes(ext) && !SLIDE_EXT.includes(ext)) return false;
  allowed.add(path.normalize(file));
  return true;
}

export const isAllowed = (file) => typeof file === 'string' && allowed.has(path.normalize(file));

export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  let start; let end;
  if (!m[1]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  if (start > end || start >= size) return { invalid: true };
  return { start, end };
}

// extra: carpetas de bibliotecas que se sirven con su propio prefijo.
export async function serve(request, root, extra = {}) {
  const url = new URL(request.url);
  let file;
  if (url.pathname === '/media') {
    file = path.normalize(url.searchParams.get('f') || '');
    if (!allowed.has(file)) return new Response('Prohibido', { status: 403 });
  } else {
    const [, first, rest] = /^\/([^/]+)\/(.*)$/.exec(url.pathname) || [];
    if (Object.hasOwn(extra, first || '')) { root = extra[first]; file = path.join(root, decodeURIComponent(rest)); } else file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep)) return new Response('Prohibido', { status: 403 });
  }
  let st;
  try { st = await fs.promises.stat(file); } catch { return new Response('No encontrado', { status: 404 }); }
  if (!st.isFile()) return new Response('No encontrado', { status: 404 });
  const headers = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  const range = parseRange(request.headers.get('range'), st.size);
  if (range?.invalid) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
  const { start, end } = range || { start: 0, end: st.size - 1 };
  headers['Content-Length'] = String(st.size ? end - start + 1 : 0);
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  if (!st.size) return new Response('', { status: 200, headers });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: range ? 206 : 200, headers });
}
