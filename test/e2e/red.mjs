// Prueba la aplicación real: NDI, cámaras PTZ y videollamadas.
// Se puede ejecutar una sola parte: node test/e2e/red.mjs ndi | ptz | llamada
// CABINA_APP=ruta prueba el programa ya empaquetado.
// LLAMADA_REAL=1 usa el servicio VDO.Ninja de verdad y abre el enlace de invitado en un navegador.
import { _electron, chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import grandi from 'grandi';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabina-'));
const shots = process.env.SHOTS || dir;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(150); } throw new Error(`Tiempo agotado: ${what}`); };
const ok = (m) => console.log(`✔ ${m}`);
const near = (c, w, t = 40) => c.every((v, i) => Math.abs(v - w[i]) < t);

const app = await _electron.launch({ executablePath: process.env.CABINA_APP || require('electron'), args: [...(process.env.CABINA_APP ? [] : [root]), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env: { ...process.env, CABINA_USER_DATA: path.join(dir, 'datos') } });
const page = await app.firstWindow();
page.setDefaultTimeout(process.env.CABINA_LENTO ? 25000 : 8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
const px = (x, y) => ev(([a, b]) => { const k = cabinaEngine.program; return [...k.getContext('2d').getImageData(a * k.width, b * k.height, 1, 1).data].slice(0, 3); }, [x, y]);
const add = async (type) => { await page.click('#f-add'); await page.click(`[data-type=${type}]`); };
const shut = [];
const part = (n) => !process.argv[2] || process.argv[2] === n;
try {
  await page.waitForFunction(() => window.cabinaEngine?.frames > 5);

  /* ---------- NDI ---------- */
  if (part('ndi')) {
  const sender = await grandi.send({ name: 'Camara Prueba', clockVideo: true });
  const W = 640; const H = 360; const img = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) img.set(i % W < W / 2 ? [250, 20, 30, 255] : [20, 40, 250, 255], i * 4);
  let sending = true; let phase = 0;
  const pcm = () => { const a = new Float32Array(3200); for (let i = 0; i < 1600; i++) a[i] = a[1600 + i] = 0.4 * Math.sin((phase++ * 2 * Math.PI * 600) / 48000); return Buffer.from(a.buffer); };
  (async () => { while (sending) { await sender.audio({ sampleRate: 48000, channels: 2, samples: 1600, channelStrideBytes: 6400, fourCC: grandi.FOURCC_FLTp, data: pcm() }); await sender.video({ xres: W, yres: H, frameRateN: 30000, frameRateD: 1000, pictureAspectRatio: W / H, fourCC: grandi.FOURCC_RGBX, frameFormatType: grandi.FORMAT_TYPE_PROGRESSIVE, lineStrideBytes: W * 4, data: img }); } })();
  shut.push(async () => { sending = false; await sleep(100); });
  await add('ndi');
  const row = page.locator('#ndi-list div', { hasText: 'Camara Prueba' });
  await row.waitFor({ timeout: 30000 });
  await page.screenshot({ path: path.join(shots, 'ndi.png') });
  await row.locator('button').click();
  await until('imagen NDI', () => ev(() => !!cabinaEngine.sources[0]?.img));
  await ev(() => cabinaEngine.cut(cabinaEngine.sources[0].id)); await sleep(1500);
  assert.ok(near(await px(0.2, 0.5), [250, 20, 30]) && near(await px(0.8, 0.5), [20, 40, 250]), `colores ${await px(0.2, 0.5)}`);
  const level = () => ev(() => Math.max(...cabinaEngine.mixer.meter.level));
  await until('nivel NDI de -8 dB', async () => Math.abs((await level()) + 8) < 2.5, 15000);
  // La onda debe llegar sin cortes: se mide cuánta energía queda en la frecuencia emitida.
  const purity = await ev(async () => {
    const { mixer } = cabinaEngine; const a = new AnalyserNode(mixer.ctx, { fftSize: 32768, smoothingTimeConstant: 0 }); mixer.black.connect(a);
    await new Promise((r) => { setTimeout(r, 1500); }); const b = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(b); mixer.black.disconnect(a);
    let best = 0; let sum = 0; const c = (600 * 32768) / 48000; b.forEach((v, i) => { const p = 10 ** (v / 10); sum += p; if (Math.abs(i - c) < 15) best += p; }); return best / sum;
  });
  assert.ok(purity > (process.env.CABINA_LENTO ? 0.9 : 0.97), `sonido NDI con cortes: ${purity}`);
  await until('luz de aviso', () => sender.tally().onProgram);
  ok(`NDI: entrada con imagen, sonido (pureza ${purity.toFixed(3)}) y luz de aviso`);

  await page.click('#b-settings'); await page.selectOption('#ndi-out', 'HV'); await page.fill('#ndi-name', 'Cabina Prueba'); await page.click('#ok');
  await until('ajustes', async () => !(await page.$eval('#dlg', (d) => d.open)));
  const finder = await grandi.find({ showLocalSources: true, extraIps: '127.0.0.1' });
  const find = (re) => until(`salida ${re}`, () => finder.sources().find((s) => re.test(s.name)), 30000);
  const grab = async (re) => {
    const r = await grandi.receive({ source: await find(re), colorFormat: grandi.COLOR_FORMAT_RGBX_RGBA }); let v; let peak = 0; let n = 0; const t = Date.now();
    while (Date.now() - t < 3500) { const f = await r.data(500).catch(() => null); if (f?.type === 'video') { v = f; n += 1; } if (f?.type === 'audio') for (let i = 0; i < f.samples * 4; i += 4) peak = Math.max(peak, f.data.readFloatLE(i)); }
    r.destroy(); return { v, peak, n };
  };
  const o = await grab(/\(Cabina Prueba\)/); const oV = await grab(/\(Cabina Prueba vertical\)/);
  assert.deepEqual([o.v.xres, o.v.yres, oV.v.xres, oV.v.yres], [1280, 720, 720, 1280]);
  const at = 360 * o.v.lineStrideBytes + 200 * 4; assert.ok(near([...o.v.data.subarray(at, at + 3)], [250, 20, 30]), `salida ${[...o.v.data.subarray(at, at + 3)]}`);
  assert.ok(Math.abs(o.peak - 0.4) < 0.08, `sonido de salida ${o.peak}`);
  ok(`NDI: salida horizontal y vertical (${(o.n / 3.5).toFixed(0)} fps en la prueba)`);

  // Si el proceso NDI se cae, el programa sigue y NDI vuelve solo.
  await app.evaluate(({ app: a }) => { process.kill(a.getAppMetrics().find((m) => m.serviceName === 'Cabina NDI' || m.name === 'Cabina NDI').pid); });
  await ev(() => { cabinaEngine.sources[0].img?.close(); cabinaEngine.sources[0].img = null; });
  await until('reconexión NDI', () => ev(() => !!cabinaEngine.sources[0].img), 30000);
  // Se comprueba que sigue componiendo, no a qué velocidad: hay máquinas de prueba que no pasan de 8 fps.
  const before = await ev(() => cabinaEngine.frames);
  await until('el programa sigue tras el fallo de NDI', async () => (await ev(() => cabinaEngine.frames)) > before + 40, 15000);
  ok('NDI: recuperación automática tras un fallo');
  await page.click('#b-settings'); await page.selectOption('#ndi-out', ''); await page.click('#ok'); await until('ajustes', async () => !(await page.$eval('#dlg', (d) => d.open)));

  assert.match(await ev(() => cabinaEngine.toJSON().inputs[0].source), /Camara Prueba/);
  await ev(() => cabinaEngine.clear());
  }

  /* ---------- PTZ ---------- */
  if (part('ptz')) {
  await add('camara'); await page.click('#ok');
  await until('cámara', () => ev(() => !!cabinaEngine.sources[0]?.el?.videoWidth));
  const got = { tcp: [], sony: [], http: [] };
  const tcp = net.createServer((s) => { s.on('error', () => {}); s.on('data', (b) => { for (const m of b.toString('hex').match(/81.*?ff/g) || []) got.tcp.push(m); s.write(Buffer.from('9041ff9051ff', 'hex')); }); }).listen(15678, '127.0.0.1');
  const udp = dgram.createSocket('udp4').on('message', (b) => got.sony.push(b.toString('hex'))); udp.bind(15381, '127.0.0.1');
  const web = http.createServer((q, r) => { got.http.push(new URL(q.url, 'http://x').searchParams.get('cmd')); r.end('ok'); }).listen(15080, '127.0.0.1');
  shut.push(() => { tcp.close(); udp.close(); web.close(); web.closeAllConnections(); });
  const config = async (proto, port) => { await page.locator('.tile .edit').first().click(); await page.selectOption('#ptz-proto', proto); await page.fill('#ptz-host', '127.0.0.1'); await page.fill('#ptz-port', String(port)); await page.click('text=Listo'); };
  await page.click('#f-ptz'); await config('visca-tcp', 15678);
  const drag = async (dx, dy) => { const b = await page.locator('#ptz-pad').boundingBox(); const x = b.x + b.width / 2; const y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 6 }); await sleep(300); await page.mouse.up(); await sleep(300); };
  await drag(60, 0);
  assert.ok(got.tcp.some((m) => /^81010601..010203ff$/.test(m)), got.tcp.join()); assert.equal(got.tcp.at(-1), '8101060101010303ff');
  await page.keyboard.down('ArrowUp'); await sleep(200); await page.keyboard.up('ArrowUp'); await sleep(300);
  assert.ok(got.tcp.some((m) => /^81010601010a0301ff$/.test(m)), got.tcp.join()); assert.equal(got.tcp.at(-1), '8101060101010303ff');
  await page.getByRole('button', { name: 'Guardar posición' }).click(); await page.locator('#ptz .nine button').nth(1).click(); await sleep(200); await page.locator('#ptz .nine button').nth(1).click(); await sleep(300);
  assert.deepEqual(got.tcp.slice(-2), ['8101043f0102ff', '8101043f0202ff']);
  await page.screenshot({ path: path.join(shots, 'ptz.png') });
  await config('sony', 15381); await drag(0, 60); await sleep(200);
  assert.equal(got.sony[0], '020000010000000001'); assert.match(got.sony[1], /^0100000900000001810106/); assert.match(got.sony.at(-1), /8101060101010303ff$/); assert.equal(got.sony.at(-1).slice(-18), got.sony.at(-2).slice(-18));
  await config('panasonic', 15080); await drag(-60, 0); await sleep(300);
  assert.match(got.http[0], /^#PTS\d\d50$/); assert.equal(got.http.at(-1), '#PTS5050');
  await config('visca-tcp', 1); await drag(60, 0); await page.locator('.toast.err', { hasText: 'no responde' }).first().waitFor();
  ok('PTZ por red: VISCA TCP, Sony y Panasonic; para al soltar; avisa si la cámara no responde');

  await page.locator('.tile .edit').first().click(); await page.selectOption('#ptz-proto', 'usb'); await page.click('text=Listo');
  await until('cámara', () => ev(() => cabinaEngine.sources[0]?.el?.videoWidth && !!cabinaEngine.sources[0].stream.getVideoTracks()[0].getCapabilities().zoom), 8000).catch(() => null);
  if (await ev(() => !!cabinaEngine.sources[0].stream.getVideoTracks()[0].getCapabilities().zoom)) {
    const pos = () => ev(() => { const s = cabinaEngine.sources[0].stream.getVideoTracks()[0].getSettings(); return [s.pan, s.tilt, s.zoom]; });
    const p0 = await pos(); await drag(60, 0); const p1 = await pos(); await sleep(400); const p2 = await pos();
    assert.ok(p1[0] > p0[0], `${p0} ${p1}`); assert.deepEqual(p1, p2);
    ok('PTZ por USB: mueve y se detiene');
  } else console.log('· PTZ por USB: sin cámara simulada compatible en este equipo');
  assert.equal(await ev(() => cabinaEngine.toJSON().inputs[0].ptz.proto), 'usb');
  await page.click('#f-ptz'); await ev(() => cabinaEngine.clear());
  }

  /* ---------- Videollamadas ---------- */
  if (part('llamada')) {
  const real = !!process.env.LLAMADA_REAL;
  const peers = new Map(); const seeds = new Map(); const waiting = new Map(); // servidor de encuentro simulado
  const signal = (ws) => {
    const id = Math.random().toString(36).slice(2); peers.set(id, ws);
    const to = (u, m) => peers.get(u)?.send(JSON.stringify(m));
    ws.onMessage((raw) => {
      const m = JSON.parse(raw);
      if (m.request === 'seed') { seeds.set(m.streamID, id); for (const w of waiting.get(m.streamID) || []) to(id, { request: 'offerSDP', UUID: w, streamID: m.streamID }); waiting.delete(m.streamID); } else if (m.request === 'play') { const s = seeds.get(m.streamID); if (s) to(s, { request: 'offerSDP', UUID: id, streamID: m.streamID }); else waiting.set(m.streamID, [...(waiting.get(m.streamID) || []), id]); } else if (m.UUID) to(m.UUID, { ...m, UUID: id });
    });
    ws.onClose(() => { peers.delete(id); for (const [k, v] of seeds) if (v === id) seeds.delete(k); });
  };
  if (!real) { await page.routeWebSocket(/vdo\.ninja/, signal); await page.route(/https:\/\/[^/]*vdo\.ninja/, (r) => r.fulfill({ json: { servers: [] }, headers: { 'access-control-allow-origin': '*' } })); }
  await add('llamada');
  const link = await page.inputValue('#call-link'); const q = new URL(link).searchParams;
  assert.equal(new URL(link).host, 'vdo.ninja'); assert.ok(q.get('push').length >= 20 && q.get('password').length >= 16);
  await page.screenshot({ path: path.join(shots, 'invitado.png') });
  await page.click('text=Listo');
  const exe = ['/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
  const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : { channel: 'chrome' }), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  shut.push(() => browser.close());
  const guest = await (await browser.newContext({ permissions: ['camera', 'microphone'] })).newPage();
  if (real) {
    await guest.goto(link); await sleep(6000);
    const go = guest.locator('#gowebcam'); await go.waitFor({ state: 'visible', timeout: 30000 });
    await until('botón de entrada', () => go.isEnabled(), 30000); await go.click({ force: true }); // el botón de la página está animado
  } else {
    await guest.routeWebSocket(/vdo\.ninja/, signal);
    await guest.route('**/*', (r) => (r.request().url() === 'https://prueba.test/' ? r.fulfill({ contentType: 'text/html', body: '<h1>Invitado</h1>' }) : r.fulfill({ json: { servers: [] }, headers: { 'access-control-allow-origin': '*' } })));
    await guest.goto('https://prueba.test/');
    await guest.addScriptTag({ path: path.join(root, 'src/renderer/vendor/vdoninja-sdk.min.js') });
    await guest.evaluate(async ([push, view, password]) => {
      const v = (window.v = new VDONinjaSDK({ password, salt: 'vdo.ninja' })); window.back = new MediaStream();
      v.addEventListener('track', (e) => window.back.addTrack(e.detail.track));
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: true });
      await v.connect(); await v.publish(s, { streamID: push }); v.view(view, { audio: true, video: true });
    }, [q.get('push'), q.get('view'), q.get('password')]);
  }
  const G = 0;
  await until('invitado conectado', () => ev((i) => cabinaEngine.sources[i].el?.videoWidth > 0, G), 60000).catch(async (e) => { await guest.screenshot({ path: path.join(shots, 'fallo-invitado.png') }); throw e; });
  await until('voz del invitado', () => ev((i) => Math.max(...(cabinaEngine.mixer.channels.get(cabinaEngine.sources[i].id)?.meter.read(0.05) || [-60])) > -45, G), 15000);
  await ev((i) => cabinaEngine.cut(cabinaEngine.sources[i].id), G); await sleep(800);
  await page.screenshot({ path: path.join(shots, 'llamada.png') });
  // Lo que oye el invitado: nada cuando solo habla él, y el resto cuando suena algo más.
  await ev((i) => { const { mixer, sources } = cabinaEngine; const r = mixer.returns.get(sources[i].id); window.ra = new AnalyserNode(mixer.ctx, { fftSize: 8192 }); r.input.connect(window.ra); }, G);
  const ret = () => ev(async () => { let p = 0; const b = new Float32Array(8192); for (let i = 0; i < 12; i++) { window.ra.getFloatTimeDomainData(b); for (const x of b) p = Math.max(p, Math.abs(x)); await new Promise((r) => { setTimeout(r, 120); }); } return p; });
  const own = await ret();
  await ev(() => { const { mixer } = cabinaEngine; const t = new OscillatorNode(mixer.ctx); t.start(); mixer.add('tono', t, { db: -6, afv: false }); }); await sleep(500);
  const mix = await ret();
  assert.ok(own < 0.001 && mix > 0.3, `retorno ${own} ${mix}`);
  if (!real) {
    const seen = await until('retorno en el invitado', () => guest.evaluate(async () => {
      if (window.back.getTracks().length < 2) return null;
      window.el ??= Object.assign(document.createElement('video'), { srcObject: window.back, muted: true }); await window.el.play().catch(() => {});
      if (!window.el.videoWidth) return null;
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }); const x = c.getContext('2d'); x.drawImage(window.el, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data;
      return Math.max(...d.filter((_, i) => i % 4 !== 3)) > 60 ? window.el.videoWidth : null;
    }), 25000);
    assert.ok(seen > 0);
  }
  ok(`videollamada ${real ? 'real con VDO.Ninja' : '(encuentro simulado)'}: imagen, sonido y retorno sin eco`);
  await guest.close();
  await until('salida del invitado', () => ev((i) => !cabinaEngine.sources[i].connected, G), 45000);
  ok('videollamada: detecta que el invitado se fue');

  assert.equal(await ev(() => cabinaEngine.toJSON().inputs[0].guestId), q.get('push'));
  }

  assert.deepEqual(errors.filter((e) => !(process.env.LLAMADA_REAL && /vdo\.ninja|ERR_/.test(e))), []);
  ok('sesión guardable y sin errores en la interfaz');
} catch (e) {
  await page.screenshot({ path: path.join(shots, 'fallo3.png') }).catch(() => {});
  console.error('Errores de la interfaz:', errors, '\nCarpeta:', dir);
  throw e;
} finally {
  for (const s of shut.reverse()) await Promise.resolve(s()).catch(() => {});
  await app.close();
}
process.exit(0); // las bibliotecas NDI dejan hilos abiertos
