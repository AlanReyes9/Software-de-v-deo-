// Prueba la aplicación real: presentaciones, croma, sets virtuales y retardo de vídeo.
// Con un argumento («diapositivas», «set» o «retardo») pasa solo esa parte.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { converters } from '../../src/main/presentaciones.js';

const require = createRequire(import.meta.url);
const ffmpeg = [process.env.CABINA_FFMPEG, '/usr/bin/ffmpeg'].find((p) => p && fs.existsSync(p)) || require('ffmpeg-static');
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabina-'));
const shots = process.env.SHOTS || dir;
const f = (n) => path.join(dir, n);
const ff = (...a) => { const r = spawnSync(ffmpeg, ['-v', 'error', '-y', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return; await sleep(100); } throw new Error(`Tiempo agotado: ${what}`); };
const ok = (m) => console.log(`✔ ${m}`);
const part = process.argv[2]; const has = (n) => !part || part === n;

for (const n of ['tres.pdf', 'tres.pptx']) fs.copyFileSync(path.join(root, 'test/fixtures', n), f(n));
// Persona de prueba: un bloque rojo sobre una tela verde con sombras.
ff('-f', 'lavfi', '-i', 'color=0x00b140:s=1280x720', '-vf', 'drawbox=x=0:y=0:w=320:h=720:color=0x078a35:t=fill,drawbox=x=440:y=160:w=400:h=560:color=0xc83c3c:t=fill', '-frames:v', '1', f('persona.png'));
for (const [n, c] of [['azul', 'blue'], ['amarillo', 'yellow']]) ff('-f', 'lavfi', '-i', `color=${c}:s=640x360`, '-frames:v', '1', f(`${n}.png`));
ff('-f', 'lavfi', '-i', 'sine=440:r=48000:d=30', f('tono.wav'));

const env = { ...process.env, CABINA_USER_DATA: f('datos'), XDG_VIDEOS_DIR: dir };
const flags = process.platform === 'linux' ? ['--no-sandbox'] : [];
const app = await _electron.launch({ executablePath: process.env.CABINA_APP || require('electron'), args: [...(process.env.CABINA_APP ? [] : [root]), ...flags], env });
const page = await app.firstWindow();
page.setDefaultTimeout(process.env.CABINA_LENTO ? 25000 : 6000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
try {
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  const ev = (fn, a) => page.evaluate(fn, a);
  const pick = (...names) => app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files }); }, names.map(f));
  const px = (x, y) => ev(([a, b]) => { const k = document.querySelector('#pgm'); return [...k.getContext('2d').getImageData(a * k.width, b * k.height, 1, 1).data].slice(0, 3); }, [x, y]);
  const near = (c, w, t = 60) => c.every((v, i) => Math.abs(v - w[i]) < t);
  const is = (x, y, c, t) => async () => near(await px(x, y), c, t);
  const add = async (type) => { await page.click('#f-add'); await page.click(`[data-type=${type}]`); };
  const last = () => ev(() => cabinaEngine.sources.at(-1).id);
  const close = async () => { await page.click('#dlg .df .accent'); await until('cerrar diálogo', () => ev(() => !document.querySelector('#dlg').open)); };
  const file = async (type, n) => { const was = await ev(() => cabinaEngine.sources.length); await pick(n); await add(type); await until(n, () => ev((x) => cabinaEngine.sources.length === x && !document.querySelector('#dlg').open, was + 1)); return last(); };
  const RED = [254, 0, 0]; const GREEN = [0, 180, 0]; const BLUE = [0, 0, 254]; const YELLOW = [255, 255, 0]; const SKIN = [200, 60, 60];
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 860));

  if (has('diapositivas')) {
    const id = await file('diapositivas', 'tres.pdf'); const count = () => ev((x) => cabinaEngine.get(x).count, id);
    await until('presentación abierta', async () => (await count()) === 3, 30000); await ev((x) => cabinaEngine.cut(x), id);
    await until('diapositiva 1', is(0.5, 0.4, RED));
    await page.click('.is-pgm .rows button:last-child'); await until('diapositiva 2', is(0.5, 0.4, GREEN));
    await page.keyboard.press('PageDown'); await until('diapositiva 3', is(0.5, 0.4, BLUE)); await page.keyboard.press('PageDown'); await sleep(300); assert.ok(await is(0.5, 0.4, BLUE)(), 'se queda en la última');
    await page.keyboard.press('PageUp'); await until('vuelve a la 2', is(0.5, 0.4, GREEN)); assert.equal(await page.locator('.is-pgm .rows span').textContent(), '2 de 3');
    await page.click('.is-pgm .edit'); await page.waitForSelector('[data-slide="2"]'); await sleep(600); await page.screenshot({ path: path.join(shots, 'platos-diapositivas.png') });
    await page.click('[data-slide="0"]'); await until('salto a la 1', is(0.5, 0.4, RED)); await close(); ok('PDF: botones, teclado y salto a una diapositiva');

    const list = converters(); const n = await file('diapositivas', 'tres.pptx');
    await until('conversión terminada', () => ev((x) => cabinaEngine.get(x).count === 3 || cabinaEngine.get(x).error, n), 200000);
    const err = await ev((x) => cabinaEngine.get(x).error, n); const office = list.find((c) => c.name === 'LibreOffice');
    if (office) { assert.equal(err, ''); await ev((x) => { cabinaEngine.get(x).jump(2); cabinaEngine.cut(x); }, n); await until('PowerPoint al aire', is(0.5, 0.4, BLUE)); ok(`PowerPoint convertido con ${office.name}`); } else if (err) { assert.match(err, /PDF/); ok(`sin programa que lo convierta, avisa: ${err}`); } else ok('PowerPoint convertido');
  }

  if (has('set')) {
    const wall = await file('imagen', 'amarillo.png'); const man = await file('imagen', 'persona.png');
    await add('set'); await page.click('[data-set=informativo]'); await page.waitForSelector('#shot-add'); const id = await last();
    await ev(([s, w, m]) => { const b = cabinaEngine.get(s).split.boxes; b[0].src = w; b[1].src = m; cabinaEngine.cut(s); }, [id, wall, man]);
    // La persona ocupa el centro de su recuadro: x de -6 a 60 y y de 16 a 78, en 16:9.
    await until('pantalla del plató', is(0.75, 0.4, YELLOW)); assert.ok(near(await px(0.27, 0.5), SKIN)); assert.ok(near(await px(0.12, 0.4), [0, 177, 64], 40), 'todavía con tela');
    await page.locator('.vlist select').nth(1).click({ force: true }).catch(() => {}); await page.keyboard.press('Escape').catch(() => {});
    await ev(() => document.querySelector('#dlg').open && document.querySelector('#dlg').close()); await sleep(200);
    await page.locator('.tile', { hasText: 'persona' }).first().locator('.fxb').click(); await page.click('#key-auto');
    await until('tela fuera', async () => { const c = await px(0.12, 0.4); return c[1] < 110; }); await sleep(300); await page.screenshot({ path: path.join(shots, 'platos-efectos.png') });
    assert.ok(near(await px(0.27, 0.5), SKIN, 30), 'la persona se queda'); const shade = await px(0.05, 0.4); assert.ok(shade[1] < 110, `la tela en sombra también se quita: ${shade}`);
    await page.click('#key-on'); await until('croma apagado', async () => near(await px(0.12, 0.4), [0, 177, 64], 40));
    await page.locator('.dropper').click({ position: { x: 20, y: 20 } }); await until('color tomado de la imagen', async () => (await px(0.12, 0.4))[1] < 110); ok('croma: detectar, apagar y tomar el color de la imagen');
    await close();
    // Un efecto de color sobre un set entero, y otro sobre la imagen; copiar y pegar entre entradas.
    await page.locator('.is-pgm .fxb').click(); await page.locator('[data-fxs=color]').evaluate((d) => { d.open = true; }); await page.selectOption('#fx-tone', 'bn'); await until('set en blanco y negro', async () => { const c = await px(0.75, 0.4); return Math.max(...c) - Math.min(...c) < 8 && c[0] > 100; });
    await page.getByRole('button', { name: 'Copiar efectos' }).click(); await page.click('#fx-reset'); await until('sin efectos', is(0.75, 0.4, YELLOW)); await page.click('#fx-paste'); await until('pegados', async () => { const c = await px(0.75, 0.4); return Math.abs(c[0] - c[2]) < 8; });
    await page.click('#fx-on'); await until('apagados', is(0.75, 0.4, YELLOW)); await page.click('#fx-reset'); await close(); ok('efectos: sobre un set, copiar, pegar, apagar y quitar');
    assert.ok(!near(await px(0.27, 0.745), SKIN), 'la mesa tapa a la persona');
    await page.click('.is-pgm [data-shot="3"]'); await until('la cámara se acerca a la pantalla', async () => near(await px(0.1, 0.5), YELLOW) && near(await px(0.9, 0.5), YELLOW)); await until('fin del movimiento', () => ev((x) => !cabinaEngine.get(x).move, id));
    await page.click('.is-pgm [data-shot="0"]'); await sleep(300); const z = await ev((x) => cabinaEngine.get(x).view().z, id); assert.ok(z < 1.9); await until('plano general', () => ev((x) => cabinaEngine.get(x).view().z === 1, id));
    await page.click('.is-pgm .edit'); await page.waitForSelector('#shot-add'); await sleep(400); await page.screenshot({ path: path.join(shots, 'platos-set.png') });
    await page.click('#dlg [data-set=presentacion]'); await until('cambio de plató', () => ev((x) => cabinaEngine.get(x).imgs?.[0] && !cabinaEngine.get(x).imgs[1], id)); await until('pantalla del otro plató', is(0.4, 0.4, YELLOW)); await close();
    const saved = await ev(() => cabinaEngine.toJSON()); await ev((d) => cabinaEngine.restore(d), saved); const s2 = await ev((x) => { const s = cabinaEngine.get(x); return [s.set, s.split.boxes.map((b) => b.src), s.shots.length]; }, id);
    assert.deepEqual(s2, ['presentacion', [wall, man], 4]); assert.ok(await ev((x) => cabinaEngine.get(x).fx.key.on, man)); ok('set virtual: mesa, planos, cambio de plató y sesión guardada');
    await ev((x) => cabinaEngine.remove(x), id);
  }

  if (has('retardo')) {
    const a = await file('imagen', 'azul.png'); const b = await file('imagen', 'amarillo.png');
    await add('retardo'); await page.selectOption('#delay-src', ''); await page.fill('#delay-s', '3'); await page.click('#ok'); const id = await last();
    await ev(([x, y]) => { cabinaEngine.cut(x); cabinaEngine.setPreview(y); }, [a, b]);
    const seen = () => ev((x) => { const c = document.createElement('canvas'); c.width = 16; c.height = 9; const g = c.getContext('2d'); cabinaEngine.scene(g, x, 16, 9); return [...g.getImageData(8, 4, 1, 1).data].slice(0, 3); }, id);
    await until('retardo lleno', async () => near(await seen(), BLUE), 30000);
    // Se corta en el programa y el retardo tarda tres segundos en enseñarlo.
    await sleep(500); const t = Date.now(); await ev((y) => cabinaEngine.cut(y), b); await sleep(1500); assert.ok(near(await seen(), BLUE), 'sigue en el pasado');
    await until('llega el corte', async () => near(await seen(), YELLOW, 80)); const late = (Date.now() - t) / 1000; assert.ok(late > 2.5 && late < (process.env.CABINA_LENTO ? 7 : 4.2), `tardó ${late} s`); ok(`retardo del programa: ${late.toFixed(1)} s con 3 pedidos`);
    const mem = await ev((x) => cabinaEngine.get(x).bytes, id); assert.ok(mem > 0 && mem < 8e6, `${mem} bytes guardados`);

    await pick('tono.wav'); await add('lista'); await until('tono', () => ev(() => cabinaEngine.sources.at(-1).type === 'lista')); const tone = await last();
    await ev(([d, s]) => { const e = cabinaEngine; e.get(d).set(2); e.get(d).use(s); e.get(d).audio.afv = false; }, [id, tone]); await sleep(600);
    const level = (x) => ev((k) => Math.max(...cabinaEngine.mixer.channels.get(k).meter.level), x);
    await ev((s) => { const l = cabinaEngine.get(s); l.autoplay = false; l.play(); }, tone); await until('tono suena', async () => (await level(tone)) > -40); const s0 = Date.now(); assert.ok((await level(id)) < -50, 'el retardo aún calla');
    await until('tono retrasado', async () => (await level(id)) > -40); const wait = (Date.now() - s0) / 1000; assert.ok(wait > 1.2 && wait < 4, `sonido a los ${wait} s`); ok(`sonido retrasado ${wait.toFixed(1)} s con 2 pedidos`);
    await ev((x) => cabinaEngine.remove(x), tone); await until('avisa si falta la entrada', () => ev((x) => cabinaEngine.get(x).gone, id));
    await ev((x) => cabinaEngine.remove(x), id); await sleep(300);
  }
  assert.deepEqual(errors, []); ok('sin errores en la interfaz');
} catch (e) {
  await page.screenshot({ path: path.join(shots, 'fallo-platos.png') }).catch(() => {});
  console.error('Errores de la interfaz:', errors, '\nCarpeta:', dir, '\nAvisos:', await page.locator('.toast').allTextContents().catch(() => [])); throw e;
} finally { await Promise.race([app.close().catch(() => {}), sleep(8000)]); }
process.exit(0);
