// Videollamadas por WebRTC con VDO.Ninja: el invitado abre un enlace en su navegador.
// Cada invitado recibe el programa y una mezcla de sonido sin su propia voz (evita el eco).
const ABC = 'abcdefghijkmnpqrstuvwxyz23456789';
export const token = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => ABC[b % 32]).join('');

export function inviteLink({ guestId, returnId, secret, name }) {
  const u = new URL('https://vdo.ninja/');
  u.search = new URLSearchParams({ push: guestId, view: returnId, password: secret, label: name, webcam: '', quality: '1', ln: 'es' });
  return u.href;
}

let loading = null;
const sdk = () => {
  loading ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = '/vendor/vdoninja-sdk.min.js';
    s.onload = () => ok(window.VDONinjaSDK); s.onerror = () => { loading = null; no(new Error('No se pudo cargar el módulo de videollamadas')); };
    document.head.append(s);
  });
  return loading;
};

export class Call {
  constructor({ guestId, returnId, secret, returnStream, onStream, onState }) {
    Object.assign(this, { guestId, returnId, secret, returnStream, onStream, onState, live: true });
    this.run();
  }
  async run() {
    while (this.live) {
      try { await this.session(); } catch (e) { if (this.live) this.onState(navigator.onLine ? `Sin conexión con el servicio de llamadas (${e.message}). Reintentando…` : 'Sin internet. Reintentando…'); }
      await new Promise((r) => { setTimeout(r, 4000); });
    }
  }
  async session() {
    const VDO = await sdk();
    if (!this.live) return;
    const v = (this.vdo = new VDO({ password: this.secret, salt: 'vdo.ninja' }));
    let guest = null; let media = null; let closed;
    const end = new Promise((r) => { closed = r; });
    const drop = () => { guest = null; media = null; this.onStream(null); this.onState(''); };
    v.addEventListener('track', ({ detail: { track, uuid } }) => {
      if (uuid !== guest || !media) { guest = uuid; media = new MediaStream(); }
      media.addTrack(track);
      const m = media;
      clearTimeout(this.wait); // imagen y sonido llegan por separado
      this.wait = setTimeout(() => { if (this.live && media === m) this.onStream(m); }, 400);
    });
    v.addEventListener('peerDisconnected', ({ detail }) => { if (detail.uuid === guest) drop(); });
    v.addEventListener('disconnected', ({ detail }) => { if (!detail?.willReconnect) closed(); });
    v.addEventListener('reconnectFailed', () => closed());
    this.end = closed;
    try {
      await v.connect();
      await v.publish(this.returnStream, { streamID: this.returnId, label: 'Programa', media: { video: { maxBitrate: 700 }, audio: { maxBitrate: 64 } } });
      this.onState('');
      // El invitado puede entrar mucho después: la petición caduca y hay que renovarla.
      const ask = async () => { while (this.live && this.vdo === v) { if (!guest) await v.view(this.guestId, { audio: true, video: true }).catch(() => {}); await new Promise((r) => { setTimeout(r, 5000); }); } };
      ask();
      await end;
    } finally { this.vdo = null; if (this.live) drop(); try { await v.disconnect(); } catch { /* ya cerrado */ } }
  }
  close() { this.live = false; clearTimeout(this.wait); this.end?.(); }
}
