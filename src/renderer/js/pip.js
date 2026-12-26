// Imagen dentro de imagen: geometría y dibujo del recuadro.
export const PIP_DEFAULT = { x: 100, y: 100, size: 30, shape: 'recto', border: 4, color: '#ffffff', shadow: true };
export const PIP_SHAPES = { recto: 'Rectangular', redondo: 'Esquinas redondeadas', cuadrado: 'Cuadrado', circulo: 'Círculo' };
const MARGIN = 0.03;

const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);
export function cleanPip(p = {}) {
  const d = PIP_DEFAULT;
  return {
    x: num(p.x ?? d.x, 0, 100, d.x), y: num(p.y ?? d.y, 0, 100, d.y), size: num(p.size ?? d.size, 10, 80, d.size),
    shape: PIP_SHAPES[p.shape] ? p.shape : d.shape, border: num(p.border ?? d.border, 0, 20, d.border),
    ...(p.v ? { v: { x: num(p.v.x, 0, 100, d.x), y: num(p.v.y, 0, 100, d.y), size: num(p.v.size, 10, 80, d.size) } } : {}),
    color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : d.color, shadow: p.shadow ?? d.shadow
  };
}

// En vertical el recuadro sigue siendo 16:9 y crece, porque el cuadro es más estrecho.
export const baseHeight = (w, h) => (h >= w ? (w * 9) / 16 : h);
// p.v guarda, si existe, la posición y el tamaño propios de la salida vertical.
const own = (p, w, h) => (h >= w && p.v ? { ...p, ...p.v } : p);
const pipScale = (p, w, h) => Math.min(0.92, (own(p, w, h).size / 100) * (h >= w ? 1.7 : 1));

// x e y son porcentajes del espacio libre: 0 pega a la izquierda/arriba y 100 a la derecha/abajo.
export function pipRect(p, w, h) {
  p = own(p, w, h);
  const k = pipScale(p, w, h);
  const rh = baseHeight(w, h) * k;
  const rw = p.shape === 'cuadrado' || p.shape === 'circulo' ? rh : w * k;
  const m = Math.min(w, h) * MARGIN;
  return { x: m + ((w - rw - 2 * m) * p.x) / 100, y: m + ((h - rh - 2 * m) * p.y) / 100, w: rw, h: rh };
}
export function pipMove(p, left, top, w, h) {
  const r = pipRect(p, w, h);
  const m = Math.min(w, h) * MARGIN;
  p.x = num(((left - m) / (w - r.w - 2 * m)) * 100, 0, 100, p.x);
  p.y = num(((top - m) / (h - r.h - 2 * m)) * 100, 0, 100, p.y);
}

export function pipMoveVertical(p, left, top, w, h, size) {
  const q = { ...own(p, w, h), v: null };
  if (size) q.size = num(size, 10, 80, q.size);
  pipMove(q, left, top, w, h);
  p.v = { x: q.x, y: q.y, size: q.size };
}

export function drawPip(ctx, source, w, h, alpha = 1) {
  const p = source.pip;
  const r = pipRect(p, w, h);
  const u = Math.min(w, h) / 720;
  const k = pipScale(p, w, h);
  const shape = new Path2D();
  if (p.shape === 'circulo') shape.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2);
  else shape.roundRect(r.x, r.y, r.w, r.h, p.shape === 'redondo' ? r.h * 0.1 : 0);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.save();
  if (p.shadow) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 18 * u; ctx.shadowOffsetY = 5 * u; }
  ctx.fillStyle = '#000';
  ctx.fill(shape);
  ctx.restore();
  ctx.save();
  ctx.clip(shape);
  const sw = w * k; // en cuadrado y círculo se recorta el centro de la imagen
  ctx.translate(r.x - (sw - r.w) / 2, r.y);
  ctx.scale(k, k);
  source.draw(ctx, w, baseHeight(w, h));
  ctx.restore();
  if (p.border > 0) { ctx.lineWidth = p.border * u; ctx.strokeStyle = p.color; ctx.stroke(shape); }
  ctx.restore();
}
