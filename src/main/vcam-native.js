// Entrega imagen a la cámara virtual oficial de OBS. macOS solo admite cámaras virtuales firmadas
// por Apple y la de OBS lo está; en Windows se usa la misma para tener una sola forma de hacerlo.
import fs from 'node:fs';
import path from 'node:path';

export const CAMERA = 'OBS Virtual Camera';

// BGRA → NV12 (BT.709, rango limitado), lo que espera el filtro de Windows.
export function nv12(src, w, h, out) {
  const uv = w * h; const row = w * 4;
  for (let y = 0; y < h; y += 2) {
    let a = y * row; let b = a + row; let p = y * w; let q = p + w; let c = uv + (y >> 1) * w;
    for (let x = 0; x < w; x += 2) {
      const b0 = src[a]; const g0 = src[a + 1]; const r0 = src[a + 2]; const b1 = src[a + 4]; const g1 = src[a + 5]; const r1 = src[a + 6];
      const b2 = src[b]; const g2 = src[b + 1]; const r2 = src[b + 2]; const b3 = src[b + 4]; const g3 = src[b + 5]; const r3 = src[b + 6];
      out[p++] = (47 * r0 + 157 * g0 + 16 * b0 + 4224) >> 8; out[p++] = (47 * r1 + 157 * g1 + 16 * b1 + 4224) >> 8;
      out[q++] = (47 * r2 + 157 * g2 + 16 * b2 + 4224) >> 8; out[q++] = (47 * r3 + 157 * g3 + 16 * b3 + 4224) >> 8;
      const r = r0 + r1 + r2 + r3; const g = g0 + g1 + g2 + g3; const l = b0 + b1 + b2 + b3;
      out[c++] = (-26 * r - 87 * g + 113 * l + 131584) >> 10; out[c++] = (112 * r - 102 * g - 10 * l + 131584) >> 10;
      a += 8; b += 8;
    }
  }
  return out;
}

/* ---------- Windows: memoria compartida que lee el filtro DirectShow ---------- */
export function queueLayout(w, h) {
  const align = (n) => (n + 31) & ~31;
  const size = (w * h * 3) / 2 + 32; const offsets = []; let at = align(80);
  for (let i = 0; i < 3; i++) { offsets.push(at); at = align(at + size); }
  return { offsets, total: at };
}
function openWindows(koffi, { w, h, fps }) {
  const k = koffi.load('kernel32.dll');
  const createMap = k.func('uintptr_t __stdcall CreateFileMappingW(intptr_t file, void *sec, uint32_t protect, uint32_t hi, uint32_t lo, str16 name)');
  const openMap = k.func('uintptr_t __stdcall OpenFileMappingW(uint32_t access, int inherit, str16 name)');
  const view = k.func('uintptr_t __stdcall MapViewOfFile(uintptr_t map, uint32_t access, uint32_t hi, uint32_t lo, size_t n)');
  const unmap = k.func('int __stdcall UnmapViewOfFile(uintptr_t at)'); const shut = k.func('int __stdcall CloseHandle(uintptr_t h)');
  const copy = k.func('void __stdcall RtlMoveMemory(uintptr_t to, void *from, size_t n)');
  const other = openMap(4, 0, 'OBSVirtualCamVideo');
  if (other) { shut(other); throw new Error('OBS está usando la cámara virtual. Deténla allí y vuelve a iniciarla aquí.'); }
  const interval = Math.round(1e7 / fps);
  // El filtro lee de aquí el tamaño cuando una aplicación abre la cámara antes que Cabina.
  try { fs.writeFileSync(path.join(process.env.APPDATA, 'obs-virtualcam.txt'), `${w}x${h}x${interval}`); } catch { /* solo afecta al tamaño inicial */ }
  const { offsets, total } = queueLayout(w, h);
  const map = createMap(-1, null, 4, 0, total, 'OBSVirtualCamVideo');
  const base = map && view(map, 0xF001F, 0, 0, 0);
  if (!base) { if (map) shut(map); throw new Error('Windows no dejó abrir la cámara virtual'); }
  const at = (n) => (typeof base === 'bigint' ? base + BigInt(n) : base + n);
  const head = Buffer.alloc(80);
  head.writeUInt32LE(1, 8); offsets.forEach((o, i) => head.writeUInt32LE(o, 12 + i * 4));
  head.writeUInt32LE(w, 28); head.writeUInt32LE(h, 32); head.writeBigUInt64LE(BigInt(interval), 40);
  copy(base, head, 80);
  const u32 = (off, v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); copy(at(off), b, 4); };
  const out = new Uint8Array((w * h * 3) / 2); const ts = Buffer.alloc(8); let n = 0;
  return {
    write(data) {
      n += 1; const o = offsets[n % 3];
      nv12(data, w, h, out);
      u32(0, n); ts.writeBigUInt64LE(process.hrtime.bigint()); copy(at(o), ts, 8); copy(at(o + 32), out, out.length);
      u32(4, n); u32(8, 2);
    },
    close() { u32(8, 3); unmap(base); shut(map); }
  };
}

