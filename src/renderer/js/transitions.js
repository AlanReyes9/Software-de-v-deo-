export const TRANSITIONS = {
  mezclar: 'Mezclar', fusion: 'Fusión', fundido: 'Fundido a negro', barrido: 'Barrido', deslizar: 'Deslizar', empujar: 'Empujar', iris: 'Iris',
  zoom: 'Zoom', cruce: 'Zoom cruzado', volar: 'Volar', girar: 'Volar y girar', cubo: 'Cubo', cortinilla: 'Cortinilla'
};
export const cleanStinger = (d = {}) => ({ src: String(d?.src || ''), color: /^#[0-9a-f]{6}$/i.test(d?.color) ? d.color : '#1f6fb5', cut: Math.min(95, Math.max(5, Number(d?.cut) || 50)) });
export const cleanKeys = (keys) => [['mezclar', 700], ['fusion', 800], ['fundido', 1000], ['cortinilla', 1200]].map(([type, ms], i) => ({ type: TRANSITIONS[keys?.[i]?.type] ? keys[i].type : type, ms: Math.min(20000, Math.max(50, Number(keys?.[i]?.ms) || ms)) }));
export const ease = (p) => p * p * (3 - 2 * p);

// Proyección de las dos caras de un cubo que gira 90°. s recorre la cara de -1 a 1.
export function cubePoint(face, s, p) {
  const a = (p * Math.PI) / 2;
  const [x, z] = face === 'a' ? [s, 1] : [1, -s];
  const rx = x * Math.cos(a) - z * Math.sin(a);
  const rz = x * Math.sin(a) + z * Math.cos(a);
  const scale = 4 / (5 - rz);
  return { x: rx * scale, scale };
}

function cubeFace(ctx, img, face, p, w, h) {
  const n = 96;
  for (let i = 0; i < n; i++) {
    const l = cubePoint(face, (2 * i) / n - 1, p);
    const r = cubePoint(face, (2 * (i + 1)) / n - 1, p);
    const x0 = (w / 2) * (1 + l.x);
    const x1 = (w / 2) * (1 + r.x);
    if (x1 <= x0) continue; // cara de espaldas a la cámara
    const hh = (h * (l.scale + r.scale)) / 2;
    ctx.drawImage(img, (i * w) / n, 0, w / n, h, x0, (h - hh) / 2, x1 - x0 + 0.7, hh);
  }
}

// Tres bandas inclinadas tapan el cuadro; el cambio ocurre debajo mientras está cubierto.
function bands(ctx, color, p, w, h) {
  const skew = h * 0.35; const span = w + skew * 2;
  ['#0d1116', color, '#eef1f4'].forEach((c, i) => {
    const q = p * 1.36 - (2 - i) * 0.09;
    const head = Math.min(1, Math.max(0, q / 0.5)); const tail = Math.min(1, Math.max(0, (q - 0.62) / 0.5));
    if (head <= tail) return;
    const x0 = -skew + span * ease(tail); const x1 = -skew + span * ease(head);
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(x0, h); ctx.lineTo(x0 + skew, 0); ctx.lineTo(x1 + skew, 0); ctx.lineTo(x1, h); ctx.fill();
  });
}

// a y b son lienzos con las escenas saliente y entrante; p va de 0 a 1.
// o: { color, cut, over } de la cortinilla; over(ctx) dibuja la entrada elegida como cortinilla.
export function drawTransition(ctx, type, a, b, p, w, h, o = {}) {
  ctx.globalAlpha = 1;
  const black = () => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); };
  const about = (img, k, x = 0, y = 0, turn = 0) => { ctx.save(); ctx.translate(w / 2 + x, h / 2 + y); ctx.rotate(turn); ctx.scale(k, k); ctx.drawImage(img, -w / 2, -h / 2); ctx.restore(); };
  if (type === 'fundido') {
    black();
    ctx.globalAlpha = p < 0.5 ? 1 - p * 2 : p * 2 - 1;
    ctx.drawImage(p < 0.5 ? a : b, 0, 0);
  } else if (type === 'barrido') {
    const x = Math.round(w * p);
    ctx.drawImage(a, 0, 0);
    if (x > 0) ctx.drawImage(b, 0, 0, x, h, 0, 0, x, h);
  } else if (type === 'deslizar') {
    ctx.drawImage(a, 0, 0); ctx.drawImage(b, Math.round(w * (1 - p)), 0);
  } else if (type === 'empujar') {
    const x = Math.round(w * p);
    ctx.drawImage(a, -x, 0); ctx.drawImage(b, w - x, 0);
  } else if (type === 'iris') {
    ctx.drawImage(a, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.hypot(w, h) * 0.5 * p, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(b, 0, 0); ctx.restore();
  } else if (type === 'zoom') {
    ctx.drawImage(a, 0, 0); if (p > 0) { ctx.globalAlpha = Math.min(1, p * 3); about(b, p); }
  } else if (type === 'cruce') {
    about(a, 1 + p * 0.8); ctx.globalAlpha = p; about(b, 1.8 - p * 0.8);
  } else if (type === 'volar' || type === 'girar') {
    ctx.drawImage(a, 0, 0); if (p > 0) about(b, 0.15 + p * 0.85, (1 - p) * w * 0.7, -(1 - p) * h * 0.7, type === 'girar' ? (1 - p) * Math.PI : 0);
  } else if (type === 'cubo') {
    black();
    cubeFace(ctx, a, 'a', p, w, h);
    cubeFace(ctx, b, 'b', p, w, h);
  } else if (type === 'cortinilla') {
    ctx.drawImage(p < (o.over ? (o.cut || 50) / 100 : 0.5) ? a : b, 0, 0);
    if (o.over) o.over(ctx); else bands(ctx, o.color || '#1f6fb5', p, w, h);
  } else {
    ctx.drawImage(a, 0, 0);
    ctx.globalAlpha = p;
    ctx.drawImage(b, 0, 0);
  }
  ctx.globalAlpha = 1;
}
