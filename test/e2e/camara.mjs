// Cámara virtual. Por defecto comprueba lo que se envía; con CAMARA_REAL=1 (Windows) la instala y la
// abre como lo haría otra aplicación.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabina-')); const shots = process.env.SHOTS || dir; const f = (n) => path.join(dir, n);
const real = !!process.env.CAMARA_REAL; const packed = process.env.CABINA_APP;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return; await sleep(150); } throw new Error(`Tiempo agotado: ${what}`); };
const ok = (m) => console.log(`✔ ${m}`);
const env = { ...process.env, CABINA_USER_DATA: f('datos'), XDG_VIDEOS_DIR: dir, ...(real ? {} : { CABINA_VCAM_PRUEBA: f('cam') }) };
const args = [...(packed ? [] : [root]), '--use-fake-ui-for-media-stream', ...(real ? [] : ['--use-fake-device-for-media-stream']), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
let app; let page; const errors = [];
async function open() {
  app = await _electron.launch({ executablePath: packed || require('electron'), args, env });
  page = await app.firstWindow(); page.setDefaultTimeout(process.env.CABINA_LENTO ? 25000 : 6000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5).catch(async (e) => {
    const st = await Promise.race([page.evaluate(() => ({ listo: document.readyState, visible: document.visibilityState, fotogramas: window.cabinaEngine?.frames, url: location.href })).catch((x) => x.message), sleep(3000).then(() => 'la página no responde')]);
    console.log('El programa no arrancó:', JSON.stringify(st), errors); throw e;
  });
}
const close = () => Promise.race([app.close().catch(() => {}), sleep(8000)]);
await open();
const ev = (fn, a) => page.evaluate(fn, a);
const near = (c, w) => c.every((v, i) => Math.abs(v - w[i]) < 45);
// Color [r,g,b] en una posición relativa de lo que recibe la otra aplicación.
async function seen(w, h, points) {
  if (!real) {
    const file = `${f('cam')}.${w}x${h}`; await until(`imagen de ${w}x${h}`, () => fs.existsSync(file)); await sleep(900);
    const b = fs.readFileSync(file); assert.equal(b.length, w * h * 4);
    return points.map(([x, y]) => { const i = (Math.floor(y * h) * w + Math.floor(x * w)) * 4; return [b[i + 2], b[i + 1], b[i]]; });
  }
  await sleep(1500);
  const r = await ev(async (pts) => {
    const d = (await navigator.mediaDevices.enumerateDevices()).find((x) => x.kind === 'videoinput' && /OBS/.test(x.label)); if (!d) return null;
    const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } } }); const v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play(); await new Promise((k) => setTimeout(k, 2500));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const k = c.getContext('2d'); k.drawImage(v, 0, 0); s.getTracks().forEach((t) => t.stop());
    return { w: c.width, h: c.height, p: pts.map(([x, y]) => [...k.getImageData(x * c.width, y * c.height, 1, 1).data].slice(0, 3)) };
  }, points);
  assert.ok(r, 'la cámara no aparece en la lista del sistema'); assert.deepEqual([r.w, r.h], [w, h]);
  return r.p;
}
try {
  if (real) await page.click('#f-cam').then(() => page.waitForSelector('#cam-go:not(:disabled)'));
  if (real) {
    assert.match(await page.textContent('#cam-go'), /Instalar/);
    await page.click('#cam-go'); await until('instalación', async () => /Encender/.test(await page.textContent('#cam-go')) || (await page.locator('.toast.err').count()) > 0, 240000);
    if (await page.locator('.toast.err').count()) throw new Error(await page.locator('.toast.err').first().textContent());
    ok('cámara virtual instalada en el sistema desde el programa');
    await close(); await open(); // una aplicación ya abierta no ve la cámara recién instalada hasta reiniciarse
  }
  await ev(async () => { const e = window.cabinaEngine; const a = await e.add({ type: 'color', name: 'Rojo' }); a.color = '#ff0000'; a.fill = '#ff0000'; e.cut(a.id); const b = await e.add({ type: 'color', name: 'PiP' }); b.color = '#0000ff'; Object.assign(b.pip, { size: 30, x: 100, y: 100, border: 0, shadow: false, shape: 'rect' }); e.togglePip(b.id); });
  await page.click('#f-cam'); await page.waitForSelector('#cam-go:not(:disabled)');
  await sleep(300); await page.screenshot({ path: path.join(shots, 'camara.png') });
  await page.click('#cam-go'); await until('encendida', () => page.$eval('#f-cam', (b) => b.classList.contains('on')));
  let [a, b] = await seen(1280, 720, [[0.2, 0.2], [0.85, 0.85]]); assert.ok(near(a, [255, 0, 0]) && near(b, [0, 0, 255]), `horizontal ${a} ${b}`);
  ok('horizontal: 1280×720 con el programa y el PiP');
  await page.click('[data-cam=V]'); await sleep(400); await page.screenshot({ path: path.join(shots, 'camara-vertical.png') });
  const [w, h] = await ev(() => [cabinaEngine.vertical.width, cabinaEngine.vertical.height]); assert.ok(h > w * 1.7, `${w}x${h}`);
  [a] = await seen(w, h, [[0.5, 0.5]]); assert.ok(near(a, [255, 0, 0]), `vertical ${a}`);
  ok(`vertical: ${w}×${h}, cambiada con la cámara encendida`);
  if (!real) fs.rmSync(`${f('cam')}.1280x720`);
  await page.locator('#cam-box input').check();
  let c; [a, b, c] = await seen(1280, 720, [[0.5, 0.5], [0.03, 0.5], [0.36, 0.5]]); assert.ok(near(a, [255, 0, 0]) && b[0] < 200 && near(c, [255, 0, 0]), `centrada ${a} ${b} ${c}`);
  ok('vertical centrada en 16:9');
  await page.click('dialog .df >> text=Cerrar'); await sleep(300);
  assert.equal(await page.$eval('#vert', (e) => e.hidden), false, 'el cuadro vertical sigue mientras la cámara lo usa');
  const fps = await ev(async () => { const n = cabinaEngine.frames; await new Promise((r) => setTimeout(r, 2000)); return (cabinaEngine.frames - n) / 2; }); console.log(`  programa: ${fps.toFixed(0)} fps con la cámara encendida`);
  await page.click('#f-cam'); await page.click('#cam-go'); await until('apagada', () => page.$eval('#f-cam', (e) => !e.classList.contains('on')));
  assert.equal(JSON.stringify((await ev(() => window.cabina.getSettings())).vcam), '{"format":"V","box":true}'); ok('se apaga y recuerda la forma elegida');
  await page.click('dialog .df >> text=Cerrar'); await until('vertical liberada', () => ev(() => cabinaEngine.vertical.width === 2));
  await page.click('#s-menu'); await sleep(200); await page.screenshot({ path: path.join(shots, 'menu.png') }); await page.keyboard.press('Escape');
  await page.click('#f-add'); await sleep(200); await page.screenshot({ path: path.join(shots, 'anadir.png') }); await page.keyboard.press('Escape');
  assert.deepEqual(errors.filter((e) => !/403/.test(e)), []); ok('sin errores en la interfaz');
} catch (e) { await page.screenshot({ path: path.join(shots, 'camara-fallo.png') }).catch(() => {}); console.log('Errores de la interfaz:', errors); throw e; } finally { await close(); }
process.exit(0);
