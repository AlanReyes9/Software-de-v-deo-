// Multistream: todos los destinos a la vista, cada uno con su estado y su propio arranque.
import { h, field, select, toast, cleanError } from './dom.js';
import { icon } from './icons.js';

// Servidor de cada plataforma. Las que dan uno distinto a cada cuenta quedan vacías y se explica dónde está.
export const SERVICES = {
  youtube: ['YouTube', 'rtmps://a.rtmps.youtube.com/live2', 'H', 'En YouTube Studio: Crear, Emitir en directo. Copia la clave de emisión.'],
  facebook: ['Facebook', 'rtmps://live-api-s.facebook.com:443/rtmp', 'H', 'En Live Producer elige «Software de streaming» y copia la clave.'],
  twitch: ['Twitch', 'rtmp://live.twitch.tv/app', 'H', 'En el panel del creador: Configuración, Transmisión.'],
  kick: ['Kick', '', 'H', 'En el panel del creador: Ajustes, Clave de transmisión. Copia también la URL del servidor.'],
  tiktok: ['TikTok', '', 'V', 'TikTok solo da servidor y clave a las cuentas con acceso a Live Producer. Cambian en cada directo.'],
  instagram: ['Instagram', 'rtmps://live-upload.instagram.com:443/rtmp', 'V', 'En instagram.com: Crear, Vídeo en directo. Copia la clave.'],
  x: ['X', '', 'H', 'En Media Studio: Producer, Crear fuente. Copia la URL y la clave.'],
  linkedin: ['LinkedIn', '', 'H', 'LinkedIn da la URL y la clave al crear el evento en directo. Hace falta tener el acceso aprobado.'],
  otro: ['Otro servidor RTMP o SRT', '', 'H', '']
};
const guess = (d) => d.platform || Object.keys(SERVICES).find((k) => SERVICES[k][1] && SERVICES[k][1] === d.server) || (/youtube/.test(d.server) ? 'youtube' : 'otro');
const mbps = (k) => (k / 1000).toFixed(1).replace('.', ',');

export class MultiPanel {
  // app: { settings(), save(list), live(), states(), one(id, on), all() }
  constructor(root, app) {
    this.app = app; this.open = null; this.busy = new Set(); this.rows = new Map();
    this.total = h('p', { class: 'note' });
    this.list = h('div', { class: 'dsts' });
    this.adder = h('select', { id: 'dst-add', 'aria-label': 'Añadir destino', onchange: () => { const k = this.adder.value; this.adder.value = ''; if (k) this.add(k); } }, h('option', { value: '' }, 'Añadir destino…'), Object.entries(SERVICES).map(([k, [n]]) => h('option', { value: k }, n)));
    this.go = h('button', { id: 'multi-all', onclick: () => app.all() });
    root.append(h('div', { class: 'side-top' }, this.go, this.adder), this.list, this.total);
    this.draw();
  }
  get dests() { return this.app.settings().destinations; }

  save() { clearTimeout(this.timer); this.pending = true; this.timer = setTimeout(() => this.flush(), 400); }
  // Lo escrito se guarda siempre antes de emitir.
  async flush() { clearTimeout(this.timer); if (!this.pending) return; this.pending = false; try { await this.app.save(this.dests); this.sync(); } catch (e) { toast(cleanError(e), true); } }

  add(platform) {
    const [name, server, format] = SERVICES[platform];
    const n = this.dests.filter((d) => guess(d) === platform).length;
    const d = { id: crypto.randomUUID(), platform, name: `${platform === 'otro' ? 'Servidor' : name}${n ? ` ${n + 1}` : ''}`, server, key: '', format, enabled: true };
    this.dests.push(d); this.open = d.id; this.save(); this.draw();
  }

