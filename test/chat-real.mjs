import { app, net, BrowserWindow } from 'electron';
import WebSocket from 'ws';
import { Chat, jsonAfter } from '../src/main/chat.js';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
app.whenReady().then(async () => {
  const H = { headers: { 'user-agent': UA, 'accept-language': 'es', cookie: 'SOCS=CAI; PREF=hl=es' } };
  const t = async (name, f) => { try { console.log(name, await f()); } catch (e) { console.log(name, 'ERR', e.message); } };
  const jobs = [];
  for (const c of ['@LofiGirl', '@aljazeeraenglish', '@SkyNews']) jobs.push(t('yt ' + c, async () => {
    const h = await (await net.fetch(`https://www.youtube.com/${c}/live`, H)).text(); const d = jsonAfter(h, 'ytInitialData');
    const key = /"INNERTUBE_API_KEY":"([\w-]+)"/.exec(h)?.[1]; const v = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(h)?.[1];
    const r = await (await net.fetch(`https://www.youtube.com/youtubei/v1/navigation/resolve_url?key=${key}&prettyPrint=false`, { method: 'POST', headers: { ...H.headers, 'content-type': 'application/json' }, body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: v } }, url: `https://www.youtube.com/${c}/live` }) })).json();
    return JSON.stringify({ cve: d?.currentVideoEndpoint?.watchEndpoint?.videoId, resolve: r.endpoint?.watchEndpoint?.videoId, keys: Object.keys(r.endpoint || r) });
  }));
  for (const u of ['wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false', 'wss://ws-us2.pusher.com/app/eb1d5f283081a78b932c?protocol=7&client=js&version=7.6.0&flash=false']) for (const ua of [true, false]) jobs.push(t(`pusher ${u.slice(28, 40)} ${ua}`, () => new Promise((r) => { const ws = new WebSocket(u, ua ? { headers: { 'user-agent': UA } } : {}); let o = ''; ws.on('open', () => ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: 'chatrooms.668.v2' } }))); ws.on('message', (m) => { o += String(m).slice(0, 200) + ' | '; }); ws.on('error', (e) => { o += e.message; }); ws.on('close', (c, m) => r(`${o} cerrado ${c} ${m}`)); setTimeout(() => r(o.slice(0, 600)), 8000); })));
  jobs.push(t('kick js', async () => { const h = await (await net.fetch('https://kick.com/xqc')).text(); const js = [...new Set([...h.matchAll(/\/_next\/static\/chunks\/[\w./%()-]+\.js/g)].map((m) => m[0]))]; const out = []; await Promise.all(js.slice(0, 80).map(async (p) => { const b = await (await net.fetch('https://kick.com' + p)).text().catch(() => ''); for (const m of b.matchAll(/.{60}pusher.{0,140}/gi)) if (/key|cluster|[0-9a-f]{20}/i.test(m[0])) out.push(m[0]); })); return js.length + '\n' + out.slice(0, 8).join('\n'); }));
  let tk = [];
  jobs.push(t('tiktok lista', async () => { const w = new BrowserWindow({ show: false, width: 1300, height: 900, webPreferences: { sandbox: true, partition: 'tk' } }); w.webContents.setAudioMuted(true); await w.loadURL('https://www.tiktok.com/live', { userAgent: UA }).catch(() => {}); for (let i = 0; i < 8 && !tk.length; i++) { await new Promise((r) => setTimeout(r, 2000)); tk = await w.webContents.executeJavaScript(`[...new Set([...document.querySelectorAll('a[href*="/live"]')].map(a=>/@([\\w.]+)\\/live/.exec(a.href)?.[1]).filter(Boolean))].slice(0,4)`); } const x = w.webContents.getURL(); w.destroy(); return x + ' ' + tk.join(); }));
  await Promise.all(jobs);
  const chat = new Chat({ fetch: (u, o) => net.fetch(u, o) }); const count = {};
  chat.on('messages', (m) => m.forEach((x) => { count[x.platform] = (count[x.platform] || 0) + 1; if (count[x.platform] <= 3) console.log(x.platform, JSON.stringify({ n: x.name.length, t: x.text.length, foto: chat.photos.get(x.id)?.slice(-40) })); }));
  tk.slice(0, 3).forEach((v) => chat.connect({ platform: 'tiktok', target: v }));
  setTimeout(() => { console.log(chat.list().map((x) => `${x.platform}:${x.target} ${x.state} ${x.error}`).join('\n')); console.log('mensajes', JSON.stringify(count)); app.exit(0); }, 30000);
});
app.on('window-all-closed', () => {});
