// Pantallas divididas: una entrada formada por varias. Geometría pura, en % del cuadro.
import { cleanItem } from './lienzo.js';

export const MAX_BOXES = 10; // las mismas capas por entrada que ofrece vMix
const hex = (c, def) => (/^#[0-9a-f]{6}$/i.test(c) ? c : def);
const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);

export const cleanBox = (b = {}) => ({ ...cleanItem({ fit: 'llenar', ...b, src: b.src || '-' }), src: String(b.src || ''), over: !!b.over, border: num(b.border ?? 0, 0, 20, 0), color: hex(b.color, '#ffffff') });
export function cleanSplit(d = {}) {
  return {
    color: hex(d.color, '#10151c'), backSrc: String(d.backSrc || ''), tall: d.tall === 'igual' ? 'igual' : 'apilar',
    boxes: (Array.isArray(d.boxes) ? d.boxes : []).slice(0, MAX_BOXES).map(cleanBox)
  };
}

// Un recuadro w % ancho y w % alto conserva 16:9 porque el cuadro también lo es.
const wide = (x, y, w, o = {}) => ({ x, y, w, h: w, ...o });
export const SPLITS = {
  dos: ['Dos iguales', [wide(2, 26.5, 47), wide(51, 26.5, 47)]],
  mitades: ['Mitad y mitad', [{ x: 0, y: 0, w: 49.8, h: 100 }, { x: 50.2, y: 0, w: 49.8, h: 100 }]],
  principal: ['Grande y pequeña', [wide(2, 17, 64), wide(68, 33, 30)]],
  esquina: ['Completa con recuadro', [wide(0, 0, 100), wide(71, 68, 26, { border: 3 })]],
  presentacion: ['Presentación y ponente', [wide(26, 4, 72), { x: 2, y: 4, w: 22, h: 72 }]],
  entrevista: ['Entrevista con fondo', [{ x: 6, y: 12, w: 42, h: 66, border: 3 }, { x: 52, y: 12, w: 42, h: 66, border: 3 }]],
  tres: ['Tres columnas', [{ x: 0, y: 0, w: 33.1, h: 100 }, { x: 33.45, y: 0, w: 33.1, h: 100 }, { x: 66.9, y: 0, w: 33.1, h: 100 }]],
  unodos: ['Una y dos al lado', [wide(2, 17, 64), wide(68, 17, 30), wide(68, 51, 30)]],
  cuatro: ['Cuatro iguales', [wide(1, 1, 48.5), wide(50.5, 1, 48.5), wide(1, 50.5, 48.5), wide(50.5, 50.5, 48.5)]],
  unotres: ['Una y tres al lado', [wide(2, 14, 72), wide(76, 14, 22), wide(76, 39, 22), wide(76, 64, 22)]],
  unocuatro: ['Una arriba, cuatro abajo', [wide(14, 1, 72), wide(1, 75, 23.75), wide(25.75, 75, 23.75), wide(50.5, 75, 23.75), wide(75.25, 75, 23.75)]],
  seis: ['Seis iguales', [0, 1, 2, 3, 4, 5].map((i) => wide(1 + (i % 3) * 33, 17 + Math.floor(i / 3) * 33.5, 32))],
  nueve: ['Nueve iguales', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => wide(1 + (i % 3) * 33, 0.7 + Math.floor(i / 3) * 33.2, 32))]
};
// Reparte las entradas dadas por los recuadros de una plantilla.
export const splitBoxes = (key, ids = []) => SPLITS[key][1].map((b, i) => cleanBox({ ...b, src: ids[i] || '' }));

// En un cuadro alto los recuadros se apilan: dos personas lado a lado quedarían como dos tiras.
export function boxesFor(split, w, h) {
  const on = split.boxes.filter((b) => b.on && b.src);
  if (h <= w || split.tall !== 'apilar' || !on.length) return on;
  const cols = on.length > 4 ? 2 : 1; const rows = Math.ceil(on.length / cols);
  return on.map((b, i) => ({ ...b, x: (i % cols) * (100 / cols), y: Math.floor(i / cols) * (100 / rows), w: (i === on.length - 1 && on.length % cols ? 1 : 1 / cols) * 100, h: 100 / rows, fit: 'llenar', round: 0, border: 0 }));
}

export const FULL = { x: 0, y: 0, w: 100, h: 100, fit: 'auto', zoom: 100, fx: 50, fy: 50, round: 0, border: 0, color: '#ffffff', on: true };
const mix = (a, b, p) => a + (b - a) * p;
export function mixBox(a, b, p) {
  const o = { ...b, border: mix(a.border, b.border, p), color: a.border > b.border ? a.color : b.color, morph: { a, b, p } };
  for (const k of ['x', 'y', 'w', 'h', 'round']) o[k] = mix(a[k], b[k], p);
  return o;
}
const touch = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Fusión: lo que está en las dos escenas viaja de un sitio al otro; lo demás aparece o desaparece.
// from y to son listas de recuadros, de atrás a delante. Devuelve qué dibujar y con qué opacidad.
export function mergePlan(from, to, p) {
  const used = new Set();
  const pairs = to.map((b) => { const i = from.findIndex((a, k) => !used.has(k) && a.src === b.src); if (i >= 0) used.add(i); return [i, b]; });
  const shared = pairs.filter(([i]) => i >= 0);
  // Un recuadro que estaba encima de algo que se mueve sigue encima mientras se desvanece.
  const over = (box, k, scene, mates) => mates.some((m) => m < k && touch(scene[m], box));
  const under = []; const above = [];
  const matesFrom = shared.map(([i]) => i); const matesTo = pairs.flatMap(([i], k) => (i >= 0 ? [k] : []));
  from.forEach((a, k) => { if (!used.has(k) && p < 1) (over(a, k, from, matesFrom) ? above : under).push({ box: a, alpha: 1 - p }); });
  pairs.forEach(([i, b], k) => { if (i < 0 && p > 0) (over(b, k, to, matesTo) ? above : under).push({ box: b, alpha: p }); });
  return [...under, ...shared.map(([i, b]) => ({ box: mixBox(from[i], b, p), alpha: 1 })), ...above];
}
export const canMerge = (from, to) => from.some((a) => a.src && to.some((b) => b.src === a.src));
