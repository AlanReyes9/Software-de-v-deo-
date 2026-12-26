// Proceso aparte para NDI: si la biblioteca nativa falla, el programa sigue al aire.
// Imagen y sonido van directos a la ventana por un MessagePort, sin pasar por el proceso principal.
import grandi from 'grandi';

let port = null;
let finder = null;
const inputs = new Map();
const senders = new Map();
const say = (m) => port?.postMessage(m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tight = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

async function start() {
  if (!grandi.isSupportedCPU()) throw new Error('Este procesador no es compatible con NDI');
  // La dirección local permite ver fuentes del mismo equipo aunque la red bloquee mDNS.
  finder = await grandi.find({ showLocalSources: true, extraIps: '127.0.0.1' });
}
const list = () => (finder ? finder.sources() : []);

async function open(id, name, low) {
  close(id);
  const me = { live: true, wait: false };
  inputs.set(id, me);
  let source;
  while (me.live && !(source = list().find((s) => s.name === name))) await sleep(500);
  if (!me.live) return;
  const r = await grandi.receive({ source, colorFormat: grandi.COLOR_FORMAT_RGBX_RGBA, bandwidth: low ? grandi.BANDWIDTH_LOWEST : grandi.BANDWIDTH_HIGHEST, allowVideoFields: false, name: 'Cabina Studio' });
  me.receiver = r;
  if (me.tally) r.tally(me.tally);
  let last = Date.now(); let lost = false;
  const pump = async (kind, fn) => {
    while (me.live) {
      try {
        const f = await fn();
        if (me.live && f?.data) handle(kind, f);
      } catch { await sleep(5); } // la espera agotada llega como error
      if (kind === 'video' && !lost && Date.now() - last > 4000) { lost = true; say({ t: 'lost', id }); }
    }
  };
  const handle = (kind, f) => {
    if (kind === 'video') {
      last = Date.now(); lost = false;
      if (me.wait) return; // la interfaz aún no ha dibujado el anterior: se descarta, no se acumula
      me.wait = true;
      let data = f.data; const row = f.xres * 4;
      if (f.lineStrideBytes !== row) { data = Buffer.allocUnsafe(row * f.yres); for (let y = 0; y < f.yres; y++) f.data.copy(data, y * row, y * f.lineStrideBytes, y * f.lineStrideBytes + row); }
      say({ t: 'video', id, w: f.xres, h: f.yres, alpha: f.fourCC === grandi.FOURCC_RGBA, aspect: f.pictureAspectRatio, data: tight(data) });
    } else {
      const ch = [0, Math.min(1, f.channels - 1)].map((c) => tight(f.data.subarray(c * f.channelStrideInBytes, c * f.channelStrideInBytes + f.samples * 4)));
      say({ t: 'audio', id, rate: f.sampleRate, ch });
    }
  };
  await Promise.all([pump('video', () => r.video(500)), pump('audio', () => r.audio({ audioFormat: grandi.AUDIO_FORMAT_FLOAT_32_SEPARATE }, 500))]);
  r.destroy();
}
function close(id) { const m = inputs.get(id); if (m) m.live = false; inputs.delete(id); }

async function setSender(key, name) {
  const old = senders.get(key);
  if (old?.name === name) return;
  senders.delete(key);
  old?.s?.destroy();
  if (!name) return;
  const o = { name, s: null };
  senders.set(key, o);
  o.s = await grandi.send({ name, clockVideo: false, clockAudio: false });
}

const HANDLERS = {
  sources: ({ n }) => say({ t: 'sources', n, list: [...new Set(list().map((s) => s.name))] }),
  open: ({ id, name, low }) => open(id, name, low),
  close: ({ id }) => close(id),
  ack: ({ id }) => { const m = inputs.get(id); if (m) m.wait = false; },
  tally: ({ id, onProgram, onPreview }) => { const m = inputs.get(id); if (m) { m.tally = { onProgram, onPreview }; m.receiver?.tally(m.tally); } },
  sender: ({ key, name }) => setSender(key, name),
  frame: async ({ key, w, h, fps, data }) => {
    try {
      await senders.get(key)?.s?.video({ xres: w, yres: h, frameRateN: fps * 1000, frameRateD: 1000, pictureAspectRatio: w / h, fourCC: grandi.FOURCC_RGBX, frameFormatType: grandi.FORMAT_TYPE_PROGRESSIVE, lineStrideBytes: w * 4, data: Buffer.from(data) });
    } finally { say({ t: 'sent', key }); }
  },
  pcm: async ({ data, samples, rate }) => {
    for (const { s } of senders.values()) await s?.audio({ sampleRate: rate, channels: 2, samples, channelStrideBytes: samples * 4, fourCC: grandi.FOURCC_FLTp, data: Buffer.from(data) });
  }
};

process.parentPort.on('message', async (e) => {
  port = e.ports[0];
  const queue = [];
  let ready = false;
  const run = (m) => Promise.resolve().then(() => HANDLERS[m.t]?.(m)).catch((err) => say({ t: 'error', id: m.id, error: err.message }));
  port.on('message', (ev) => (ready ? run(ev.data) : queue.push(ev.data)));
  port.start();
  try { await start(); ready = true; queue.forEach(run); } catch (err) { say({ t: 'fatal', error: err.message }); }
});
