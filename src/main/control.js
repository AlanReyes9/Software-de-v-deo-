// Control externo con los protocolos de OBS (obs-websocket 5) y vMix (API HTTP), para que
// Stream Deck, Bitfocus Companion, Touch Portal y mandos similares funcionen con Cabina.
import http from 'node:http';
import crypto from 'node:crypto';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { WebSocketServer } from 'ws';

const sha = (s) => crypto.createHash('sha256').update(s).digest('base64');
export const obsAuth = (password, salt, challenge) => sha(sha(password + salt) + challenge);
const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const EMPTY = { inputs: [], layers: [], pips: [], pgm: null, pvw: null, duration: 700, style: 'mezclar', transitions: [], master: { db: 0, mute: false } };
const mul = (db) => (db <= -60 ? 0 : 10 ** (db / 20));
const toDb = (m) => (m <= 0 ? -60 : Math.min(6, Math.max(-60, 20 * Math.log10(m))));

const timecode = (ms) => { const p = (n, l = 2) => String(Math.floor(n)).padStart(l, '0'); return `${p(ms / 3600000)}:${p((ms / 60000) % 60)}:${p((ms / 1000) % 60)}.${p(ms % 1000, 3)}`; };

class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }

// OBS identifica las escenas por nombre: si hay repetidos se numeran.
export function sceneNames(inputs) {
  const used = new Set();
  return inputs.map((i) => { let n = i.name; for (let k = 2; used.has(n); k++) n = `${i.name} (${k})`; used.add(n); return { ...i, scene: n }; });
}

