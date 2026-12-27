// Proceso aparte para la cámara virtual: un fallo del sistema no afecta al programa al aire.
import { openCamera } from './vcam-native.js';

process.parentPort.on('message', (e) => {
  const port = e.ports[0]; let cam = null; let size = null;
  const say = (m) => port.postMessage(m);
  const shut = () => { try { cam?.close(); } catch { /* ya cerrada */ } cam = null; };
  let line = Promise.resolve();
  port.on('message', ({ data: m }) => {
    line = line.then(async () => {
      if (m.t === 'open') { shut(); size = m; cam = await openCamera(m); say({ t: 'open', w: m.w, h: m.h }); } else if (m.t === 'close') { shut(); say({ t: 'closed' }); } else if (m.t === 'frame') {
        try { if (cam && m.w === size.w && m.h === size.h) cam.write(Buffer.from(m.data)); } finally { say({ t: 'sent' }); }
      }
    }).catch((err) => { shut(); say({ t: 'error', error: err.message, code: err.code }); });
  });
  port.start();
});
