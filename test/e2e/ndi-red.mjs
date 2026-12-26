// Diagnóstico: ¿se descubren las fuentes NDI entre dos procesos de este equipo, sin Cabina?
import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import path from 'node:path';
const grandi = createRequire(import.meta.url)('grandi'); const g = grandi.default || grandi;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (name) => g.send({ name, clockVideo: false, clockAudio: false });
if (process.argv[2]) { globalThis.s = await send(process.argv[2]); setInterval(() => {}, 1000); } else {
  const find = async (opt) => { const f = await g.find({ showLocalSources: true, ...opt }); await sleep(8000); return f.sources().map((s) => `${s.name}@${s.urlAddress}`).join(', ') || 'ninguna'; };
  const a = fork(import.meta.filename, ['Otro']); await sleep(2500);
  const [mdns, ip] = await Promise.all([find({}), find({ extraIps: '127.0.0.1' })]);
  console.log('NDI de otro proceso · por la red:', mdns, '· por dirección local:', ip);
  const own = await send('Propio'); const both = await find({ extraIps: '127.0.0.1' });
  console.log('NDI con emisor propio además:', both, own ? '' : '');
  a.kill();
  // El mismo emisor, pero dentro de Electron: distingue un bloqueo del sistema a las aplicaciones.
  const e = fork(import.meta.filename, ['Electron'], { execPath: createRequire(import.meta.url)('electron'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); await sleep(2500);
  console.log('NDI con emisor propio y Electron:', await find({}), path.basename(process.execPath)); e.kill(); process.exit();
}
