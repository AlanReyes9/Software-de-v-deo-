// Panel de control de cámaras PTZ.
import { h, toast, cleanError } from './dom.js';
import { icon } from './icons.js';

export const PTZ_PORT = { 'visca-tcp': 5678, 'visca-udp': 1259, sony: 52381, panasonic: 80 };
export const PTZ_KINDS = [['', 'Sin control'], ['visca-tcp', 'VISCA por TCP (PTZOptics, Tenveo, AVer…)'], ['visca-udp', 'VISCA por UDP'], ['sony', 'Sony (VISCA sobre IP)'], ['panasonic', 'Panasonic AW'], ['usb', 'Cámara USB con PTZ']];
export const cleanPtz = (p = {}) => ({ proto: PTZ_KINDS.some(([k]) => k === p?.proto) ? p.proto : '', host: String(p?.host || ''), port: Number(p?.port) || 0, saved: { ...p?.saved } });
const AXES = ['pan', 'tilt', 'zoom'];

// Cámaras USB: solo admiten posiciones, así que el movimiento continuo se hace a pasos.
class Usb {
  constructor(s) { this.s = s; this.v = { pan: 0, tilt: 0, zoom: 0 }; }
  get track() { return this.s.stream?.getVideoTracks()[0]; }
  async apply(set) {
    const { track } = this;
    if (!track) throw new Error('La cámara no está conectada');
    if (Object.keys(set).length) await track.applyConstraints({ advanced: [set] });
  }
  async send(action, a) {
    const cap = this.track?.getCapabilities?.() || {};
    const has = AXES.filter((k) => cap[k]?.max > cap[k]?.min);
    if (!has.length) throw new Error('Esta cámara USB no permite control PTZ');
    const now = this.track.getSettings();
    if (action === 'move') { this.v.pan = a.pan; this.v.tilt = a.tilt; this.run(cap, has); } else if (action === 'zoom') { this.v.zoom = a.zoom; this.run(cap, has); } else if (action === 'home') {
      await this.apply(Object.fromEntries(has.map((k) => [k, k === 'zoom' ? cap.zoom.min : Math.min(cap[k].max, Math.max(cap[k].min, 0))])));
    } else if (action === 'store') this.s.ptz.saved[a.preset] = Object.fromEntries(has.map((k) => [k, now[k]]));
    else if (action === 'recall') { const p = this.s.ptz.saved[a.preset]; if (!p) throw new Error('Esa posición está vacía'); await this.apply(p); } else throw new Error('Esta cámara USB no permite controlar el enfoque desde aquí');
  }
  run(cap, has) {
    clearInterval(this.timer);
    if (!AXES.some((k) => this.v[k])) return;
    const pos = {}; const now = this.track.getSettings();
    for (const k of has) pos[k] = now[k];
    let busy = false;
    this.timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      const set = {};
      for (const k of has) if (this.v[k]) { const c = cap[k]; pos[k] = Math.min(c.max, Math.max(c.min, pos[k] + this.v[k] * (c.max - c.min) * 0.02)); set[k] = c.step ? c.min + Math.round((pos[k] - c.min) / c.step) * c.step : pos[k]; }
      try { await this.apply(set); } catch { clearInterval(this.timer); }
      busy = false;
    }, 60);
  }
}

