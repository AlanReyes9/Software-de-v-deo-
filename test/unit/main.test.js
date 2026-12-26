import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planFiles, checkLibrary, PluginStore } from '../../src/main/obs-plugins.js';
import { visca, panasonic, checkTarget } from '../../src/main/ptz.js';
import { obsRequest, obsAuth, vmixFunction, vmixXml, trustedRequest } from '../../src/main/control.js';
import { clipArgs, buildUrl, redact, recordArgs, relayArgs, safeFileName, stamp } from '../../src/main/ffmpeg-args.js';
import { parseRange, allowMedia } from '../../src/main/files.js';
import { cubePoint } from '../../src/renderer/js/transitions.js';
import { cleanPip, pipRect, pipMove, pipMoveVertical } from '../../src/renderer/js/pip.js';
import { cleanLayout, layoutSize, template, dragRect } from '../../src/renderer/js/lienzo.js';
import { Ads } from '../../src/renderer/js/ads.js';

test('dirección RTMP', () => {
  assert.equal(buildUrl('rtmp://a.com/live2/', ' k-1 '), 'rtmp://a.com/live2/k-1');
  assert.equal(buildUrl('rtmps://h:443/rtmp', '/k?s=1'), 'rtmps://h:443/rtmp/k?s=1');
  assert.throws(() => buildUrl('http://x/y', 'k'));
  assert.throws(() => buildUrl('', 'k'));
  assert.throws(() => buildUrl('rtmp://a/b c', ''));
});
test('la clave no aparece en los registros', () => {
  assert.equal(redact('fallo en rtmp://a/b/SECRETO', ['rtmp://a/b/SECRETO', 'SECRETO']), 'fallo en •••');
});
test('fotograma clave cada 2 segundos', () => {
  const a = recordArgs({ fps: 60 }, 'x.mp4');
  assert.equal(a[a.indexOf('-g') + 1], '120');
  assert.equal(relayArgs('rtmp://a/b').at(-1), 'rtmp://a/b');
});
test('nombres de archivo válidos en Windows', () => {
  assert.equal(safeFileName('Culto: 10/12?'), 'Culto_ 10_12_');
  assert.equal(safeFileName('..'), 'sin-nombre');
  assert.match(stamp(new Date(2026, 0, 2, 3, 4, 5)), /^2026-01-02_03-04-05$/);
});
test('peticiones por rango', () => {
  assert.deepEqual(parseRange('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=10-500', 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.ok(parseRange('bytes=100-', 100).invalid);
  assert.equal(parseRange(null, 100), null);
});
test('solo se permiten archivos multimedia con ruta absoluta', () => {
  assert.equal(allowMedia('/etc/passwd'), false);
  assert.equal(allowMedia('v.mp4'), false);
  assert.equal(allowMedia('/v/v.mp4'), true);
});
test('el cubo empieza y termina a pantalla completa', () => {
  for (const s of [-1, 1]) {
    assert.ok(Math.abs(cubePoint('a', s, 0).x - s) < 1e-9);
    assert.ok(Math.abs(cubePoint('b', s, 1).x - s) < 1e-9);
  }
  // Las dos caras comparten arista en todo momento.
  assert.ok(Math.abs(cubePoint('a', 1, 0.4).x - cubePoint('b', -1, 0.4).x) < 1e-9);
});

function world() {
  const list = (id) => ({ id, type: 'lista', items: [1, 2, 3], index: 0, playing: true, want: true, load(i) { this.index = i % 3; }, play() { this.want = true; } });
  const music = list('m'); const spots = list('p');
  const e = { airId: 'm', get: (id) => ({ m: music, p: spots })[id] || null, cut(id) { this.airId = id; }, changed() {}, notify() {} };
  const ads = new Ads(e); ads.listId = 'p';
  return { e, ads, music, spots };
}
test('publicidad al finalizar el tema y regreso al siguiente', () => {
  const { e, ads, music, spots } = world();
  ads.count = 2; ads.armed = true;
  assert.equal(ads.itemEnded(music), true);
  assert.equal(e.airId, 'p'); assert.equal(music.index, 1); assert.equal(music.want, false);
  assert.equal(ads.itemEnded(spots), false); spots.load(1);
  assert.equal(ads.itemEnded(spots), true);
  assert.equal(e.airId, 'm'); assert.equal(music.want, true); assert.equal(spots.index, 2); assert.equal(ads.run, null);
});
test('Auto TV lanza publicidad cada N temas', () => {
  const { e, ads, music } = world();
  ads.auto = true; ads.every = 2;
  assert.equal(ads.itemEnded(music), false);
  assert.equal(ads.itemEnded(music), true);
  assert.equal(e.airId, 'p');
});
test('si el operador cambia de entrada, la pausa se cancela', () => {
  const { e, ads, music, spots } = world();
  ads.armed = true; ads.itemEnded(music);
  e.airId = 'camara'; ads.check();
  assert.equal(ads.run, null);
  assert.equal(ads.itemEnded(spots), false);
});
test('PiP: siempre dentro del cuadro y arrastrable', () => {
  for (const shape of ['recto', 'circulo']) for (const x of [0, 100]) {
    const r = pipRect(cleanPip({ shape, x, y: x, size: 80 }), 1280, 720);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1280 && r.y + r.h <= 720);
  }
  const p = cleanPip({ size: 25 });
  pipMove(p, 300, 200, 1280, 720);
  const r = pipRect(p, 1280, 720);
  assert.ok(Math.abs(r.x - 300) < 1e-6 && Math.abs(r.y - 200) < 1e-6);
  pipMove(p, -500, 9999, 1280, 720);
  assert.deepEqual([p.x, p.y], [0, 100]);
  assert.equal(cleanPip({ size: 'x', color: 'malo', shape: '?' }).size, 30);
});

const st = () => ({ inputs: [{ id: 'a', name: 'Cam', type: 'camara', audio: true, db: 0, mute: false }, { id: 'b', name: 'Cam', type: 'lista', audio: true, db: -6, mute: true, time: 1, duration: 9, index: 0 }, { id: 'c', name: '<T&>', type: 'rotulo', text: 'x', sub: 'y' }], layers: ['c', null, null, null], pips: [], pgm: 'a', pvw: 'b', duration: 700, style: 'mezclar', transitions: ['mezclar'], master: { db: 0, mute: false } });
test('protocolo OBS: escenas repetidas, volumen y errores', () => {
  const sent = []; const cmd = (c) => sent.push(c);
  const l = obsRequest('GetSceneList', {}, st(), cmd);
  assert.deepEqual(l.scenes.map((s) => s.sceneName), ['<T&>', 'Cam (2)', 'Cam']);
  obsRequest('SetCurrentProgramScene', { sceneName: 'Cam (2)' }, st(), cmd);
  obsRequest('SetInputVolume', { inputName: 'Cam', inputVolumeMul: 0.5 }, st(), cmd);
  assert.equal(sent[0].id, 'b'); assert.ok(Math.abs(sent[1].db + 6.02) < 0.01);
  assert.throws(() => obsRequest('SetInputMute', { inputName: '<T&>' }, st(), cmd), { code: 604 });
  assert.throws(() => obsRequest('toString', {}, st(), cmd), { code: 204 });
});
test('autenticación de obs-websocket', () => {
  const h = (s) => createHash('sha256').update(s).digest('base64');
  assert.equal(obsAuth('p', 's', 'c'), h(h('ps') + 'c'));
});
test('protocolo vMix', () => {
  const run = (q) => { const sent = []; vmixFunction(new URLSearchParams(q), st(), (c) => sent.push(c)); return sent[0]; };
  assert.deepEqual(run('Function=Cut&Input=2'), { cmd: 'cut', id: 'b' });
  assert.equal(run('Function=AudioOff&Input=-1').id, 'a');
  assert.deepEqual(run('Function=OverlayInput2Out'), { cmd: 'layer', i: 1, on: false });
  assert.throws(() => run('Function=Cut&Input=99')); assert.throws(() => run('Function=constructor'));
  const x = vmixXml(st()); assert.match(x, /&lt;T&amp;&gt;/); assert.match(x, /<overlay number="1">3</);
});
test('el control rechaza peticiones originadas en páginas web', () => {
  assert.equal(trustedRequest({ host: '127.0.0.1:8088' }), true);
  assert.equal(trustedRequest({ host: 'malo.com:8088' }), false);
  assert.equal(trustedRequest({ host: 'localhost', origin: 'https://malo.com' }), false);
  assert.equal(trustedRequest({ host: 'localhost', 'sec-fetch-site': 'cross-site' }), false);
});
test('exportar clips valida el rango y el formato', () => {
  assert.throws(() => clipArgs({ file: 'a', start: 5, end: 5, format: 'horizontal' }, 'b'));
  assert.throws(() => clipArgs({ file: 'a', start: 0, end: 5, format: 'x' }, 'b'));
  assert.ok(clipArgs({ file: 'a', start: 0, end: 5, format: 'vertical', focus: 999 }, 'b').join(' ').includes('*1'));
});
test('PiP en vertical: mantiene 16:9 y cabe', () => {
  const r = pipRect(cleanPip({ size: 80 }), 720, 1280);
  assert.ok(Math.abs(r.w / r.h - 16 / 9) < 1e-9 && r.x >= 0 && r.x + r.w <= 720);
});
test('VISCA: direcciones, velocidades y parada', () => {
  const x = (a, b) => visca(a, b).toString('hex');
  assert.equal(x('move', { pan: 1, tilt: 1 }), '8101060118140201ff'); // derecha y arriba, a tope
  assert.equal(x('move', { pan: -0.5, tilt: 0 }), '810106010c010103ff');
  assert.equal(x('move', { pan: 0, tilt: 0 }), '8101060101010303ff');
  assert.equal(x('zoom', { zoom: 1 }), '8101040727ff'); assert.equal(x('zoom', { zoom: 0 }), '8101040700ff');
  assert.equal(x('recall', { preset: 3 }), '8101043f0203ff'); assert.equal(x('store', { preset: 3 }), '8101043f0103ff');
  assert.throws(() => visca('otra'));
});
test('Panasonic AW y validación del destino', () => {
  assert.equal(panasonic('move', { pan: -1, tilt: 1 }), '#PTS0199'); assert.equal(panasonic('move', {}), '#PTS5050');
  assert.equal(panasonic('recall', { preset: 7 }), '#R07');
  assert.deepEqual(checkTarget({ proto: 'visca-tcp', host: ' 10.0.0.5 ' }), { proto: 'visca-tcp', host: '10.0.0.5', port: 5678 });
  for (const host of ['', 'a/b', 'a@b', 'x:80', '../']) assert.throws(() => checkTarget({ proto: 'panasonic', host }));
  assert.throws(() => checkTarget({ proto: 'ftp', host: 'a' })); assert.throws(() => checkTarget({ proto: 'sony', host: 'a', port: 70000 }));
});

test('plugins de OBS: reconoce .dll válidos y rechaza los de 32 bits', () => {
  const pe = (machine, text) => { const b = Buffer.alloc(200); b.write('MZ'); b.writeUInt32LE(64, 60); b.write('PE\0\0', 64, 'latin1'); b.writeUInt16LE(machine, 68); b.write(text, 100); return b; };
  assert.equal(checkLibrary(pe(0x8664, 'obs_module_load'), 'win32'), true);
  assert.equal(checkLibrary(pe(0x8664, 'otra cosa'), 'win32'), false);
  assert.throws(() => checkLibrary(pe(0x14c, 'obs_module_load'), 'win32'), /64 bits/);
  assert.throws(() => checkLibrary(Buffer.from('hola'), 'win32'), /válido/);
});

test('plugins de OBS: ordena las distintas estructuras de .zip', () => {
  const plan = (files) => { const r = planFiles(files, (f) => f.endsWith('mod.dll'), 'win32'); return [r.names, Object.fromEntries(r.copies)]; };
  assert.deepEqual(plan(['obs-plugins/64bit/mod.dll', 'obs-plugins/64bit/mod.pdb', 'obs-plugins/64bit/mod/lib.dll', 'obs-plugins/32bit/mod.dll', 'data/obs-plugins/mod/locale/es.ini']),
    [['mod'], { 'obs-plugins/64bit/mod.dll': 'bin/mod.dll', 'obs-plugins/64bit/mod/lib.dll': 'bin/mod/lib.dll', 'data/obs-plugins/mod/locale/es.ini': 'data/mod/locale/es.ini' }]);
  assert.deepEqual(plan(['p/mod/bin/64bit/mod.dll', 'p/mod/bin/64bit/lib.dll', 'p/mod/data/a.effect', 'p/LEEME.txt']),
    [['mod'], { 'p/mod/bin/64bit/mod.dll': 'bin/mod.dll', 'p/mod/bin/64bit/lib.dll': 'bin/lib.dll', 'p/mod/data/a.effect': 'data/mod/a.effect' }]);
  assert.deepEqual(plan(['mod.dll', 'lib.dll', 'LEEME.txt']), [['mod'], { 'mod.dll': 'bin/mod.dll', 'lib.dll': 'bin/lib.dll' }]);
  assert.deepEqual(plan(['lib.dll'])[0], []);
});

test('plugins de OBS en Windows: van a su carpeta habitual sin pisar archivos de OBS', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plug-')); const app = path.join(d, 'obs'); const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
  put('obs/obs-plugins/64bit/obs-ffmpeg.dll', 'original'); put('p/bin/mod.dll', '1'); put('p/bin/mod/lib.dll', '2'); put('p/bin/obs-ffmpeg.dll', 'intruso'); put('p/data/mod/es.ini', '3');
  const s = new PluginStore(path.join(d, 'p')); const read = (f) => fs.readFileSync(path.join(app, f), 'utf8');
  s.deploy(app);
  assert.deepEqual([read('obs-plugins/64bit/mod.dll'), read('obs-plugins/64bit/mod/lib.dll'), read('data/obs-plugins/mod/es.ini'), read('obs-plugins/64bit/obs-ffmpeg.dll')], ['1', '2', '3', 'original']);
  fs.rmSync(path.join(d, 'p'), { recursive: true }); s.deploy(app);
  assert.equal(fs.existsSync(path.join(app, 'obs-plugins/64bit/mod.dll')), false); assert.equal(read('obs-plugins/64bit/obs-ffmpeg.dll'), 'original');
  fs.rmSync(d, { recursive: true });
});
test('lienzo vertical: valida datos, plantillas e imán', () => {
  const l = cleanLayout({ format: 'x', color: 'rojo', items: [{ src: 'a', w: 9999, zoom: 'x', round: -4 }] });
  assert.deepEqual([l.format, l.color, l.items[0].w, l.items[0].zoom, l.items[0].round], ['9:16', '#000000', 300, 100, 0]);
  assert.equal(cleanLayout().items[0].src, 'programa'); assert.deepEqual(cleanLayout({ items: [] }).items, []);
  assert.deepEqual(layoutSize('4:5', 720), [720, 900]); assert.deepEqual(layoutSize('9:16', 1080), [1080, 1920]);
  const c = template('arriba', '9:16', 'cam').items; assert.ok(Math.abs(c[0].h - 31.64) < 0.01 && Math.abs(c[0].h + c[1].h - 100) < 1e-9);
  assert.equal(template('camara', '9:16', '').items.length, 1);
  const r = { x: 20, y: 20, w: 40, h: 40 };
  assert.deepEqual(dragRect(r, 'move', -19, 11), { x: 0, y: 30, w: 40, h: 40 }); // a la izquierda y centrado en alto
  assert.deepEqual(dragRect(r, 'se', 39, -100), { x: 20, y: 20, w: 80, h: 3 });
  assert.equal(dragRect(r, 'move', -19, 0, undefined, undefined, 0).x, 1);
});
test('el PiP vertical tiene posición propia sin tocar la horizontal', () => {
  const p = cleanPip({ x: 100, y: 100, size: 30 }); const flat = pipRect(p, 1280, 720);
  pipMoveVertical(p, 100, 300, 720, 1280, 40);
  const r = pipRect(p, 720, 1280); assert.ok(Math.abs(r.x - 100) < 1e-6 && Math.abs(r.y - 300) < 1e-6 && Math.abs(r.w - 489.6) < 1);
  assert.deepEqual(pipRect(cleanPip(p), 1280, 720), flat); assert.deepEqual(cleanPip(p).v, p.v);
});
test('modo directo: copia el vídeo de la gráfica', () => {
  const a = recordArgs({ direct: true, encoder: 'h264_videotoolbox' }, 'x.mp4').join(' ');
  assert.ok(a.includes('-c:v copy') && a.includes('-c:a aac') && !a.includes('videotoolbox') && !a.includes('-r '));
});
