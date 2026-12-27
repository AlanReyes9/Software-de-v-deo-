// Diagnóstico: cuadrantes rojo/verde/azul/blanco a la cámara, durante 45 s.
import { openCamera } from '../src/main/vcam-native.js';
const [w, h] = process.argv.slice(2).map(Number); const d = Buffer.alloc(w * h * 4);
const C = [[0, 0, 255], [0, 255, 0], [255, 0, 0], [255, 255, 255]];
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = C[(y >= h / 2 ? 2 : 0) + (x >= w / 2 ? 1 : 0)]; const i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
const cam = await openCamera({ w, h, fps: 30 }); console.log('abierta', w, h);
let n = 0; let ms = 0; const t = setInterval(() => { const a = performance.now(); cam.write(d); ms += performance.now() - a; if (++n % 150 === 0) console.log('fotogramas', n, 'ms', (ms / n).toFixed(1)); }, 33);
setTimeout(() => { clearInterval(t); cam.close(); console.log('cerrada'); }, 42000);
