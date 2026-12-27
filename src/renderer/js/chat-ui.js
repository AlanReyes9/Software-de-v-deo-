// Comentarios del directo: conexiones, lista y envío a la pantalla.
import { h, select, toast, openDialog, field, cleanError } from './dom.js';
import { icon } from './icons.js';

const desk = window.cabina;
export const NETWORKS = {
  youtube: ['YouTube', 'Dirección del directo o @canal', 'YT', '#c4302b'], twitch: ['Twitch', 'Nombre del canal', 'TW', '#7a4fc2'], kick: ['Kick', 'Nombre del canal', 'KI', '#3f8f2f'],
  tiktok: ['TikTok', '@usuario que está en directo', 'TT', '#3a3f47'], facebook: ['Facebook', 'Dirección o número del vídeo en directo', 'FB', '#2f62b5'], manual: ['', '', 'YO', '#4a525d']
};
const MAX = 500;
const STATE = { conectado: 'Conectado', conectando: 'Conectando…', reconectando: 'Reintentando', error: 'Error' };

export class ChatPanel {
  constructor(root, engine) {
    this.engine = engine; this.links = []; this.air = null; this.only = 'todos'; this.unread = 0; this.rows = new Map();
    engine.comments = [];
    this.conns = h('div', { class: 'conns' });
    this.list = h('div', { class: 'msgs', role: 'log', 'aria-label': 'Comentarios' });
    this.list.addEventListener('scroll', () => { this.stick = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40; this.more.hidden = this.stick; });
    this.stick = true;
    this.more = h('button', { class: 'more', hidden: true, onclick: () => { this.stick = true; this.bottom(); } }, 'Ir a los últimos');
    this.layer = select([0, 1, 2, 3].map((i) => [String(i), `Capa ${i + 1}`]), localStorage.capaChat || '3', (v) => { localStorage.capaChat = v; }); this.layer.setAttribute('aria-label', 'Capa donde sale el comentario');
    const show = select([['todos', 'Todos'], ['destacados', 'Destacados']], 'todos', (v) => { this.only = v; this.redraw(); }); show.setAttribute('aria-label', 'Qué comentarios se ven en la lista');
    this.off = h('button', { id: 'chat-off', onclick: () => this.hide(), disabled: true }, 'Quitar de pantalla');
    this.who = h('input', { placeholder: 'Nombre', maxLength: 60, 'aria-label': 'Nombre' }); this.what = h('input', { placeholder: 'Escribe un comentario', maxLength: 500, 'aria-label': 'Comentario' });
    const form = h('form', { class: 'say', onsubmit: (e) => { e.preventDefault(); const text = this.what.value.trim(); if (!text) return; this.push([{ id: crypto.randomUUID(), platform: 'manual', name: this.who.value.trim() || 'Público', text, amount: '', at: Date.now() }]); this.what.value = ''; } }, this.who, this.what, h('button', { 'aria-label': 'Añadir comentario a la lista' }, icon('plus')));
    root.append(h('div', { class: 'side-top' }, h('button', { id: 'chat-add', onclick: () => this.connect() }, icon('plus'), 'Conectar chat'), h('span', { class: 'grow' }), show), this.conns,
      h('div', { class: 'msgbox' }, this.list, this.more), h('div', { class: 'airbar' }, h('span', { class: 'grow' }, 'Sale en'), this.layer, h('button', { onclick: () => this.style() }, 'Diseño'), this.off), form);
    this.redraw(); this.state([]);
    desk?.onChatState((l) => this.state(l)); desk?.onChatMessages((l) => this.push(l));
    desk?.chatStart().then((l) => this.state(l)).catch((e) => toast(cleanError(e), true));
    engine.addEventListener('change', () => this.sync());
  }

  connect() {
    if (!desk) { toast('Los chats requieren la aplicación de escritorio.', true); return; }
    let platform = 'youtube'; const target = h('input', { id: 'chat-target' }); const token = h('input', { type: 'password', autocomplete: 'off', id: 'chat-token' }); const extra = h('div', { class: 'f gap' });
    const NOTE = {
      youtube: 'Pega la dirección del directo, o el @ de tu canal si ya estás emitiendo.', twitch: 'Basta el nombre del canal; no hace falta iniciar sesión.', kick: 'Basta el nombre del canal; no hace falta iniciar sesión.',
      tiktok: 'Solo se conecta mientras la cuenta está en directo. Usa un servicio externo (Euler Stream) que recibe únicamente el nombre de la cuenta.',
      facebook: 'Facebook no deja leer comentarios sin permiso: necesitas un token de acceso de tu página, que se crea en Meta for Developers.'
    };
    const draw = () => { target.placeholder = NETWORKS[platform][1]; extra.replaceChildren(...[h('p', { class: 'note' }, NOTE[platform]), platform === 'facebook' && field('Token de acceso de la página', token)].filter(Boolean)); };
    draw();
    const close = openDialog('Conectar un chat', [field('Plataforma', select(Object.entries(NETWORKS).filter(([k]) => k !== 'manual').map(([k, v]) => [k, v[0]]), platform, (v) => { platform = v; draw(); })), field('Canal o directo', target), extra], [
      h('button', { onclick: () => close() }, 'Cancelar'),
      h('button', { class: 'accent', id: 'ok', onclick: async () => { try { await desk.chatConnect({ platform, target: target.value, token: platform === 'facebook' ? token.value : '' }); close(); } catch (e) { toast(cleanError(e), true); } } }, 'Conectar')]);
    target.focus();
  }

