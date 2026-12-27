// Informe de rendimiento del equipo: no aprueba ni suspende, solo mide.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabina-'));
const video = path.join(dir, 'v.mp4');
spawnSync(require('ffmpeg-static'), ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=30', '-f', 'lavfi', '-i', 'sine=440:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
const app = await _electron.launch({ executablePath: process.env.CABINA_APP || require('electron'), args: [...(process.env.CABINA_APP ? [] : [root]), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env: { ...process.env, CABINA_USER_DATA: path.join(dir, 'datos'), XDG_VIDEOS_DIR: dir } });
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(30000);
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  console.log(`${os.cpus()[0].model} · ${os.cpus().length} núcleos · ${Math.round(os.totalmem() / 1e9)} GB`);
  console.log('Gráfica:', await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); const x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'sin WebGL'; }));
  console.log('Aceleración:', JSON.stringify(await app.evaluate(({ app: a }) => a.getGPUFeatureStatus())));
  let late = 0; let n = 0; for (let t = performance.now(), end = t + 3000; t < end; n++) { await new Promise((r) => { setTimeout(r, 33); }); const now = performance.now(); late = Math.max(late, now - t - 33); t = now; }
  console.log(`Reloj del sistema sin Cabina (carga ${os.loadavg()[0].toFixed(1)}): ${(n / 3).toFixed(1)} de 30 por segundo, retraso máximo ${Math.round(late)} ms`);
  const measure = async (name) => {
    await page.waitForTimeout(1500); await app.evaluate(({ app: a }) => { a.getAppMetrics(); });
    const r = await page.evaluate(async () => {
      const e = cabinaEngine; const f0 = e.frames; const l0 = e.late; const t0 = performance.now(); let gap = 0; let last = t0; const tick = e.tick; e.tick = function t() { const n = performance.now(); gap = Math.max(gap, n - last); last = n; return tick.call(this); };
      await new Promise((ok) => { setTimeout(ok, 5000); }); delete e.tick;
      const s = (performance.now() - t0) / 1000; return { fps: ((e.frames - f0) / s).toFixed(1), descartados: e.late - l0, costeMs: e.cost.toFixed(1), pausaMaxMs: Math.round(gap) };
    });
    const cpu = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => `${m.type}${m.name ? `(${m.name})` : ''} ${Math.round(m.cpu.percentCPUUsage)}%`).join(' '));
    console.log(`${name}:`, JSON.stringify(r), '· CPU', cpu, '· carga', os.loadavg()[0].toFixed(1));
  };
  await measure('vacío');
  await app.evaluate(({ dialog }, v) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [v] }); }, video);
await page.click('#f-add'); await page.click('[data-type=lista]');
  await page.waitForFunction(() => cabinaEngine.sources.length > 0);
  await page.evaluate(() => cabinaEngine.cut(cabinaEngine.sources[0].id));
  await measure('vídeo 720p');
  await page.keyboard.press('Escape'); await page.click('#f-rec');
  await measure('vídeo 720p grabando');
  console.log('Codificador:', await page.evaluate(async () => JSON.stringify(await navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video: { contentType: 'video/H264', width: 1280, height: 720, bitrate: 12e6, framerate: 30 } }).then((i) => ({ fluido: i.smooth, eficiente: i.powerEfficient })).catch((e) => e.message))));
  await page.click('#f-rec', { force: true }); await page.waitForTimeout(2000);
  // Lo más pesado de la 0.6.0: vídeo con croma dentro de un set virtual, y el retardo guardando el programa.
  await page.evaluate(async () => { const e = cabinaEngine; const v = e.sources[0]; v.fx.key.on = true; const s = await e.add({ type: 'set', name: 'Set', set: 'informativo' }); s.split.boxes.forEach((b) => { b.src = v.id; }); e.cut(s.id); });
  await measure('set virtual con croma');
  await page.evaluate(() => cabinaEngine.add({ type: 'retardo', name: 'Retardo', seconds: 3 })); await page.waitForTimeout(5000);
  await measure('set virtual con croma y retardo');
  console.log('Retardo pedido 3 s, real:', JSON.stringify(await page.evaluate(async () => { const s = cabinaEngine.sources.at(-1); const out = []; for (let i = 0; i < 8; i++) { await new Promise((r) => { setTimeout(r, 400); }); out.push(s.frame ? Math.round(performance.now() - s.frame.timestamp / 1000) : null); } return { codec: s.codec, ms: out }; })));
} finally { await app.close().catch(() => {}); }
