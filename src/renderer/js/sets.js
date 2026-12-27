// Sets virtuales: un plató de fondo, pantallas, personas recortadas con croma, una mesa delante y una cámara que se acerca.
import { cleanSplit } from './division.js';

const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Number(v))) : def);
const tv = ([x, y, w, h]) => ({ x, y, w, h, fit: 'llenar', role: 'pantalla' });
const person = (x, y, w, h) => ({ x, y, w, h, fit: 'ajustar', fy: 100, role: 'persona' });
const shots = (...l) => l.map(([name, x, y, z]) => ({ name, x, y, z }));

// Las zonas de pantalla salen de tools/platos.py, que genera las imágenes.
export const SETS = {
  informativo: { name: 'Informativo', desk: true, boxes: [tv([44.9, 21.58, 43.32, 43.3]), person(-6, 16, 66, 62)], shots: shots(['General', 50, 50, 1], ['Medio', 36, 46, 1.45], ['Corto', 28, 42, 2.1], ['Pantalla', 67, 43, 1.9]) },
  entrevista: { name: 'Entrevista', desk: true, boxes: [tv([36.08, 28.84, 27.83, 27.81]), person(-9, 20, 62, 57), person(47, 20, 62, 57)], shots: shots(['General', 50, 50, 1], ['Los dos', 50, 47, 1.25], ['Izquierda', 22, 45, 2], ['Derecha', 78, 45, 2]) },
  loft: { name: 'Loft', desk: true, boxes: [tv([53.31, 31.21, 28.36, 28.4]), person(-1, 15, 66, 63)], shots: shots(['General', 50, 50, 1], ['Medio', 40, 46, 1.4], ['Corto', 32, 42, 2.1], ['Pantalla', 68, 46, 2.2]) },
  deportes: { name: 'Deportes', desk: true, boxes: [tv([11.44, 29.78, 25.24, 25.34]), tv([63.32, 29.78, 25.24, 25.34]), person(17, 14, 66, 62)], shots: shots(['General', 50, 50, 1], ['Medio', 50, 46, 1.45], ['Corto', 50, 40, 2.1]) },
  presentacion: { name: 'Presentación', desk: false, boxes: [tv([16.85, 19.94, 48.04, 48]), person(41, 16, 82, 82)], shots: shots(['General', 50, 50, 1], ['Medio', 60, 46, 1.35], ['Corto', 80, 36, 2.2], ['Pantalla', 41, 44, 1.9]) },
  propio: { name: 'Con tus imágenes', desk: false, boxes: [person(17, 14, 66, 84)], shots: shots(['General', 50, 50, 1], ['Medio', 50, 46, 1.5], ['Corto', 50, 40, 2.2]) }
};
export const SPEEDS = { corte: ['Corte', 0], rapida: ['Rápida', 900], media: ['Media', 2200], lenta: ['Lenta', 5000] };
export const MAX_SHOTS = 6;

export const cleanShot = (s = {}) => { const z = num(s.z, 1, 5, 1); return { name: String(s.name || 'Plano').slice(0, 20), ...inside(num(s.x, 0, 100, 50), num(s.y, 0, 100, 50), z), z }; };
// La cámara nunca enseña lo que hay fuera del plató.
export function inside(x, y, z) { const m = 50 / z; return { x: Math.min(100 - m, Math.max(m, x)), y: Math.min(100 - m, Math.max(m, y)) }; }

export function cleanSet(c = {}) {
  const set = SETS[c.set] ? c.set : 'informativo'; const def = SETS[set];
  const list = (Array.isArray(c.shots) && c.shots.length ? c.shots : def.shots).slice(0, MAX_SHOTS).map(cleanShot);
  return {
    set, desk: c.desk ?? def.desk, back: String(c.back || ''), front: String(c.front || ''), speed: SPEEDS[c.speed] ? c.speed : 'media',
    shots: list, shot: Math.floor(num(c.shot, 0, list.length - 1, 0)), split: cleanSplit(c.split || { boxes: def.boxes })
  };
}
// Pone las cámaras en los sitios de las personas y lo demás en las pantallas.
export function fillSet(key, list) {
  const people = list.filter((s) => ['camara', 'llamada', 'ndi'].includes(s.type)); const rest = list.filter((s) => !people.includes(s) && ['lista', 'diapositivas', 'pantalla', 'imagen', 'fotos', 'web', 'flujo', 'division'].includes(s.type));
  return SETS[key].boxes.map((b) => ({ ...b, src: (b.role === 'persona' ? people : rest).shift()?.id || '' }));
}

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export function camAt(a, b, p) {
  const e = ease(p); const z = a.z * (b.z / a.z) ** e; // el acercamiento se nota uniforme
  // El centro acompaña al tamaño del cuadro; si no, el movimiento se iría de lado al principio.
  const k = Math.abs(a.z - b.z) < 0.001 ? e : (1 / a.z - 1 / z) / (1 / a.z - 1 / b.z);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z };
}

