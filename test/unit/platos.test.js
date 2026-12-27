import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOOKS, applyLook, cleanFx, fxOn, fxPixel, params } from '../../src/renderer/js/efectos.js';
import { SETS, camAt, cleanSet, cleanShot, fillSet, inside } from '../../src/renderer/js/sets.js';
import { cleanSeconds } from '../../src/renderer/js/retardo.js';
import { Slides, converters, explain } from '../../src/main/presentaciones.js';
import { vmixFunction } from '../../src/main/control.js';

const one = (hex, f, ...xy) => fxPixel(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), params(cleanFx(f)), ...xy);
const at = (hex, k = {}) => one(hex, { key: { on: true, ...k } });

test('el croma quita la tela, también en sombra, y respeta piel, ropa y pelo', () => {
  for (const c of ['#00b140', '#0a9a3c', '#1fbf55', '#148a40']) assert.ok(at(c)[3] < 0.05, `${c} se quita (${at(c)[3]})`);
  for (const c of ['#c98f6b', '#ffffff', '#101010', '#2f4a7a', '#b0405f', '#808080', '#5a3825']) assert.ok(at(c)[3] > 0.95, `${c} se queda (${at(c)[3]})`);
  assert.ok(at('#0047bb', { color: '#0047bb' })[3] < 0.05); assert.ok(at('#c98f6b', { color: '#0047bb' })[3] > 0.95);
  const [r, g, b] = at('#a0c0a0'); assert.ok(g < 0.75 * 1 && g >= Math.max(r, b) - 0.001, 'baja el reflejo verde sin pasarse');
  assert.deepEqual(cleanFx({ key: { tol: 900, soft: 'x', color: 'rojo' } }).key, { on: false, color: '#00b140', tol: 100, soft: 22, spill: 70 });
});

test('efectos: sin ajustes la imagen no cambia, y cada uno hace lo suyo', () => {
  const same = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.003, `${a} ${b}`));
  same(one('#336699', {}), [0.2, 0.4, 0.6, 1]); assert.equal(fxOn(cleanFx()), false); assert.equal(fxOn(cleanFx({ sat: 5 })), true); assert.equal(fxOn(cleanFx({ sat: 5, on: false })), false);
  const bw = one('#c04020', { tone: 'bn' }); same([bw[0], bw[1]], [bw[1], bw[2]]); same(one('#ffffff', { tone: 'invertir' }), [0, 0, 0, 1]);
  assert.ok(one('#808080', { temp: 60 })[0] > one('#808080', { temp: 60 })[2]); assert.ok(one('#808080', { bright: 40 })[0] > 0.6); assert.ok(one('#808080', { gamma: 50 })[0] > 0.55);
  assert.equal(one('#050505', { luma: 'negro' })[3], 0); assert.equal(one('#a0a0a0', { luma: 'negro' })[3], 1); assert.equal(one('#ffffff', { luma: 'blanco' })[3], 0); assert.equal(one('#404040', { luma: 'blanco' })[3], 1);
  assert.equal(one('#808080', { cl: 10 }, 0.05)[3], 0); assert.equal(one('#808080', { cl: 10 }, 0.15)[3], 1); assert.ok(one('#808080', { vignette: 100 }, 0, 0)[0] < 0.2);
  for (const n of Object.keys(LOOKS)) { const f = applyLook(cleanFx({ key: { on: true }, cl: 5, sat: 90 }), n); assert.ok(f.key.on && f.cl === 5 && f.sat !== 90); assert.deepEqual(cleanFx(f), f); }
});

test('croma: la ropa oscura, el pelo y la piel no se vuelven transparentes', () => {
  const green = { color: '#2aa24a' };
  for (const c of ['#2f4a7a', '#26385c', '#1c1a18', '#c98f6b', '#808080', '#ffffff', '#b0405f']) assert.equal(at(c, green)[3], 1, c);
  for (const c of ['#2aa24a', '#1c7a35', '#36c45c', '#155a28']) assert.equal(at(c, green)[3], 0, c);
  for (const c of ['#c98f6b', '#1c1a18', '#a03030', '#808080']) assert.equal(at(c, { color: '#0047bb' })[3], 1, c);
});

test('la cámara del set no sale del plató y se mueve sin saltos', () => {
  assert.deepEqual(inside(0, 100, 2), { x: 25, y: 75 }); assert.deepEqual(inside(10, 90, 1), { x: 50, y: 50 });
  const a = cleanShot({ x: 50, y: 50, z: 1 }); const b = cleanShot({ x: 20, y: 40, z: 2.5 });
  const near = (c, d) => ['x', 'y', 'z'].forEach((k) => assert.ok(Math.abs(c[k] - d[k]) < 1e-6));
  near(camAt(a, b, 0), a); near(camAt(a, b, 1), b); near(camAt(b, a, 1), a);
  for (let p = 0; p <= 1; p += 0.05) { const c = camAt(a, b, p); const i = inside(c.x, c.y, c.z); assert.ok(Math.abs(i.x - c.x) < 0.01 && Math.abs(i.y - c.y) < 0.01, `dentro en ${p}`); }
  const flat = camAt({ x: 30, y: 50, z: 2 }, { x: 60, y: 50, z: 2 }, 0.5); assert.ok(Math.abs(flat.x - 45) < 1e-6);
});

