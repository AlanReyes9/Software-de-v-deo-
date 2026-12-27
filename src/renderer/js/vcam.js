// Cámara virtual: el programa aparece como una webcam en Zoom, Meet, TikTok Live Studio…
export class VirtualCamera {
  constructor(engine, onChange) {
    this.engine = engine; this.onChange = onChange; this.on = false; this.live = false; this.format = 'H'; this.box = false; this.error = '';
    window.addEventListener('message', (e) => { if (e.source === window && e.data === 'vcam-port') this.connect(e.ports[0]); });
  }
  get vertical() { return this.on && this.format === 'V'; }
  connect(port) {
    this.port = port; this.busy = false; this.size = '';
    port.onmessage = ({ data: m }) => {
      if (port !== this.port) return;
      if (m.t === 'sent') this.busy = false;
      else if (m.t === 'open') { this.busy = false; this.live = true; this.onChange(); } else if (m.t === 'error') { this.stop(); this.error = m.error; this.engine.notify(m.error); this.onChange(); }
    };
  }
  async start() {
    this.error = ''; this.on = true; this.port = null; this.onChange();
    try { await window.cabina.vcamStart(); } catch (e) { this.on = false; this.onChange(); throw e; }
  }
  stop() { this.on = false; this.live = false; this.port?.postMessage({ t: 'close' }); this.port = null; this.onChange(); }
  set(format, box) { this.format = format; this.box = box; this.onChange(); }

  // La vertical puede ir entera (9:16) o centrada en 16:9 para las aplicaciones que recortan.
  picture() {
    const { engine: e } = this;
    if (this.format !== 'V') return e.program;
    if (!this.box) return e.vertical;
    this.wide ||= document.createElement('canvas').getContext('2d', { alpha: false });
    this.soft ||= Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d', { alpha: false });
    const c = this.wide.canvas; const v = e.vertical;
    if (c.width !== e.w || c.height !== e.h) { c.width = e.w; c.height = e.h; }
    const cut = (v.width * 9) / 16;
    this.soft.drawImage(v, 0, (v.height - cut) / 2, v.width, cut, 0, 0, 32, 18);
    this.wide.imageSmoothingQuality = 'high'; this.wide.drawImage(this.soft.canvas, 0, 0, e.w, e.h);
    this.wide.fillStyle = 'rgba(0,0,0,.45)'; this.wide.fillRect(0, 0, e.w, e.h);
    const w = (v.width * e.h) / v.height; this.wide.drawImage(v, (e.w - w) / 2, 0, w, e.h);
    return c;
  }
  async frame(now) {
    if (!this.on || !this.port || this.busy) return;
    if (this.format === 'V' && this.engine.vertical.width < 10) return;
    const { port } = this; const cv = this.picture(); const w = cv.width & ~1; const h = cv.height & ~1;
    this.busy = true;
    if (this.size !== `${w}x${h}`) { this.size = `${w}x${h}`; port.postMessage({ t: 'open', w, h, fps: this.engine.fps }); return; }
    if (!this.live) return;
    const f = new VideoFrame(cv, { timestamp: Math.round(now * 1000), visibleRect: { x: 0, y: 0, width: w, height: h } });
    try {
      const data = new ArrayBuffer(w * h * 4);
      await f.copyTo(data, { format: 'BGRA', layout: [{ offset: 0, stride: w * 4 }] });
      port.postMessage({ t: 'frame', w, h, data });
    } catch (e) { this.busy = false; if (!this.warned) { this.warned = true; this.engine.notify(`Cámara virtual: ${e.message}`); } } finally { f.close(); }
  }
}