export function setSource({ Source, card, mediaUrl }) {
  return class VirtualSet extends Source {
    constructor(e, c) { super(e, c); Object.assign(this, cleanSet(c)); this.cam = { ...this.shots[this.shot] }; }
    get scenic() { return true; } // tiene recuadros, pero no se descompone como una pantalla dividida
    async start() { this.load(); }
    urls() { return this.set === 'propio' ? [this.back && mediaUrl(this.back), this.front && mediaUrl(this.front)] : [`/sets/${this.set}.webp`, SETS[this.set].desk && `/sets/${this.set}-mesa.webp`]; }
    // Las dos imágenes ocupan unos 30 MB abiertas: solo están en memoria mientras el set se ve.
    async load() {
      const job = (this.job = {}); this.sleeping = false; this.missing = '';
      const imgs = await Promise.all(this.urls().map(async (u) => {
        if (!u) return null;
        const el = new Image(); el.src = u;
        try { await el.decode(); } catch { this.missing = 'No se puede abrir la imagen del set'; return null; }
        const k = Math.min(1, 2560 / el.naturalWidth);
        return createImageBitmap(el, { resizeWidth: Math.round(el.naturalWidth * k), resizeHeight: Math.round(el.naturalHeight * k), resizeQuality: 'high' });
      }));
      if (job !== this.job || this.dead) { imgs.forEach((i) => i?.close()); return; }
      this.close(); this.imgs = imgs;
    }
    close() { this.imgs?.forEach((i) => i?.close()); this.imgs = null; }
    idle(unused, now) {
      if (!unused) { this.unusedAt = 0; if (this.sleeping) this.load(); return; }
      this.unusedAt ||= now;
      if (this.imgs && now - this.unusedAt > 5000) { this.close(); this.job = null; this.sleeping = true; }
    }
    use(key) { const d = SETS[key]; const old = this.split.boxes.map((b) => b.src); Object.assign(this, cleanSet({ set: key, speed: this.speed, back: this.back, front: this.front })); this.split.boxes.forEach((b, i) => { b.src = old[i] || ''; }); this.desk = d.desk; this.cam = { ...this.shots[0] }; this.move = null; this.load(); }
    go(i, speed = this.speed) {
      const to = this.shots[i]; if (!to) return;
      this.shot = i; const ms = SPEEDS[speed][1];
      this.move = ms ? { from: { ...this.view() }, at: performance.now(), ms, i } : null;
      if (!ms) this.cam = { ...to };
      this.engine.changed();
    }
    view() {
      const m = this.move;
      if (m) { const p = (performance.now() - m.at) / m.ms; const to = this.shots[m.i]; if (p >= 1 || !to) { this.move = null; if (to) this.cam = { ...to }; } else this.cam = camAt(m.from, to, p); }
      return this.cam;
    }
    paint(ctx, w, h) { this.render(ctx, w, h, this.view()); }
    render(ctx, w, h, cam) {
      const { engine } = this;
      if ((engine.depth || 0) > 3) return;
      engine.depth = (engine.depth || 0) + 1;
      ctx.save();
      try {
        ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
        // El plató es siempre 16:9; en un cuadro vertical se ve su altura completa alrededor de lo que mira la cámara.
        const H = Math.max(h, (w * 9) / 16) * cam.z; const W = (H * 16) / 9;
        const pin = (c, full, view) => Math.min(0, Math.max(view - full, view / 2 - (c / 100) * full));
        ctx.translate(pin(cam.x, W, w), pin(cam.y, H, h));
        const [back, front] = this.imgs || [];
        if (back) ctx.drawImage(back, ...cover(back, W, H)); else { ctx.fillStyle = '#1b1e24'; ctx.fillRect(0, 0, W, H); }
        const boxes = this.split.boxes.filter((b) => b.on && b.src);
        const draw = (over) => { for (const b of boxes) if (b.over === over) engine.drawBox(ctx, b, W, H); };
        draw(false);
        if (front && this.desk) ctx.drawImage(front, ...cover(front, W, H));
        draw(true);
      } finally { ctx.restore(); engine.depth -= 1; }
      if (this.set === 'propio' && !this.back) card(ctx, w, h, this.name, 'Elige la imagen de fondo en los ajustes');
      else if (this.missing) card(ctx, w, h, this.name, this.missing, '#ff9d8a');
    }
    stop() { super.stop(); this.job = null; this.close(); }
    toJSON() { const { set, desk, back, front, speed, shots: list, shot, split } = this; return structuredClone({ ...this.base(), set, desk, back, front, speed, shots: list, shot, split }); }
  };
}
function cover(img, W, H) { const k = Math.max(W / img.width, H / img.height); const w = img.width * k; const h = img.height * k; return [(W - w) / 2, (H - h) / 2, w, h]; }
