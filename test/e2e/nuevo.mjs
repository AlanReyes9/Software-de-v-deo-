// Prueba la aplicación real: salida vertical, clips, plugins web y control con protocolos OBS/vMix.
// En Linux sin pantalla: xvfb-run -a npm run test:e2e
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { obsAuth } from '../../src/main/control.js';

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


// Izquierda roja, centro verde, derecha azul: permite comprobar el encuadre vertical.
ff('-f', 'lavfi', '-i', 'color=red:s=1280x720:r=30:d=60,drawbox=x=427:w=426:h=720:c=lime:t=fill,drawbox=x=853:w=427:h=720:c=blue:t=fill', '-f', 'lavfi', '-i', 'sine=440:d=60', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('franjas.mp4'));
fs.writeFileSync(f('marcador.html'), `<body style="margin:0;background:transparent"><div id=a style="position:absolute;left:0;top:0;width:200px;height:200px;background:#f0f"></div><div style="position:absolute;left:400px;top:0;width:200px;height:200px;background:rgba(255,255,255,.5)"></div><script>
obsstudio.getCurrentScene(s=>{document.title=s.name});addEventListener('obsSceneChanged',e=>{document.getElementById('a').style.background=e.detail.name==='Fondo'?'#ff0':'#0ff'})</script></body>`);
const env = { ...process.env, CABINA_USER_DATA: f('datos'), XDG_VIDEOS_DIR: dir };
const args = [root, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
const app = await _electron.launch({ executablePath: require('electron'), args, env });
const page = await app.firstWindow();
page.setDefaultTimeout(process.env.CABINA_LENTO ? 25000 : 6000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let rtmp = null;
try {
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  const pick = (...names) => app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files }); }, names.map(f));
  const add = async (type) => { await page.click('#f-add'); await page.click(`[data-type=${type}]`); };
  const ev = (fn, a) => page.evaluate(fn, a);
  const px = (cv, x, y) => ev(([c, a, b]) => { const k = cabinaEngine[c]; return [...k.getContext('2d').getImageData(a * k.width, b * k.height, 1, 1).data].slice(0, 3); }, [cv, x, y]);
  const near = (c, w, t = 60) => c.every((v, i) => Math.abs(v - w[i]) < t);
  const RED = [254, 0, 0]; const GREEN = [0, 255, 0]; const BLUE = [0, 0, 254];

  await page.click('#b-settings');
  await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
  await page.click('text=Cambiar carpeta');
  await page.getByLabel('Qué se graba').selectOption('HV');
  await page.click('#ok'); await until('ajustes', async () => !(await page.$eval('#dlg', (d) => d.open)));
  await page.click('#f-multi'); await page.selectOption('#dst-add', 'otro'); await page.fill('.dst input[placeholder^=rtmp]', 'rtmp://127.0.0.1:19351/live'); await page.fill('.dst input[type=password]', 'K'); await page.getByLabel('Formato').selectOption('V'); await sleep(700); await page.click('#f-multi');

  await pick('franjas.mp4'); await add('lista');
  await until('vídeo', () => ev(() => cabinaEngine.sources[0]?.duration > 50));
  await ev(() => { cabinaEngine.sources[0].vFit = 'llenar'; cabinaEngine.cut(cabinaEngine.sources[0].id); });
  await page.click('#f-vert'); await sleep(500);
  assert.deepEqual(await ev(() => [cabinaEngine.vertical.width, cabinaEngine.vertical.height]), [720, 1280]);
  assert.ok(near(await px('vertical', 0.5, 0.1), GREEN));
  await ev(() => { cabinaEngine.sources[0].vFocus = 0; }); await sleep(150);
  assert.ok(near(await px('vertical', 0.5, 0.5), RED));
  await ev(() => { cabinaEngine.sources[0].vFit = 'desenfoque'; }); await sleep(150);
  assert.ok(near(await px('vertical', 0.95, 0.5), BLUE) && near(await px('vertical', 0.05, 0.5), RED));
  const bg = await px('vertical', 0.5, 0.05); assert.ok(bg[1] > 60 && bg[1] < 230, `fondo ${bg}`);
  ok('vertical: recorte con foco y fondo desenfocado');

  rtmp = spawn(ffmpeg, ['-v', 'error', '-y', '-listen', '1', '-i', 'rtmp://127.0.0.1:19351/live/K', '-c', 'copy', f('vertical.mkv')], { stdio: 'ignore' }); await sleep(400);
  await page.click('#f-rec'); await page.click('#f-live');
  await until('emisión vertical', () => page.$eval('#dests', (e) => /en vivo/.test(e.textContent)));
  await sleep(3500);
  await page.click('#f-add'); await page.click('[data-type=rotulo]'); await page.click('[data-title=clasico]'); await page.fill('textarea', 'María Torres'); await page.click('text=Listo');
  await ev(() => { const s = cabinaEngine.sources; s[0].vFit = 'llenar'; s[0].vFocus = 50; cabinaEngine.toggleLayer(0, s[1].id); }); await sleep(600);
  await page.screenshot({ path: path.join(shots, 'vertical.png') });
  await page.click('#f-live'); await page.click('#ok'); await page.click('#f-rec');
  await until('fin', () => page.$eval('#f-rec', (b) => !b.classList.contains('on') && !b.disabled)); await sleep(500);
  const recs = fs.readdirSync(dir).filter((n) => n.startsWith('Mi programa_'));
  assert.equal(recs.length, 2);
  assert.match(ff('-i', f(recs.find((n) => !n.includes('vertical')))), /h264.*1280x720/);
  assert.match(ff('-i', f(recs.find((n) => n.includes('vertical')))), /h264.*720x1280/);
  assert.match(ff('-i', f('vertical.mkv'), '-f', 'null', '-'), /720x1280[\s\S]*frame=\s*\d{2,}/);
  ok('grabación horizontal y vertical a la vez, y emisión vertical');

  await page.selectOption('#f-clip-s', '15'); await page.click('#f-clip');
  await until('clip', () => fs.existsSync(f('Clips')) && page.$eval('#f-clip', (b) => !b.disabled));
  const clip = fs.readdirSync(f('Clips'))[0];
  const cd = Number(/Duration: 00:00:([\d.]+)/.exec(ff('-i', path.join(f('Clips'), clip)))[1]);
  assert.ok(cd > 13 && cd < 16.5, `clip de ${cd} s`);
  await page.click('.toast button:has-text("Editar")');
  await page.waitForFunction(() => document.querySelector('dialog video')?.duration > 13);
  await page.locator('.grip').nth(0).focus(); for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  await page.locator('.grip').nth(1).focus(); for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowLeft');
  await page.locator('dialog select').selectOption('vertical'); await sleep(300);
  await page.screenshot({ path: path.join(shots, 'clips.png') });
  await page.fill('dialog input[maxlength="80"]', 'Momento'); await page.click('#clip-export');
  await until('exportado', async () => fs.existsSync(f('Clips/Momento.mp4')) && page.$eval('#clip-export', (b) => !b.disabled && b.textContent === 'Exportar clip'));
  const ex = ff('-i', f('Clips/Momento.mp4')); assert.match(ex, /1080x1920/);
  assert.ok(Math.abs(Number(/Duration: 00:00:([\d.]+)/.exec(ex)[1]) - (cd - 5)) < 0.3);
  for (const k of ['vertical-fondo', 'cuadrado', 'horizontal']) { await ev(async ([file, format]) => window.cabina.exportClip({ file, start: 0, end: 1, format, focus: 50, name: `f-${format}` }), [path.join(f('Clips'), clip), k]); }
  assert.match(ff('-i', f('Clips/f-vertical-fondo.mp4')), /1080x1920/); assert.match(ff('-i', f('Clips/f-cuadrado.mp4')), /1080x1080/);
  // Una grabación completa también se puede recortar (duración calculada).
  await page.locator('.clip-list button', { hasText: 'Grabación' }).first().click();
  await page.waitForFunction(() => { const v = document.querySelector('dialog video'); return Number.isFinite(v.duration) && v.duration > 3; });
  assert.ok(await ev(() => window.cabina.exportClip({ file: '/etc/passwd', start: 0, end: 1, format: 'horizontal' }).then(() => false, () => true)));
  await page.click('dialog .df >> text=Cerrar');
  ok(`clips: guardar lo último (${cd} s), recortar y exportar en 4 formatos`);

  await pick('marcador.html');
  await page.click('#b-plugins'); await page.screenshot({ path: path.join(shots, 'plugins.png') });
  await page.click('#web-add'); await page.click('text=Elegir archivo HTML'); await page.click('#ok');
  await until('plugin web', () => ev(() => !!cabinaEngine.sources[2]?.view));
  const size = () => ev(() => { const v = cabinaEngine.sources[2].view; return `${v.width}x${v.height}`; });
  await until('tamaño del plugin', async () => (await size()) === '1280x720', 5000).catch(async () => assert.equal(await size(), '1280x720'));
  await ev(() => { cabinaEngine.toggleLayer(1, cabinaEngine.sources[2].id); }); await sleep(600);
  assert.ok(near(await px('program', 0.05, 0.1), [255, 0, 255], 10), `plugin ${await px('program', 0.05, 0.1)}`);
  assert.ok(near(await px('program', 0.4, 0.1), [128, 238, 128], 18), `transparencia ${await px('program', 0.4, 0.1)}`);
  assert.ok(near(await px('program', 0.9, 0.9), BLUE));
  await add('color'); await page.fill('dialog input[maxlength="60"]', 'Fondo'); await page.click('text=Listo');
  await ev(() => cabinaEngine.cut(cabinaEngine.sources[3].id));
  await until('evento obsSceneChanged', async () => near(await px('program', 0.05, 0.1), [255, 255, 0], 10));
  ok('plugin web con transparencia y eventos de OBS');

  await page.click('#b-plugins');
  await page.locator('dialog label.ck', { hasText: 'WebSocket' }).click(); await page.locator('dialog label.ck', { hasText: 'vMix' }).click();
  await page.locator('dialog input[type=number]').nth(0).fill('14455'); await page.locator('dialog input[type=number]').nth(1).fill('18088');
  await page.click('#ok'); await until('control', async () => !(await page.$eval('#dlg', (d) => d.open)));
  const password = await ev(async () => (await window.cabina.getSettings()).controlPassword);
  assert.ok(!fs.readFileSync(f('datos/ajustes.json'), 'utf8').includes(password));
  const connect = (pw) => new Promise((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:14455', 'obswebsocket.json'); const wait = new Map(); const events = [];
    ws.on('close', (code) => resolve({ code }));
    ws.on('message', (raw) => {
      const { op, d } = JSON.parse(raw);
      if (op === 0) ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, authentication: obsAuth(pw, d.authentication.salt, d.authentication.challenge) } }));
      if (op === 2) resolve({ ws, events, req: (requestType, requestData) => new Promise((r) => { const requestId = String(wait.size); wait.set(requestId, r); ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } })); }) });
      if (op === 5) events.push(d); if (op === 7) wait.get(d.requestId)(d);
    });
  });
  assert.equal((await connect('mala')).code, 4009);
  const obs = await connect(password);
  const scenes = (await obs.req('GetSceneList')).responseData; assert.equal(scenes.scenes.length, 4); assert.equal(scenes.currentProgramSceneName, 'Fondo');
  await obs.req('SetCurrentProgramScene', { sceneName: 'franjas' });
  await until('evento de escena', () => obs.events.some((e) => e.eventType === 'CurrentProgramSceneChanged' && e.eventData.sceneName === 'franjas'));
  assert.equal((await obs.req('NoExiste')).requestStatus.code, 204);
  assert.equal((await obs.req('SetCurrentProgramScene', { sceneName: 'x' })).requestStatus.code, 600);
  obs.ws.close();
  const vmix = (q, o) => fetch(`http://127.0.0.1:18088/api/${q}`, o);
  await until('fin de transición', () => ev(() => !cabinaEngine.trans));
  assert.equal((await vmix('?Function=Cut&Input=4')).status, 200); await until('corte vMix', () => ev(() => cabinaEngine.pgmId === cabinaEngine.sources[3].id));
  await vmix('?Function=SetText&Input=2&Value=Hola%20%26%20adi%C3%B3s'); await sleep(700);
  const x = await (await vmix('')).text(); assert.match(x, /<active>4<\/active>/); assert.match(x, /Hola &amp; adiós/);
  assert.equal((await vmix('?Function=Cut&Input=1', { headers: { Origin: 'https://malo.com' } })).status, 403);
  assert.equal((await vmix('?Function=Inventada')).status, 500);
  ok('control por protocolo de OBS (con contraseña) y de vMix');

  await page.screenshot({ path: path.join(shots, 'principal2.png') });
  assert.deepEqual(errors, []);
  ok('sin errores en la interfaz');
} catch (e) {
  await page.screenshot({ path: path.join(shots, 'fallo2.png') }).catch(() => {});
  console.error('Errores de la interfaz:', errors, '\nCarpeta:', dir);
  throw e;
} finally {
  rtmp?.kill('SIGKILL');
  await app.close();
}
