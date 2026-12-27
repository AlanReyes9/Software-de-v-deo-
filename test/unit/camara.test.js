import test from 'node:test';
import assert from 'node:assert/strict';
import { nv12, queueLayout } from '../../src/main/vcam-native.js';
import { macState } from '../../src/main/vcam-setup.js';

test('cámara: conversión a NV12 BT.709', () => {
  const one = (b, g, r) => { const s = new Uint8Array(4 * 4); for (let i = 0; i < 4; i++) s.set([b, g, r, 255], i * 4); return [...nv12(s, 2, 2, new Uint8Array(6))]; };
  const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2) || assert.fail(`${a} ≠ ${b}`);
  close(one(0, 0, 0), [16, 16, 16, 16, 128, 128]);
  close(one(255, 255, 255), [235, 235, 235, 235, 128, 128]);
  close(one(0, 0, 255), [63, 63, 63, 63, 102, 240]);
  close(one(255, 0, 0), [32, 32, 32, 32, 240, 118]);
});
test('cámara: memoria compartida alineada como la espera el filtro', () => {
  const { offsets, total } = queueLayout(1280, 720);
  assert.deepEqual(offsets, [96, 96 + 1382432, 96 + 2 * 1382432]); assert.equal(total, 96 + 3 * 1382432);
  for (const o of queueLayout(406, 720).offsets) assert.equal(o % 32, 0);
});
test('cámara: estado de la extensión en macOS', () => {
  const l = (s) => `1 extension(s)\n\t*\t2MMRE5MTB8\tcom.obsproject.obs-studio.mac-camera-extension (32.1.0/1)\tOBS Virtual Camera\t[${s}]`;
  assert.equal(macState(l('activated enabled')), 'lista'); assert.equal(macState(l('activated waiting for user')), 'aprobar');
  assert.equal(macState(l('terminated waiting to uninstall on reboot')), 'falta'); assert.equal(macState('0 extension(s)'), 'falta');
});
