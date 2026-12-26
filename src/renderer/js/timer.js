// Reloj del programa en un hilo aparte: no se frena aunque la interfaz esté ocupada o minimizada.
// Si el equipo se retrasa, recupera el ritmo sin acumular avisos: espera a que se atienda el anterior.
let handle = null;
let pending = 0;
self.onmessage = (e) => {
  if (!e.data) { pending = Math.max(0, pending - 1); return; }
  clearTimeout(handle);
  pending = 0;
  const step = 1000 / e.data;
  let next = performance.now() + step;
  const loop = () => {
    if (pending < 2) { pending += 1; self.postMessage(0); }
    next += step;
    const now = performance.now();
    if (now - next > 4 * step) next = now;
    handle = setTimeout(loop, Math.max(0, next - now));
  };
  handle = setTimeout(loop, step);
};