  state(list) {
    this.links = list;
    this.conns.replaceChildren(...list.map((l) => h('div', { class: 'conn' }, this.badge(l.platform), h('span', { title: l.error || '' }, h('b', {}, l.target.replace(/^https?:\/\/(www\.)?/, '')), h('small', { class: l.state === 'conectado' ? 'ok' : l.state === 'error' ? 'bad' : '' }, STATE[l.state] + (l.error ? `. ${l.error}` : ''))),
      h('button', { 'aria-label': `Desconectar ${l.target}`, onclick: () => desk.chatDisconnect(l.id) }, icon('close')))));
    if (!this.engine.comments.length) this.redraw();
  }
  badge(p) { const [n, , s, c] = NETWORKS[p] || NETWORKS.manual; return h('i', { class: 'net', style: `background:${c}`, title: n || 'Escrito aquí' }, s); }

  row(m) {
    const star = h('button', { class: 'star', 'aria-label': 'Destacar', title: 'Destacar', 'aria-pressed': String(!!m.star), onclick: () => { m.star = !m.star; star.setAttribute('aria-pressed', String(m.star)); root.classList.toggle('starred', m.star); if (this.only === 'destacados') this.redraw(); } }, icon('star'));
    const root = h('div', { class: `msg${m.star ? ' starred' : ''}${this.air === m.id ? ' air' : ''}` }, this.badge(m.platform),
      h('div', { class: 'mt' }, h('b', {}, m.name, m.amount && h('em', {}, ` ${m.amount}`)), h('span', {}, m.text)),
      h('div', { class: 'ma' }, star, h('button', { 'aria-label': 'Quitar de la lista', title: 'Quitar de la lista', onclick: () => { this.engine.comments = this.engine.comments.filter((x) => x !== m); this.rows.delete(m.id); root.remove(); } }, icon('close')),
        h('button', { class: 'toair', onclick: () => (this.air === m.id ? this.hide() : this.show(m)) }, this.air === m.id ? 'Quitar' : 'Al aire')));
    this.rows.set(m.id, root);
    return root;
  }
  redraw() {
    const l = this.engine.comments.filter((m) => this.only === 'todos' || m.star); this.rows.clear();
    this.list.replaceChildren(...(l.length ? l.map((m) => this.row(m)) : [h('p', { class: 'none' }, this.only === 'destacados' ? 'Marca comentarios con la estrella para reunirlos aquí.' : this.links.length ? 'Todavía no han llegado comentarios.' : 'Conecta el chat de tu directo y los comentarios aparecerán aquí. También puedes escribir uno abajo.')]));
    if (this.stick) this.bottom();
  }
  bottom() { this.list.scrollTop = this.list.scrollHeight; }
  push(list) {
    const { engine } = this; const first = !engine.comments.length;
    engine.comments.push(...list); engine.comments.splice(0, engine.comments.length - MAX);
    if (first) this.redraw(); else {
      if (this.only === 'todos') this.list.append(...list.map((m) => this.row(m)));
      while (this.list.children.length > MAX) this.list.firstChild.remove();
      if (this.rows.size > MAX * 2) { const keep = new Set(engine.comments.map((m) => m.id)); for (const k of this.rows.keys()) if (!keep.has(k)) this.rows.delete(k); }
      if (this.stick) this.bottom();
    }
    this.unread += list.length; this.onCount?.(this.unread);
  }

  // El comentario sale con un título normal: se puede cambiar su diseño como el de cualquier otro.
  title() { return this.engine.sources.find((s) => s.type === 'rotulo' && /^comentario/.test(s.doc.template)); }
  async ensure() { return this.title() || this.engine.add({ type: 'rotulo', name: 'Comentario', template: 'comentario' }); }
  async show(m) {
    const turn = (this.turn = {});
    const photo = m.platform === 'manual' || !desk ? '' : (m.photo ??= await desk.chatPhoto(m.id).catch(() => ''));
    const s = await this.ensure();
    if (this.turn !== turn) return; // ya se eligió otro
    const role = (n) => s.doc.els.find((e) => e.role === n);
    const values = {}; const images = {};
    for (const [n, v] of [['nombre', m.name], ['mensaje', m.amount ? `${m.amount}  ${m.text}` : m.text], ['red', NETWORKS[m.platform]?.[0] || '']]) if (role(n)) values[role(n).id] = v;
    if (role('foto')) images[role('foto').id] = photo;
    s.apply(values, images);
    const { layers } = this.engine; let i = layers.findIndex((l) => l.on && l.id === s.id);
    if (i < 0) { i = Number(this.layer.value); this.engine.toggleLayer(i, s.id); }
    layers[i].since = performance.now();
    this.air = m.id; this.paint(); this.engine.changed();
  }
  hide() { const s = this.title(); this.turn = null; this.engine.layers.forEach((l, i) => { if (s && l.on && l.id === s.id) this.engine.toggleLayer(i, s.id); }); this.sync(); }
  async style() { const s = await this.ensure(); this.onStyle?.(s); }
  sync() {
    const s = this.title(); const on = !!s && this.engine.layers.some((l) => l.on && l.id === s.id);
    this.off.disabled = !on;
    if (!on && this.air) { this.air = null; this.paint(); }
  }
  paint() { for (const [id, r] of this.rows) { const on = id === this.air; if (r.classList.contains('air') !== on) { r.classList.toggle('air', on); r.querySelector('.toair').textContent = on ? 'Quitar' : 'Al aire'; } } }
}