export function obsRequest(type, d, st, cmd) {
  const list = sceneNames(st.inputs);
  const find = (name, uuid) => {
    const i = uuid ? list.find((x) => x.id === uuid) : list.find((x) => x.scene === name);
    if (!name && !uuid) throw new Fail(300, 'Falta el nombre');
    if (!i) throw new Fail(600, 'No existe esa entrada');
    return i;
  };
  const scene = () => find(d.sceneName, d.sceneUuid);
  const audio = () => { const i = find(d.inputName, d.inputUuid); if (!i.audio) throw new Fail(604, 'La entrada no tiene audio'); return i; };
  const media = () => { const i = find(d.inputName, d.inputUuid); if (i.type !== 'lista') throw new Fail(604, 'La entrada no es una lista de vídeo'); return i; };
  const pgm = list.find((i) => i.id === st.pgm); const pvw = list.find((i) => i.id === st.pvw);
  const ms = (t) => (t ? Date.now() - t : 0);
  const output = (on, since) => ({ outputActive: !!on, outputPaused: false, outputReconnecting: false, outputTimecode: timecode(ms(since)), outputDuration: ms(since), outputCongestion: 0, outputBytes: 0, outputSkippedFrames: 0, outputTotalFrames: 0 });
  const toggle = (kind, on, active) => { cmd({ cmd: kind, on }); return { outputActive: on ?? !active }; };
  const R = {
    GetVersion: () => ({ obsVersion: '31.0.0', obsWebSocketVersion: '5.5.0', rpcVersion: 1, availableRequests: Object.keys(R), supportedImageFormats: [], platform: process.platform, platformDescription: 'Cabina Studio' }),
    GetStats: () => ({ cpuUsage: 0, memoryUsage: 0, availableDiskSpace: 0, activeFps: st.fps || 30, averageFrameRenderTime: 0, renderSkippedFrames: 0, renderTotalFrames: 0, outputSkippedFrames: 0, outputTotalFrames: 0, webSocketSessionIncomingMessages: 0, webSocketSessionOutgoingMessages: 0 }),
    GetVideoSettings: () => ({ fpsNumerator: st.fps || 30, fpsDenominator: 1, baseWidth: st.width, baseHeight: st.height, outputWidth: st.width, outputHeight: st.height }),
    GetStudioModeEnabled: () => ({ studioModeEnabled: true }),
    SetStudioModeEnabled: () => undefined,
    GetSceneList: () => ({ currentProgramSceneName: pgm?.scene ?? null, currentProgramSceneUuid: pgm?.id ?? null, currentPreviewSceneName: pvw?.scene ?? null, currentPreviewSceneUuid: pvw?.id ?? null, scenes: list.map((i, n) => ({ sceneIndex: list.length - 1 - n, sceneName: i.scene, sceneUuid: i.id })).reverse() }),
    GetCurrentProgramScene: () => ({ sceneName: pgm?.scene ?? null, sceneUuid: pgm?.id ?? null, currentProgramSceneName: pgm?.scene ?? null, currentProgramSceneUuid: pgm?.id ?? null }),
    GetCurrentPreviewScene: () => ({ sceneName: pvw?.scene ?? null, sceneUuid: pvw?.id ?? null, currentPreviewSceneName: pvw?.scene ?? null, currentPreviewSceneUuid: pvw?.id ?? null }),
    SetCurrentProgramScene: () => cmd({ cmd: 'auto', id: scene().id }),
    SetCurrentPreviewScene: () => cmd({ cmd: 'preview', id: scene().id }),
    TriggerStudioModeTransition: () => cmd({ cmd: 'auto' }),
    GetSceneTransitionList: () => ({ currentSceneTransitionName: st.style, currentSceneTransitionKind: 'fade_transition', transitions: st.transitions.map((t, i) => ({ transitionIndex: i, transitionName: t, transitionKind: t, transitionFixed: false, transitionConfigurable: false })) }),
    GetCurrentSceneTransition: () => ({ transitionName: st.style, transitionKind: st.style, transitionFixed: false, transitionDuration: st.duration, transitionConfigurable: false, transitionSettings: null }),
    SetCurrentSceneTransition: () => { if (!st.transitions.includes(d.transitionName)) throw new Fail(600, 'No existe esa transición'); cmd({ cmd: 'style', value: d.transitionName }); },
    SetCurrentSceneTransitionDuration: () => cmd({ cmd: 'duration', value: Number(d.transitionDuration) }),
    GetSceneItemList: () => { scene(); return { sceneItems: [] }; },
    GetInputList: () => ({ inputs: list.map((i) => ({ inputName: i.scene, inputUuid: i.id, inputKind: i.type, unversionedInputKind: i.type })) }),
    GetInputKindList: () => ({ inputKinds: [] }),
    GetSpecialInputs: () => ({ desktop1: null, desktop2: null, mic1: null, mic2: null, mic3: null, mic4: null }),
    GetInputMute: () => ({ inputMuted: audio().mute }),
    SetInputMute: () => cmd({ cmd: 'mute', id: audio().id, on: !!d.inputMuted }),
    ToggleInputMute: () => { const i = audio(); cmd({ cmd: 'mute', id: i.id, on: !i.mute }); return { inputMuted: !i.mute }; },
    GetInputVolume: () => { const i = audio(); return { inputVolumeDb: i.db, inputVolumeMul: mul(i.db) }; },
    SetInputVolume: () => { const db = d.inputVolumeDb ?? (d.inputVolumeMul === undefined ? undefined : toDb(Number(d.inputVolumeMul))); if (!Number.isFinite(Number(db))) throw new Fail(300, 'Falta el volumen'); cmd({ cmd: 'volume', id: audio().id, db: Number(db) }); },
    GetMediaInputStatus: () => { const i = media(); return { mediaState: i.playing ? 'OBS_MEDIA_STATE_PLAYING' : 'OBS_MEDIA_STATE_PAUSED', mediaDuration: Math.round(i.duration * 1000), mediaCursor: Math.round(i.time * 1000) }; },
    TriggerMediaInputAction: () => { const a = { PLAY: 'play', PAUSE: 'pause', STOP: 'pause', RESTART: 'restart', NEXT: 'next', PREVIOUS: 'prev' }[String(d.mediaAction).split('_').pop()]; if (!a) throw new Fail(400, 'Acción desconocida'); cmd({ cmd: 'media', id: media().id, action: a }); },
    GetStreamStatus: () => output(st.streaming, st.streamSince), GetRecordStatus: () => output(st.recording, st.recordSince),
    StartStream: () => { if (st.streaming) throw new Fail(500, 'Ya se está emitiendo'); cmd({ cmd: 'stream', on: true }); },
    StopStream: () => { if (!st.streaming) throw new Fail(501, 'No se está emitiendo'); cmd({ cmd: 'stream', on: false }); },
    ToggleStream: () => toggle('stream', undefined, st.streaming),
    StartRecord: () => { if (st.recording) throw new Fail(500, 'Ya se está grabando'); cmd({ cmd: 'record', on: true }); },
    StopRecord: () => { if (!st.recording) throw new Fail(501, 'No se está grabando'); cmd({ cmd: 'record', on: false }); return { outputPath: '' }; },
    ToggleRecord: () => toggle('record', undefined, st.recording),
    GetReplayBufferStatus: () => ({ outputActive: !!st.buffer }),
    SaveReplayBuffer: () => { if (!st.buffer) throw new Fail(501, 'La repetición está desactivada'); cmd({ cmd: 'clip' }); },
    GetVirtualCamStatus: () => ({ outputActive: false }),
    GetProfileList: () => ({ currentProfileName: 'Cabina', profiles: ['Cabina'] }),
    GetSceneCollectionList: () => ({ currentSceneCollectionName: 'Cabina', sceneCollections: ['Cabina'] }),
    GetHotkeyList: () => ({ hotkeys: [] }), GetGroupList: () => ({ groups: [] })
  };
  if (!Object.hasOwn(R, type)) throw new Fail(204, `Cabina no admite la petición ${type}`);
  return R[type]();
}

