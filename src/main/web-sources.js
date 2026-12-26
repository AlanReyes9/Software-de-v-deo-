// Plugins web: páginas HTML con transparencia (las mismas "fuentes de navegador" de OBS y
// "Web Browser" de vMix) dibujadas fuera de pantalla y enviadas al mezclador.
import { BrowserWindow, session } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PARTITION = 'persist:plugins';

export function webUrl(address) {
  const a = String(address || '').trim();
  if (path.isAbsolute(a)) {
    if (!/\.html?$/i.test(a)) throw new Error('El archivo del plugin debe ser .html');
    return pathToFileURL(a).href;
  }
  const u = new URL(/^[a-z]+:\/\//i.test(a) ? a : `https://${a}`);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Solo se admiten direcciones http:// o https://');
  return u.href;
}

export class WebSources {
  constructor(preload, send) { this.preload = preload; this.send = send; this.map = new Map(); this.state = {}; }

  setup() {
    const ses = session.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (e) => e.preventDefault());
  }

  open(id, { address, width, height, fps, css }) {
    this.close(id);
    const url = webUrl(address);
    const w = new BrowserWindow({
      show: false, width, height, minWidth: width, minHeight: height, transparent: true, frame: false, enableLargerThanScreen: true, useContentSize: true,
      webPreferences: { offscreen: { deviceScaleFactor: 1 }, partition: PARTITION, preload: this.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    });
    // Windows limita las ventanas al tamaño del monitor; el mínimo explícito evita que recorte la página.
    w.setContentSize(width, height);
    this.map.set(id, w);
    const wc = w.webContents;
    wc.setFrameRate(Math.min(60, fps));
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const local = url.startsWith('file:');
    wc.on('will-navigate', (e, to) => { if (!/^https?:/.test(to) && !(local && to.startsWith('file:'))) e.preventDefault(); });
    wc.on('paint', (_e, dirty, image) => {
      const { width: iw, height: ih } = image.getSize();
      const x = Math.max(0, dirty.x); const y = Math.max(0, dirty.y);
      const r = { x, y, width: Math.min(iw - x, dirty.width), height: Math.min(ih - y, dirty.height) };
      if (r.width < 1 || r.height < 1) return;
      const part = r.width === iw && r.height === ih ? image : image.crop(r);
      this.send('web:frame', id, { ...r, w: iw, h: ih }, part.toBitmap());
    });
    wc.on('did-finish-load', () => { this.send('web:state', id, ''); if (css) wc.insertCSS(css).catch(() => {}); });
    wc.on('did-fail-load', (_e, code, desc, _u, main) => { if (main && code !== -3) this.send('web:state', id, `No carga: ${desc}`); });
    wc.on('render-process-gone', () => this.send('web:state', id, 'El plugin se cerró de forma inesperada'));
    w.loadURL(url).catch(() => {});
  }
  frame(id) { return this.map.get(id)?.webContents.mainFrame || null; }
  reload(id) { this.map.get(id)?.webContents.reloadIgnoringCache(); }
  close(id) { const w = this.map.get(id); this.map.delete(id); if (w && !w.isDestroyed()) w.destroy(); }
  closeAll() { for (const id of [...this.map.keys()]) this.close(id); }

  // Avisos con los mismos nombres que emite OBS, para que los overlays reaccionen igual.
  update(st) {
    const old = this.state;
    this.state = st;
    const name = (s) => s.inputs?.find((i) => i.id === s.pgm)?.name || '';
    const ev = [];
    if (name(old) !== name(st)) ev.push(['obsSceneChanged', { name: name(st), width: st.width, height: st.height }]);
    if (!!old.recording !== !!st.recording) ev.push([st.recording ? 'obsRecordingStarted' : 'obsRecordingStopped', null]);
    if (!!old.streaming !== !!st.streaming) ev.push([st.streaming ? 'obsStreamingStarted' : 'obsStreamingStopped', null]);
    if (!ev.length) return;
    const js = ev.map(([n, d]) => `window.dispatchEvent(new CustomEvent(${JSON.stringify(n)},{detail:${JSON.stringify(d)}}))`).join(';');
    for (const w of this.map.values()) w.webContents.executeJavaScript(js).catch(() => {});
  }
  owns(wc) { return [...this.map.values()].some((w) => w.webContents === wc); }
}
