// Prueba la aplicación real: pantallas divididas, titulador, multistream, comentarios, señales de red y repetición.
// Con un argumento («escena» o «directo») pasa solo esa mitad.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { WebSocketServer } from 'ws';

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


const part = process.argv[2]; const has = (n) => !part || part === n;
const base = part === 'directo' ? 19390 : 19380;
for (const [n, c] of [['a', 'red'], ['b', 'blue'], ['c', 'lime']]) ff('-f', 'lavfi', '-i', `color=${c}:s=640x360`, '-frames:v', '1', f(`${n}.png`));

// Chats simulados: Twitch por WebSocket y YouTube por HTTP.
const say = []; const viewers = new Set();
const server = http.createServer(async (q, s) => {
  for await (const _ of q); // eslint-disable-line no-unused-vars
  const next = (c) => ({ continuations: [{ timedContinuationData: { timeoutMs: 1000, continuation: c } }] });
  if (q.url === '/@estudio/live') s.end(`ytInitialData = ${JSON.stringify({ currentVideoEndpoint: { watchEndpoint: { videoId: 'abcdefghijk' } } })};`);
  else if (q.url.startsWith('/live_chat')) s.end(`"INNERTUBE_API_KEY":"k" ytInitialData = ${JSON.stringify({ contents: { liveChatRenderer: next('c') } })};`);
  else s.end(JSON.stringify({ continuationContents: { liveChatContinuation: { ...next('c'), actions: say.splice(0).map((t, i) => ({ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: `${Date.now()}${i}`, authorName: { simpleText: '@Bea' }, message: { runs: [{ text: t }] } } } } })) } } }));
});
new WebSocketServer({ server }).on('connection', (ws) => { viewers.add(ws); ws.on('message', (m) => { if (String(m).startsWith('JOIN')) ws.send(':x 366 a #canal :End\r\n'); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const web = `http://127.0.0.1:${server.address().port}`;
const env = { ...process.env, CABINA_USER_DATA: f('datos'), XDG_VIDEOS_DIR: dir, CABINA_CHAT_PRUEBA: JSON.stringify({ youtube: web, twitch: web.replace('http', 'ws') }) };
const args = [root, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
const app = await _electron.launch({ executablePath: require('electron'), args, env });
const page = await app.firstWindow();
page.setDefaultTimeout(process.env.CABINA_LENTO ? 25000 : 6000);
const errors = []; const procs = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const run = (...a) => { const p = spawn(ffmpeg, ['-v', 'error', '-y', ...a], { stdio: 'ignore' }); procs.push(p); return p; };
try {
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);
  const ev = (fn, a) => page.evaluate(fn, a);
  const pick = (...names) => app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files }); }, names.map(f));
  const px = (x, y) => ev(([a, b]) => { const k = document.querySelector('#pgm'); return [...k.getContext('2d').getImageData(a * k.width, b * k.height, 1, 1).data].slice(0, 3); }, [x, y]);
  const near = (c, w, t = 60) => c.every((v, i) => Math.abs(v - w[i]) < t);
  const RED = [254, 0, 0]; const BLUE = [0, 0, 254]; const GREEN = [0, 255, 0];
  const is = (x, y, c) => async () => near(await px(x, y), c);
  const closed = () => until('cerrar diálogo', () => ev(() => !document.querySelector('#dlg').open));
  const add = async (type) => { await page.click('#f-add'); await page.click(`[data-type=${type}]`); };
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 860));
  // Por el diálogo, como lo haría una persona: así cada archivo queda autorizado.
  for (const [i, n] of ['a.png', 'b.png'].entries()) { await pick(n); await add('imagen'); await until(n, () => ev((x) => cabinaEngine.sources.length === x, i + 1)); await closed(); }

  if (has('escena')) {
    await add('division'); await page.click('[data-split=dos]'); await page.waitForSelector('#box-add'); await page.click('text=Listo');
    const id = await ev(() => { const s = cabinaEngine.sources.find((x) => x.type === 'division'); cabinaEngine.cut(s.id); return s.id; });
    await until('dividida al aire', async () => near(await px(0.25, 0.5), RED) && near(await px(0.75, 0.5), BLUE)); assert.ok(!near(await px(0.25, 0.1), RED));
    // A media fusión el recuadro B ha crecido y A sigue a la vista, más tenue; al final B llena el programa.
    await ev(() => { cabinaEngine.keys.find((k) => k.type === 'fusion').ms = 2400; });
    await page.locator('[data-box]').nth(1).click();
    await until('B creciendo', is(0.55, 0.2, BLUE)); assert.ok(!near(await px(0.05, 0.05), BLUE), 'todavía no llena');
    await until('B a pantalla completa', async () => near(await px(0.03, 0.03), BLUE) && near(await px(0.97, 0.97), BLUE));
    await until('fin', () => ev(() => !cabinaEngine.trans));
    await ev(() => { cabinaEngine.keys.find((k) => k.type === 'fusion').ms = 300; });
    await page.locator('[data-box]').nth(1).click(); await until('vuelta', is(0.25, 0.5, RED)); await until('fin', () => ev(() => !cabinaEngine.trans));
    const box = await page.locator('#pgm').boundingBox(); await page.mouse.dblclick(box.x + box.width * 0.25, box.y + box.height / 2);
    await until('doble clic amplía A', is(0.95, 0.95, RED)); await until('fin', () => ev(() => !cabinaEngine.trans));
    await page.mouse.dblclick(box.x + box.width * 0.25, box.y + box.height / 2); await until('doble clic vuelve', is(0.75, 0.5, BLUE)); await until('fin', () => ev(() => !cabinaEngine.trans));
    ok('pantalla dividida: ampliar un recuadro con fusión y volver, con botón y con doble clic');

    // Las cuatro teclas y cada tipo de transición llegan a su destino.
    for (const type of await ev(() => [...document.querySelectorAll('[data-key]')].map((_, i) => i))) {
      const to = await ev(() => { cabinaEngine.keys.forEach((k) => { k.ms = 200; }); const o = cabinaEngine.sources.find((s) => s.id !== cabinaEngine.pgmId); cabinaEngine.setPreview(o.id); return o.id; });
      await page.click(`[data-key="${type}"]`); await until('tecla de transición', () => ev((x) => cabinaEngine.pgmId === x && !cabinaEngine.trans, to));
    }
    await page.click('.trcfg'); await page.locator('dialog select').first().selectOption('zoom'); await page.keyboard.press('Escape'); await closed(); assert.match(await page.textContent('[data-key="0"]'), /Zoom/i);
    ok('cuatro botones de transición configurables');

    await ev((x) => cabinaEngine.cut(x), id);
    await add('rotulo'); await page.screenshot({ path: path.join(shots, 'titulos.png') }); await page.click('[data-title=clasico]');
    await page.locator('textarea').nth(0).fill('Ana Ruiz'); await page.locator('textarea').nth(1).fill('Periodista');
    await page.click('[data-tab2=lista]'); await page.click('#row-add'); await page.click('[data-tab2=textos]'); await page.locator('textarea').nth(0).fill('Luis Gil'); await page.click('[data-tab2=lista]'); await page.click('#row-add');
    await page.screenshot({ path: path.join(shots, 'titulador.png') });
    await page.click('#title-air'); await page.click('text=Listo');
    const tit = () => ev(() => { const s = cabinaEngine.sources.find((x) => x.type === 'rotulo'); return { text: s.text, rows: s.rows.length, row: s.row, air: cabinaEngine.layers.some((l) => l.on && l.id === s.id) }; });
    let t = await tit(); assert.equal(t.rows, 2); assert.equal(t.air, true); assert.equal(t.text, 'Luis Gil');
    await page.click('.rows button[title^="Texto anterior"]'); await until('cambio de texto con su animación', async () => (await tit()).text === 'Ana Ruiz');
    ok('titulador: plantilla, textos, lista de nombres y salida en una capa');

    await add('rotulo'); await page.click('[data-title=marcador]'); await page.click('text=Listo');
    const reloj = page.locator('.tile', { hasText: 'Reloj' }).last(); await reloj.locator('text=Reloj').last().click();
    await until('reloj en marcha', () => ev(() => cabinaEngine.sources.at(-1).running)); ok('marcador con reloj');

    await pick('a.png', 'b.png'); await add('fotos'); await until('fotos', () => ev(() => cabinaEngine.sources.at(-1).type === 'fotos')); await page.keyboard.press('Escape'); await closed();
    await ev(() => { const s = cabinaEngine.sources.at(-1); s.seconds = 1; cabinaEngine.layers.forEach((l, i) => l.on && cabinaEngine.toggleLayer(i, l.id)); cabinaEngine.cut(s.id); });
    await until('primera foto', is(0.5, 0.5, RED)); await until('segunda foto', is(0.5, 0.5, BLUE)); ok('pase de fotos');

    const before = await ev(() => cabinaEngine.toJSON()); await ev((d) => cabinaEngine.restore(structuredClone(d)), before);
    const after = await ev(() => cabinaEngine.toJSON()); const clean = (d) => JSON.stringify(d.inputs);
    assert.equal(clean(after), clean(before)); ok('la sesión guarda divisiones, títulos y fotos');
  }

  if (has('directo')) {
    await page.click('#f-chat'); 
    for (const [p, target] of [['twitch', 'canal'], ['youtube', '@estudio']]) { await page.click('#chat-add'); await page.locator('dialog select').selectOption(p); await page.fill('#chat-target', target); await page.click('#ok'); await closed(); }
    await until('chats conectados', async () => (await page.locator('.conn .ok').count()) === 2);
    for (const ws of viewers) ws.send('@display-name=Leo;id=1 :leo!l@l PRIVMSG #canal :Hola <b>desde</b> Twitch\r\n'); say.push('Hola desde YouTube');
    await until('mensajes', async () => (await page.locator('.msg').count()) === 2);
    const msg = page.locator('.msg', { hasText: 'Twitch' }); assert.match(await msg.textContent(), /Leo.*<b>desde<\/b>/);
    await ev(() => cabinaEngine.cut(cabinaEngine.sources[0].id));
    await msg.locator('.toair').click();
    await until('comentario en capa', () => ev(() => { const s = cabinaEngine.sources.find((x) => x.type === 'rotulo' && /^comentario/.test(x.doc.template)); return s && cabinaEngine.layers[3].on && cabinaEngine.layers[3].id === s.id && s.doc.els.find((e) => e.role === 'mensaje').value === 'Hola <b>desde</b> Twitch' && s.doc.els.find((e) => e.role === 'nombre').value === 'Leo'; }));
    await sleep(900); await page.screenshot({ path: path.join(shots, 'comentarios.png') });
    await page.click('#chat-off'); await until('sin comentario', () => ev(() => !cabinaEngine.layers[3].on)); ok('comentarios de dos plataformas a la vez, y uno en pantalla');

    // Dos destinos: juntos, y después cada uno por su lado.
    await page.click('#f-multi');
    for (const [i, name] of ['Uno', 'Dos'].entries()) { await page.selectOption('#dst-add', 'otro'); await page.getByLabel('Nombre', { exact: true }).last().fill(name); await page.fill('.dst input[placeholder^=rtmp]', `rtmp://127.0.0.1:${base + i}/live`); await page.fill('.dst input[type=password]', `CLAVE-${i}`); }
    const listen = (i, n) => run('-listen', '1', '-i', `rtmp://127.0.0.1:${base + i}/live/CLAVE-${i}`, '-c', 'copy', f(n));
    listen(0, 'uno.mkv'); const second = listen(1, 'dos.mkv'); await sleep(500);
    const dst = (n) => page.locator('.dst', { hasText: n }); const live = (n) => async () => /En vivo/.test(await dst(n).textContent());
    await page.click('#multi-all'); await until('dos en vivo', async () => (await live('Uno')()) && (await live('Dos')()), 30000);
     await sleep(2500); await page.screenshot({ path: path.join(shots, 'multistream.png') }); await until('caudal a la vista', async () => /En vivo, (?!0 )/.test(await dst('Uno').textContent())); await sleep(1500);
    await dst('Dos').locator('.one').click(); await until('Dos parado', async () => /Iniciar/.test(await dst('Dos').locator('.one').textContent())); await until('receptor cerrado', () => second.exitCode !== null);
    assert.ok(await live('Uno')(), 'Uno sigue'); listen(1, 'tres.mkv'); await sleep(500);
    await dst('Dos').locator('.one').click(); await until('Dos vuelve', live('Dos'), 30000); await sleep(2500);
    await dst('Uno').locator('.one').click(); await until('Uno parado', async () => !(await live('Uno')())); assert.ok(await live('Dos')(), 'Dos sigue');
    await dst('Dos').locator('.one').click(); await until('emisión terminada', async () => !(await page.locator('#f-live.on').count())); await sleep(800);
    for (const n of ['uno', 'dos', 'tres']) { const info = ff('-i', f(`${n}.mkv`), '-f', 'null', '-'); assert.match(info, /Video: h264/); assert.ok(Number(/frame=\s*(\d+)(?![\s\S]*frame=)/.exec(info)[1]) > 30, n); }
    assert.ok(!fs.readFileSync(f('datos/ajustes.json'), 'utf8').includes('CLAVE-')); ok('multistream: dos destinos juntos, y arrancar o parar cada uno');

    // Señal que envía otro equipo por RTMP.
    await add('flujo'); await page.locator('.pane select').first().selectOption('rtmp'); await page.locator('.pane input[type=number]').fill(String(base + 5)); await page.click('#ok'); await closed(); await sleep(700);
    run('-re', '-f', 'lavfi', '-i', 'color=lime:s=640x360:r=30', '-f', 'lavfi', '-i', 'sine=440:r=48000', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', '40', '-f', 'flv', `rtmp://127.0.0.1:${base + 5}/live`);
    await ev(() => cabinaEngine.cut(cabinaEngine.sources.at(-1).id)); await until('señal recibida', is(0.5, 0.5, GREEN), 25000); ok('señal de red recibida por RTMP');

    await page.selectOption('#f-clip-s', '10'); await until('repetición lista', () => ev(() => !document.querySelector('#f-replay').disabled), 20000); await sleep(3000); await page.click('#f-replay');
    await until('repetición en previa', () => ev(() => { const s = cabinaEngine.sources.find((x) => x.replay); return s && cabinaEngine.pvwId === s.id && s.rate === 0.5 && s.duration > 1; })); ok('repetición a cámara lenta en previa');
  }
  assert.deepEqual(errors, []); ok('sin errores en la interfaz');
} catch (e) {
  await page.screenshot({ path: path.join(shots, 'fallo-estudio.png') }).catch(() => {});
  console.error('Errores de la interfaz:', errors, '\nCarpeta:', dir, '\nAvisos:', await page.locator('.toast').allTextContents().catch(() => [])); throw e;
} finally {
  for (const p of procs) p.kill('SIGKILL'); server.closeAllConnections(); server.close(); for (const v of viewers) v.terminate();
  await Promise.race([app.close().catch(() => {}), sleep(8000)]);
}
process.exit(0);
