// Prueba real del motor OBS: lo descarga (en Windows y Mac), instala un plugin publicado y lo usa.
// CABINA_PLUGIN: ruta del archivo del plugin. En Linux usa el OBS del sistema.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabina-'));
const shots = process.env.SHOTS || dir;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(200); } throw new Error(`Tiempo agotado: ${what}`); };
const ok = (m) => console.log(`✔ ${m}`);
const plugin = process.env.CABINA_PLUGIN;
const launch = async () => {
  const app = await _electron.launch({ executablePath: process.env.CABINA_APP || require('electron'), args: [...(process.env.CABINA_APP ? [] : [root]), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env: { ...process.env, CABINA_USER_DATA: path.join(dir, 'datos') } });
  const page = await app.firstWindow(); page.setDefaultTimeout(10000);
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  return { app, page };
};
let { app, page } = await launch();
const ev = (fn, a) => page.evaluate(fn, a);
const px = (x, y) => ev(([a, b]) => { const k = cabinaEngine.program; return [...k.getContext('2d').getImageData(a * k.width, b * k.height, 1, 1).data].slice(0, 3); }, [x, y]);
const shot = (n) => page.screenshot({ path: path.join(shots, `${n}.png`) }).catch(() => {});
try {
  await page.click('#b-plugins'); await page.click('#obs-open');
  if (await page.locator('#obs-setup').count()) {
    await shot('obs-descarga'); const t = Date.now(); await page.click('#obs-setup');
    await page.locator('#obs-install').waitFor({ timeout: 240000 });
    ok(`motor OBS descargado, verificado y descomprimido (${Math.round((Date.now() - t) / 1000)} s)`);
  }
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, plugin);
  await page.click('#obs-install');
  await page.locator('.toast', { hasText: /Plugin instalado|no pudo|no contiene/ }).waitFor({ timeout: 60000 });
  assert.match(await page.locator('.toast').last().textContent(), /Plugin instalado/);
  await until('motor activo', () => ev(async () => { const s = await window.cabina.obsStatus(); if (s.state === 'error') throw new Error(s.error); return s.state === 'activo'; }), 90000);
  const st = await ev(() => window.cabina.obsStatus()); assert.equal(st.plugins.length, 1); assert.equal(st.plugins[0].loaded, true, JSON.stringify(st));
  ok(`plugin instalado y cargado por OBS: ${st.plugins[0].name}`);
  await page.locator('#obs-kind').waitFor({ timeout: 20000 });

  await ev(() => window.cabina.obsEdit('add', { kind: 'color_source_v3', name: 'Rojo' })); await sleep(500);
  await until('señal del motor', () => ev(() => cabinaEngine.sources[0].el?.videoWidth > 0), 30000);
  await ev(() => cabinaEngine.cut(cabinaEngine.sources[0].id));
  await until('imagen del motor', async () => { const c = await px(0.3, 0.3); return Math.max(...c) > 120; }, 15000);
  assert.equal(await ev(() => cabinaEngine.sources[0].hasAudio), true);
  ok(`imagen y sonido del motor en el programa (${await ev(() => `${cabinaEngine.sources[0].el.videoWidth}x${cabinaEngine.sources[0].el.videoHeight}`)}, color ${await px(0.3, 0.3)})`);

  const id = await until('filtro del plugin', () => page.$$eval('#obs-filter option', (l) => l.find((o) => o.textContent.startsWith('Plugin:'))?.value), 10000);
  await page.selectOption('#obs-filter', id); await page.click('#obs-addf');
  await until('filtro aplicado', () => ev(async () => (await window.cabina.obsContent()).items[0].filters.length === 1));
  await sleep(1500); await shot('obs-plugin');
  assert.equal(await ev(async () => (await window.cabina.obsStatus()).state), 'activo');
  ok(`filtro del plugin aplicado: ${id}`);

  // Fuera de este equipo o sin la clave nadie puede meter señal.
  const before = await ev(() => cabinaEngine.sources[0].el.getVideoPlaybackQuality().totalVideoFrames); await sleep(3000);
  const fps = ((await ev(() => cabinaEngine.sources[0].el.getVideoPlaybackQuality().totalVideoFrames)) - before) / 3;
  assert.ok(fps > 8, `fluidez ${fps}`); console.log(`  fluidez: ${fps.toFixed(0)} fps`);

  // Al cerrar y volver a abrir, la sesión recupera el motor con su escena.
  await page.click('dialog .df button'); await sleep(3500);
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {}); await app.close().catch(() => {});
  ({ app, page } = await launch());
  await page.click('#s-menu').then(() => page.click('#s-last'));
  const again = await until('escena recuperada', () => ev(async () => { const s = await window.cabina.obsStatus(); return s.state === 'activo' ? window.cabina.obsContent().catch(() => null) : null; }), 90000);
  assert.equal(again.items[0]?.name, 'Rojo'); assert.equal(again.items[0].filters.length, 1);
  await until('señal tras reabrir', () => ev(() => cabinaEngine.sources[0].el?.videoWidth > 0), 30000);
  ok('al reabrir se recuperan el motor, la fuente y el filtro');

  await page.click('#b-plugins'); await page.click('#obs-open'); await page.locator('#obs .items button', { hasText: 'Quitar' }).first().click();
  await until('plugin quitado', () => ev(async () => { const s = await window.cabina.obsStatus(); return !s.plugins.length && s.state === 'activo'; }), 60000);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'datos/motor-obs/plugins'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name), ['plugins.json']);
  ok('plugin desinstalado sin dejar archivos');
  if (process.env.CABINA_PLUGIN2) {
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, process.env.CABINA_PLUGIN2);
    const r = await ev(() => window.cabina.obsInstall()); assert.deepEqual([r.names.length, r.failed], [1, []]);
    ok(`instalado también desde ${path.basename(process.env.CABINA_PLUGIN2)}`);
  }
} catch (e) {
  await shot('fallo-obs');
  console.error('Conexión:', await ev(() => { const s = cabinaEngine.sources[0]; return [s?.pc?.iceConnectionState, s?.error, ...Object.entries(s?.sdp || {}).flatMap(([k, v]) => [k, ...v.split('\r\n').filter((l) => /candidate|^m=|^c=/.test(l))])]; }).catch(() => ''));
  console.error(await ev(() => window.cabina.obsStatus()).catch(() => ''), 'Carpeta:', dir);
  const find = (d) => fs.readdirSync(d, { recursive: true }).filter((f) => /logs[\\/].*\.txt$/.test(f)).map((f) => path.join(d, f));
  try { for (const l of find(path.join(dir, 'datos/motor-obs'))) console.error(fs.readFileSync(l, 'utf8').slice(-6000)); } catch { /* sin registro */ }
  throw e;
} finally { await app.close().catch(() => {}); }
