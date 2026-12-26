// Envía el programa a FFmpeg (escritorio) o lo graba en memoria (vista previa en navegador).
const TYPES = ['video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus'];
export const mime = () => TYPES.find((t) => MediaRecorder.isTypeSupported(t));

// ¿Puede la tarjeta gráfica codificar H.264 a este tamaño?
export async function hardwareH264(width, height, framerate) {
  if (!/h264|avc1/.test(mime() || '') || !window.VideoEncoder) return false;
  const c = { width, height, framerate, bitrate: 8e6, hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } };
  for (const codec of ['avc1.42002a', 'avc1.4d002a', 'avc1.64002a']) if ((await VideoEncoder.isConfigSupported({ ...c, codec }).catch(() => null))?.supported) return true;
  return false;
}

export class Capture {
  constructor(stream, kind, kbps, onError, direct = false) {
    this.kind = kind;
    this.queue = Promise.resolve();
    this.parts = [];
    // Directo: la gráfica codifica una sola vez y FFmpeg copia el vídeo. Si no, es una copia
    // intermedia de alta calidad y el caudal final lo fija FFmpeg.
    const video = direct ? { videoBitsPerSecond: kbps * 1000, videoKeyFrameIntervalDuration: kind === 'buffer' ? 1000 : 2000 } : { videoBitsPerSecond: Math.max(12e6, kbps * 1800) };
    const rec = (this.rec = new MediaRecorder(stream, { mimeType: mime(), ...video, audioBitsPerSecond: 256000 }));
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      if (!window.cabina) { this.parts.push(e.data); return; }
      this.queue = this.queue.then(async () => window.cabina.sendChunk(kind, await e.data.arrayBuffer()));
    };
    rec.onerror = (e) => onError(e.error?.message || 'Error al capturar el programa');
    rec.start(200);
  }
  async stop() {
    if (this.rec.state !== 'inactive') {
      await new Promise((r) => { this.rec.onstop = r; this.rec.stop(); });
    }
    await this.queue;
  }
  download(name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(this.parts, { type: this.rec.mimeType }));
    a.download = `${name}.${this.rec.mimeType.includes('matroska') ? 'mkv' : 'webm'}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
}