const xml = (s) => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const TF = (b) => (b ? 'True' : 'False');
const VTYPE = { camara: 'Capture', mic: 'Audio', pantalla: 'Capture', lista: 'VideoList', imagen: 'Image', rotulo: 'GT', color: 'Colour', web: 'Browser', division: 'Colour', flujo: 'Stream', fotos: 'Photos', diapositivas: 'PowerPoint', set: 'VirtualSet', retardo: 'Replay' };

export function vmixXml(st) {
  const n = (id) => st.inputs.findIndex((i) => i.id === id) + 1;
  return `<vmix><version>27.0.0.49</version><edition>Cabina Studio</edition><inputs>${st.inputs.map((i, k) => `<input key="${xml(i.id)}" number="${k + 1}" type="${VTYPE[i.type] || 'Capture'}" title="${xml(i.name)}" shortTitle="${xml(i.name)}" state="${i.type === 'lista' ? (i.playing ? 'Running' : 'Paused') : 'Running'}" position="${Math.round((i.time || 0) * 1000)}" duration="${Math.round((i.duration || 0) * 1000)}" loop="False"${i.audio ? ` muted="${TF(i.mute)}" volume="${(mul(i.db) * 100).toFixed(2)}" balance="0" solo="${TF(i.solo)}" audiobusses="M"` : ''}${i.type === 'lista' ? ` selectedIndex="${i.index + 1}"` : ''}>${xml(i.name)}${(i.fields || (i.type === 'rotulo' ? [['Titulo', i.text], ['Subtitulo', i.sub]] : [])).map(([k, v], x) => `<text index="${x}" name="${xml(k)}.Text">${xml(v)}</text>`).join('')}</input>`).join('')}</inputs><overlays>${[0, 1, 2, 3].map((k) => `<overlay number="${k + 1}">${st.layers[k] ? n(st.layers[k]) : ''}</overlay>`).join('')}</overlays><preview>${n(st.pvw)}</preview><active>${n(st.pgm)}</active><fadeToBlack>${TF(st.black)}</fadeToBlack><transitions><transition number="1" effect="Fade" duration="${st.duration}" /></transitions><recording>${TF(st.recording)}</recording><external>False</external><streaming>${TF(st.streaming)}</streaming><playList>False</playList><multiCorder>False</multiCorder><fullscreen>False</fullscreen><audio><master volume="${(mul(st.master.db) * 100).toFixed(2)}" muted="${TF(st.master.mute)}" meterF1="0" meterF2="0" headphonesVolume="100" /></audio></vmix>`;
}

