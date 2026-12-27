// Efectos de una entrada: croma, transparencia por luz, color, detalle y recorte.
// Todo va en una sola pasada de la gráfica (WebGL); sin ella, en el procesador y a menos tamaño.
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Number(v))) : def);

export const KEY_COLORS = { verde: '#00b140', azul: '#0047bb' };
export const LUMA = { '': 'Nada', negro: 'Lo negro', blanco: 'Lo blanco' };
export const TONES = { '': 'Normal', bn: 'Blanco y negro', sepia: 'Sepia', invertir: 'Negativo' };
// clave: [nombre, mínimo, máximo]; cero es siempre «sin efecto».
export const COLOR = { bright: ['Brillo', -100, 100], contrast: ['Contraste', -100, 100], sat: ['Saturación', -100, 100], gamma: ['Tonos medios', -100, 100], temp: ['Temperatura', -100, 100], tint: ['Verde a magenta', -100, 100] };
export const DETAIL = { sharp: ['Enfoque', 0, 100], blur: ['Desenfoque', 0, 100], pixel: ['Pixelado', 0, 100], vignette: ['Viñeta', 0, 100] };
export const CROP = { cl: ['Izquierda', 0, 90], cr: ['Derecha', 0, 90], ct: ['Arriba', 0, 90], cb: ['Abajo', 0, 90] };
const RANGES = { ...COLOR, ...DETAIL, ...CROP };
export const LOOKS = {
  natural: ['Sin retoque', {}], vivo: ['Vivo', { contrast: 14, sat: 28 }], calido: ['Cálido', { temp: 28, sat: 8, gamma: 6 }], frio: ['Frío', { temp: -26, contrast: 6 }],
  cine: ['Cine', { contrast: 22, sat: -18, temp: 10, vignette: 38 }], claro: ['Más luz', { bright: 10, gamma: 26 }], bn: ['Blanco y negro', { tone: 'bn', contrast: 16 }], sepia: ['Antiguo', { tone: 'sepia', vignette: 45, contrast: -6 }]
};

