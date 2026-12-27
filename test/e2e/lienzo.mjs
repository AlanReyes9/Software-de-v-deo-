// Prueba la aplicación real: editor del lienzo vertical, ahorro de memoria y grabación directa desde la gráfica.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ffmpeg = [process.env.CABINA_FFMPEG, '/usr/bin/ffmpeg'].find((p) => p && fs.existsSync(p)) || require('ffmpeg-static');
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabina-'));
const shots = process.env.SHOTS || dir;
const f = (n) => path.join(dir, n);
const ff = (...a) => spawnSync(ffmpeg, ['-hide_banner', '-y', ...a], { encoding: 'utf8', maxBuffer: 1e8 }).stderr;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return; await sleep(150); } throw new Error(`Tiempo agotado: ${what}`); };
const part = process.argv[2]; // lienzo o directo; sin nada, todo
const ok = (m) => console.log(`✔ ${m}`);

ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=40', '-f', 'lavfi', '-i', 'sine=440:d=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('v.mp4'));
ff('-f', 'lavfi', '-i', 'color=red:s=6000x4000', '-frames:v', '1', f('foto.png'));
const app = await _electron.launch({ executablePath: require('electron'), args: [root, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env: { ...process.env, CABINA_USER_DATA: f('datos'), XDG_VIDEOS_DIR: dir } });
const page = await app.firstWindow();
page.setDefaultTimeout(process.env.CABINA_LENTO ? 25000 : 6000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let rtmp = null;
try {
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  const ev = (fn, a) => page.evaluate(fn, a);
  const px = (x, y) => ev(([a, b]) => { const k = cabinaEngine.vertical; const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'); c.drawImage(k, a * k.width, b * k.height, 1, 1, 0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }, [x, y]);
  const is = async (what, x, y, w) => { let c; await until(`${what} (${w})`, async () => { c = await px(x, y); return c.every((v, i) => Math.abs(v - w[i]) < 40); }, 5000).catch((e) => { throw new Error(`${e.message}: ${c}`); }); };
  const BLUE = [0, 0, 255]; const GREEN = [0, 255, 0];

  const pick = (...n) => app.evaluate(({ dialog }, l) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: l }); }, n.map(f));
  const add = async (type) => { await page.click('#f-add'); await page.click(`[data-type=${type}]`); };
  if (part !== 'directo') {
  await ev(async () => { const e = cabinaEngine; for (const [name, color] of [['Azul', '#0000ff'], ['Verde', '#00ff00']]) await e.add({ type: 'color', name, color }); e.cut(e.sources[0].id); });
  assert.equal(await ev(() => cabinaEngine.vertical.width), 2); // sin usar no ocupa memoria
  await page.click('#f-vert'); await is('programa', 0.5, 0.5, BLUE);
  await page.click('#v-edit');
  await page.selectOption('#v-add', { label: 'Verde' });
  await is('elemento nuevo', 0.5, 0.45, GREEN); await is('alrededor', 0.05, 0.05, BLUE);
  const box = await page.locator('.vstage').boundingBox();
  const at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
  await page.mouse.move(...at(0.5, 0.45)); await page.mouse.down(); await page.mouse.move(...at(0.4, 0.3), { steps: 4 }); await page.mouse.move(...at(0.305, 0.153), { steps: 4 }); await page.mouse.up();
  let i = await ev(() => cabinaEngine.layout.items[1]);
  assert.ok(i.x === 0 && i.y === 0, `imán a la esquina: ${i.x}, ${i.y}`);
  await page.mouse.move(...at(0.6, 0.34)); await page.mouse.down(); await page.mouse.move(...at(0.8, 0.42), { steps: 4 }); await page.mouse.move(...at(0.995, 0.503), { steps: 4 }); await page.mouse.up();
  i = await ev(() => cabinaEngine.layout.items[1]); assert.ok(i.w === 100 && i.h === 50, `tamaño ${i.w}×${i.h}`);
  await is('mitad de arriba', 0.9, 0.45, GREEN); await is('mitad de abajo', 0.9, 0.55, BLUE);
  await page.screenshot({ path: path.join(shots, 'lienzo.png') });
  await page.click('#v-undo'); assert.ok(await ev(() => cabinaEngine.layout.items[1].w) < 70); await page.click('#v-undo'); await page.click('#v-undo');
  assert.equal(await ev(() => cabinaEngine.layout.items.length), 1);
  ok('lienzo: añadir, arrastrar con imán, cambiar de tamaño y deshacer');

  await page.getByLabel('Formato').selectOption('4:5'); assert.deepEqual(await ev(() => [cabinaEngine.vertical.width, cabinaEngine.vertical.height]), [720, 900]);
  await page.getByLabel('Formato').selectOption('9:16');
  await ev(() => cabinaEngine.add({ type: 'camara', name: 'Cam' })); await until('cámara', () => ev(() => cabinaEngine.sources[2].el?.videoWidth > 0));
  await page.getByLabel('Plantilla').selectOption('camara');
  await is('programa abajo', 0.5, 0.75, BLUE); await until('cámara arriba', async () => (await px(0.5, 0.02)).some((v, k) => Math.abs(v - BLUE[k]) > 60));
  // Transición dentro de un recuadro: no invade el resto del lienzo.
  await ev(() => { const e = cabinaEngine; e.setPreview(e.sources[1].id); e.go('mezclar', e.sources[1].id, 600); }); await is('programa nuevo', 0.5, 0.75, GREEN);
  await until('lienzos auxiliares liberados', () => ev(() => cabinaEngine.va.width + cabinaEngine.a.width === 0));
  await ev(() => cabinaEngine.togglePip(cabinaEngine.sources[0].id)); await sleep(600);
  const flat = await ev(() => JSON.stringify(cabinaEngine.sources[0].pip));
  await page.click('text=PiP: Azul'); await page.locator('[data-v=x]').fill('10'); await page.locator('[data-v=x]').press('Tab');
  await page.locator('[data-v=y]').fill('60'); await page.locator('[data-v=y]').press('Tab');
  await is('PiP movido en vertical', 0.3, 0.63, BLUE);
  const p = await ev(() => cabinaEngine.sources[0].pip); assert.ok(p.v); delete p.v; assert.equal(JSON.stringify(p), flat);
  await page.screenshot({ path: path.join(shots, 'lienzo2.png') });
  await page.getByLabel('Plantilla').selectOption('centrado'); await page.click('text=Listo');
  const saved = await ev(() => cabinaEngine.toJSON()); assert.equal(saved.vertical.back, 'desenfoque');
  await ev(async (d) => { const e = cabinaEngine; e.setLayout(null); await e.restore(d); }, saved);
  assert.deepEqual(await ev(() => cabinaEngine.toJSON().vertical), saved.vertical); assert.ok(await ev(() => !!cabinaEngine.sources[0].pip.v));
  ok('lienzo: formatos, plantillas, transición en su recuadro, PiP propio y guardado en la sesión');

  await ev(() => { cabinaEngine.clear(); cabinaEngine.setLayout(null); });
  await ev(() => cabinaEngine.add({ type: 'color', name: 'Fondo', color: '#000000' }));
  await pick('v.mp4'); await add('lista'); await until('vídeo', () => ev(() => cabinaEngine.sources[1]?.duration > 30));
  await ev(() => cabinaEngine.sources[1].seek(12));
  await until('vídeo dormido', () => ev(() => cabinaEngine.sources[1].asleep));
  assert.ok(await ev(() => { const s = cabinaEngine.sources[1]; return Math.abs(s.time - 12) < 0.1 && s.duration > 30 && !s.el.getAttribute('src'); }));
  // Mover la posición lo despierta un rato, enseña el fotograma nuevo y vuelve a dormirse allí.
  await ev(() => { const s = cabinaEngine.sources[1]; s.seek(5); s.seek(12); }); await until('despierta al buscar', () => ev(() => { const s = cabinaEngine.sources[1]; return !s.asleep && !s.parked && Math.abs(s.el.currentTime - 12) < 0.1; }));
  await until('se duerme otra vez', () => ev(() => cabinaEngine.sources[1].asleep));
  await ev(() => { cabinaEngine.cut(cabinaEngine.sources[1].id); }); await until('sigue donde estaba', () => ev(() => { const s = cabinaEngine.sources[1]; return !s.asleep && s.el.currentTime > 12.3 && s.el.currentTime < 20; }));
  await pick('foto.png'); await add('imagen'); await until('foto', () => ev(() => cabinaEngine.sources[2]?.img));
  assert.equal(await ev(() => cabinaEngine.sources[2].img.width), 2560);
  // Una lista colocada solo en el lienzo vertical también se reproduce.
  await ev(() => { const e = cabinaEngine; e.cut(e.sources[0].id); }); assert.equal(await ev(() => cabinaEngine.sources[1].playing), false);
  await ev(() => { const e = cabinaEngine; e.setLayout({ items: [{}, { src: e.sources[1].id, h: 40 }] }); }); assert.ok(await ev(() => cabinaEngine.vset.size === 1 && cabinaEngine.sources[1].playing));
  await ev(() => { const e = cabinaEngine; e.setLayout(null); e.cut(e.sources[1].id); });
  ok('memoria: los vídeos sin usar se cierran y vuelven al mismo punto; las fotos grandes se reducen');

  }
  if (part !== 'lienzo') {
  if (part) { await pick('v.mp4'); await add('lista'); await until('vídeo', () => ev(() => cabinaEngine.sources[0]?.duration > 30)); await ev(() => cabinaEngine.cut(cabinaEngine.sources[0].id)); }
  // Modo directo: el vídeo que sale del codificador se copia sin volver a codificarlo.
  await page.click('#b-settings'); assert.match(await page.textContent('#gpu-info'), /En uso: .+Compone la imagen: (sí|no)/); console.log(' ', (await page.textContent('#gpu-info')).slice(0, 170));
  await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir); await page.click('text=Cambiar carpeta');
  await ev(() => { window.cabinaDirect = true; });
  await page.click('#ok'); await until('ajustes', async () => !(await page.$eval('#dlg', (d) => d.open)));
  await page.click('#f-multi'); await page.selectOption('#dst-add', 'otro'); await page.fill('.dst input[placeholder^=rtmp]', 'rtmp://127.0.0.1:19361/live'); await page.fill('.dst input[type=password]', 'K'); await sleep(700); await page.click('#f-multi');
  rtmp = spawn(ffmpeg, ['-v', 'error', '-y', '-listen', '1', '-i', 'rtmp://127.0.0.1:19361/live/K', '-c', 'copy', f('directo.mkv')], { stdio: 'ignore' }); await sleep(400);
  await page.click('#f-rec'); await page.click('#f-live');
  await until('emisión', () => page.$eval('#dests', (e) => /en vivo/.test(e.textContent)), 30000); await sleep(6000);
  await page.click('#f-clip'); await until('clip', () => fs.existsSync(f('Clips')) && fs.readdirSync(f('Clips')).some((n) => n.endsWith('.mp4')));
  await page.click('#f-live'); await page.click('dialog button.accent, dialog .df button:has-text("Terminar")'); await page.click('#f-rec');
  const rec = () => fs.readdirSync(dir).find((n) => n.startsWith('Mi programa') && n.endsWith('.mp4'));
  await until('fin', async () => rec() && /^Grabar/.test((await page.textContent('#f-rec')).trim()) && /^Emitir/.test((await page.textContent('#f-live')).trim()), 30000); await sleep(1000);
  for (const [what, file] of [['grabación', f(rec())], ['emisión', f('directo.mkv')], ['clip', path.join(f('Clips'), fs.readdirSync(f('Clips'))[0])]]) {
    const out = ff('-v', 'info', '-i', file, '-vf', 'select=key,showinfo', '-f', 'null', '-');
    assert.match(out, /h264.*1280x720/, what); assert.match(out, /Audio: aac/, what); assert.ok(!/error|corrupt|non-monoton/i.test(out), `${what}: ${out.slice(-700)}`);
    const keys = [...out.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])); const gap = Math.max(...keys.slice(1).map((k, n) => k - keys[n]));
    assert.ok(keys.length >= 2 && gap < 3.2, `${what}: fotogramas clave ${keys}`);
    const all = ff('-i', file, '-map', '0:v', '-f', 'null', '-'); console.log(`  ${what}: ${/frame=\s*(\d+)/.exec(all.split('\r').pop())?.[1]} fotogramas, duración ${/Duration: ([\d:.]+)/.exec(all)?.[1]}, clave cada ${gap.toFixed(1)} s`);
  }
  ok('modo directo: grabación, emisión y clip sin volver a codificar');
  }
  assert.deepEqual(errors, []); ok('sin errores en la interfaz');
} catch (e) { await page.screenshot({ path: path.join(shots, 'fallo-lienzo.png') }).catch(() => {}); console.log(errors, e); process.exitCode = 1; await app.evaluate(({ app: a }) => a.exit(1)).catch(() => {}); } finally { rtmp?.kill(); await app.close().catch(() => {}); }
