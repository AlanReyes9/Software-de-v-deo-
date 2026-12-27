// Comprobación manual contra directos reales (requiere red abierta): node test/chat-real.mjs youtube:@LofiGirl twitch:canal …
import { Chat } from '../src/main/chat.js';
const chat = new Chat(); const count = {};
chat.on('state', (l) => console.log(l.map((x) => `${x.platform}:${x.target} ${x.state} ${x.error}`).join(' | ')));
let photo; chat.on('messages', (m) => m.forEach((x) => { count[x.platform] = (count[x.platform] || 0) + 1; if (count[x.platform] <= 2) console.log(x.platform, JSON.stringify({ n: x.name.length, t: x.text.length, a: x.amount, at: x.at, foto: chat.photos.has(x.id) })); if (!photo && chat.photos.has(x.id)) photo = chat.photo(x.id).then((p) => console.log('foto', p.slice(0, 30), p.length), (e) => console.log('foto', e.message)); }));
for (const a of process.argv.slice(2)) { const i = a.indexOf(':'); chat.connect({ platform: a.slice(0, i), target: a.slice(i + 1) }); }
setTimeout(() => { console.log('mensajes', JSON.stringify(count)); process.exit(0); }, 45000);