// Una orden cada vez por cámara. Las de movimiento pendientes se sustituyen por la última: así
// «parar» nunca espera detrás de movimientos antiguos.
class Driver {
  constructor(s) { this.s = s; this.queue = []; this.usb = new Usb(s); }
  send(action, args = {}) {
    if (['move', 'zoom', 'focus'].includes(action)) this.queue = this.queue.filter((q) => q.action !== action);
    return new Promise((ok) => { this.queue.push({ action, args, ok }); this.run(); });
  }
  async run() {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length) {
      const { action, args, ok } = this.queue.shift();
      const { proto, host, port } = this.s.ptz;
      let good = true;
      try {
        if (proto === 'usb') await this.usb.send(action, args);
        else if (!window.cabina) throw new Error('El control por red requiere la aplicación de escritorio');
        else {
          await window.cabina.ptz({ proto, host, port }, action, args);
          // Por UDP una orden puede perderse; la de parar se repite.
          if (/udp|sony/.test(proto) && AXES.concat('focus').every((k) => !args[k]) && ['move', 'zoom', 'focus'].includes(action)) { await new Promise((r) => { setTimeout(r, 40); }); await window.cabina.ptz({ proto, host, port }, action, args); }
        }
      } catch (e) {
        good = false;
        if (Date.now() - (this.warned || 0) > 3000) { this.warned = Date.now(); toast(`${this.s.name}: ${cleanError(e)}`, true); }
      }
      ok(good);
      await new Promise((r) => { setTimeout(r, proto === 'panasonic' ? 130 : 40); });
    }
    this.busy = false;
  }
}