  card(d) {
    const p = guess(d); const live = () => this.app.states().find((s) => s.id === d.id);
    const state = h('small'); const lamp = h('i', { class: 'lampi' });
    const use = h('input', { type: 'checkbox', checked: d.enabled, title: 'Incluir al pulsar «Emitir en vivo»', 'aria-label': `Incluir ${d.name}`, onchange: () => { d.enabled = use.checked; this.save(); this.sync(); } });
    const go = h('button', { class: 'one', onclick: async () => {
      this.busy.add(d.id); this.sync();
      try { await this.flush(); await this.app.one(d.id, !live()); } catch (e) { toast(cleanError(e), true); }
      this.busy.delete(d.id); this.sync();
    } });
    const name = h('b', {}, d.name);
    const head = h('header', {}, use, lamp, h('button', { class: 'dname', 'aria-expanded': String(this.open === d.id), onclick: () => { this.open = this.open === d.id ? null : d.id; this.draw(); } }, h('span', {}, name, state), icon('down')), go);
    const text = (k, props) => h('input', { value: d[k] || '', oninput: (e) => { d[k] = e.target.value; if (k === 'name') name.textContent = d.name; this.save(); }, ...props });
    const body = this.open === d.id && h('div', { class: 'dbody f' },
      SERVICES[p][3] && h('p', { class: 'note' }, SERVICES[p][3], ' ', p !== 'otro' && h('button', { class: 'linkb', onclick: () => window.cabina?.openHelp(p) }, 'Abrir la página')),
      field('Nombre', text('name', { maxLength: 60 })), field('Servidor', text('server', { placeholder: 'rtmp://servidor/app' })),
      field('Clave de emisión', text('key', { type: 'password', autocomplete: 'off', placeholder: d.hasKey ? 'Guardada. Escribe para cambiarla' : 'Pégala aquí' })),
      field('Formato', select([['H', 'Horizontal 16:9'], ['V', 'Vertical']], d.format || 'H', (v) => { d.format = v; this.save(); this.sync(); })),
      h('button', { class: 'quitb', onclick: () => { if (live()) { toast('Detén antes este destino'); return; } this.app.settings().destinations = this.dests.filter((x) => x !== d); this.open = null; this.save(); this.draw(); } }, 'Quitar destino'));
    return { root: h('article', { class: 'dst' }, head, body || null), sync: () => {
      const s = live(); const on = s?.state === 'en vivo';
      lamp.className = `lampi ${on ? 'ok' : s ? 'wait' : ''}`; go.classList.toggle('on', !!s);
      go.textContent = this.busy.has(d.id) ? 'Espera…' : s ? 'Detener' : 'Iniciar'; go.disabled = this.busy.has(d.id);
      go.setAttribute('aria-label', `${s ? 'Detener' : 'Iniciar'} ${d.name}`);
      state.textContent = on ? `En vivo, ${s.kbps < 950 ? `${s.kbps} kbps` : `${mbps(s.kbps)} Mbps`}` : s ? `${s.state === 'conectando' ? 'Conectando' : 'Reconectando'}${s.error ? `: ${s.error}` : ''}` : `${d.format === 'V' ? 'Vertical' : 'Horizontal'}${d.hasKey || d.key || p === 'otro' ? '' : ', falta la clave'}`;
      state.title = s?.error || '';
    } };
  }
  draw() {
    this.rows = this.dests.map((d) => this.card(d));
    this.list.replaceChildren(...(this.rows.length ? this.rows.map((r) => r.root) : [h('p', { class: 'none' }, 'Añade aquí YouTube, Facebook, Twitch u otros destinos y emite en todos a la vez.')]));
    this.sync();
  }
  sync() {
    this.rows.forEach((r) => r.sync());
    const s = this.app.settings(); const live = this.app.live();
    const using = live ? this.app.states().length : this.dests.filter((d) => d.enabled).length;
    this.total.textContent = using ? `${live ? 'Emitiendo a' : 'Se emitirá a'} ${using} ${using === 1 ? 'destino' : 'destinos'}. Tu conexión necesita unos ${mbps(using * (s.streamKbps + s.audioKbps) * 1.05)} Mbps de subida. La imagen se codifica una sola vez por formato.` : '';
    this.go.replaceChildren(icon('live'), live ? 'Detener todos' : 'Emitir a todos'); this.go.classList.toggle('on', live); this.go.disabled = !live && !using;
  }
}