export function vmixFunction(q, st, cmd) {
  const fn = q.get('Function'); const input = q.get('Input'); const value = q.get('Value');
  const find = () => {
    if (input === null || input === '0') return st.inputs.find((i) => i.id === st.pvw);
    if (input === '-1') return st.inputs.find((i) => i.id === st.pgm);
    return (/^\d+$/.test(input) ? st.inputs[Number(input) - 1] : null) || st.inputs.find((i) => i.id === input || i.name === input);
  };
  const need = () => { const i = find(); if (!i) throw new Error('Entrada no encontrada'); return i.id; };
  const ms = Number(q.get('Duration')) || undefined;
  const cur = () => st.inputs.find((i) => i.id === need());
  const layer = /^OverlayInput([1-4])(In|Out|Off|)$/.exec(fn);
  if (layer) {
    const i = Number(layer[1]) - 1;
    if (layer[2] === 'Out' || layer[2] === 'Off') cmd({ cmd: 'layer', i, on: false });
    else cmd({ cmd: 'layer', i, id: need(), on: layer[2] === 'In' ? true : undefined });
    return;
  }
  const V = {
    Cut: () => cmd({ cmd: 'cut', id: need() }), CutDirect: () => cmd({ cmd: 'cut', id: need() }), QuickPlay: () => cmd({ cmd: 'cut', id: need() }), ActiveInput: () => cmd({ cmd: 'cut', id: need() }),
    Fade: () => cmd({ cmd: 'auto', type: 'mezclar', id: need(), ms }), Merge: () => cmd({ cmd: 'auto', type: 'fusion', id: need(), ms }), Wipe: () => cmd({ cmd: 'auto', type: 'barrido', id: need(), ms }), Cube: () => cmd({ cmd: 'auto', type: 'cubo', id: need(), ms }), Slide: () => cmd({ cmd: 'auto', type: 'deslizar', id: need(), ms }), Zoom: () => cmd({ cmd: 'auto', type: 'zoom', id: need(), ms }), CrossZoom: () => cmd({ cmd: 'auto', type: 'cruce', id: need(), ms }), Fly: () => cmd({ cmd: 'auto', type: 'volar', id: need(), ms }), FlyRotate: () => cmd({ cmd: 'auto', type: 'girar', id: need(), ms }), Stinger1: () => cmd({ cmd: 'auto', type: 'cortinilla', id: need(), ms }), CubeZoom: () => cmd({ cmd: 'auto', type: 'cubo', id: need(), ms }),
    PreviewInput: () => cmd({ cmd: 'preview', id: need() }),
    PreviewInputNext: () => step(1), PreviewInputPrevious: () => step(-1),
    FadeToBlack: () => cmd({ cmd: 'black' }), OverlayInputAllOff: () => [0, 1, 2, 3].forEach((i) => cmd({ cmd: 'layer', i, on: false })),
    StartRecording: () => cmd({ cmd: 'record', on: true }), StopRecording: () => cmd({ cmd: 'record', on: false }), StartStopRecording: () => cmd({ cmd: 'record' }),
    StartStreaming: () => cmd({ cmd: 'stream', on: true }), StopStreaming: () => cmd({ cmd: 'stream', on: false }), StartStopStreaming: () => cmd({ cmd: 'stream' }),
    Audio: () => cmd({ cmd: 'mute', id: need(), on: !cur().mute }), AudioOn: () => cmd({ cmd: 'mute', id: need(), on: false }), AudioOff: () => cmd({ cmd: 'mute', id: need(), on: true }),
    SetVolume: () => cmd({ cmd: 'volume', id: need(), db: toDb((Number(value) / 100) ** 4) }), SetMasterVolume: () => cmd({ cmd: 'volume', master: true, db: toDb((Number(value) / 100) ** 4) }),
    MasterAudio: () => cmd({ cmd: 'mute', master: true, on: !st.master.mute }), MasterAudioOn: () => cmd({ cmd: 'mute', master: true, on: false }), MasterAudioOff: () => cmd({ cmd: 'mute', master: true, on: true }),
    Play: () => cmd({ cmd: 'media', id: need(), action: 'play' }), Pause: () => cmd({ cmd: 'media', id: need(), action: 'pause' }), PlayPause: () => cmd({ cmd: 'media', id: need(), action: 'toggle' }), Restart: () => cmd({ cmd: 'media', id: need(), action: 'restart' }), NextItem: () => cmd({ cmd: 'media', id: need(), action: 'next' }), PreviousItem: () => cmd({ cmd: 'media', id: need(), action: 'prev' }),
    SetText: () => { const f = q.get('SelectedName') || q.get('SelectedIndex') || '0'; cmd({ cmd: 'text', id: need(), field: f === '0' ? 'text' : f === '1' || /^sub/i.test(f) ? 'sub' : f, value: value ?? '' }); },
    StartCountdown: () => cmd({ cmd: 'clock', id: need(), action: 'start' }), PauseCountdown: () => cmd({ cmd: 'clock', id: need(), action: 'toggle' }), StopCountdown: () => cmd({ cmd: 'clock', id: need(), action: 'reset' }), NextTitlePreset: () => cmd({ cmd: 'row', id: need(), d: 1 }), PreviousTitlePreset: () => cmd({ cmd: 'row', id: need(), d: -1 }),
    NextPicture: () => cmd({ cmd: 'slide', id: need(), d: 1 }), PreviousPicture: () => cmd({ cmd: 'slide', id: need(), d: -1 }),
    SelectIndex: () => { if (!(Number(value) >= 1)) throw new Error('Falta el número'); cmd({ cmd: 'pick', id: need(), i: Math.floor(Number(value)) - 1 }); },
    SetTransitionDuration1: () => cmd({ cmd: 'duration', value: Number(value) }), Snapshot: () => cmd({ cmd: 'photo' }), ReplaySaveLastSeconds: () => cmd({ cmd: 'clip', seconds: Number(value) || undefined })
  };
  function step(d) { const k = st.inputs.findIndex((i) => i.id === st.pvw); const i = st.inputs[(k + d + st.inputs.length) % st.inputs.length]; if (i) cmd({ cmd: 'preview', id: i.id }); }
  if (!Object.hasOwn(V, fn)) throw new Error(`Cabina no admite la función ${fn}`);
  V[fn]();
}

