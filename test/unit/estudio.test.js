import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { Chat, parseTarget, twitchMessage, jsonAfter } from '../../src/main/chat.js';
import { flowUrl, flowArgs } from '../../src/main/flujo.js';
import { buildUrl, relayArgs } from '../../src/main/ffmpeg-args.js';
import { vmixFunction } from '../../src/main/control.js';
import { SPLITS, cleanSplit, splitBoxes, boxesFor, mergePlan, canMerge, FULL, MAX_BOXES } from '../../src/renderer/js/division.js';
import { TITLES, CATEGORIES, fromTemplate, fromOld, fields, findField, toCsv, rowsFromCsv, clock } from '../../src/renderer/js/titulos.js';
import { TRANSITIONS, cleanKeys, cleanStinger } from '../../src/renderer/js/transitions.js';

test('pantallas divididas: las plantillas caben en el cuadro y no pasan de diez recuadros', () => {
  for (const [k, [name, boxes]] of Object.entries(SPLITS)) {
    assert.ok(name && boxes.length <= MAX_BOXES, k);
    for (const b of splitBoxes(k, ['a'])) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 100.01 && b.y + b.h <= 100.01, `${k} ${JSON.stringify(b)}`);
  }
  assert.equal(cleanSplit({ boxes: Array(30).fill({ src: 'a' }) }).boxes.length, MAX_BOXES);
  assert.equal(cleanSplit({ color: 'url(x)' }).color, '#10151c');
  const tall = boxesFor(cleanSplit({ boxes: splitBoxes('dos', ['a', 'b']) }), 720, 1280);
  assert.deepEqual(tall.map((b) => [b.y, b.h, b.w]), [[0, 50, 100], [50, 50, 100]]);
});
test('fusión: el recuadro común viaja hasta llenar la pantalla y el otro se desvanece', () => {
  const from = splitBoxes('dos', ['a', 'b']); const to = [{ ...FULL, src: 'b' }];
  assert.ok(canMerge(from, to)); assert.ok(!canMerge(from, [{ ...FULL, src: 'c' }]));
  const at = (p) => mergePlan(from, to, p);
  const start = at(0).find((i) => i.box.src === 'b'); assert.equal(start.box.x, 51); assert.equal(start.alpha, 1);
  const half = at(0.5); assert.equal(half.find((i) => i.box.src === 'b').box.x, 25.5); assert.equal(half.find((i) => i.box.src === 'a').alpha, 0.5);
  assert.deepEqual(at(1).map((i) => [i.box.src, i.box.x, i.box.w]), [['b', 0, 100]]);
});
test('títulos: plantillas completas, campos de vMix, CSV y sesiones antiguas', () => {
  for (const [k, [cat]] of Object.entries(TITLES)) { assert.ok(CATEGORIES[cat], k); assert.ok(fromTemplate(k).els.length, k); }
  const d = fromTemplate('clasico'); const [a, b] = fields(d);
  assert.equal(findField(d, 'Nombre.Text'), a); assert.equal(findField(d, '1'), b); assert.equal(findField(d, 'sub'), b);
  const rows = [{ name: 'Uno', values: { [a.id]: 'Pérez, Ana', [b.id]: 'dice "hola"\nadiós' } }];
  assert.deepEqual(rowsFromCsv(d, toCsv(d, rows)), rows);
  assert.equal(rowsFromCsv(d, 'Nombre;Cargo\r\nLuis;Cámara\r\n')[0].values[b.id], 'Cámara');
  const old = fromOld({ kind: 'cuenta', text: 'Ya casi', minutes: 3, color: '#123456' });
  assert.equal(old.minutes, 3); assert.equal(old.colors.a, '#123456'); assert.equal(fields(old)[0].value, 'Ya casi');
  assert.equal(clock(65), '01:05'); assert.equal(clock(3661), '01:01:01');
});
test('botones de transición y cortinilla: valores fuera de rango', () => {
  const k = cleanKeys([{ type: 'nada', ms: -4 }, { type: 'zoom', ms: 400 }]);
  assert.equal(k.length, 4); assert.ok(TRANSITIONS[k[0].type]); assert.equal(k[0].ms, 50); assert.deepEqual(k[1], { type: 'zoom', ms: 400 });
  assert.deepEqual(cleanStinger({ color: 'x', cut: 200 }), { src: '', color: '#1f6fb5', cut: 95 });
});
test('control de vMix: títulos, relojes y Merge', () => {
  const st = { inputs: [{ id: 'a', type: 'rotulo', name: 'A' }] };
  const run = (q) => { const out = []; vmixFunction(new URLSearchParams(q), st, (c) => { out.push(c); }); return JSON.stringify(out); };
  assert.match(run('Function=Merge&Input=1&Duration=500'), /fusion/);
  assert.match(run('Function=SetText&Input=1&SelectedName=Cargo.Text&Value=Hola'), /Cargo/);
  assert.match(run('Function=StartCountdown&Input=1'), /"start"/);
  assert.match(run('Function=NextTitlePreset&Input=1'), /"row"/);
});
test('señales de red: direcciones, puertos y protocolos permitidos', () => {
  assert.equal(flowUrl({ listen: 'rtmp', port: 1940 }), 'rtmp://0.0.0.0:1940/live');
  for (const address of ['file:///etc/passwd', 'concat:a|b', '-i x', 'rtmp://a b', '']) assert.throws(() => flowUrl({ address }), address);
  assert.throws(() => flowUrl({ listen: 'srt', port: 80 }));
  const a = flowArgs({ address: 'https://x/y.m3u8' }); assert.ok(!a[a.indexOf('-protocol_whitelist') + 1].split(',').includes('file'));
});
test('destinos SRT', () => {
  const u = buildUrl('srt://h:9000', 'clave-1'); assert.match(u, /streamid=/); assert.ok(relayArgs(u).includes('mpegts'));
});

