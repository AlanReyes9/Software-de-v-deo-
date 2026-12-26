// Motor OBS: un OBS Studio oficial, propio de Cabina y separado del que tenga el usuario, que
// ejecuta los plugins nativos en segundo plano. Se maneja con obs-websocket y entrega imagen y
// sonido a la interfaz por WebRTC (WHIP) sin salir de este equipo.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { WebSocket } from 'ws';
import { obsAuth } from './control.js';
import { PluginStore } from './obs-plugins.js';

const VERSION = '32.1.0';
const BASE = `https://github.com/obsproject/obs-studio/releases/download/${VERSION}/OBS-Studio-${VERSION}-`;
const PACKAGES = {
  'win32-x64': { file: 'Windows-x64.zip', size: 184819056, sha: '7c742f250dc1355ca4a7ccfbcd07a1b63f53ea46f4e052bce2426d8d324ee90d' },
  'darwin-x64': { file: 'macOS-Intel.dmg', size: 197255037, sha: 'a7dfd507bb04ace769e7a813a97d9f994fd79cdc5507b794b5bf1f32bdcd502e' }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((ok, no) => { execFile(cmd, args, { windowsHide: true, maxBuffer: 1e8 }, (e, out, err) => (e ? no(new Error((err || e.message).trim().split('\n').pop())) : ok(out))); });

async function extract(file, out) {
  fs.mkdirSync(out, { recursive: true });
  if (process.platform === 'win32') await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', file, '-C', out]);
  else if (file.toLowerCase().endsWith('.pkg')) { fs.rmdirSync(out); await run('/usr/sbin/pkgutil', ['--expand-full', file, out]); } else await run('unzip', ['-q', '-o', file, '-d', out]);
}
const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export class ObsEngine extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir; this.app = path.join(dir, VERSION); this.home = path.join(dir, 'datos');
    this.store = new PluginStore(path.join(dir, 'plugins'), extract);
    this.state = 'parado'; this.error = ''; this.progress = null; this.falls = []; this.loaded = null;
    this.key = crypto.randomBytes(18).toString('base64url');
  }
  get pack() { return PACKAGES[`${process.platform}-${process.arch}`]; }
  get exe() {
    if (process.env.CABINA_OBS) return process.env.CABINA_OBS;
    if (process.platform === 'win32') return path.join(this.app, 'bin', '64bit', 'obs64.exe');
    if (process.platform === 'darwin') return path.join(this.app, 'OBS.app', 'Contents', 'MacOS', 'OBS');
    return '/usr/bin/obs';
  }
  get installed() { return fs.existsSync(this.exe); }
  // Carpeta de configuración de OBS, siempre dentro de la de Cabina.
  get config() {
    if (process.platform === 'win32') return path.join(this.app, 'config', 'obs-studio');
    if (process.platform === 'darwin') return path.join(this.home, 'Library', 'Application Support', 'obs-studio');
    return path.join(this.home, 'obs-studio');
  }
  status() {
    return { supported: !!this.pack || this.installed, installed: this.installed, size: this.pack?.size, version: VERSION, state: this.state, error: this.error, progress: this.progress, platform: process.platform, plugins: this.store.list().map(({ name }) => ({ name, loaded: this.loaded ? this.loaded.has(name) : null })) };
  }

  async setup() {
    if (this.installed || this.progress !== null) return;
    if (!this.pack) throw new Error('El motor OBS solo está disponible para Windows y Mac Intel');
    this.progress = 0;
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = path.join(this.dir, `descarga${path.extname(this.pack.file)}`); const part = `${this.app}.parte`;
    try {
      const r = await fetch(BASE + this.pack.file).catch(() => null);
      if (!r?.ok) throw new Error('No se pudo descargar el motor OBS. Comprueba la conexión a internet.');
      const hash = crypto.createHash('sha256'); let n = 0; const { size } = this.pack; const me = this;
      await pipeline(Readable.fromWeb(r.body), new Transform({ transform(c, _e, cb) { hash.update(c); n += c.length; me.progress = Math.min(0.95, (n / size) * 0.95); cb(null, c); } }), fs.createWriteStream(tmp));
      if (hash.digest('hex') !== this.pack.sha) throw new Error('La descarga del motor OBS llegó dañada. Inténtalo de nuevo.');
      fs.rmSync(part, { recursive: true, force: true }); fs.mkdirSync(part, { recursive: true });
      if (process.platform === 'win32') await extract(tmp, part);
      else {
        const mount = fs.mkdtempSync(path.join(this.dir, 'dmg-'));
        await run('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mount, tmp]);
        try { await run('/usr/bin/ditto', [path.join(mount, 'OBS.app'), path.join(part, 'OBS.app')]); } finally { await run('/usr/bin/hdiutil', ['detach', '-force', mount]).catch(() => {}); fs.rmSync(mount, { recursive: true, force: true }); }
      }
      fs.rmSync(this.app, { recursive: true, force: true }); fs.renameSync(part, this.app);
    } finally { this.progress = null; fs.rmSync(tmp, { force: true }); fs.rmSync(part, { recursive: true, force: true }); }
  }

  /* ---------- Arranque ---------- */
  prepare({ width, height, fps }) {
    const w = (f, t) => { const p = path.join(this.config, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, { mode: 0o600 }); };
    this.password = crypto.randomBytes(18).toString('base64url');
    w('plugin_config/obs-websocket/config.json', JSON.stringify({ alerts_enabled: false, auth_required: true, first_load: false, server_enabled: true, server_password: this.password, server_port: this.port }));
    const has = (f) => fs.existsSync(path.join(this.config, f));
    if (!has('global.ini')) w('global.ini', '[General]\nEnableAutoUpdates=false\nLastVersion=536936448\nMacOSPermissionsDialogLastShown=1000\n');
    if (!has('user.ini')) w('user.ini', '[General]\nFirstRun=true\nEnableAutoUpdates=false\nConfirmOnExit=false\n\n[Basic]\nProfile=Cabina\nProfileDir=Cabina\n\n[BasicWindow]\nSysTrayEnabled=true\nSysTrayWhenStarted=true\nWarnBeforeStoppingStream=false\n');
    w('basic/profiles/Cabina/basic.ini', `[General]\nName=Cabina\n\n[Output]\nMode=Simple\nReconnect=true\nRetryDelay=1\nMaxRetries=1000\n\n[SimpleOutput]\nVBitrate=${height > 720 ? 14000 : 9000}\nABitrate=160\nStreamEncoder=x264\nStreamAudioEncoder=opus\nPreset=veryfast\n\n[Video]\nBaseCX=${width}\nBaseCY=${height}\nOutputCX=${width}\nOutputCY=${height}\nFPSType=1\nFPSInt=${fps}\n\n[Audio]\nSampleRate=48000\n`);
  }

  async start(video = this.video, visible = false) {
    if (!this.installed) throw new Error('Primero instala el motor OBS');
    this.video = video;
    if (this.child) return;
    const token = (this.token = {});
    this.state = 'iniciando'; this.error = ''; this.loaded = null;
    try {
      await this.listen();
      this.port = await freePort();
      if (token !== this.token) return;
      this.prepare(video);
      if (process.platform === 'win32') this.store.deploy(this.app);
      const env = { ...process.env, ...this.store.env, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
      if (process.platform === 'darwin') { fs.mkdirSync(path.join(this.home, 'Library', 'Application Support'), { recursive: true }); env.CFFIXED_USER_HOME = this.home; }
      if (process.platform === 'linux') env.XDG_CONFIG_HOME = this.home;
      const args = ['--multi', '--disable-missing-files-check', '--profile', 'Cabina', ...(process.platform === 'linux' ? [] : ['--disable-updater']), ...(process.platform === 'win32' ? ['--portable'] : []), ...(visible ? [] : ['--minimize-to-tray'])];
      const child = (this.child = spawn(this.exe, args, { cwd: path.dirname(this.exe), env, stdio: 'ignore' }));
      this.began = Date.now();
      child.on('error', (e) => { this.error = e.message; });
      child.on('exit', () => this.exited(child));
      await this.connect(child);
      await this.firstTime();
      this.readLog();
      await this.request('SetStreamServiceSettings', { streamServiceType: 'whip_custom', streamServiceSettings: { server: `http://127.0.0.1:${this.http.address().port}/whip`, bearer_token: this.key, use_auth: true } });
      this.state = 'activo';
      this.watch = setInterval(() => this.keep(), 2000);
      await this.keep();
    } catch (e) {
      if (token !== this.token) return;
      this.state = 'error'; this.error = this.error || e.message; await this.kill(); throw new Error(this.error);
    }
  }
  // Mantiene la señal: si la conexión con la interfaz se corta, se vuelve a pedir.
  async keep() { try { if (!(await this.request('GetStreamStatus')).outputActive) await this.request('StartStream'); } catch { /* arrancando o cerrando */ } }
  async resend() { try { await this.request('StopStream'); } catch { /* ya parado */ } }

  exited(child) {
    if (this.child !== child) return;
    this.cleanup();
    this.falls = [...this.falls.filter((t) => Date.now() - t < 90000), Date.now()];
    this.state = 'error';
    if (this.falls.length > 2) { this.error = 'El motor OBS se cierra solo. Quita el último plugin instalado y vuelve a iniciarlo.'; this.emit('notice', this.error); return; }
    this.error = 'El motor OBS se cerró'; this.emit('notice', 'El motor OBS se cerró. Reiniciándolo…');
    setTimeout(() => { if (this.state === 'error' && !this.child) this.start().catch((e) => this.emit('notice', e.message)); }, 1000);
  }
  cleanup() { clearInterval(this.watch); this.child = null; const { ws } = this; this.ws = null; ws?.terminate(); for (const p of this.wait?.values() || []) p.no(new Error('El motor OBS se cerró')); this.wait = new Map(); }

  async kill() {
    const { child } = this;
    if (!child) return;
    const gone = new Promise((r) => { child.once('exit', r); if (child.exitCode !== null || child.signalCode) r(); });
    await Promise.race([this.request('StopStream').catch(() => {}), sleep(1000)]);
    this.cleanup();
    // Cierre ordenado para que OBS guarde la escena; si no responde, se fuerza.
    if (process.platform === 'win32') await run('taskkill', ['/PID', String(child.pid)]).catch(() => {}); else child.kill('SIGINT');
    await Promise.race([gone, sleep(5000)]);
    if (child.exitCode === null && !child.signalCode) { child.kill('SIGKILL'); await Promise.race([gone, sleep(2000)]); }
  }
  async stop() { this.token = null; await this.kill(); this.state = 'parado'; this.error = ''; const s = this.http; this.http = null; s?.closeAllConnections(); s?.close(); }
  async restart(visible) { const on = !!this.child || this.state === 'error'; this.token = null; this.falls = []; await this.kill(); this.state = 'parado'; if (on && this.video) await this.start(this.video, visible); }

  /* ---------- obs-websocket ---------- */
  async connect(child) {
    const end = Date.now() + 60000;
    while (this.child === child && Date.now() < end) {
      try { this.ws = await this.open(); return; } catch { await sleep(300); }
    }
    throw new Error('El motor OBS no respondió al iniciarse');
  }
  open() {
    return new Promise((ok, no) => {
      const ws = new WebSocket(`ws://127.0.0.1:${this.port}`, 'obswebsocket.json');
      this.wait = new Map();
      const t = setTimeout(() => { ws.terminate(); no(new Error('sin respuesta')); }, 5000);
      ws.on('error', no); ws.on('close', () => no(new Error('cerrado')));
      ws.on('message', (raw) => {
        const { op, d } = JSON.parse(raw);
        if (op === 0) ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 0, ...(d.authentication ? { authentication: obsAuth(this.password, d.authentication.salt, d.authentication.challenge) } : {}) } }));
        else if (op === 2) { clearTimeout(t); ok(ws); } else if (op === 7) {
          const p = this.wait.get(d.requestId); this.wait.delete(d.requestId);
          if (d.requestStatus.result) p?.ok(d.responseData || {}); else p?.no(Object.assign(new Error(d.requestStatus.comment || `Error ${d.requestStatus.code}`), { code: d.requestStatus.code }));
        }
      });
    });
  }
  async request(requestType, requestData) {
    for (let i = 0; ; i++) {
      try {
        return await new Promise((ok, no) => {
          if (this.ws?.readyState !== 1) { no(new Error('El motor OBS no está activo')); return; }
          const requestId = crypto.randomUUID(); this.wait.set(requestId, { ok, no });
          this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
        });
      } catch (e) { if (e.code !== 207 || i > 50) throw e; await sleep(300); } // 207: OBS aún está cargando
    }
  }

  // OBS añade por su cuenta el sonido del equipo y el micrófono: aquí sonarían dos veces.
  async firstTime() {
    const mark = path.join(this.config, 'cabina-listo');
    const inputs = await this.request('GetSpecialInputs');
    if (fs.existsSync(mark)) return;
    for (const inputName of Object.values(inputs)) if (inputName) await this.request('RemoveInput', { inputName }).catch(() => {});
    fs.writeFileSync(mark, '');
  }
  readLog() {
    try {
      const dir = path.join(this.config, 'logs'); const f = fs.readdirSync(dir).map((n) => path.join(dir, n)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
      const list = /Loaded Modules:([\s\S]*?)-{10}/.exec(fs.readFileSync(f, 'utf8'))?.[1];
      this.loaded = list ? new Set([...list.matchAll(/:\s{5,}(\S.*?)(?:\.dll|\.so|\.plugin)?\s*$/gm)].map((m) => m[1])) : null;
    } catch { this.loaded = null; }
  }

  async scene() { return (await this.request('GetCurrentProgramScene')).currentProgramSceneName; }
  async content() {
    const sceneName = await this.scene();
    const [{ sceneItems }, a, b] = await Promise.all([this.request('GetSceneItemList', { sceneName }), this.request('GetInputKindList', { unversioned: false }), this.request('GetSourceFilterKindList')]);
    const items = await Promise.all(sceneItems.reverse().map(async (i) => ({ id: i.sceneItemId, name: i.sourceName, kind: i.inputKind, on: i.sceneItemEnabled, filters: (await this.request('GetSourceFilterList', { sourceName: i.sourceName })).filters.map((f) => f.filterName) })));
    return { items, inputs: a.inputKinds, filters: b.sourceFilterKinds };
  }
  async edit(action, o = {}) {
    const sceneName = await this.scene();
    const unique = async (base) => { const l = (await this.request('GetInputList')).inputs.map((i) => i.inputName); let n = base; for (let k = 2; l.includes(n); k++) n = `${base} ${k}`; return n; };
    if (action === 'add') { const inputName = await unique(String(o.name)); await this.request('CreateInput', { sceneName, inputName, inputKind: String(o.kind) }); await this.request('OpenInputPropertiesDialog', { inputName }).catch(() => {}); } else if (action === 'filter') { await this.request('CreateSourceFilter', { sourceName: o.source, filterName: String(o.name), filterKind: String(o.kind) }); await this.request('OpenInputFiltersDialog', { inputName: o.source }).catch(() => {}); } else if (action === 'properties') await this.request('OpenInputPropertiesDialog', { inputName: o.source });
    else if (action === 'filters') await this.request('OpenInputFiltersDialog', { inputName: o.source });
    else if (action === 'show') await this.request('SetSceneItemEnabled', { sceneName, sceneItemId: o.id, sceneItemEnabled: !!o.on });
    else if (action === 'fill') { const { sceneItemId } = await this.request('GetSceneItemId', { sceneName, sourceName: o.source }); await this.request('SetSceneItemTransform', { sceneName, sceneItemId, sceneItemTransform: { positionX: 0, positionY: 0, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: this.video.width, boundsHeight: this.video.height, boundsAlignment: 0 } }); } else if (action === 'remove') await this.request('RemoveInput', { inputName: o.source });
    else throw new Error('Acción desconocida');
  }

  /* ---------- Recepción de la señal (WHIP) ---------- */
  listen() {
    if (this.http) return Promise.resolve();
    const srv = http.createServer(async (q, r) => {
      const done = (code, body = '', head = {}) => { r.writeHead(code, head); r.end(body); };
      if (q.headers.origin || q.headers.authorization !== `Bearer ${this.key}`) { done(403); return; }
      if (q.method === 'DELETE') { done(200); return; }
      if (q.method !== 'POST') { done(405); return; }
      let sdp = '';
      q.setEncoding('utf8');
      for await (const c of q) { sdp += c; if (sdp.length > 200000) { done(413); return; } }
      try { done(201, await this.answer(sdp), { 'Content-Type': 'application/sdp', Location: '/whip/1' }); } catch { done(503); }
    });
    return new Promise((ok, no) => { srv.once('error', no); srv.listen(0, '127.0.0.1', () => { this.http = srv; ok(); }); });
  }
  answer(sdp) {
    return new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('sin respuesta')), 7000);
      this.reply = (a) => { clearTimeout(t); if (a) ok(a); else no(new Error('rechazada')); };
      this.emit('offer', sdp);
    });
  }

  /* ---------- Plugins ---------- */
  async change(fn) { // OBS bloquea los archivos de los plugins cargados: se cambian con el motor parado
    const on = !!this.child || this.state === 'error';
    this.token = null; await this.kill(); this.state = 'parado'; this.falls = [];
    let r;
    try { r = await fn(); } finally { if (on && this.video) await this.start(); }
    if (on && r?.names && this.loaded) r.failed = r.names.filter((n) => !this.loaded.has(n));
    return r;
  }
  install(file) { return this.change(() => this.store.install(file)); }
  remove(name) { return this.change(() => this.store.remove(String(name))); }
  import() {
    const home = process.env.HOME || ''; const E = process.env;
    const dirs = process.platform === 'win32' ? [path.join(E.ProgramFiles || 'C:\\Program Files', 'obs-studio'), path.join(E.ProgramData || 'C:\\ProgramData', 'obs-studio', 'plugins')]
      : process.platform === 'darwin' ? [path.join(home, 'Library', 'Application Support', 'obs-studio', 'plugins')] : [path.join(home, '.config', 'obs-studio', 'plugins')];
    const bundled = new Set(process.platform === 'win32' && this.installed ? fs.readdirSync(path.join(this.app, 'obs-plugins', '64bit')).filter((f) => !this.store.list().some((p) => p.files.includes(`bin/${f}`))).map((f) => f.replace(/\.dll$/i, '').toLowerCase()) : []);
    return this.change(() => this.store.importFrom(dirs, bundled));
  }
}
