import { _electron } from 'playwright-core'; import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
const packed = path.resolve('dist/win-unpacked/Cabina Studio.exe');
for (let i = 0; i < 14; i++) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'arr-')); const t = Date.now(); const T = () => Date.now() - t; const log = [];
  const app = await _electron.launch({ executablePath: packed, args: ['--use-fake-ui-for-media-stream', ...(i % 2 ? ['--use-fake-device-for-media-stream'] : [])], env: { ...process.env, CABINA_USER_DATA: d } });
  app.process().stderr.on('data', (x) => log.push(String(x).slice(0, 300))); const l = T();
  const p = await app.firstWindow(); const w = T(); p.on('pageerror', (e) => log.push(`ERR ${e.message}`)); p.on('console', (m) => log.push(`${m.type()} ${m.text()}`));
  let raf = 0; p.waitForFunction(() => window.cabinaEngine?.frames > 5, null, { timeout: 12000 }).then(() => { raf = T(); }, () => { raf = -1; });
  let ok = 0; let st;
  while (T() < 14000) { st = await Promise.race([p.evaluate(() => ({ r: document.readyState, v: document.visibilityState, f: window.cabinaEngine?.frames, h: location.href.slice(0, 40) })).catch((e) => ({ e: e.message.slice(0, 120) })), new Promise((r) => setTimeout(() => r({ colgado: true }), 3000))]); if (st.f > 5 && !ok) ok = T(); if (ok && raf) break; await new Promise((r) => setTimeout(r, 50)); }
  console.log(i, 'launch', l, 'ventana', w, 'motor', ok, 'raf', raf, JSON.stringify(st), ok && ok < 5000 && raf > 0 ? '' : log.join('|').slice(0, 1500));
  await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
}
process.exit(0);