export function cleanFx(f = {}) {
  const k = f.key || {}; const out = {
    on: f.on !== false,
    key: { on: !!k.on, color: /^#[0-9a-f]{6}$/i.test(k.color) ? k.color : KEY_COLORS.verde, tol: num(k.tol, 0, 100, 38), soft: num(k.soft, 0, 100, 22), spill: num(k.spill, 0, 100, 70) },
    luma: LUMA[f.luma] ? f.luma || '' : '', lumaTol: num(f.lumaTol, 0, 100, 15), tone: TONES[f.tone] ? f.tone || '' : ''
  };
  for (const [n, [, lo, hi]] of Object.entries(RANGES)) out[n] = num(f[n], lo, hi, 0);
  return out;
}
export const applyLook = (f, name) => { for (const n in { ...COLOR, ...DETAIL }) f[n] = 0; f.tone = ''; Object.assign(f, LOOKS[name][1]); return f; };
// ¿Cambia algo la imagen? Si no, la entrada se dibuja directa, sin coste.
export const fxOn = (f) => !!f?.on && (f.key.on || !!f.luma || !!f.tone || Object.keys(RANGES).some((n) => f[n]));

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
// Croma: cuánto se parece el tono al de la tela, en proporción a la luz del píxel. La tela da 1, también en
// sombra; los grises, la piel, el pelo y la ropa oscura dan cerca de 0 o menos.
const DARK = 0.08; // en lo casi negro el tono es solo ruido
const chroma = ([r, g, b]) => [-0.1687 * r - 0.3313 * g + 0.5 * b, 0.5 * r - 0.4187 * g - 0.0813 * b];
export function params(f) {
  const c = rgb(f.key.color); const [ku, kv] = chroma(c); const mag = Math.max(0.05, Math.hypot(ku, kv)); const cut = 0.8 - f.key.tol * 0.0068;
  return {
    key: f.key.on, u: ku / mag, v: kv / mag, norm: (light(...c) + DARK) / mag, cut, keep: cut - 0.02 - f.key.soft * 0.008, spill: f.key.spill / 100, blue: c[2] > c[1],
    luma: { '': 0, negro: 1, blanco: 2 }[f.luma], lumaAt: f.lumaTol / 100, tone: { '': 0, bn: 1, sepia: 2, invertir: 3 }[f.tone],
    bright: f.bright / 200, contrast: 1 + f.contrast / (f.contrast > 0 ? 60 : 110), sat: 1 + f.sat / (f.sat > 0 ? 50 : 100), gamma: 2 ** (-f.gamma / 70), temp: f.temp / 500, tint: f.tint / 600, vignette: f.vignette / 100, sharp: f.sharp / 40,
    crop: [f.cl / 100, 1 - f.cr / 100, f.ct / 100, 1 - f.cb / 100]
  };
}
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const light = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
// Un píxel, con la misma cuenta que hace la gráfica. Colores de 0 a 1; x, y también. Devuelve r, g, b, a.
export function fxPixel(r, g, b, p, x = 0.5, y = 0.5) {
  let a = 1;
  if (p.key) {
    const [u, v] = chroma([r, g, b]); a = 1 - step(p.keep, p.cut, ((u * p.u + v * p.v - Math.abs(u * p.v - v * p.u)) * p.norm) / (light(r, g, b) + DARK));
    // El reflejo de la tela en la ropa y el pelo se baja al nivel de los otros dos colores.
    if (p.blue) b -= Math.max(0, b - Math.max(r, g)) * p.spill; else g -= Math.max(0, g - Math.max(r, b)) * p.spill;
  }
  if (p.luma) { const l = p.luma === 1 ? light(r, g, b) : 1 - light(r, g, b); a *= step(p.lumaAt * 0.5, p.lumaAt * 0.5 + 0.08, l); }
  r += p.temp + p.tint / 2; g -= p.tint; b += -p.temp + p.tint / 2;
  const l = light(r, g, b);
  const one = (c) => Math.min(1, Math.max(0, ((l + (c - l) * p.sat) - 0.5) * p.contrast + 0.5 + p.bright)) ** p.gamma;
  r = one(r); g = one(g); b = one(b);
  if (p.tone === 1) r = g = b = light(r, g, b);
  else if (p.tone === 2) { const m = light(r, g, b); r = Math.min(1, m * 1.12 + 0.05); g = m * 0.95 + 0.02; b = m * 0.72; } else if (p.tone === 3) { r = 1 - r; g = 1 - g; b = 1 - b; }
  const d = 1 - p.vignette * step(0.35, 0.8, Math.hypot(x - 0.5, y - 0.5));
  if (x < p.crop[0] || x > p.crop[1] || y < p.crop[2] || y > p.crop[3]) a = 0;
  return [r * d, g * d, b * d, a];
}

const UNI = ['key', 'edge', 'spill', 'mode', 'luma', 'grade', 'shift', 'crop', 'fx', 'px'];
let gl = null; let noGl = false;
function setup() {
  const c = new OffscreenCanvas(16, 16);
  const g = c.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!g) return null;
  const sh = (t, src) => { const o = g.createShader(t); g.shaderSource(o, src); g.compileShader(o); return o; };
  const p = g.createProgram();
  g.attachShader(p, sh(g.VERTEX_SHADER, '#version 300 es\nout vec2 v;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);v=vec2(q.x,1.-q.y);gl_Position=vec4(q*2.-1.,0,1);}'));
  g.attachShader(p, sh(g.FRAGMENT_SHADER, `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D t;
uniform vec2 key,fx,px;uniform vec3 edge;uniform float spill,luma;uniform ivec4 mode;uniform vec4 grade,shift,crop;
const vec3 L=vec3(.299,.587,.114);
void main(){
vec4 s=texture(t,v);vec3 c=s.rgb;
if(fx.x>0.){vec3 n=texture(t,v+vec2(px.x,0)).rgb+texture(t,v-vec2(px.x,0)).rgb+texture(t,v+vec2(0,px.y)).rgb+texture(t,v-vec2(0,px.y)).rgb;c=clamp(c+(c-n*.25)*fx.x,0.,1.);}
float a=s.a;
if(mode.x>0){vec3 k=s.rgb;vec2 uv=vec2(dot(k,vec3(-.1687,-.3313,.5)),dot(k,vec3(.5,-.4187,-.0813)));a*=1.-smoothstep(edge.x,edge.y,(dot(uv,key)-abs(uv.x*key.y-uv.y*key.x))*edge.z/(dot(k,L)+.08));
if(mode.x>1)c.b-=max(0.,c.b-max(c.r,c.g))*spill;else c.g-=max(0.,c.g-max(c.r,c.b))*spill;}
if(mode.y>0){float l=dot(c,L);if(mode.y>1)l=1.-l;a*=smoothstep(luma,luma+.08,l);}
c+=shift.xyz;
c=pow(clamp((mix(vec3(dot(c,L)),c,grade.x)-.5)*grade.y+.5+grade.z,0.,1.),vec3(grade.w));
float m=dot(c,L);
if(mode.z==1)c=vec3(m);else if(mode.z==2)c=min(vec3(1),vec3(m*1.12+.05,m*.95+.02,m*.72));else if(mode.z==3)c=1.-c;
c*=1.-fx.y*smoothstep(.35,.8,distance(v,vec2(.5)));
if(v.x<crop.x||v.x>crop.y||v.y<crop.z||v.y>crop.w)a=0.;
o=vec4(c*a,a);}`));
  g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS)) { console.warn('efectos', g.getProgramInfoLog(p)); return null; }
  g.useProgram(p);
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
  for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
  const info = g.getExtension('WEBGL_debug_renderer_info'); const soft = /swiftshader|llvmpipe|basic render/i.test(info ? g.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  return { c, g, soft, u: Object.fromEntries(UNI.map((n) => [n, g.getUniformLocation(p, n)])) };
}

