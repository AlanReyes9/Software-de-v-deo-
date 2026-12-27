// Comentarios del directo. Cada conexión lee el chat público de una plataforma y entrega mensajes
// con la misma forma. Se ejecuta en el proceso principal: la interfaz no abre conexiones externas.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import WebSocket from 'ws';

export const PLATFORMS = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', tiktok: 'TikTok', facebook: 'Facebook' };
const URLS = {
  youtube: 'https://www.youtube.com', twitch: 'wss://irc-ws.chat.twitch.tv:443', kick: 'https://kick.com',
  kickApi: 'https://web.kick.com/api/v1/realtime', facebook: 'https://streaming-graph.facebook.com'
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const MAX_TEXT = 500;

class Stop extends Error {} // fallo que no se arregla reintentando

// Lo que la gente pega: una dirección completa, @usuario o solo el nombre.
export function parseTarget(platform, text) {
  const t = String(text || '').trim();
  const bad = () => { throw new Error({ youtube: 'Pega la dirección del directo de YouTube o el @ del canal', facebook: 'Escribe el número del vídeo en directo de Facebook' }[platform] || 'Escribe el nombre del canal o pega su dirección'); };
  if (!t || t.length > 300) bad();
  let url = null;
  if (/^https?:\/\//i.test(t) || /^(www\.)?(youtube|youtu|twitch|kick|tiktok|facebook)\.[a-z]+\//i.test(t)) { try { url = new URL(/^https?:/i.test(t) ? t : `https://${t}`); } catch { bad(); } }
  const parts = url ? url.pathname.split('/').filter(Boolean) : [];
  if (platform === 'youtube') {
    const id = url ? url.searchParams.get('v') || (/youtu\.be$/.test(url.hostname) ? parts[0] : ['live', 'embed', 'shorts', 'video'].includes(parts[0]) ? parts[1] : '') : /^[\w-]{11}$/.test(t) && !t.startsWith('@') ? t : '';
    if (/^[\w-]{11}$/.test(id || '')) return { video: id };
    if (url && parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1] || '')) return { page: `/channel/${parts[1]}/live` };
    const handle = (url ? parts[0] || '' : t).replace(/^@/, '');
    if (url ? !parts[0]?.startsWith('@') : /[\s/]/.test(handle)) bad();
    return { page: `/@${encodeURIComponent(handle)}/live` };
  }
  if (platform === 'facebook') { const id = url ? url.searchParams.get('v') || parts.findLast((p) => /^\d+$/.test(p)) : t; return /^[\d_]+$/.test(id || '') ? { video: id } : bad(); }
  const name = (url ? parts.find((p) => p !== 'popout') || '' : t).replace(/^@/, '').toLowerCase();
  return /^[\w.-]{1,60}$/.test(name) ? { user: name } : bad();
}

// Extrae un objeto JSON incrustado en una página, contando llaves y respetando las cadenas.
export function jsonAfter(html, mark) {
  const at = html.indexOf(mark); if (at < 0) return null;
  const from = html.indexOf('{', at); let depth = 0; let text = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (text) { if (c === '\\') i++; else if (c === '"') text = false; } else if (c === '"') text = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(html.slice(from, i + 1)); } catch { return null; } }
  }
  return null;
}

const runs = (m) => (m?.simpleText ?? (m?.runs || []).map((r) => r.text ?? (r.emoji?.isCustomEmoji ? r.emoji.shortcuts?.[0] || '' : r.emoji?.emojiId || '')).join(''));
export function youtubeMessage(action) {
  const it = action?.addChatItemAction?.item;
  const r = it?.liveChatTextMessageRenderer || it?.liveChatPaidMessageRenderer;
  if (!r) return null;
  return { id: r.id, name: runs(r.authorName).replace(/^@/, ''), text: runs(r.message), amount: runs(r.purchaseAmountText), avatar: r.authorPhoto?.thumbnails?.at(-1)?.url, at: Number(r.timestampUsec) / 1000 };
}
export function twitchMessage(line) {
  const m = /^(?:@(\S+) )?:(\w+)!\S+ PRIVMSG #\S+ :(.*)$/.exec(line);
  if (!m) return null;
  const tags = Object.fromEntries((m[1] || '').split(';').map((t) => { const i = t.indexOf('='); return [t.slice(0, i), t.slice(i + 1)]; }));
  const action = /^\u0001ACTION (.*)\u0001$/.exec(m[3]);
  return { id: tags.id, name: (tags['display-name'] || m[2]).replaceAll('\\s', ' ').trim(), text: action ? action[1] : m[3], amount: tags.bits ? `${tags.bits} bits` : '', at: Number(tags['tmi-sent-ts']) || Date.now() };
}
export function kickMessage(data) {
  const d = typeof data === 'string' ? JSON.parse(data) : data;
  if (!d?.sender) return null;
  return { id: d.id, name: d.sender.username, text: String(d.content || '').replace(/\[emote:\d+:([^\]]*)\]/g, ':$1:'), at: Date.parse(d.created_at) || Date.now() };
}

