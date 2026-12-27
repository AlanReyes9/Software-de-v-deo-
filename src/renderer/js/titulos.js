// Titulador: cada título es un dibujo de 1280×720 hecho de textos, cajas e imágenes, con plantillas,
// animación de entrada y salida, y una lista de textos preparados. Aquí está el modelo y el dibujo.
export const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';
export const FONTS = ['Archivo', 'Barlow', 'Arial', 'Arial Black', 'Georgia', 'Helvetica Neue', 'Impact', 'Segoe UI', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
export const DW = 1280; export const DH = 720;
export const ANIMS = { fundido: 'Fundido', barrido: 'Barrido', izquierda: 'Desde la izquierda', derecha: 'Desde la derecha', subir: 'Desde abajo', bajar: 'Desde arriba', zoom: 'Zoom', corte: 'Sin animación' };
export const SOURCES = { '': 'Texto fijo', cinta: 'Cinta en movimiento', reloj: 'Hora actual', cuenta: 'Cuenta atrás', crono: 'Cronómetro', fecha: 'Fecha de hoy' };
export const TIMED = ['cuenta', 'crono'];

const num = (v, lo, hi, def) => (v !== '' && v !== null && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);
const tint = (c, def) => (isHex(c) || ['a', 'b', 't'].includes(c) ? c : def);
const uid = () => crypto.randomUUID().slice(0, 8);
const KINDS = ['texto', 'caja', 'imagen'];

export function cleanEl(e = {}) {
  const k = KINDS.includes(e.k) ? e.k : 'texto';
  const o = {
    id: String(e.id || uid()).slice(0, 40), k, name: String(e.name || { texto: 'Texto', caja: 'Caja', imagen: 'Imagen' }[k]).slice(0, 40),
    x: num(e.x, -1280, 2560, 0), y: num(e.y, -720, 1440, 0), w: num(e.w, 2, 3000, 300), h: num(e.h, 1, 2000, 60),
    color: tint(e.color, k === 'texto' ? 't' : 'b'), alpha: num(e.alpha, 0, 100, 100), round: num(e.round, 0, 100, 0)
  };
  if (e.role) o.role = String(e.role).slice(0, 20);
  if (k === 'texto') {
    Object.assign(o, {
      value: String(e.value ?? 'Texto').slice(0, 5000), source: SOURCES[e.source] ? e.source : '', size: num(e.size, 6, 400, 36), weight: num(e.weight, 100, 900, 600),
      font: String(e.font || '').replace(/["\\;]/g, '').slice(0, 60), align: ['left', 'center', 'right'].includes(e.align) ? e.align : 'left', lines: num(e.lines, 1, 20, 1), italic: !!e.italic, caps: !!e.caps, shadow: !!e.shadow, number: !!e.number
    });
  } else if (k === 'imagen') Object.assign(o, { src: String(e.src || ''), fit: e.fit === 'llenar' ? 'llenar' : 'ajustar' });
  else { if (['x', 'xy'].includes(e.hug)) o.hug = e.hug; if (e.like) o.like = String(e.like); }
  return o;
}
export function cleanDoc(d = {}) {
  d = d && typeof d === 'object' ? d : {};
  return {
    template: String(d.template || ''), font: String(d.font || 'Archivo').replace(/["\\;]/g, '').slice(0, 60),
    colors: { a: isHex(d.colors?.a) ? d.colors.a : '#1f6fb5', b: isHex(d.colors?.b) ? d.colors.b : '#10161d', t: isHex(d.colors?.t) ? d.colors.t : '#ffffff' },
    in: ANIMS[d.in] ? d.in : 'fundido', out: ANIMS[d.out] ? d.out : 'fundido', ms: num(d.ms, 0, 5000, 500), hold: num(d.hold, 0, 3600, 0),
    speed: num(d.speed, 10, 1000, 110), minutes: num(d.minutes, 0.05, 1440, 5), auto: d.auto !== false,
    els: (Array.isArray(d.els) ? d.els : []).slice(0, 60).map(cleanEl)
  };
}

/* ---------- Plantillas ---------- */
const T = (name, x, y, w, h, size, value, o = {}) => ({ k: 'texto', name, x, y, w, h, size, value, ...o });
const C = (x, y, w, h, color, o = {}) => ({ k: 'caja', x, y, w, h, color, ...o });
const I = (x, y, w, h, o = {}) => ({ k: 'imagen', x, y, w, h, ...o });
const BG = (o) => C(0, 0, DW, DH, 'b', { name: 'Fondo', ...o });

export const CATEGORIES = { tercio: 'Tercios inferiores', completa: 'Pantalla completa', cinta: 'Cintas', reloj: 'Relojes y cuentas', deporte: 'Marcadores', mosca: 'Moscas y avisos', chat: 'Comentarios' };
export const TITLES = {
  clasico: ['tercio', 'Clásico', { in: 'barrido', out: 'barrido', els: [C(64, 540, 660, 108, 'b', { id: 'caja', alpha: 90, hug: 'xy' }), C(64, 540, 9, 108, 'a', { like: 'caja' }), T('Nombre', 96, 550, 600, 52, 40, 'Nombre y apellido', { weight: 700 }), T('Cargo', 96, 602, 600, 34, 25, 'Cargo o tema', { weight: 500 })] }],
  doble: ['tercio', 'Dos barras', { in: 'izquierda', out: 'izquierda', els: [C(64, 540, 700, 62, 'a', { hug: 'x' }), C(64, 602, 700, 42, 'b', { hug: 'x', alpha: 95 }), T('Nombre', 84, 544, 660, 54, 38, 'Nombre y apellido', { weight: 750 }), T('Cargo', 84, 605, 660, 36, 23, 'Cargo o tema', { weight: 500 })] }],
  claro: ['tercio', 'Claro', { in: 'subir', out: 'subir', colors: { a: '#c62f3b', b: '#ffffff', t: '#12161c' }, els: [C(64, 552, 700, 64, 'b', { hug: 'x' }), C(64, 616, 700, 36, 'a', { hug: 'x' }), T('Nombre', 84, 556, 660, 56, 38, 'Nombre y apellido', { weight: 750 }), T('Cargo', 84, 618, 660, 32, 20, 'Cargo o tema', { weight: 600, color: '#ffffff' })] }],
  limpio: ['tercio', 'Solo texto', { in: 'fundido', out: 'fundido', els: [T('Nombre', 72, 548, 900, 62, 50, 'Nombre y apellido', { weight: 750, shadow: true }), T('Cargo', 72, 608, 900, 38, 27, 'Cargo o tema', { weight: 500, shadow: true })] }],
  centrado: ['tercio', 'Centrado', { in: 'zoom', out: 'fundido', els: [C(290, 548, 700, 100, 'b', { hug: 'xy', alpha: 90, round: 12 }), T('Nombre', 314, 556, 652, 50, 38, 'Nombre y apellido', { align: 'center', weight: 700 }), T('Cargo', 314, 606, 652, 32, 22, 'Cargo o tema', { align: 'center', color: 'a', weight: 600 })] }],
  dos: ['tercio', 'Dos personas', { in: 'subir', out: 'subir', els: [C(60, 552, 500, 92, 'b', { hug: 'x', alpha: 92 }), T('Nombre 1', 80, 560, 460, 44, 32, 'Primera persona', { weight: 700 }), T('Cargo 1', 80, 602, 460, 32, 21, 'Cargo', { weight: 500 }), C(720, 552, 500, 92, 'b', { hug: 'x', alpha: 92 }), T('Nombre 2', 740, 560, 460, 44, 32, 'Segunda persona', { align: 'right', weight: 700 }), T('Cargo 2', 740, 602, 460, 32, 21, 'Cargo', { align: 'right', weight: 500 })] }],
  tema: ['tercio', 'Tema con rótulo', { in: 'barrido', out: 'barrido', els: [C(64, 516, 420, 34, 'a', { hug: 'x' }), T('Sección', 80, 518, 390, 30, 19, 'Entrevista', { weight: 700 }), C(64, 550, 1000, 92, 'b', { hug: 'x', alpha: 94 }), T('Titular', 80, 556, 968, 80, 34, 'Escribe aquí el titular de la noticia en una o dos líneas', { lines: 2, weight: 700 })] }],
  red: ['tercio', 'Red social', { in: 'izquierda', out: 'izquierda', els: [C(64, 586, 460, 58, 'b', { hug: 'x', round: 100, alpha: 94 }), T('Usuario', 92, 592, 404, 46, 28, '@tu_usuario', { weight: 650 })] }],
  texto: ['completa', 'Texto o versículo', { in: 'fundido', out: 'fundido', els: [BG({ alpha: 90 }), T('Texto', 120, 120, 1040, 430, 60, 'Escribe aquí el texto', { align: 'center', lines: 10, weight: 600 }), T('Cita', 160, 580, 960, 50, 32, 'Cita o autor', { align: 'center', color: 'a', weight: 700 })] }],
  versiculo: ['completa', 'Texto abajo', { in: 'subir', out: 'subir', els: [C(0, 480, DW, 240, 'b', { alpha: 88 }), T('Texto', 90, 500, 1100, 150, 38, 'Escribe aquí el texto que acompaña la imagen', { align: 'center', lines: 4, weight: 600 }), T('Cita', 90, 656, 1100, 40, 25, 'Cita o autor', { align: 'center', color: 'a', weight: 700 })] }],
  portada: ['completa', 'Portada', { in: 'fundido', out: 'fundido', els: [BG(), C(0, 430, DW, 6, 'a'), T('Título', 90, 210, 1100, 200, 96, 'Título del programa', { lines: 2, weight: 800 }), T('Subtítulo', 90, 460, 1100, 56, 36, 'Subtítulo o fecha', { weight: 500 })] }],
  agenda: ['completa', 'Lista de temas', { in: 'fundido', out: 'fundido', els: [BG({ alpha: 94 }), T('Título', 100, 80, 1080, 80, 58, 'Hoy en el programa', { weight: 800 }), C(100, 172, 120, 6, 'a'), T('Temas', 100, 210, 1080, 420, 40, 'Primer tema\nSegundo tema\nTercer tema\nDespedida', { lines: 10, weight: 500 })] }],
  final: ['completa', 'Gracias por vernos', { in: 'fundido', out: 'fundido', els: [BG(), T('Mensaje', 90, 230, 1100, 130, 92, 'Gracias por vernos', { align: 'center', weight: 800 }), T('Redes', 90, 390, 1100, 60, 36, '@tu_usuario', { align: 'center', color: 'a', weight: 650 })] }],
  noticias: ['cinta', 'Cinta de noticias', { in: 'subir', out: 'subir', els: [C(0, 662, DW, 58, 'b', { alpha: 95 }), T('Noticias', 0, 662, DW, 58, 27, 'Primera noticia\nSegunda noticia', { source: 'cinta', weight: 600 }), C(0, 662, 220, 58, 'a', { hug: 'x' }), T('Etiqueta', 20, 662, 180, 58, 25, 'Última hora', { weight: 750 })] }],
  cintahora: ['cinta', 'Cinta con hora', { in: 'subir', out: 'subir', els: [C(0, 666, DW, 54, 'b', { alpha: 95 }), T('Noticias', 0, 666, 1150, 54, 25, 'Primera noticia\nSegunda noticia', { source: 'cinta', weight: 550 }), C(1150, 666, 130, 54, 'a'), T('Hora', 1150, 666, 130, 54, 27, '', { source: 'reloj', align: 'center', weight: 700 })] }],
  urgente: ['cinta', 'Titular y cinta', { in: 'subir', out: 'subir', colors: { a: '#b3202c', b: '#10161d', t: '#ffffff' }, els: [C(0, 566, DW, 96, 'a'), T('Titular', 40, 572, 1200, 84, 46, 'Titular de última hora', { weight: 800, lines: 2 }), C(0, 662, DW, 58, 'b'), T('Noticias', 0, 662, DW, 58, 26, 'Primera noticia\nSegunda noticia', { source: 'cinta', weight: 550 })] }],
  hora: ['reloj', 'Hora', { in: 'fundido', out: 'fundido', els: [C(1060, 40, 172, 56, 'b', { alpha: 88, hug: 'x' }), T('Hora', 1078, 40, 136, 56, 34, '', { source: 'reloj', align: 'right', weight: 700 })] }],
  empezamos: ['reloj', 'Empezamos en…', { in: 'fundido', out: 'fundido', els: [BG({ alpha: 92 }), T('Mensaje', 100, 190, 1080, 90, 48, 'Empezamos en breve', { align: 'center', weight: 600 }), T('Cuenta atrás', 100, 290, 1080, 210, 180, '', { source: 'cuenta', align: 'center', color: 'a', weight: 750 }), T('Detalle', 100, 530, 1080, 50, 30, '', { align: 'center', weight: 500 })] }],
  cuentaesquina: ['reloj', 'Cuenta en esquina', { in: 'fundido', out: 'fundido', els: [C(48, 40, 300, 60, 'b', { alpha: 90, hug: 'x' }), T('Mensaje', 66, 40, 130, 60, 21, 'Volvemos en', { weight: 550 }), T('Cuenta atrás', 200, 40, 130, 60, 34, '', { source: 'cuenta', weight: 750 })] }],
  crono: ['reloj', 'Cronómetro', { in: 'fundido', out: 'fundido', els: [C(48, 40, 170, 60, 'b', { alpha: 90 }), T('Tiempo', 48, 40, 170, 60, 38, '', { source: 'crono', align: 'center', weight: 750 })] }],
  marcador: ['deporte', 'Marcador compacto', { in: 'barrido', out: 'barrido', minutes: 45, auto: false, els: [C(48, 40, 470, 50, 'b', { alpha: 95 }), T('Local', 62, 40, 110, 50, 27, 'LOC', { weight: 750 }), C(174, 40, 56, 50, 'a'), T('Goles local', 174, 40, 56, 50, 30, '0', { align: 'center', weight: 800, number: true }), C(234, 40, 56, 50, 'a'), T('Goles visitante', 234, 40, 56, 50, 30, '0', { align: 'center', weight: 800, number: true }), T('Visitante', 304, 40, 104, 50, 27, 'VIS', { weight: 750 }), T('Tiempo', 410, 40, 100, 50, 25, '', { source: 'crono', align: 'center', weight: 600 })] }],
  marcadorgrande: ['deporte', 'Marcador grande', { in: 'subir', out: 'subir', auto: false, els: [C(140, 560, 1000, 90, 'b', { alpha: 95 }), T('Local', 164, 560, 350, 90, 38, 'Equipo local', { weight: 700, align: 'right' }), C(534, 560, 100, 90, 'a'), T('Puntos local', 534, 560, 100, 90, 54, '0', { align: 'center', weight: 800, number: true }), C(646, 560, 100, 90, 'a'), T('Puntos visitante', 646, 560, 100, 90, 54, '0', { align: 'center', weight: 800, number: true }), T('Visitante', 766, 560, 350, 90, 38, 'Equipo visitante', { weight: 700 }), C(540, 650, 200, 34, 'a', { name: 'Caja del detalle' }), T('Detalle', 540, 650, 200, 34, 20, 'Primera parte', { align: 'center', weight: 600 })] }],
  directo: ['mosca', 'En vivo', { in: 'fundido', out: 'fundido', colors: { a: '#c62f3b', b: '#10161d', t: '#ffffff' }, els: [C(48, 40, 150, 44, 'a', { hug: 'x' }), T('Aviso', 62, 40, 122, 44, 24, 'EN VIVO', { weight: 750 })] }],
  lugar: ['mosca', 'Lugar y hora', { in: 'izquierda', out: 'izquierda', els: [C(48, 40, 420, 74, 'b', { hug: 'x', alpha: 88 }), T('Lugar', 66, 44, 384, 38, 26, 'Ciudad, país', { weight: 700 }), T('Hora', 66, 78, 384, 30, 20, '', { source: 'reloj', weight: 500 })] }],
  logo: ['mosca', 'Logotipo', { in: 'fundido', out: 'fundido', els: [I(1080, 36, 160, 90, { name: 'Logotipo' })] }],
  comentario: ['chat', 'Comentario', { in: 'subir', out: 'fundido', ms: 400, els: [C(64, 470, 860, 180, 'b', { alpha: 95, round: 10, hug: 'xy' }), I(84, 490, 64, 64, { name: 'Foto', role: 'foto', round: 100, fit: 'llenar' }), T('Nombre', 166, 486, 560, 36, 24, 'Nombre de quien escribe', { role: 'nombre', weight: 700, color: 'a' }), T('Plataforma', 736, 486, 168, 36, 18, 'YouTube', { role: 'red', align: 'right', weight: 550, alpha: 70 }), T('Mensaje', 166, 524, 738, 112, 30, 'Aquí aparece el comentario elegido', { role: 'mensaje', lines: 4, weight: 550 })] }],
  comentarioclaro: ['chat', 'Comentario claro', { in: 'izquierda', out: 'izquierda', ms: 400, colors: { a: '#1f6fb5', b: '#ffffff', t: '#12161c' }, els: [C(64, 500, 860, 150, 'b', { hug: 'xy' }), T('Nombre', 88, 512, 600, 34, 23, 'Nombre de quien escribe', { role: 'nombre', weight: 750, color: 'a' }), T('Plataforma', 700, 512, 200, 34, 18, 'YouTube', { role: 'red', align: 'right', weight: 550, alpha: 65 }), T('Mensaje', 88, 548, 812, 88, 30, 'Aquí aparece el comentario elegido', { role: 'mensaje', lines: 3, weight: 600 })] }],
  pregunta: ['chat', 'Pregunta a pantalla completa', { in: 'fundido', out: 'fundido', els: [BG({ alpha: 94 }), T('Mensaje', 130, 140, 1020, 370, 56, 'Aquí aparece el comentario elegido', { role: 'mensaje', align: 'center', lines: 7, weight: 650 }), T('Nombre', 130, 540, 1020, 50, 32, 'Nombre de quien escribe', { role: 'nombre', align: 'center', weight: 700, color: 'a' }), T('Plataforma', 130, 588, 1020, 36, 21, 'YouTube', { role: 'red', align: 'center', weight: 500, alpha: 70 })] }]
};
export const fromTemplate = (key) => cleanDoc({ template: key, ...TITLES[TITLES[key] ? key : 'clasico'][2] });

// Sesiones guardadas antes del titulador: tipo, dos textos, un color y los minutos.
const OLD = { tercio: 'clasico', completo: 'texto', cinta: 'noticias', reloj: 'hora', cuenta: 'empezamos' };
export function fromOld(c) {
  const d = fromTemplate(OLD[c.kind] || 'clasico');
  if (isHex(c.color)) d.colors.a = c.color;
  if (c.minutes) d.minutes = num(c.minutes, 1, 600, 5);
  const f = fields(d);
  if (c.text !== undefined && f[0]) f[0].value = String(c.text);
  if (c.sub !== undefined && f[1]) f[1].value = String(c.sub);
  return d;
}

// Textos que se pueden escribir, en el orden en que se editan.
export const fields = (d) => d.els.filter((e) => e.k === 'texto' && (e.source === '' || e.source === 'cinta'));
export function findField(d, key) {
  const f = fields(d); const k = String(key ?? '').replace(/\.(text|source)$/i, '').trim().toLowerCase();
  if (k === 'text' || k === '') return f[0]; if (k === 'sub') return f[1];
  return f.find((e) => e.name.toLowerCase() === k || e.id === k) || (/^\d+$/.test(k) ? f[Number(k)] : f[0]);
}

/* ---------- Lista de textos en CSV ---------- */
const quote = (v) => (/[",\n;]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
export function toCsv(d, rows) {
  const f = fields(d);
  return [['Nombre de la fila', ...f.map((e) => e.name)], ...rows.map((r) => [r.name, ...f.map((e) => r.values[e.id] ?? '')])].map((l) => l.map(quote).join(',')).join('\r\n');
}
export function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, '');
  const head = text.slice(0, text.search(/[\r\n]|$/)); const sep = (head.match(/;/g) || []).length > (head.match(/,/g) || []).length ? ';' : ',';
  const out = [[]]; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && !cell) q = true;
    else if (c === sep) { out.at(-1).push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; out.at(-1).push(cell); cell = ''; out.push([]); } else cell += c;
  }
  out.at(-1).push(cell);
  return out.filter((l) => l.some((c) => c.trim()));
}
// Las columnas se emparejan por nombre; si ninguno coincide, por orden.
export function rowsFromCsv(d, text) {
  const [head, ...body] = parseCsv(text); if (!head) return [];
  const f = fields(d); const low = head.map((c) => c.trim().toLowerCase());
  const named = f.map((e) => low.indexOf(e.name.toLowerCase()));
  const match = named.some((i) => i >= 0); const first = match && !f.some((e) => e.name.toLowerCase() === low[0]) ? 1 : 0;
  return (match ? body : [head, ...body]).slice(0, 1000).map((l) => {
    const values = Object.fromEntries(f.map((e, i) => [e.id, (match ? (named[i] >= 0 ? l[named[i]] : '') : l[i]) ?? '']));
    return { name: (first ? l[0] : '') || Object.values(values).find(Boolean) || 'Fila', values };
  });
}

/* ---------- Dibujo ---------- */
export const clock = (s) => {
  const t = Math.max(0, Math.floor(s)); const p = (n) => String(n).padStart(2, '0');
  return (t >= 3600 ? `${p(Math.floor(t / 3600))}:` : '') + `${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`;
};
function wrap(ctx, text, max) {
  const lines = [];
  for (const par of text.split('\n')) {
    let line = '';
    for (let word of par.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(t).width > max) { lines.push(line); line = word; } else line = t;
      // Una palabra más larga que el renglón (una dirección, un grito) se parte.
      while (ctx.measureText(line).width > max && line.length > 1) { let n = line.length - 1; while (n > 1 && ctx.measureText(line.slice(0, n)).width > max) n--; lines.push(line.slice(0, n)); line = line.slice(n); word = line; }
    }
    lines.push(line);
  }
  return lines;
}
const fontOf = (d, e, px) => `${e.italic ? 'italic ' : ''}${e.weight} ${px}px "${e.font || d.font}", ${FONT}`;
const LINE = 1.18;

function textOf(d, e, env) {
  let v = e.value;
  if (e.source === 'reloj') v = new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  else if (e.source === 'fecha') v = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  else if (e.source === 'cuenta') v = clock(Math.ceil(d.minutes * 60 - env.elapsed));
  else if (e.source === 'crono') v = clock(env.elapsed);
  return e.caps ? v.toLocaleUpperCase('es') : v;
}

// Mide los textos y ajusta a su contenido las cajas que lo piden. Todo en unidades de diseño.
export function layout(ctx, d, env = { elapsed: 0 }) {
  const out = d.els.map((e) => ({ e, x: e.x, y: e.y, w: e.w, h: e.h }));
  for (const b of out) {
    const { e } = b;
    if (e.k !== 'texto') continue;
    b.text = textOf(d, e, env);
    if (e.source === 'cinta') continue;
    let px = e.size;
    for (;;) {
      ctx.font = fontOf(d, e, px);
      b.lines = e.lines > 1 ? wrap(ctx, b.text, e.w) : [b.text.replace(/\s*\n\s*/g, ' ')];
      b.tw = Math.max(0, ...b.lines.map((l) => ctx.measureText(l).width));
      if ((b.tw <= e.w + 0.5 && b.lines.length <= e.lines && b.lines.length * px * LINE <= Math.max(e.h, px * LINE) + 0.5) || px <= 9) break;
      px = Math.max(9, e.lines > 1 ? px * 0.94 : Math.min(px * 0.98, (px * e.w) / Math.max(1, b.tw)));
    }
    b.px = px; b.th = b.lines.length * px * LINE; b.empty = !b.text.trim();
  }
  const inside = (o, i) => i.e.x >= o.e.x - 1 && i.e.y >= o.e.y - 1 && i.e.x + i.e.w <= o.e.x + o.e.w + 1 && i.e.y + i.e.h <= o.e.y + o.e.h + 1;
  for (const o of out) {
    if (!o.e.hug) continue;
    const all = out.filter((i) => i !== o && inside(o, i)); const kids = all.filter((i) => i.lines);
    if (!kids.length) continue;
    const full = kids.filter((i) => !i.empty);
    o.empty = !full.length && !all.some((i) => i.img);
    const pad = Math.min(...kids.map((i) => (kids[0].e.align === 'right' ? o.e.x + o.e.w - i.e.x - i.e.w : i.e.x - o.e.x)));
    const lefts = full.filter((i) => i.e.align === 'left'); const side = full[0]?.e.align;
    // Con textos a los dos lados (nombre y plataforma) el ancho lo mandan juntos.
    if (side === 'left') {
      const rights = full.filter((i) => i.e.align === 'right');
      let need = Math.max(...lefts.map((i) => i.e.x - o.e.x + i.tw)); for (const r of rights) need = Math.max(need, ...lefts.filter((l) => l.e.y === r.e.y).map((l) => l.e.x - o.e.x + l.tw + 24 + r.tw));
      const w = Math.min(o.e.w, need + pad); const cut = o.e.w - w;
      o.w = w; for (const r of rights) r.x -= cut;
    } else if (side === 'right') { const w = Math.min(o.e.w, Math.max(...full.map((i) => o.e.x + o.e.w - (i.e.x + i.e.w - i.tw))) + pad); o.x = o.e.x + o.e.w - w; o.w = w; } else if (side) { const w = Math.min(o.e.w, Math.max(...full.map((i) => i.tw)) + pad * 2); o.x = o.e.x + (o.e.w - w) / 2; o.w = w; }
    if (o.e.hug === 'xy' && full.length) {
      const bottom = Math.max(...full.map((i) => i.e.y + (i.e.lines > 1 ? Math.min(i.e.h, i.th) : i.e.h)), ...all.filter((i) => i.e.k === 'imagen').map((i) => i.e.y + i.e.h));
      const under = Math.min(...kids.map((i) => o.e.y + o.e.h - i.e.y - i.e.h).filter((v) => v >= 0));
      const cut = Math.max(0, o.e.h - (bottom - o.e.y + under));
      o.h -= cut; o.y += cut; for (const i of all) i.y += cut;
      // Lo que se queda corto por varios renglones se pega arriba.
      for (const i of full) if (i.e.lines > 1) i.top = true;
    }
  }
  for (const o of out) if (o.e.like) { const m = out.find((i) => i.e.id === o.e.like); if (m) { o.y = m.y; o.h = m.h; o.empty = m.empty; if (o.e.w > 40) { o.x = m.x; o.w = m.w; } else o.x = m.x; } }
  return out;
}

// Pasa del diseño 16:9 al cuadro real. En vertical todo crece hasta ocupar el ancho y sube,
// porque las aplicaciones tapan la parte baja con sus botones.
function placer(list, w, h, base) {
  if (h < w) { const k = Math.min(w / DW, h / DH); const ox = (w - DW * k) / 2; const oy = (h - DH * k) / 2; const u = (b) => ({ x: b.x * k + ox, y: b.y * k + oy, w: b.w * k, h: b.h * k, k }); return (b) => { const r = u(b); if (b.x <= 0 && b.x + b.w >= DW) { r.x = 0; r.w = w; } if (b.y <= 0 && b.y + b.h >= DH) { r.y = 0; r.h = h; } return r; }; }
  const wide = (b) => b.x <= 0 && b.x + b.w >= DW; const high = (b) => b.y <= 0 && b.y + b.h >= DH;
  const seen = list.filter((b) => !b.empty && !(wide(b) && high(b))); if (!seen.length) seen.push({ x: 0, y: 0, w: DW, h: DH });
  const bodies = seen.filter((b) => !wide(b)); const hs = bodies.length ? bodies : seen;
  const edge = (b) => (b.lines && b.e.align === 'left' ? b.x + Math.min(b.w, b.tw) : b.x + b.w);
  const x0 = Math.min(...hs.map((b) => b.x)); const x1 = Math.max(...hs.map(edge));
  const y0 = Math.min(...seen.map((b) => b.y)); const y1 = Math.max(...seen.map((b) => b.y + b.h));
  const k = Math.min(w / 720, (w * 0.92) / Math.max(1, x1 - x0));
  const mid = (x0 + x1) / 2 / DW; const gw = (x1 - x0) * k;
  const gx = mid < 0.45 ? w * 0.05 : mid > 0.55 ? w * 0.95 - gw : (w - gw) / 2;
  const gh = (y1 - y0) * k; const cy = (y0 + y1) / 2 / DH;
  const gy = y1 - y0 > DH * 0.6 ? (h - gh) / 2 : cy > 0.6 ? h * (base / 100) - gh : cy < 0.35 ? h * 0.08 : (h - gh) / 2;
  return (b) => {
    const r = { x: gx + (b.x - x0) * k, y: gy + (b.y - y0) * k, w: b.w * k, h: b.h * k, k };
    if (wide(b)) { r.x = 0; r.w = w; } if (high(b)) { r.y = 0; r.h = h; }
    return r;
  };
}

const out3 = (p) => 1 - (1 - p) ** 3;
// env: { elapsed, now, show 0-1, leaving, base, image(src), initial }
// En un cuadro alto los textos largos se reparten en más renglones en vez de encogerse.
const narrow = (d) => ({ ...d, els: d.els.map((e) => (e.k !== 'texto' || e.source === 'cinta' || e.w <= 640 ? e : { ...e, w: 640, x: e.align === 'center' ? e.x + (e.w - 640) / 2 : e.align === 'right' ? e.x + e.w - 640 : e.x, lines: e.lines > 1 ? Math.min(20, e.lines * 2) : 1 })) });
const lum = (c) => [1, 3, 5].reduce((s, i, k) => s + parseInt(c.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) / 255;
// El color principal, aclarado cuando se usa como letra sobre un fondo oscuro.
const inked = (c, back) => (lum(back) < 0.4 && lum(c) < 0.55 ? `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.5 + 127).toString(16).padStart(2, '0')).join('')}` : c);

export function drawTitle(ctx, d, w, h, env) {
  if (h >= w) d = narrow(d);
  const list = layout(ctx, d, env); const at = placer(list, w, h, env.base ?? 80);
  const show = env.show ?? 1; const type = env.leaving ? d.out : d.in; const n = list.length;
  ctx.textBaseline = 'middle';
  list.forEach((b, i) => {
    const { e } = b;
    if (b.empty) return;
    const r = at(b);
    // Los elementos entran escalonados, de atrás a delante.
    const spread = n > 1 ? 0.3 : 0; const q = show >= 1 || type === 'corte' ? 1 : out3(Math.min(1, Math.max(0, (show - (spread * i) / Math.max(1, n - 1)) / (1 - spread))));
    if (q <= 0) return;
    ctx.save();
    ctx.globalAlpha *= e.alpha / 100;
    if (q < 1) {
      if (type === 'fundido') ctx.globalAlpha *= q;
      else if (type === 'barrido') { ctx.beginPath(); ctx.rect(r.x - 2, 0, (r.w + 4) * q, h); ctx.clip(); } else if (type === 'izquierda') ctx.translate(-(r.x + r.w) * (1 - q), 0);
      else if (type === 'derecha') ctx.translate((w - r.x) * (1 - q), 0); else if (type === 'subir') ctx.translate(0, (h - r.y) * (1 - q)); else if (type === 'bajar') ctx.translate(0, -(r.y + r.h) * (1 - q));
      else if (type === 'zoom') { ctx.globalAlpha *= q; const c = [r.x + r.w / 2, r.y + r.h / 2]; const z = 0.7 + 0.3 * q; ctx.translate(...c); ctx.scale(z, z); ctx.translate(-c[0], -c[1]); }
    }
    const color = isHex(e.color) ? e.color : e.k === 'texto' && e.color === 'a' ? inked(d.colors.a, d.colors.b) : d.colors[e.color]; const round = (Math.min(r.w, r.h) / 2) * (e.round / 100);
    if (e.k === 'caja') { ctx.fillStyle = color; ctx.beginPath(); if (round) ctx.roundRect(r.x, r.y, r.w, r.h, round); else ctx.rect(r.x, r.y, r.w, r.h); ctx.fill(); } else if (e.k === 'imagen') {
      const img = env.image?.(e.src);
      if (img) {
        const s = (e.fit === 'llenar' ? Math.max : Math.min)(r.w / img.w, r.h / img.h);
        if (e.fit === 'llenar' || round) { ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, round); ctx.clip(); }
        ctx.drawImage(img.el, r.x + (r.w - img.w * s) / 2, r.y + (r.h - img.h * s) / 2, img.w * s, img.h * s);
      } else if (e.role === 'foto') {
        const who = d.els.find((x) => x.role === 'nombre')?.value.replace(/^@/, '').trim() || '';
        ctx.fillStyle = d.colors.a; ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, round); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `700 ${r.h * 0.46}px "${d.font}", ${FONT}`; ctx.fillText([...who][0]?.toUpperCase() || '', r.x + r.w / 2, r.y + r.h * 0.53);
      }
    } else if (e.source === 'cinta') {
      ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.font = fontOf(d, e, e.size * r.k);
      const msg = `${b.text.split('\n').filter((l) => l.trim()).join('     •     ')}     •     `; const mw = Math.max(1, ctx.measureText(msg).width);
      for (let x = r.x - (((env.now / 1000) * d.speed * r.k) % mw); x < r.x + r.w; x += mw) ctx.fillText(msg, x, r.y + r.h * 0.52);
    } else {
      const px = b.px * r.k; const lh = px * LINE;
      ctx.fillStyle = color; ctx.textAlign = e.align; ctx.font = fontOf(d, e, px);
      if (e.shadow) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = px * 0.18; ctx.shadowOffsetY = px * 0.04; }
      const x = e.align === 'center' ? r.x + r.w / 2 : e.align === 'right' ? r.x + r.w : r.x;
      const y = b.top ? r.y + lh / 2 : r.y + r.h / 2 - ((b.lines.length - 1) * lh) / 2;
      b.lines.forEach((l, k) => ctx.fillText(l, x, y + k * lh + px * 0.04));
    }
    ctx.restore();
  });
}