function cpu(x, w, h, p) {
  const d = x.getImageData(0, 0, w, h); const a = d.data; const src = p.sharp ? a.slice() : a; const row = w * 4;
  for (let y = 0, i = 0; y < h; y++) for (let q = 0; q < w; q++, i += 4) {
    const c = [0, 1, 2].map((n) => { const v = src[i + n]; if (!p.sharp || !q || !y || q === w - 1 || y === h - 1) return v / 255; return Math.min(1, Math.max(0, (v + (v - (src[i + n - 4] + src[i + n + 4] + src[i + n - row] + src[i + n + row]) / 4) * p.sharp) / 255)); });
    const o = fxPixel(c[0], c[1], c[2], p, (q + 0.5) / w, (y + 0.5) / h);
    a[i] = o[0] * 255; a[i + 1] = o[1] * 255; a[i + 2] = o[2] * 255; a[i + 3] *= o[3];
  }
  x.putImageData(d, 0, 0);
}
// Desenfocar o pixelar se hace antes, al copiar la imagen.
function soften(img, r, w, h, f) {
  r.pre ||= canvas(w, h).getContext('2d'); const x = r.pre; const c = x.canvas;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  x.globalCompositeOperation = 'copy'; x.filter = 'none';
  if (f.pixel) {
    const n = 2 + (f.pixel / 100) * 46; const sw = Math.max(2, Math.round((w * 9) / 16 / n)); const sh = Math.max(2, Math.round((sw * h) / w)); r.tiny ||= canvas(2, 2).getContext('2d'); const t = r.tiny;
    t.canvas.width = sw; t.canvas.height = sh; t.imageSmoothingQuality = 'high'; t.drawImage(img, 0, 0, sw, sh); img = t.canvas; x.imageSmoothingEnabled = false;
  } else x.imageSmoothingEnabled = true;
  if (f.blur) x.filter = `blur(${((f.blur / 100) * h) / 22}px)`;
  x.drawImage(img, 0, 0, w, h); x.filter = 'none';
  return c;
}

