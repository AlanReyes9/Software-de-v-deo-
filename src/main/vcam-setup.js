// Instala la cámara virtual de OBS en el sistema. Se hace una sola vez y con permiso de la persona.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CLSID = '{A3FCE0F5-3493-419F-958A-ABA1250EC20B}';
const MAC_APP = '/Applications/OBS.app';
const EXT = 'com.obsproject.obs-studio.mac-camera-extension';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((ok, no) => { execFile(cmd, args, { windowsHide: true }, (e, out, err) => (e ? no(new Error((err || e.message).trim())) : ok(out))); });

// Resultado de `systemextensionsctl list`: 'lista', 'aprobar' (falta el permiso) o 'falta'.
export function macState(text) {
  const l = text.split('\n').filter((x) => x.includes(EXT));
  if (l.some((x) => /\[activated enabled\]/.test(x))) return 'lista';
  return l.some((x) => /\[activated (waiting for user|disabled)/.test(x)) ? 'aprobar' : 'falta';
}

export class CameraSetup {
  constructor(dir, engine) { this.dir = dir; this.engine = engine; this.busy = false; }
  async status() {
    const base = { busy: this.busy, progress: this.engine.progress, download: !this.engine.installed && !this.hasObs(), sequoia: process.platform === 'darwin' && parseInt(os.release(), 10) >= 24 };
    if (process.env.CABINA_VCAM_PRUEBA) return { ...base, state: 'lista' };
    if (process.platform === 'win32') return { ...base, state: await run('reg', ['query', `HKLM\\SOFTWARE\\Classes\\CLSID\\${CLSID}\\InprocServer32`, '/ve', '/reg:64']).then((t) => (fs.existsSync(/REG_SZ\s+(.+)/.exec(t)?.[1].trim() || '') ? 'lista' : 'falta'), () => 'falta') };
    if (process.platform === 'darwin') return { ...base, state: await run('/usr/bin/systemextensionsctl', ['list']).then(macState, () => 'falta') };
    return { ...base, state: 'no' };
  }
  hasObs() { return process.platform === 'darwin' && fs.existsSync(MAC_APP); }

  async install() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!this.hasObs()) await this.engine.setup();
      if (process.platform === 'win32') await this.windows(); else await this.mac();
    } finally { this.busy = false; }
  }
  async windows() {
    const from = path.join(this.engine.app, 'data', 'obs-plugins', 'win-dshow'); const to = path.join(this.dir, 'camara-virtual');
    fs.mkdirSync(to, { recursive: true });
    const files = ['32', '64'].map((b) => `obs-virtualcam-module${b}.dll`);
    for (const f of ['placeholder.png', ...files]) { try { fs.copyFileSync(path.join(from, f), path.join(to, f)); } catch (e) { if (f !== 'placeholder.png' && !fs.existsSync(path.join(to, f))) throw e; } }
    const quote = (s) => `'${s.replace(/'/g, "''")}'`;
    const cmd = files.map((f) => `regsvr32.exe /s "${path.join(to, f)}"`).join(' & ');
    await run('powershell.exe', ['-NoProfile', '-Command', `Start-Process cmd.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList ${quote(`/c "${cmd}"`)}`]).catch(() => { throw new Error('Hace falta aceptar el permiso de administrador para instalar la cámara'); });
    if ((await this.status()).state !== 'lista') throw new Error('Windows no registró la cámara virtual');
  }
  // macOS solo activa la extensión si OBS está en Aplicaciones y es él quien la pide.
  async mac() {
    if (!this.hasObs()) {
      try { await run('/usr/bin/ditto', [path.join(this.engine.app, 'OBS.app'), MAC_APP]); } catch { fs.rmSync(MAC_APP, { recursive: true, force: true }); throw new Error('No se pudo copiar OBS a Aplicaciones. Instálalo desde obsproject.com y vuelve a intentarlo.'); }
    }
    const home = path.join(this.dir, 'camara-virtual'); const conf = path.join(home, 'Library', 'Application Support', 'obs-studio');
    fs.mkdirSync(conf, { recursive: true });
    fs.writeFileSync(path.join(conf, 'global.ini'), '[General]\nEnableAutoUpdates=false\nLastVersion=536936448\nMacOSPermissionsDialogLastShown=1000\n');
    fs.writeFileSync(path.join(conf, 'user.ini'), '[General]\nFirstRun=true\nEnableAutoUpdates=false\nConfirmOnExit=false\n\n[BasicWindow]\nSysTrayEnabled=true\nSysTrayWhenStarted=true\n');
    const child = spawn(`${MAC_APP}/Contents/MacOS/OBS`, ['--multi', '--disable-updater', '--disable-missing-files-check', '--minimize-to-tray'], { env: { ...process.env, CFFIXED_USER_HOME: home }, stdio: 'ignore' });
    let bad = null; child.on('error', (e) => { bad = e; });
    try {
      for (let i = 0; i < 40 && !bad; i++) { await sleep(1000); if ((await this.status()).state !== 'falta') { await sleep(1500); return; } }
      throw new Error('macOS no respondió a la instalación de la cámara. Abre OBS una vez desde Aplicaciones y vuelve a intentarlo.');
    } finally { child.kill(); }
  }
}
