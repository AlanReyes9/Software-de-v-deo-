// Lienzo vertical: disposición libre de elementos (el programa y cualquier entrada).
// Posiciones y tamaños en porcentaje del lienzo, para que valgan con cualquier resolución.
export const FORMATS = { '9:16': ['Vertical 9:16', 9, 16], '3:4': ['Vertical 3:4', 3, 4], '4:5': ['Vertical 4:5', 4, 5], '1:1': ['Cuadrado 1:1', 1, 1] };
export const ITEM_FITS = { auto: 'Como diga cada entrada', llenar: 'Llenar el recuadro', ajustar: 'Imagen completa', estirar: 'Estirar' };
export const PROGRAM = 'programa';

const num = (v, lo, hi, def) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);
const hex = (c, def) => (/^#[0-9a-f]{6}$/i.test(c) ? c : def);

export function cleanItem(i = {}) {
  return {
    id: String(i.id || crypto.randomUUID()), src: String(i.src || PROGRAM), on: i.on !== false,
    x: num(i.x, -100, 200, 0), y: num(i.y, -100, 200, 0), w: num(i.w, 4, 300, 100), h: num(i.h, 3, 300, 100),
    fit: ITEM_FITS[i.fit] ? i.fit : 'auto', zoom: num(i.zoom, 100, 500, 100), fx: num(i.fx, 0, 100, 50), fy: num(i.fy, 0, 100, 50), round: num(i.round, 0, 100, 0)
  };
}
export function cleanLayout(d) {
  d = d && typeof d === 'object' ? d : {};
  return {
    format: FORMATS[d.format] ? d.format : '9:16', back: d.back === 'desenfoque' ? 'desenfoque' : 'color', color: hex(d.color, '#000000'),
    pips: d.pips !== false, layers: d.layers !== false, base: num(d.base, 30, 100, 80),
    items: Array.isArray(d.items) ? d.items.slice(0, 20).map(cleanItem) : [cleanItem()]
  };
}
export const layoutSize = (format, width) => [width, Math.round((width * FORMATS[format][2]) / FORMATS[format][1] / 2) * 2];
export const itemRect = (i, w, h) => ({ x: Math.round((i.x * w) / 100), y: Math.round((i.y * h) / 100), w: Math.max(2, Math.round((i.w * w) / 100)), h: Math.max(2, Math.round((i.h * h) / 100)) });

export const TEMPLATES = {
  completo: 'Programa completo', centrado: 'Programa centrado con fondo desenfocado', arriba: 'Programa arriba, cámara abajo',
  camara: 'Cámara arriba, programa abajo', circulo: 'Programa completo y cámara en círculo'
};
// cam es el identificador de la cámara que acompaña al programa ('' si no hay ninguna).
export function template(name, format, cam) {
  const [, rw, rh] = FORMATS[format];
  const wide = ((9 / 16) * rw * 100) / rh; // alto de una imagen 16:9 a todo el ancho
  const list = {
    completo: [{}],
    centrado: [{ y: (100 - wide) / 2, h: wide, fit: 'ajustar' }],
    arriba: [{ h: wide, fit: 'ajustar' }, { src: cam, y: wide, h: 100 - wide, fit: 'llenar' }],
    camara: [{ src: cam, h: 50, fit: 'llenar' }, { y: 50, h: 50, fit: 'llenar' }],
    circulo: [{}, { src: cam, x: 60, y: 8, w: 34, h: (34 * rw) / rh, fit: 'llenar', round: 100 }]
  }[name];
  return { back: name === 'centrado' ? 'desenfoque' : 'color', items: list.filter((i) => i.src !== '').map(cleanItem) };
}

// Mueve o cambia de tamaño un rectángulo en % y lo imanta a bordes, centro y otros elementos.
const near = (v, lines, d) => lines.reduce((best, l) => (Math.abs(l - v) < Math.abs(best - v) ? l : best), v + d) ;
const pull = (v, lines, d) => { const l = near(v, lines, d); return Math.abs(l - v) < d ? l : v; };
export function dragRect(r, edge, dx, dy, linesX = [0, 50, 100], linesY = [0, 50, 100], d = 1.5) {
  const o = { ...r };
  if (edge === 'move') {
    o.x += dx; o.y += dy;
    const snap = (pos, size, lines) => { for (const k of [0, size, size / 2]) { const t = pull(pos + k, lines, d); if (t !== pos + k) return t - k; } return pos; };
    o.x = snap(o.x, o.w, linesX); o.y = snap(o.y, o.h, linesY);
    return o;
  }
  if (edge.includes('w')) { const x = Math.min(r.x + r.w - 4, pull(r.x + dx, linesX, d)); o.w = r.x + r.w - x; o.x = x; }
  if (edge.includes('e')) o.w = Math.max(4, pull(r.x + r.w + dx, linesX, d) - r.x);
  if (edge.includes('n')) { const y = Math.min(r.y + r.h - 3, pull(r.y + dy, linesY, d)); o.h = r.y + r.h - y; o.y = y; }
  if (edge.includes('s')) o.h = Math.max(3, pull(r.y + r.h + dy, linesY, d) - r.y);
  return o;
}