test('un set coloca cámaras detrás de la mesa y el resto en las pantallas', () => {
  const s = [{ id: 'v', type: 'lista' }, { id: 'c1', type: 'camara' }, { id: 't', type: 'rotulo' }, { id: 'c2', type: 'camara' }];
  assert.deepEqual(fillSet('entrevista', s).map((b) => b.src), ['v', 'c1', 'c2']); assert.deepEqual(fillSet('presentacion', []).map((b) => b.src), ['', '']);
  for (const [k, d] of Object.entries(SETS)) {
    const c = cleanSet({ set: k }); assert.equal(c.split.boxes.length, d.boxes.length); assert.ok(c.shots.length >= 3);
    const files = k === 'propio' ? [] : [`${k}.webp`, `${k}-mini.webp`, ...(d.desk ? [`${k}-mesa.webp`] : [])];
    for (const f of files) assert.ok(fs.existsSync(new URL(`../../src/renderer/sets/${f}`, import.meta.url)), f);
  }
  assert.deepEqual(cleanSet(structuredClone(cleanSet({ set: 'loft', shot: 2, desk: false }))).shot, 2); assert.equal(cleanSet({ set: '../x', shot: 99 }).set, 'informativo');
});

test('segundos de retardo dentro de lo que cabe', () => { assert.deepEqual([0, -3, 2.26, 'a', 500].map(cleanSeconds), [5, 1, 2.3, 5, 120]); });

test('las presentaciones se convierten una vez y prueban cada programa por orden', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diapo-')); const file = path.join(dir, 'Mi charla.pptx'); fs.writeFileSync(file, 'x');
  let runs = 0; const js = (code) => ({ cmd: process.execPath, args: (i, o) => ['-e', code, i, o], key: false });
  const bad = { name: 'PowerPoint', ...js('process.exit(3)') }; const good = { name: 'LibreOffice', ...js("require('fs').writeFileSync(process.argv[2], 'PDF')"), key: true };
  const list = () => { runs += 1; return [bad, good]; };
  const s = new Slides(path.join(dir, 'c'), list);
  const [a, b] = await Promise.all([s.open(file), s.open(file)]);
  assert.equal(a, b); assert.equal(runs, 1); assert.equal(fs.readFileSync(a, 'utf8'), 'PDF'); assert.deepEqual(fs.readdirSync(path.join(dir, 'c')), [path.basename(a)], 'sin restos');
  await s.open(file); assert.equal(runs, 1, 'reutiliza'); await s.open(file, true); assert.equal(runs, 2, 'vuelve a leer');
  fs.writeFileSync(file, 'xx'); assert.notEqual(await s.open(file), a, 'cambia con el original');
  await assert.rejects(new Slides(path.join(dir, 'd'), () => []).open(file), /hace falta PowerPoint, Keynote o LibreOffice/);
  await assert.rejects(new Slides(path.join(dir, 'e'), () => [bad]).open(file), /No se pudo convertir/);
  await assert.rejects(s.open(path.join(dir, 'no.pptx')), /No se encuentra/); await assert.rejects(s.open(path.join(dir, 'no.pdf')), /No se encuentra/);
  assert.match(explain('Keynote', 'execution error: Not authorized to send Apple events to Keynote. (-1743)'), /Automatización/); assert.equal(explain('Keynote', 'otra cosa'), '');
  assert.equal(converters({ SystemRoot: 'C:\\Windows' }, 'win32')[0].name, 'PowerPoint');
});

test('vMix pasa diapositivas y elige planos', () => {
  const out = []; const st = { inputs: [{ id: 'a', name: 'Charla' }], pvw: 'a', pgm: 'a', master: {} }; const f = (q) => vmixFunction(new URLSearchParams(q), st, (c) => out.push(c));
  f('Function=NextPicture&Input=1'); f('Function=PreviousPicture'); f('Function=SelectIndex&Input=Charla&Value=3');
  assert.deepEqual(out, [{ cmd: 'slide', id: 'a', d: 1 }, { cmd: 'slide', id: 'a', d: -1 }, { cmd: 'pick', id: 'a', i: 2 }]); assert.throws(() => f('Function=SelectIndex&Input=1'));
});
