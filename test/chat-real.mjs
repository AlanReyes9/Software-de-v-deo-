import { app, net } from 'electron';
import { Chat } from '../src/main/chat.js';
app.whenReady().then(async () => {
  const f = async (u, o) => { const r = await net.fetch(u, o); if (/web\.kick/.test(u)) console.log('kick', u.slice(20), r.status, (await r.clone().text()).replace(/eyJ[\w.-]+/g, 'TOKEN').slice(0, 500)); return r; };
  const chat = new Chat({ fetch: f }); const count = {};
  chat.on('messages', (m) => m.forEach((x) => { count[x.platform] = (count[x.platform] || 0) + 1; if (count[x.platform] <= 3) console.log(x.platform, x.name.length, x.text.length); }));
  chat.connect({ platform: 'kick', target: 'xqc' }); chat.connect({ platform: 'kick', target: 'https://kick.com/ram3ss3s' }); chat.connect({ platform: 'youtube', target: '@SkyNews' });
  setTimeout(() => { console.log(chat.list().map((x) => `${x.platform}:${x.target} ${x.state} ${x.error}`).join('\n')); console.log('mensajes', JSON.stringify(count)); app.exit(0); }, 45000);
});
app.on('window-all-closed', () => {});