export class PtzPanel {
  constructor(root, engine, edit) {
    Object.assign(this, { root, engine, drivers: new WeakMap(), id: '', saving: false, speed: 0.5, held: new Set() });
    this.pick = h('select', { 'aria-label': 'Cámara', id: 'ptz-cam', onchange: () => { this.halt(); this.id = this.pick.value; this.sync(); } });
    const dot = h('i');
    this.pad = h('div', { class: 'pad', id: 'ptz-pad', title: 'Arrastra desde el centro: cuanto más lejos, más rápido' }, dot);
    let drag = false; let last = '';
    const drive = (e) => {
      const b = this.pad.getBoundingClientRect();
      let x = ((e.clientX - b.left) / b.width) * 2 - 1; let y = 1 - ((e.clientY - b.top) / b.height) * 2;
      const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; }
      dot.style.transform = `translate(${x * 45}px,${-y * 45}px)`;
      const step = (v) => (Math.abs(v) < 0.12 ? 0 : Math.round(v * 10) / 10);
      const v = { pan: step(x) * this.scale, tilt: step(y) * this.scale };
      const key = `${v.pan},${v.tilt}`;
      if (key !== last) { last = key; this.send('move', v); }
    };
    this.release = () => { if (!drag) return; drag = false; last = ''; dot.style.transform = ''; this.send('move', { pan: 0, tilt: 0 }); };
    this.pad.addEventListener('pointerdown', (e) => { drag = true; this.pad.setPointerCapture(e.pointerId); drive(e); });
    this.pad.addEventListener('pointermove', (e) => { if (drag) drive(e); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.pad.addEventListener(t, this.release);

    const hold = (label, title, action, dir) => {
      const b = h('button', { title, 'aria-label': title }, label);
      const stop = () => { if (this.held.delete(b)) this.send(action, { [action]: 0 }); };
      b.stop = stop;
      const start = () => { this.held.add(b); this.send(action, { [action]: dir * (action === 'zoom' ? this.scale : 1) }); };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); start(); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) b.addEventListener(t, stop);
      b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } });
      b.addEventListener('keyup', stop);
      return b;
    };
    this.presets = Array.from({ length: 9 }, (_, i) => h('button', { onclick: () => this.preset(i + 1), 'aria-label': `Posición ${i + 1}` }, String(i + 1)));
    this.store = h('button', { onclick: () => { this.saving = !this.saving; this.sync(); } }, 'Guardar posición');
    this.hint = h('p', { class: 'note' });
    this.body = h('div', { class: 'ptz-body' },
      h('div', {}, this.pad, h('label', { class: 'f' }, h('span', {}, 'Velocidad'), h('input', { type: 'range', min: 10, max: 100, value: 50, oninput: (e) => { this.speed = e.target.value / 100; } })), this.hint),
      h('div', {},
        h('div', { class: 'ptz-row' }, h('span', {}, 'Zoom'), h('div', { class: 'join' }, hold('−', 'Alejar', 'zoom', -1), hold('+', 'Acercar', 'zoom', 1))),
        h('div', { class: 'ptz-row' }, h('span', {}, 'Enfoque'), h('div', { class: 'join' }, hold('−', 'Enfocar más cerca', 'focus', -1), hold('+', 'Enfocar más lejos', 'focus', 1), h('button', { onclick: () => this.send('focus-auto', { on: true }) }, 'Auto'))),
        h('div', { class: 'nine' }, this.presets), h('div', { class: 'join wide' }, this.store, h('button', { onclick: () => this.send('home') }, 'Inicio'))));
    this.gear = h('button', { 'aria-label': 'Configurar cámara', title: 'Configurar cámara', onclick: () => { if (this.cam) edit(this.cam); } }, icon('gear'));
    this.empty = h('p', { class: 'note' }, 'Añade una cámara o una fuente NDI y elige su «Control PTZ» con el botón de ajustes de su tarjeta.');
    root.append(h('div', { class: 'ptz-head' }, this.pick, this.gear), this.empty, this.body);
    window.addEventListener('blur', () => this.halt());
    this.keys();
  }
  get cams() { return this.engine.sources.filter((s) => s.ptz?.proto); }
  get cam() { return this.cams.find((s) => s.id === this.id) || null; }
  get scale() { return this.speed; }
  driver(s) { let d = this.drivers.get(s); if (!d) { d = new Driver(s); this.drivers.set(s, d); } return d; }
  send(action, args) { return this.cam ? this.driver(this.cam).send(action, args) : Promise.resolve(false); }
  halt() { this.release(); this.stopKeys?.(); for (const b of [...this.held]) b.stop(); }
  toggle() { this.halt(); this.root.hidden = !this.root.hidden; this.sync(); }
  async preset(n) {
    const { cam } = this;
    if (!cam) return;
    if (!this.saving) { this.send('recall', { preset: n }); return; }
    this.saving = false; this.sync();
    if (await this.send('store', { preset: n })) { if (cam.ptz.proto !== 'usb') cam.ptz.saved[n] = true; toast(`${cam.name}: posición ${n} guardada`); this.engine.changed(); }
  }
  // Flechas para mover y +/− para acercar, con el panel abierto.
  keys() {
    const DIR = { ArrowLeft: ['pan', -1], ArrowRight: ['pan', 1], ArrowUp: ['tilt', 1], ArrowDown: ['tilt', -1], '+': ['zoom', 1], '-': ['zoom', -1] };
    const down = new Map();
    const push = (axis) => {
      const sum = (k) => [...down.values()].filter(([a]) => a === k).reduce((t, [, d]) => t + d, 0) * this.scale;
      if (axis === 'zoom') this.send('zoom', { zoom: sum('zoom') }); else this.send('move', { pan: sum('pan'), tilt: sum('tilt') });
    };
    this.stopKeys = () => { const axes = new Set([...down.values()].map(([a]) => (a === 'zoom' ? a : 'move'))); down.clear(); axes.forEach(push); };
    document.addEventListener('keydown', (e) => {
      if (this.root.hidden || !this.cam || !DIR[e.key] || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('dlg').open || e.target.matches?.('input,select,textarea')) return;
      e.preventDefault();
      if (!e.repeat && !down.has(e.key)) { down.set(e.key, DIR[e.key]); push(DIR[e.key][0]); }
    });
    document.addEventListener('keyup', (e) => { const d = down.get(e.key); if (d) { down.delete(e.key); push(d[0]); } });
  }
  sync() {
    if (this.root.hidden) return;
    const { cams } = this;
    if (!this.cam) this.id = cams[0]?.id || '';
    this.pick.replaceChildren(...cams.map((s) => h('option', { value: s.id }, s.name)));
    this.pick.value = this.id;
    this.empty.hidden = !!cams.length; this.body.hidden = !cams.length; this.gear.disabled = !cams.length; this.pick.disabled = !cams.length;
    this.store.classList.toggle('on', this.saving);
    this.presets.forEach((b, i) => b.classList.toggle('used', !!this.cam?.ptz.saved[i + 1]));
    this.hint.textContent = this.saving ? 'Elige el número donde guardar la posición actual.' : 'También con las flechas y las teclas + y −.';
  }
}