class Link {
  constructor(cfg, chat) { this.cfg = cfg; this.chat = chat; this.state = 'conectando'; this.error = ''; this.retries = 0; this.run(); }

  set(state, error = '') { if (this.stopped) return; this.state = state; this.error = error; this.chat.report(); }
  live() { this.retries = 0; this.set('conectado'); }
  emit(m) { if (m && !this.stopped) this.chat.push(this, m); }

  async run() {
    while (!this.stopped) {
      this.quit = new AbortController();
      let error;
      try { await this[this.cfg.platform](parseTarget(this.cfg.platform, this.cfg.target)); error = 'El chat se cerró'; } catch (e) { error = e?.message || String(e); if (e instanceof Stop) { this.set('error', error); this.quit.abort(); return; } }
      this.quit.abort();
      if (this.stopped) return;
      this.retries += 1;
      this.set('reconectando', error);
      await new Promise((r) => { this.wake = r; this.timer = setTimeout(r, Math.min(60000, 2000 * 2 ** Math.min(this.retries, 5))); });
    }
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.quit?.abort(); this.wake?.(); }
  wait(ms) { return new Promise((r) => { const t = setTimeout(r, ms); this.quit.signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); }); }

  async get(url, init = {}) {
    const r = await this.chat.fetch(url, { ...init, headers: { 'user-agent': UA, 'accept-language': 'es,en;q=0.8', ...init.headers }, signal: AbortSignal.any([this.quit.signal, AbortSignal.timeout(20000)]) });
    if (!r.ok) throw Object.assign(new Error(`La plataforma respondió ${r.status}`), { status: r.status });
    return r;
  }

  // Abre un WebSocket y espera a que se cierre. Si deja de llegar tráfico, se da por muerto.
  socket(url, onOpen, onData, ping) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers: { 'user-agent': UA }, handshakeTimeout: 15000, maxPayload: 4 << 20, agent: this.chat.agent });
      let last = Date.now();
      const watch = setInterval(() => { if (Date.now() - last > 330000) ws.terminate(); else if (ping) ws.send(ping); }, 60000);
      const end = (fn, v) => { clearInterval(watch); this.quit.signal.removeEventListener('abort', abort); fn(v); };
      const abort = () => { ws.terminate(); };
      this.quit.signal.addEventListener('abort', abort, { once: true });
      ws.on('open', () => onOpen(ws));
      ws.on('message', (b) => { last = Date.now(); try { onData(String(b), ws); } catch { /* mensaje que no se entiende */ } });
      ws.on('error', (e) => { end(reject, e); });
      ws.on('close', () => end(resolve));
    });
  }

  async youtube({ video, page }) {
    const { youtube } = this.chat.urls;
    const headers = { cookie: 'SOCS=CAI; PREF=hl=es' };
    if (!video) {
      const html = await (await this.get(youtube + page, { headers })).text();
      video = jsonAfter(html, 'ytInitialData')?.currentVideoEndpoint?.watchEndpoint?.videoId;
      if (!video) throw new Error('El canal no está en directo ahora mismo');
    }
    const html = await (await this.get(`${youtube}/live_chat?is_popout=1&v=${video}`, { headers })).text();
    const key = /"INNERTUBE_API_KEY":"([\w-]+)"/.exec(html)?.[1];
    const version = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(html)?.[1];
    const first = jsonAfter(html, 'ytInitialData')?.contents?.liveChatRenderer;
    if (!key || !first) throw new Error('Ese vídeo no tiene chat en directo');
    // La primera opción oculta mensajes («destacados»); la segunda los trae todos.
    const all = first.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer?.subMenuItems?.[1]?.continuation?.reloadContinuationData?.continuation;
    const next = (c) => { const k = c?.continuations?.[0]; return k?.invalidationContinuationData || k?.timedContinuationData || k?.reloadContinuationData; };
    let cont = all || next(first)?.continuation; let fails = 0; let old = true;
    this.live();
    while (cont && !this.stopped) {
      let body;
      try {
        body = await (await this.get(`${youtube}/youtubei/v1/live_chat/get_live_chat?key=${key}&prettyPrint=false`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: version || '2.20250101.00.00', hl: 'es' } }, continuation: cont }) })).json();
        fails = 0;
      } catch (e) { if (this.stopped || ++fails > 4) throw e; await this.wait(3000); continue; }
      const c = body.continuationContents?.liveChatContinuation;
      if (!c) throw new Error('El directo ha terminado');
      const list = (c.actions || []).map(youtubeMessage).filter(Boolean);
      for (const m of old ? list.slice(-20) : list) this.emit(m);
      old = false;
      const n = next(c); cont = n?.continuation;
      await this.wait(Math.min(8000, Math.max(1000, n?.timeoutMs || 3000)));
    }
  }

  twitch({ user }) {
    return this.socket(this.chat.urls.twitch, (ws) => { ws.send('CAP REQ :twitch.tv/tags'); ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`); ws.send(`JOIN #${user}`); }, (text, ws) => {
      for (const line of text.split('\r\n')) {
        if (line.startsWith('PING')) ws.send(line.replace('PING', 'PONG'));
        else if (/ 366 /.test(line)) this.live();
        else this.emit(twitchMessage(line));
      }
    });
  }

  // Los mismos pasos que da la página pública de Kick para un visitante sin cuenta: pregunta a qué
  // servidor conectarse, pide un pase de invitado y se suscribe a la sala.
  async kick({ user }) {
    const { kick, kickApi } = this.chat.urls;
    let info;
    try { info = await (await this.get(`${kick}/api/v2/channels/${user}`, { headers: { accept: 'application/json' } })).json(); } catch (e) {
      if (e.status === 404) throw new Stop('No existe ese canal de Kick');
      throw e.status === 403 ? new Error('Kick no ha dejado consultar el canal desde esta conexión') : e;
    }
    const room = info.chatroom?.id;
    if (!room) throw new Stop('Ese canal de Kick no tiene chat');
    const post = async (path, body) => (await this.get(kickApi + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', origin: kick, referer: `${kick}/` }, body: JSON.stringify(body) })).json();
    const me = crypto.randomUUID();
    const link = (await post(`/channels/${info.id}/chat/connection`, { client: { id: me, type: 'web' }, capabilities: { accepted_providers: [{ provider: 'centrifugo' }] } })).data?.connections?.find((c) => c.provider === 'centrifugo');
    const url = link?.credentials?.url;
    if (!/^wss?:/.test(url || '')) throw new Error('Kick ha cambiado su chat; hace falta actualizar Cabina');
    const pass = await post('/auth/connection', { client_id: link.credentials.client_id || me });
    const token = pass.data?.token || pass.token;
    await this.socket(url, (ws) => ws.send(JSON.stringify({ connect: { token, name: 'js' }, id: 1 })), (text, ws) => {
      for (const line of text.split('\n')) {
        const m = JSON.parse(line || '{}');
        if (m.error) { ws.terminate(); return; }
        if (m.connect) ws.send(JSON.stringify({ subscribe: { channel: `chatrooms.${room}.v2` }, id: 2 }));
        else if (m.subscribe) this.live();
        else if (/ChatMessageEvent$/.test(m.push?.pub?.data?.event)) this.emit(kickMessage(m.push.pub.data.data));
        else if (!m.push && !m.id) ws.send('{}'); // latido
      }
    });
  }

  // La biblioteca pide la firma de conexión a un servicio de terceros (Euler Stream): solo recibe el nombre del canal.
  async tiktok({ user }) {
    const { TikTokLiveConnection, WebcastEvent, ControlEvent } = await this.chat.loadTikTok();
    const c = new TikTokLiveConnection(user, { processInitialData: false });
    const closed = new Promise((r) => { c.on(ControlEvent.DISCONNECTED, r); c.on(WebcastEvent.STREAM_END, r); this.quit.signal.addEventListener('abort', r, { once: true }); });
    c.on(ControlEvent.ERROR, () => {}); // los fallos sueltos no cortan la lectura
    c.on(WebcastEvent.CHAT, (d) => {
      const u = d.user || d;
      const pic = u.profilePicture?.urlList || u.profilePicture?.url || u.avatarThumb?.urlList;
      this.emit({ id: String(d.common?.msgId || d.msgId || ''), name: u.nickname || u.uniqueId, text: d.comment ?? d.content, avatar: (Array.isArray(pic) ? pic.find((x) => !/\.heic/.test(x)) : pic) || u.profilePictureUrl, at: Date.now() });
    });
    try { await c.connect(); } catch (e) {
      if (/offline|online/i.test(`${e?.name} ${e?.message}`)) throw new Error('Esa cuenta de TikTok no está en directo ahora mismo');
      throw new Error(`TikTok no dejó conectar: ${String(e?.message || e).slice(0, 160)}`);
    }
    this.live();
    await closed;
    await Promise.resolve(c.disconnect()).catch(() => {});
  }

  async facebook({ video }) {
    if (!this.cfg.token) throw new Stop('Facebook exige un token de acceso de la página');
    const q = new URLSearchParams({ access_token: this.cfg.token, comment_rate: 'one_per_two_seconds', fields: 'id,message,created_time,from{name,id}' });
    const r = await this.chat.fetch(`${this.chat.urls.facebook}/${video}/live_comments?${q}`, { headers: { accept: 'text/event-stream' }, signal: this.quit.signal }).catch(() => { throw new Error('No se pudo conectar con Facebook'); });
    if ([400, 401, 403, 404].includes(r.status)) throw new Stop('Facebook rechazó el token o el número del vídeo');
    if (!r.ok) throw new Error(`Facebook respondió ${r.status}`);
    this.live();
    let buf = ''; const dec = new TextDecoder();
    for await (const part of r.body) {
      buf += dec.decode(part, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop().slice(-100000);
      for (const l of lines) if (l.startsWith('data:')) { try { const d = JSON.parse(l.slice(5)); this.emit({ id: d.id, name: d.from?.name || 'Persona en Facebook', text: d.message, at: Date.parse(d.created_time) || Date.now() }); } catch { /* latido */ } }
    }
  }
}

export class Chat extends EventEmitter {
  constructor({ fetch = globalThis.fetch, urls = {}, agent, loadTikTok = () => import('tiktok-live-connector') } = {}) {
    super();
    Object.assign(this, { fetch, agent, loadTikTok, urls: { ...URLS, ...urls }, links: new Map(), photos: new Map(), seen: new Set(), queue: [] });
  }
  connect(cfg) {
    if (!PLATFORMS[cfg.platform]) throw new Error('Plataforma desconocida');
    parseTarget(cfg.platform, cfg.target);
    if (this.links.size >= 10) throw new Error('Se pueden leer hasta 10 chats a la vez');
    const id = cfg.id || crypto.randomUUID();
    this.links.get(id)?.stop();
    this.links.set(id, new Link({ ...cfg, id }, this));
    this.report();
    return id;
  }
  disconnect(id) { this.links.get(id)?.stop(); this.links.delete(id); this.report(); }
  stopAll() { for (const l of this.links.values()) l.stop(); this.links.clear(); }
  list() { return [...this.links.values()].map((l) => ({ id: l.cfg.id, platform: l.cfg.platform, target: l.cfg.target, state: l.state, error: l.error })); }
  report() { this.emit('state', this.list()); }

  // Un chat muy activo no satura la interfaz: los mensajes viajan en grupos.
  push(link, m) {
    const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    const id = `${link.cfg.id}:${m.id || crypto.randomUUID()}`;
    if ((!text && !m.amount) || this.seen.has(id)) return;
    this.seen.add(id); if (this.seen.size > 4000) this.seen.delete(this.seen.values().next().value);
    if (/^https:\/\//.test(m.avatar || '')) { this.photos.set(id, m.avatar); if (this.photos.size > 1000) this.photos.delete(this.photos.keys().next().value); }
    this.queue.push({ id, platform: link.cfg.platform, name: String(m.name || 'Anónimo').slice(0, 60), text, amount: String(m.amount || '').slice(0, 30), at: m.at || Date.now() });
    this.flushing ??= setTimeout(() => { this.flushing = null; this.emit('messages', this.queue.splice(0).slice(-200)); }, 150);
  }

  // Foto de quien escribe, como dato incrustado: así no «contamina» el lienzo del programa.
  async photo(id) {
    const url = this.photos.get(id);
    if (!url) return '';
    const r = await this.fetch(url, { signal: AbortSignal.timeout(6000) });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) return '';
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 2e6 ? '' : `data:${type};base64,${b.toString('base64')}`;
  }
}