const done = new WeakMap(); // por entrada: resultado del fotograma en curso, que se usa en varias vistas
export function withFx(img, iw, ih, src) {
  const { engine, fx: f } = src; const p = params(f);
  if (!noGl && (gl?.g.isContextLost() || !(gl ||= setup()))) noGl = true;
  // Sin tarjeta gráfica se trabaja a menos tamaño para no perder fluidez.
  const k = Math.min(1, (noGl ? 640 : gl.soft ? 854 : Math.max(1280, engine.w)) / iw);
  const w = Math.max(1, Math.round(iw * k)); const h = Math.max(1, Math.round(ih * k)); const size = `${w}x${h}`;
  let all = done.get(src); if (!all) { all = new Map(); done.set(src, all); }
  let r = all.get(size); // Una foto no cambia: se calcula una vez y no en cada fotograma.
  const still = img instanceof HTMLImageElement || img instanceof ImageBitmap;
  const stamp = `${still ? '' : engine.frames}|${img.serial || ''}|${JSON.stringify(f)}`;
  if (r && r.stamp === stamp && r.img === img) return r.c;
  if (!r) { if (all.size > 3) all.delete(all.keys().next().value); r = { c: canvas(w, h) }; r.x = r.c.getContext('2d', { willReadFrequently: noGl }); all.set(size, r); }
  const { x } = r; const pic = f.blur || f.pixel ? soften(img, r, w, h, f) : img;
  x.globalCompositeOperation = 'copy';
  if (noGl) { x.drawImage(pic, 0, 0, w, h); cpu(x, w, h, p); } else {
    const { c, g, u } = gl;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    g.viewport(0, 0, w, h);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, pic);
    g.uniform2f(u.key, p.u, p.v); g.uniform3f(u.edge, p.keep, p.cut, p.norm); g.uniform1f(u.spill, p.spill); g.uniform1f(u.luma, p.lumaAt * 0.5);
    g.uniform4i(u.mode, p.key ? (p.blue ? 2 : 1) : 0, p.luma, p.tone, 0); g.uniform4f(u.grade, p.sat, p.contrast, p.bright, p.gamma);
    g.uniform4f(u.shift, p.temp + p.tint / 2, -p.tint, -p.temp + p.tint / 2, 0); g.uniform4f(u.crop, ...p.crop); g.uniform2f(u.fx, p.sharp, p.vignette); g.uniform2f(u.px, 1 / w, 1 / h);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    x.drawImage(c, 0, 0);
  }
  Object.assign(r, { stamp, img });
  return r.c;
}

// Entradas que no son una imagen (títulos, divididas, sets…): se dibujan aparte y luego se les aplica el efecto.
const flats = new WeakMap();
export function drawFlat(ctx, w, h, src, paint) {
  const m = ctx.getTransform(); const want = Math.max(16, Math.round(w * Math.min(1, Math.hypot(m.a, m.b))));
  // Una sola vez por fotograma y proporción, al mayor tamaño que se pida: las demás vistas la reducen.
  let all = flats.get(src); if (!all) { all = new Map(); flats.set(src, all); }
  const shape = (w / h).toFixed(2); let r = all.get(shape); const now = src.engine.frames;
  if (!r) { if (all.size > 3) all.delete(all.keys().next().value); r = { c: canvas(16, 16), frame: -1, top: 0, since: now }; r.x = r.c.getContext('2d'); all.set(shape, r); }
  if (now - r.since > 60) { r.since = now; r.max = r.top; r.top = 0; } // si ya nadie la pide grande, encoge
  r.top = Math.max(r.top, want); const W = Math.max(want, r.max || 0);
  if (r.frame !== now || W > r.c.width) {
    const H = Math.max(1, Math.round((W * h) / w)); if (r.c.width !== W || r.c.height !== H) { r.c.width = W; r.c.height = H; }
    r.frame = now; r.max = W; r.serial = (r.serial || 0) + 1; r.c.serial = r.serial;
    const { x } = r; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, W, H); x.save(); x.scale(W / w, H / h); paint(x); x.restore();
  }
  ctx.drawImage(withFx(r.c, r.c.width, r.c.height, src), 0, 0, w, h);
}
export const dropFx = (src) => { done.delete(src); flats.delete(src); };

// Color de la tela: la media de las esquinas de arriba, donde casi nunca hay nadie.
export function guess(img, iw, ih) {
  const c = canvas(32, 18); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, iw, ih, 0, 0, 32, 18);
  const sum = [0, 0, 0];
  for (const px of [0, 28]) { const d = x.getImageData(px, 0, 4, 5).data; for (let i = 0; i < d.length; i += 4) for (let n = 0; n < 3; n++) sum[n] += d[i + n] / 40; }
  return hex(sum);
}
export const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
