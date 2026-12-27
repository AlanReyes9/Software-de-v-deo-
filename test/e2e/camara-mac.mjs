// La app empaquetada carga el acceso nativo a las cámaras de macOS (sin la extensión instalada).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';

const app = process.env.CABINA_APP;
const mod = path.join(path.dirname(app), '../Resources/app.asar/src/main/vcam-native.js');
const code = `import(require('node:url').pathToFileURL(${JSON.stringify(mod)}).href).then((m) => m.openCamera({ width: 1280, height: 720, fps: 30 })).then(() => console.log('abierta'), (e) => console.log(e.code || e.stack))`;
const r = spawnSync(app, ['-e', code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 60000 });
console.log(r.stdout, r.stderr);
assert.match(r.stdout, /^sin-camara$/m);
console.log('✔ la app empaquetada consulta las cámaras de macOS');