// Una web abierta en el navegador no debe poder manejar el programa (CSRF / DNS rebinding).
export function trustedRequest(h) {
  const host = String(h.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return !h.origin && (!h['sec-fetch-site'] || h['sec-fetch-site'] === 'none') && (host === 'localhost' || net.isIP(host) > 0);
}

export class Control extends EventEmitter {
  constructor() { super(); this.state = EMPTY; this.errors = {}; }
  send(c) { this.emit('command', c); }

  async apply({ obs, vmix, lan, obsPort, vmixPort, password }) {
    await this.stop();
    const host = lan ? '0.0.0.0' : '127.0.0.1';
    this.errors = {};
    const listen = (srv, port, key) => new Promise((resolve) => {
      srv.once('error', (e) => { this.errors[key] = e.code === 'EADDRINUSE' ? `El puerto ${port} está ocupado (¿OBS o vMix abierto?)` : e.message; resolve(false); });
      srv.once('listening', () => { srv.on('error', () => {}); resolve(true); });
      if (srv.listen) srv.listen(port, host);
    });
    if (obs) {
      this.password = password;
      const wss = new WebSocketServer({ port: obsPort, host, maxPayload: 1e6, handleProtocols: (p) => (p.has('obswebsocket.json') ? 'obswebsocket.json' : false) });
      if (await listen(wss, obsPort, 'obs')) { this.wss = wss; wss.on('connection', (ws) => this.client(ws)); }
    }
    if (vmix) {
      const srv = http.createServer((q, r) => this.web(q, r));
      if (await listen(srv, vmixPort, 'vmix')) this.http = srv;
    }
    return this.errors;
  }

  client(ws) {
    const salt = crypto.randomBytes(32).toString('base64'); const challenge = crypto.randomBytes(32).toString('base64');
    const send = (op, d) => { if (ws.readyState === 1) ws.send(JSON.stringify({ op, d })); };
    const timer = setTimeout(() => { if (!ws.ready) ws.close(4007, 'Sin identificar'); }, 10000);
    ws.on('error', () => {}); ws.on('close', () => clearTimeout(timer));
    ws.event = (eventType, eventIntent, eventData) => { if (ws.ready && ws.subs & eventIntent) send(5, { eventType, eventIntent, eventData }); };
    const request = (r) => {
      const base = { requestType: r.requestType, requestId: r.requestId };
      try {
        const responseData = obsRequest(r.requestType, r.requestData || {}, this.state, (c) => this.send(c));
        return { ...base, requestStatus: { result: true, code: 100 }, ...(responseData ? { responseData } : {}) };
      } catch (e) { return { ...base, requestStatus: { result: false, code: e.code || 205, comment: e.message } }; }
    };
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { ws.close(4002, 'JSON no válido'); return; }
      const d = m?.d || {};
      if (m?.op === 1) {
        if (ws.ready) { ws.close(4008, 'Ya identificado'); return; }
        if (!same(d.authentication || '', obsAuth(this.password, salt, challenge))) { ws.close(4009, 'Contraseña incorrecta'); return; }
        ws.ready = true; ws.subs = d.eventSubscriptions ?? 2047; clearTimeout(timer);
        send(2, { negotiatedRpcVersion: 1 });
      } else if (!ws.ready) ws.close(4007, 'Sin identificar');
      else if (m.op === 3) { ws.subs = d.eventSubscriptions ?? ws.subs; send(2, { negotiatedRpcVersion: 1 }); }
      else if (m.op === 6) send(7, request(d));
      else if (m.op === 8) {
        const results = [];
        for (const r of Array.isArray(d.requests) ? d.requests : []) { const x = request(r); results.push(x); if (d.haltOnFailure && !x.requestStatus.result) break; }
        send(9, { requestId: d.requestId, results });
      } else ws.close(4006, 'Operación desconocida');
    });
    send(0, { obsWebSocketVersion: '5.5.0', rpcVersion: 1, authentication: { challenge, salt } });
  }

  web(q, r) {
    const done = (code, type, body) => { r.writeHead(code, { 'Content-Type': type }); r.end(body); };
    if (!trustedRequest(q.headers)) { done(403, 'text/plain; charset=utf-8', 'Petición no permitida'); return; }
    let u; try { u = new URL(q.url, 'http://localhost'); } catch { done(400, 'text/plain', ''); return; }
    if (u.pathname.toLowerCase().replace(/\/$/, '') !== '/api') { done(404, 'text/plain', ''); return; }
    if (!u.searchParams.has('Function')) { done(200, 'text/xml; charset=utf-8', vmixXml(this.state)); return; }
    try { vmixFunction(u.searchParams, this.state, (c) => this.send(c)); done(200, 'text/plain; charset=utf-8', 'Function completed successfully.'); } catch (e) { done(500, 'text/plain; charset=utf-8', e.message); }
  }

  update(st) {
    const old = this.state;
    this.state = { ...EMPTY, ...st };
    if (!this.wss?.clients.size) return;
    const say = (...a) => this.wss.clients.forEach((c) => c.event?.(...a));
    const names = sceneNames(this.state.inputs); const by = (id) => names.find((i) => i.id === id);
    const sc = (id) => ({ sceneName: by(id)?.scene ?? null, sceneUuid: id });
    if (JSON.stringify(old.inputs.map((i) => [i.id, i.name])) !== JSON.stringify(st.inputs.map((i) => [i.id, i.name]))) say('SceneListChanged', 4, { scenes: obsRequest('GetSceneList', {}, this.state).scenes });
    if (old.pgm !== st.pgm && st.pgm) say('CurrentProgramSceneChanged', 4, sc(st.pgm));
    if (old.pvw !== st.pvw && st.pvw) say('CurrentPreviewSceneChanged', 4, sc(st.pvw));
    for (const i of names) {
      const o = old.inputs.find((x) => x.id === i.id);
      if (!o) continue;
      if (o.mute !== i.mute) say('InputMuteStateChanged', 8, { inputName: i.scene, inputUuid: i.id, inputMuted: i.mute });
      if (o.db !== i.db) say('InputVolumeChanged', 8, { inputName: i.scene, inputUuid: i.id, inputVolumeDb: i.db, inputVolumeMul: mul(i.db) });
    }
    for (const [k, e] of [['recording', 'RecordStateChanged'], ['streaming', 'StreamStateChanged']]) if (!!old[k] !== !!st[k]) say(e, 64, { outputActive: !!st[k], outputState: st[k] ? 'OBS_WEBSOCKET_OUTPUT_STARTED' : 'OBS_WEBSOCKET_OUTPUT_STOPPED', outputPath: null });
  }

  async stop() {
    const { wss, http: srv } = this;
    this.wss = this.http = null;
    if (wss) { wss.clients.forEach((c) => c.terminate()); await new Promise((r) => wss.close(r)); }
    if (srv) { srv.closeAllConnections(); await new Promise((r) => srv.close(r)); }
  }
}
