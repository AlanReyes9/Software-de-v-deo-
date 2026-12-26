// Control de cámaras PTZ por red: VISCA (TCP, UDP y formato Sony) y Panasonic AW.
import net from 'node:net';
import dgram from 'node:dgram';

export const PROTOCOLS = { 'visca-tcp': 5678, 'visca-udp': 1259, sony: 52381, panasonic: 80 };
const lim = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const speed = (v, max) => lim(Math.round(Math.abs(v) * max), 1, max);

// pan, tilt y zoom van de -1 a 1 (derecha, arriba y acercar son positivos); 0 detiene.
export function visca(action, a = {}) {
  const cmd = (...b) => Buffer.from([0x81, 0x01, ...b, 0xff]);
  const n = lim(Number(a.preset) || 0, 0, 127);
  switch (action) {
    case 'move': return cmd(0x06, 0x01, a.pan ? speed(a.pan, 0x18) : 1, a.tilt ? speed(a.tilt, 0x14) : 1, a.pan ? (a.pan < 0 ? 1 : 2) : 3, a.tilt ? (a.tilt > 0 ? 1 : 2) : 3);
    case 'zoom': return cmd(0x04, 0x07, a.zoom ? (a.zoom > 0 ? 0x20 : 0x30) + Math.min(7, Math.round(Math.abs(a.zoom) * 7)) : 0);
    case 'focus': return cmd(0x04, 0x08, a.focus ? (a.focus > 0 ? 0x23 : 0x33) : 0);
    case 'focus-auto': return cmd(0x04, 0x38, a.on ? 2 : 3);
    case 'home': return cmd(0x06, 0x04);
    case 'recall': return cmd(0x04, 0x3f, 0x02, n);
    case 'store': return cmd(0x04, 0x3f, 0x01, n);
    default: throw new Error('Orden PTZ desconocida');
  }
}

export function panasonic(action, a = {}) {
  const v = (x) => String(lim(50 + Math.round((x || 0) * 49), 1, 99)).padStart(2, '0');
  const n = String(lim(Number(a.preset) || 0, 0, 99)).padStart(2, '0');
  switch (action) {
    case 'move': return `#PTS${v(a.pan)}${v(a.tilt)}`;
    case 'zoom': return `#Z${v(a.zoom)}`;
    case 'focus': return `#F${v(a.focus)}`;
    case 'focus-auto': return `#D1${a.on ? 1 : 0}`;
    case 'home': return '#APC80008000';
    case 'recall': return `#R${n}`;
    case 'store': return `#M${n}`;
    default: throw new Error('Orden PTZ desconocida');
  }
}

export function checkTarget({ proto, host, port }) {
  if (!PROTOCOLS[proto]) throw new Error('Protocolo PTZ desconocido');
  const h = String(host || '').trim();
  if (!net.isIP(h) && !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(h)) throw new Error('Escribe la dirección IP de la cámara');
  const p = Number(port) || PROTOCOLS[proto];
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('Puerto no válido');
  return { proto, host: h, port: p };
}

export class Ptz {
  constructor() { this.tcp = new Map(); this.seq = new Map(); }

  async send(cfg, action, args) {
    const t = checkTarget(cfg);
    if (t.proto === 'panasonic') return this.http(t, panasonic(action, args));
    const msg = visca(action, args);
    return t.proto === 'visca-tcp' ? this.viaTcp(t, msg) : this.viaUdp(t, msg);
  }

  async http(t, cmd) {
    const host = net.isIPv6(t.host) ? `[${t.host}]` : t.host;
    let r;
    try { r = await fetch(`http://${host}:${t.port}/cgi-bin/aw_ptz?cmd=${encodeURIComponent(cmd)}&res=1`, { signal: AbortSignal.timeout(3000), redirect: 'error' }); } catch { throw new Error(`La cámara ${t.host} no responde`); }
    if (r.status === 401) throw new Error('La cámara pide usuario y contraseña: permite el control sin autenticación en su menú');
    if (!r.ok) throw new Error(`La cámara rechazó la orden (${r.status})`);
  }

  viaTcp(t, msg) {
    const key = `${t.host}:${t.port}`;
    let c = this.tcp.get(key);
    if (!c) {
      const sock = net.connect({ host: t.host, port: t.port });
      sock.setNoDelay(true);
      c = { sock, ready: new Promise((ok, no) => {
        const fail = () => { this.tcp.delete(key); sock.destroy(); no(new Error(`La cámara ${t.host} no responde`)); };
        sock.setTimeout(3000, fail);
        sock.once('connect', () => { sock.setTimeout(0); ok(); });
        sock.on('error', fail);
        sock.on('close', fail);
      }) };
      sock.resume();
      this.tcp.set(key, c);
    }
    return c.ready.then(() => new Promise((ok, no) => { c.sock.write(msg, (e) => (e ? no(e) : ok())); }));
  }

  viaUdp(t, msg) {
    if (!this.udp) { this.udp = dgram.createSocket('udp4'); this.udp.on('error', () => {}); this.udp.unref(); }
    const out = (b) => new Promise((ok, no) => { this.udp.send(b, t.port, t.host, (e) => (e ? no(new Error(`No se pudo enviar a ${t.host}`)) : ok())); });
    if (t.proto !== 'sony') return out(msg);
    const key = `${t.host}:${t.port}`;
    const wrap = (type, body, seq) => { const h = Buffer.alloc(8); h.writeUInt16BE(type, 0); h.writeUInt16BE(body.length, 2); h.writeUInt32BE(seq, 4); return Buffer.concat([h, body]); };
    const first = !this.seq.has(key);
    const seq = first ? 1 : (this.seq.get(key) + 1) >>> 0;
    this.seq.set(key, seq);
    const go = () => out(wrap(0x0100, msg, seq));
    return first ? out(wrap(0x0200, Buffer.from([1]), 0)).then(go) : go(); // reinicia el contador de la cámara
  }

  close() { for (const { sock } of this.tcp.values()) sock.destroy(); this.tcp.clear(); this.udp?.close(); this.udp = null; }
}
