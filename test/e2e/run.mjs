// Prueba la aplicación real: mezcla, graba, emite a un servidor RTMP local y reconecta.
// En Linux sin pantalla: xvfb-run -a npm run test:e2e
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
const ff = (...a) => { const r = spawnSync(ffmpeg, ['-hide_banner', '-y', ...a], { encoding: 'utf8', maxBuffer: 1e8 }); return r.stderr; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return; await sleep(150); } throw new Error(`Tiempo agotado: ${what}`); };
const ok = (m) => console.log(`✔ ${m}`);

// Destello blanco + pitido simultáneos cada segundo, para medir la sincronía.
ff('-f', 'lavfi', '-i', "color=black:s=1280x720:r=30:d=30,drawbox=c=white:t=fill:enable='lt(mod(t,1),0.1)'", '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,1),0.1),0.5*sin(6283*t),0)':d=30:s=48000", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('sync.mp4'));
ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=3', '-f', 'lavfi', '-i', 'sine=440:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('Tema uno.mp4'));
ff('-f', 'lavfi', '-i', 'smptehdbars=s=1280x720:r=30:d=2', '-f', 'lavfi', '-i', 'sine=880:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('Anuncio.mp4'));
ff('-f', 'lavfi', '-i', 'color=red:s=200x200', '-frames:v', '1', f('logo.png'));
fs.writeFileSync(f('roto.mp4'), 'no es un vídeo');

const env = { ...process.env, CABINA_USER_DATA: f('datos'), XDG_VIDEOS_DIR: dir };
const args = [root, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
const app = await _electron.launch({ executablePath: require('electron'), args, env });
const page = await app.firstWindow();
const slow = !!process.env.CABINA_LENTO; // máquina de pruebas saturada: se exige que funcione, no la precisión
page.setDefaultTimeout(slow ? 25000 : 6000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let rtmp = null;
try {
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  const pick = (...names) => app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files }); }, names.map(f));
  const add = async (type) => { await page.click('#f-add'); await page.click(`[data-type=${type}]`); };
  const ev = (fn, a) => page.evaluate(fn, a);
  const pixel = (x, y) => ev(([a, b]) => [...cabinaEngine.pctx.getImageData(a * cabinaEngine.w, b * cabinaEngine.h, 1, 1).data].slice(0, 3), [x, y]);

  await page.click('#b-settings');
  await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
  await page.click('text=Cambiar carpeta');
  await page.click('#ok');
  await until('ajustes', async () => !(await page.$eval('#dlg', (d) => d.open)));
  await page.click('#f-multi'); await page.selectOption('#dst-add', 'otro'); await page.fill('.dst input[placeholder^=rtmp]', 'rtmp://127.0.0.1:19350/live'); await page.fill('.dst input[type=password]', 'CLAVE-SECRETA'); await sleep(700); await page.click('#f-multi');
  assert.ok(!fs.readFileSync(f('datos/ajustes.json'), 'utf8').includes('CLAVE-SECRETA'));
  ok('la clave de emisión no se guarda en texto plano');

  await add('camara'); await page.click('#ok');
  await until('cámara', () => ev(() => cabinaEngine.sources[0]?.el?.videoWidth > 0));
  await pick('sync.mp4'); await add('lista');
  await pick('Tema uno.mp4', 'roto.mp4', 'sync.mp4'); await add('lista');
  await pick('Anuncio.mp4'); await add('lista');
  await pick('logo.png'); await add('imagen');
  await page.click('#f-add'); await page.click('[data-type=rotulo]'); await page.click('[data-title=clasico]'); await page.fill('textarea', 'María Torres'); await page.screenshot({ path: path.join(shots, 'rotulo.png') }); await page.click('text=Listo');
  await add('mic'); await page.click('#ok');
  await until('entradas', () => ev(() => cabinaEngine.sources.length === 7 && cabinaEngine.sources[6].hasAudio));
  await until('duración', () => ev(() => cabinaEngine.sources[1].duration > 29));
  ok('entradas: cámara, listas, imagen, rótulo y micrófono');
  await ev(() => { cabinaEngine.sources[6].audio.mute = true; });

  // Salto dentro del archivo (exige peticiones por rango).
  await ev(() => cabinaEngine.sources[1].seek(20)); await until('salto', () => ev(() => Math.abs(cabinaEngine.sources[1].time - 20) < 0.2 && (cabinaEngine.sources[1].asleep || cabinaEngine.sources[1].el.readyState >= 2)));
  await ev(() => cabinaEngine.sources[1].seek(0));
  assert.equal(await ev(() => fetch('/media?f=/etc/passwd').then((r) => r.status)), 403);
  ok('salto en vídeo y acceso a archivos restringido');

  await ev(() => cabinaEngine.setPreview(cabinaEngine.sources[1].id));
  await page.keyboard.press('Space');
  await page.click('#f-rec');
  await until('grabando', () => page.$eval('#f-rec', (b) => b.classList.contains('on')));
  // Minimizada debe seguir grabando.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
  await sleep(6000);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
  await sleep(3000);
  await page.click('#f-rec');
  await until('fin de grabación', () => page.$eval('#f-rec', (b) => !b.classList.contains('on') && !b.disabled));
  const rec = fs.readdirSync(dir).filter((n) => n.startsWith('Mi programa_'));
  assert.equal(rec.length, 1);
  const info = ff('-i', f(rec[0]), '-vf', 'blackdetect=d=0.2:pix_th=0.3', '-af', 'silencedetect=n=-30dB:d=0.2', '-f', 'null', '-');
  const dur = /Duration: 00:00:([\d.]+)/.exec(info);
  assert.ok(dur && dur[1] > 7.5, `duración ${dur?.[1]}`);
  assert.match(info, /h264.*1280x720/); assert.match(info, /aac.*48000/);
  const flash = [...info.matchAll(/black_end:([\d.]+)/g)].map((m) => +m[1]);
  const beep = [...info.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]).filter((x) => x < dur[1] - 0.1); // al acabar el archivo ffmpeg también da por terminado el silencio
  const off = beep.map((b) => flash.map((x) => x - b).sort((p, q) => Math.abs(p) - Math.abs(q))[0]).filter((x) => Math.abs(x) < 0.5);
  console.log('  desfase vídeo-audio (ms):', off.map((x) => Math.round(x * 1000)).join(' '), '· duración', dur[1]);
  assert.ok(off.length >= 5 && (slow ? Math.abs(off.toSorted((p, q) => p - q)[off.length >> 1]) < 0.12 : off.slice(1).every((x) => Math.abs(x) < 0.12)), 'audio y vídeo desincronizados');
  ok('grabación MP4 válida y sincronizada, también minimizada');

  for (const t of ['fundido', 'mezclar', 'barrido', 'cubo']) {
    await ev((k) => { const e = cabinaEngine; const to = e.sources.find((s) => s.type === 'camara' && s.id !== e.pgmId) || e.sources[2]; e.go(k, to.id, 900); }, t);
    await sleep(450); await page.screenshot({ path: path.join(shots, `tr-${t}.png`) });
    await until('fin de transición', () => ev(() => !cabinaEngine.trans));
  }
  ok('transiciones');

  await ev(() => { const e = cabinaEngine; e.cut(e.sources[0].id); e.sources[4].layerPos = 'sup-der'; e.sources[4].layerSize = 15; e.toggleLayer(0, e.sources[4].id); e.toggleLayer(1, e.sources[5].id); });
  await sleep(700);
  const px = await pixel(0.9, 0.105); assert.ok(px[0] > 200 && px[1] < 60, `logo ${px}`);
  await ev(() => cabinaEngine.toggleBlack()); await sleep(1100);
  assert.deepEqual(await pixel(0.9, 0.105), [0, 0, 0]);
  await ev(() => cabinaEngine.toggleBlack()); await sleep(1000);
  ok('capas y fundido a negro');

  // PiP: botón de la tarjeta, configuración y arrastre sobre el programa.
  await ev(() => { cabinaEngine.sources[4].fit = 'llenar'; cabinaEngine.toggleLayer(0, cabinaEngine.sources[4].id); });
  const tile = page.locator('.tile').nth(4);
  await tile.locator('.pipb').click(); await sleep(600);
  const red = (c) => c[0] > 200 && c[1] < 60 && c[2] < 60;
  assert.ok(red(await pixel(0.85, 0.7)), 'PiP abajo a la derecha');
  await tile.locator('.pipc').click(); await page.click('[aria-label="Arriba a la izquierda"]');
  await page.locator('dialog select').selectOption('circulo'); await sleep(300);
  assert.ok(red(await pixel(0.1, 0.18)), 'PiP recolocado'); assert.ok(!red(await pixel(0.85, 0.7)));
  await page.screenshot({ path: path.join(shots, 'pip.png') });
  await page.click('text=Listo');
  const b = await page.locator('#pgm').boundingBox(); const k = Math.min(b.width / 1280, b.height / 720);
  const pt = (x, y) => [b.x + (b.width - 1280 * k) / 2 + x * k, b.y + (b.height - 720 * k) / 2 + y * k];
  await page.mouse.move(...pt(128, 130)); await page.mouse.down(); await page.mouse.move(...pt(640, 360), { steps: 5 }); await page.mouse.up(); await sleep(200);
  assert.ok(red(await pixel(0.5, 0.5)), 'PiP arrastrado');
  await tile.locator('.pipb').click(); await until('PiP retirado', () => ev(() => cabinaEngine.pips.length === 0));
  // Una cámara y una lista como PiP para la captura con emisión.
  await page.locator('.tile').nth(3).locator('.pipb').click();
  assert.ok(await ev(() => cabinaEngine.sources[3].playing), 'la lista arranca al entrar como PiP');
  await page.locator('.tile').nth(3).locator('.pipb').click();
  await until('la lista se pausa', () => ev(() => !cabinaEngine.sources[3].playing));
  await ev(() => cabinaEngine.togglePip(cabinaEngine.sources[0].id));
  ok('PiP: botón, configuración y arrastre');

  // Publicidad: Tema uno (3 s) → Anuncio (2 s) → regreso, saltando el archivo dañado.
  await ev(() => { const e = cabinaEngine; e.sources[2].load(0); e.ads.listId = e.sources[3].id; e.ads.armed = true; e.cut(e.sources[2].id); });
  await until('entra el anuncio', () => ev(() => cabinaEngine.pgmId === cabinaEngine.sources[3].id));
  await until('vuelve a la lista', () => ev(() => cabinaEngine.pgmId === cabinaEngine.sources[2].id));
  await until('salta el archivo dañado', () => ev(() => cabinaEngine.sources[2].index === 2 && cabinaEngine.sources[2].time > 0.3));
  ok('publicidad al finalizar el tema y salto de archivo dañado');

  const listen = (out) => spawn(ffmpeg, ['-v', 'error', '-y', '-listen', '1', '-i', 'rtmp://127.0.0.1:19350/live/CLAVE-SECRETA', '-c', 'copy', f(out)], { stdio: 'ignore' });
  const live = () => page.$eval('#dests', (e) => /en vivo/.test(e.textContent));
  rtmp = listen('vivo1.mkv'); await sleep(500);
  await page.click('#f-live');
  await until('emisión en vivo', live);
  await sleep(4000);
  await page.screenshot({ path: path.join(shots, 'principal.png') });
  rtmp.kill('SIGKILL');
  await until('detecta la caída', async () => !(await live()));
  assert.ok(!(await page.textContent('body')).includes('CLAVE-SECRETA'));
  rtmp = listen('vivo2.mkv');
  await until('reconexión', live, 40000);
  await sleep(4000);
  await page.click('#f-live'); await page.click('#ok');
  await until('fin de emisión', () => page.$eval('#f-live', (b) => !b.classList.contains('on') && !b.disabled));
  await sleep(800);
  for (const n of ['vivo1.mkv', 'vivo2.mkv']) assert.match(ff('-i', f(n), '-f', 'null', '-'), /h264[\s\S]*aac[\s\S]*frame=\s*\d{2,}/, n);
  ok('emisión RTMP con reconexión automática');

  await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, f('culto.cabina'));
  await page.click('#s-save'); await until('sesión', () => fs.existsSync(f('culto.cabina')));
  await page.click('#s-menu').then(() => page.click('#s-new')); await page.click('#ok');
  await until('vacía', () => ev(() => cabinaEngine.sources.length === 0));
  await pick('culto.cabina'); await page.click('#s-menu').then(() => page.click('#s-open'));
  await until('restaurada', () => ev(() => cabinaEngine.sources.length === 7 && cabinaEngine.sources[4].pip.shape === 'circulo' && cabinaEngine.sources[1].duration > 29 && cabinaEngine.sources[0].el?.videoWidth > 0));
  ok('guardar y abrir sesión');

  const [popup] = await Promise.all([app.waitForEvent('window'), page.click('#b-out')]);
  await popup.waitForFunction(() => document.querySelector('video').videoWidth === 1280);
  await popup.close();
  ok('salida externa');

  await page.click('#b-settings'); await page.screenshot({ path: path.join(shots, 'ajustes.png') }); await page.click('text=Cancelar');
  const bad = errors.filter((e) => !/403/.test(e));
  assert.deepEqual(bad, []);
  ok('sin errores en la interfaz');
} catch (e) {
  await page.screenshot({ path: path.join(shots, 'fallo.png') }).catch(() => {});
  console.error('Errores de la interfaz:', errors, '\nCarpeta:', dir);
  throw e;
} finally {
  rtmp?.kill('SIGKILL');
  await app.close();
}