test('chats: lo que la gente pega', () => {
  const v = { video: 'abcdefghijk' };
  for (const t of ['https://www.youtube.com/watch?v=abcdefghijk', 'youtu.be/abcdefghijk', 'https://youtube.com/live/abcdefghijk?x=1', 'abcdefghijk']) assert.deepEqual(parseTarget('youtube', t), v, t);
  assert.deepEqual(parseTarget('youtube', '@Canal'), { page: '/@Canal/live' });
  assert.deepEqual(parseTarget('twitch', 'https://www.twitch.tv/Ana_1'), { user: 'ana_1' });
  assert.deepEqual(parseTarget('tiktok', 'https://www.tiktok.com/@ana.b/live'), { user: 'ana.b' });
  assert.deepEqual(parseTarget('facebook', 'https://www.facebook.com/pag/videos/123456/'), { video: '123456' });
  for (const [p, t] of [['twitch', ''], ['twitch', 'a b'], ['twitch', 'a\r\nQUIT'], ['facebook', 'pag'], ['youtube', 'https://youtube.com/feed']]) assert.throws(() => parseTarget(p, t), `${p} ${t}`);
  assert.deepEqual(jsonAfter('x ytInitialData = {"a":"}\\"{"};', 'ytInitialData'), { a: '}"{' });
  assert.deepEqual(twitchMessage('@display-name=Ana;id=7;bits=100;tmi-sent-ts=5 :ana!ana@ana PRIVMSG #c :hola: a todos'), { id: '7', name: 'Ana', text: 'hola: a todos', amount: '100 bits', at: 5 });
});
test('chats: YouTube, Twitch, Kick, Facebook y TikTok contra servidores simulados', async () => {
  const yt = (c, texts) => ({ continuations: [{ timedContinuationData: { timeoutMs: 1000, continuation: c } }], actions: texts.map((t) => ({ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: t, authorName: { simpleText: '@Ana' }, message: { runs: [{ text: t }, { emoji: { emojiId: '😀' } }] }, timestampUsec: '1000' } } } })) });
  const server = http.createServer(async (q, s) => {
    let body = ''; for await (const b of q) body += b;
    const json = (o) => s.end(JSON.stringify(o)); const u = q.url;
    if (u === '/@canal/live') return s.end(`ytInitialData = ${JSON.stringify({ currentVideoEndpoint: { watchEndpoint: { videoId: 'abcdefghijk' } } })};`);
    if (u.startsWith('/live_chat')) return s.end(`"INNERTUBE_API_KEY":"k" window["ytInitialData"] = ${JSON.stringify({ contents: { liveChatRenderer: yt('c1', []) } })};`);
    if (u.startsWith('/youtubei')) return json({ continuationContents: { liveChatContinuation: yt('c2', JSON.parse(body).continuation === 'c1' ? ['hola yt'] : []) } });
    if (u === '/api/v2/channels/ana') return json({ id: 9, chatroom: { id: 44 } });
    if (u.endsWith('/channels/9/chat/connection')) return json({ data: { mode: 'websocket', connections: [{ provider: 'centrifugo', credentials: { url: base.replace('http', 'ws') + '/kick' } }] } });
    if (u.endsWith('/auth/connection')) return json({ data: { token: 'pase' } });
    if (u.startsWith('/77/live_comments')) { s.writeHead(200, { 'content-type': 'text/event-stream' }); return s.write(`data: ${JSON.stringify({ id: 'f', message: 'hola fb', from: { name: 'Eva' } })}\n\n`); }
    s.writeHead(404); s.end();
  });
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws, q) => ws.on('message', (m) => {
    const t = String(m);
    if (q.url === '/kick') {
      const j = JSON.parse(t);
      if (j.connect) { assert.equal(j.connect.token, 'pase'); ws.send(JSON.stringify({ id: 1, connect: {} })); }
      if (j.subscribe) ws.send(`${JSON.stringify({ id: 2, subscribe: {} })}\n${JSON.stringify({ push: { channel: j.subscribe.channel, pub: { data: { event: 'App\\Events\\ChatMessageEvent', data: { id: 'k', content: 'hola [emote:1:risa]', sender: { username: 'Leo' } } } } } })}`);
    } else if (t.startsWith('JOIN')) ws.send(':x 366 a #ana :End\r\n:bea!b@b PRIVMSG #ana :hola tw\r\n');
  }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  class Tik { constructor(u) { this.u = u; this.h = {}; } on(e, f) { this.h[e] = f; } async connect() { setTimeout(() => this.h.chat({ user: { nickname: 'Tom' }, comment: 'hola tk', common: { msgId: '1' } }), 20); } disconnect() {} }
  const chat = new Chat({ urls: { youtube: base, twitch: base.replace('http', 'ws'), kick: base, kickApi: `${base}/rt`, facebook: base }, loadTikTok: async () => ({ TikTokLiveConnection: Tik, WebcastEvent: { CHAT: 'chat', STREAM_END: 'end' }, ControlEvent: { DISCONNECTED: 'd', ERROR: 'e' } }) });
  const got = {}; chat.on('messages', (l) => l.forEach((m) => { got[m.platform] = `${m.name}: ${m.text}`; }));
  try {
    chat.connect({ platform: 'youtube', target: '@canal' });
    for (const p of ['twitch', 'kick', 'tiktok']) chat.connect({ platform: p, target: 'ana' });
    chat.connect({ platform: 'facebook', target: '77', token: 'x' }); chat.connect({ platform: 'kick', target: 'nadie' });
    for (let i = 0; i < 100 && Object.keys(got).length < 5; i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(got, { youtube: 'Ana: hola yt😀', twitch: 'bea: hola tw', kick: 'Leo: hola :risa:', tiktok: 'Tom: hola tk', facebook: 'Eva: hola fb' });
    assert.deepEqual(chat.list().filter((c) => c.state !== 'conectado').map((c) => [c.target, c.state]), [['nadie', 'error']]);
  } finally { chat.stopAll(); for (const c of wss.clients) c.terminate(); wss.close(); server.closeAllConnections(); server.close(); }
});
