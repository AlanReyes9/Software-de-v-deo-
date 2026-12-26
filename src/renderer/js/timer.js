// Reloj del programa en un hilo aparte: no se frena aunque la interfaz esté ocupada o minimizada.
let handle = null;
self.onmessage = (e) => {
  clearTimeout(handle);
  const step = 1000 / e.data;
  let next = performance.now() + step;
  const loop = () => {
    self.postMessage(0);
    next += step;
    const now = performance.now();
    if (next < now) next = now;
    handle = setTimeout(loop, next - now);
  };
  handle = setTimeout(loop, step);
};