/* ---------- macOS: cola de entrada de la extensión de cámara ---------- */
const cc = (s) => s.charCodeAt(0) * 2 ** 24 + (s.charCodeAt(1) << 16) + (s.charCodeAt(2) << 8) + s.charCodeAt(3);
function openMac(koffi, { w, h }) {
  const F = (n) => koffi.load(`/System/Library/Frameworks/${n}.framework/${n}`);
  const cf = F('CoreFoundation'); const io = F('CoreMediaIO'); const cm = F('CoreMedia'); const cv = F('CoreVideo'); const sys = koffi.load('/usr/lib/libSystem.B.dylib');
  const release = cf.func('void CFRelease(uintptr_t o)');
  const cfText = cf.func('bool CFStringGetCString(uintptr_t s, void *out, intptr_t n, uint32_t enc)');
  const cfData = cf.func('uintptr_t CFDataCreate(uintptr_t a, void *bytes, intptr_t n)');
  const cfPlist = cf.func('uintptr_t CFPropertyListCreateWithData(uintptr_t a, uintptr_t data, uintptr_t opt, uintptr_t fmt, uintptr_t err)');
  const propSize = io.func('int CMIOObjectGetPropertyDataSize(uint32_t o, void *addr, uint32_t qn, uintptr_t q, void *size)');
  const propGet = io.func('int CMIOObjectGetPropertyData(uint32_t o, void *addr, uint32_t qn, uintptr_t q, uint32_t n, void *used, void *out)');
  const copyQueue = io.func('int CMIOStreamCopyBufferQueue(uint32_t s, uintptr_t altered, uintptr_t ref, void *queue)');
  const startStream = io.func('int CMIODeviceStartStream(uint32_t d, uint32_t s)'); const stopStream = io.func('int CMIODeviceStopStream(uint32_t d, uint32_t s)');
  const poolCreate = cv.func('int CVPixelBufferPoolCreate(uintptr_t a, uintptr_t pool, uintptr_t attrs, void *out)');
  const poolGet = cv.func('int CVPixelBufferPoolCreatePixelBuffer(uintptr_t a, uintptr_t pool, void *out)');
  const lock = cv.func('int CVPixelBufferLockBaseAddress(uintptr_t b, uint64_t f)'); const unlock = cv.func('int CVPixelBufferUnlockBaseAddress(uintptr_t b, uint64_t f)');
  const addr = cv.func('uintptr_t CVPixelBufferGetBaseAddress(uintptr_t b)'); const stride = cv.func('size_t CVPixelBufferGetBytesPerRow(uintptr_t b)');
  const describe = cm.func('int CMVideoFormatDescriptionCreateForImageBuffer(uintptr_t a, uintptr_t b, void *out)');
  const sample = cm.func('int CMSampleBufferCreateForImageBuffer(uintptr_t a, uintptr_t b, bool ready, uintptr_t cb, uintptr_t ref, uintptr_t fmt, void *timing, void *out)');
  const enqueue = cm.func('int CMSimpleQueueEnqueue(uintptr_t q, uintptr_t e)'); const count = cm.func('int CMSimpleQueueGetCount(uintptr_t q)'); const cap = cm.func('int CMSimpleQueueGetCapacity(uintptr_t q)');
  const copy = sys.func('uintptr_t memcpy(uintptr_t to, void *from, size_t n)'); const symbol = sys.func('uintptr_t dlsym(intptr_t lib, str name)');
  const uptime = sys.func('uint64_t clock_gettime_nsec_np(int clock)');

  const ptr = Buffer.alloc(8); const got = () => ptr.readBigUInt64LE();
  const prop = (o, sel) => {
    const a = new Uint32Array([cc(sel), cc('glob'), 0]); const n = Buffer.alloc(4);
    if (propSize(o, a, 0, 0, n) || !n.readUInt32LE()) return Buffer.alloc(0);
    const out = Buffer.alloc(n.readUInt32LE()); const used = Buffer.alloc(4);
    return propGet(o, a, 0, 0, out.length, used, out) ? Buffer.alloc(0) : out.subarray(0, used.readUInt32LE());
  };
  const ids = (b) => Array.from({ length: b.length / 4 }, (_, i) => b.readUInt32LE(i * 4));
  const name = (o) => { const b = prop(o, 'lnam'); if (b.length < 8) return ''; const s = b.readBigUInt64LE(); const t = Buffer.alloc(256); cfText(s, t, 256, 0x08000100); release(s); return t.toString('utf8', 0, t.indexOf(0)); };
  const device = ids(prop(1, 'dev#')).find((d) => name(d) === CAMERA);
  if (!device) throw Object.assign(new Error('macOS todavía no ofrece la cámara virtual. Apruébala en Ajustes del Sistema; si ya lo hiciste, reinicia el Mac.'), { code: 'sin-camara' });
  const stream = ids(prop(device, 'stm#'))[1]; // 0: lo que ven las aplicaciones; 1: lo que recibe de nosotros
  if (!stream) throw new Error('La cámara virtual instalada es antigua. Actualiza OBS y vuelve a intentarlo.');
  // Avisa de cada hueco libre; no hace falta porque se mira la cola, pero la llamada exige una función:
  // se le da una del sistema sin efectos, que puede ejecutarse en cualquier hilo.
  if (copyQueue(stream, symbol(-2, 'getpid'), 0, ptr)) throw new Error('macOS no dejó usar la cámara virtual. Permite la cámara a Cabina Studio en Privacidad y seguridad.');
  const queue = got();
  const xml = Buffer.from(`<?xml version="1.0"?><plist version="1.0"><dict><key>PixelFormatType</key><integer>${cc('BGRA')}</integer><key>Width</key><integer>${w}</integer><key>Height</key><integer>${h}</integer><key>IOSurfaceProperties</key><dict/></dict></plist>`);
  const data = cfData(0, xml, xml.length); const attrs = cfPlist(0, data, 0, 0, 0); release(data);
  const bad = poolCreate(0, 0, attrs, ptr); release(attrs);
  if (bad) { release(queue); throw new Error(`No se pudo preparar la imagen (${bad})`); }
  const pool = got();
  const st = startStream(device, stream);
  if (st) { release(queue); release(pool); throw new Error(`macOS no dejó iniciar la cámara virtual (${st})`); }
  const row = w * 4;
  return {
    write(src) {
      if (count(queue) >= cap(queue) || poolGet(0, pool, ptr)) return;
      const b = got(); lock(b, 0);
      const to = BigInt(addr(b)); const step = Number(stride(b));
      if (step === row) copy(to, src, row * h); else for (let y = 0; y < h; y++) copy(to + BigInt(y * step), src.subarray(y * row, (y + 1) * row), row);
      unlock(b, 0);
      const t = Buffer.alloc(72); // duración y descodificación sin definir; presentación = ahora
      t.writeBigInt64LE(BigInt(uptime(8)), 24); t.writeInt32LE(1e9, 32); t.writeUInt32LE(1, 36);
      if (!describe(0, b, ptr)) {
        const f = got();
        if (!sample(0, b, true, 0, 0, f, t, ptr)) { const s = got(); if (enqueue(queue, s)) release(s); }
        release(f);
      }
      release(b);
    },
    close() { stopStream(device, stream); release(queue); release(pool); }
  };
}

export async function openCamera(o) {
  if (process.env.CABINA_VCAM_PRUEBA) { // pruebas sin cámara: el último fotograma queda en un archivo
    const f = process.env.CABINA_VCAM_PRUEBA;
    return { write(d) { fs.writeFileSync(`${f}.tmp`, d); fs.renameSync(`${f}.tmp`, `${f}.${o.w}x${o.h}`); }, close() { fs.writeFileSync(`${f}.fin`, ''); } };
  }
  const { default: koffi } = await import('koffi');
  if (process.platform === 'win32') return openWindows(koffi, o);
  if (process.platform === 'darwin') return openMac(koffi, o);
  throw new Error('La cámara virtual solo está disponible en Windows y Mac');
}
