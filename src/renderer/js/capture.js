// Envía el programa a FFmpeg (escritorio) o lo graba en memoria (vista previa en navegador).
const TYPES = ['video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus'];
export const mime = () => TYPES.find((t) => MediaRecorder.isTypeSupported(t));

export class Capture {
  constructor(stream, kind, kbps, onError) {
    this.kind = kind;
    this.queue = Promise.resolve();
    this.parts = [];
    // Copia intermedia de alta calidad; el caudal final lo fija FFmpeg.
    const rec = (this.rec = new MediaRecorder(stream, { mimeType: mime(), videoBitsPerSecond: Math.max(12e6, kbps * 1800), audioBitsPerSecond: 256000 }));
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
