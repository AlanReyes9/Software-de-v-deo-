export const TRANSITIONS = { fundido: 'Fundido', mezclar: 'Mezclar', barrido: 'Barrido', cubo: 'Cubo' };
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

// a y b son lienzos con las escenas saliente y entrante; p va de 0 a 1.
export function drawTransition(ctx, type, a, b, p, w, h) {
  ctx.globalAlpha = 1;
  if (type === 'fundido') {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = p < 0.5 ? 1 - p * 2 : p * 2 - 1;
    ctx.drawImage(p < 0.5 ? a : b, 0, 0);
  } else if (type === 'barrido') {
    const x = Math.round(w * p);
    ctx.drawImage(a, 0, 0);
    if (x > 0) ctx.drawImage(b, 0, 0, x, h, 0, 0, x, h);
  } else if (type === 'cubo') {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    cubeFace(ctx, a, 'a', p, w, h);
    cubeFace(ctx, b, 'b', p, w, h);
  } else {
    ctx.drawImage(a, 0, 0);
    ctx.globalAlpha = p;
    ctx.drawImage(b, 0, 0);
  }
  ctx.globalAlpha = 1;
}
