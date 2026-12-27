import { h, openDialog, toast, cleanError, check } from './dom.js';

// Elegir la forma y encender o apagar la cámara virtual. `save` guarda la preferencia.
export function cameraDialog(engine, cam, save, onClose) {
  const desk = window.cabina;
  let st = null; let working = false;
  const pics = {};
  const choice = (k, name, text) => {
    const cv = h('canvas', { width: k === 'H' ? 320 : 180, height: k === 'H' ? 180 : 320 });
    const b = h('button', { class: 'shape', 'data-cam': k, onclick: () => { cam.set(k, cam.box); save(); draw(); } }, h('span', { class: 'pic' }, cv), h('b', {}, name), h('small', {}, text));
    pics[k] = { b, ctx: cv.getContext('2d', { alpha: false }) };
    return b;
  };
  const shapes = h('div', { class: 'shapes', role: 'group', 'aria-label': 'Forma de la cámara' }, choice('H', 'Horizontal', 'Zoom, Meet, Teams, YouTube'), choice('V', 'Vertical', 'TikTok Live Studio, Instagram'));
  const box = check('Centrar la vertical en una imagen 16:9', cam.box, (v) => { cam.set(cam.format, v); save(); draw(); });
  box.id = 'cam-box';
  const boxNote = h('p', { class: 'note' }, 'Actívalo si la otra aplicación recorta o estira la imagen vertical.');
  const info = h('div', { class: 'cam-info', id: 'cam-info' });
  const main = h('button', { class: 'accent', id: 'cam-go' });
  const guard = (fn) => async () => { working = true; draw(); try { await fn(); } catch (e) { toast(cleanError(e), true); } working = false; await refresh(); };
  const note = (...t) => h('p', { class: 'note' }, ...t);
  function draw() {
    for (const [k, p] of Object.entries(pics)) { p.b.classList.toggle('on', cam.format === k); p.b.setAttribute('aria-pressed', cam.format === k); }
    box.hidden = boxNote.hidden = cam.format !== 'V';
    main.disabled = working || !st || st.state === 'no'; main.classList.toggle('stop', cam.on);
    if (!st) return;
    if (cam.on) {
      main.textContent = 'Apagar cámara'; main.onclick = () => { cam.stop(); draw(); };
      info.replaceChildren(note('Encendida. En la otra aplicación elige la cámara ', h('b', {}, 'OBS Virtual Camera'), '. Si no aparece, cierra y abre esa aplicación. Si cambias de forma y se ve deformada, vuelve a elegir la cámara.'));
    } else if (st.state === 'lista') {
      main.textContent = 'Encender cámara'; main.onclick = guard(() => cam.start());
      info.replaceChildren(note('La cámara lleva solo la imagen del programa. El sonido se elige aparte en la otra aplicación.'));
    } else if (st.state === 'aprobar') {
      main.textContent = 'Abrir Ajustes del Sistema'; main.onclick = guard(() => desk.vcamApprove());
      info.replaceChildren(h('h3', {}, 'Falta tu permiso'), note(st.sequoia ? 'Ve a General → Ítems de inicio y extensiones → Extensiones de cámara y activa OBS.' : 'Ve a Privacidad y seguridad y pulsa Permitir junto al aviso de OBS.', ' Este paso solo se hace una vez.'));
    } else if (st.state === 'falta') {
      main.textContent = working || st.busy ? (st.progress != null ? `Descargando ${Math.round(st.progress * 100)}%` : 'Instalando…') : 'Instalar cámara virtual'; main.onclick = guard(() => desk.vcamInstall());
      const mac = navigator.platform.startsWith('Mac');
      info.replaceChildren(h('h3', {}, 'Prepárala una sola vez'), note(mac ? 'macOS solo acepta cámaras virtuales firmadas, así que Cabina usa la oficial de OBS Studio. ' : 'Cabina usa la cámara virtual oficial de OBS Studio. ', st.download ? 'Descargará OBS (unos 190 MB)' : 'Ya tienes OBS descargado', mac ? ', lo dejará en Aplicaciones y macOS te pedirá permiso.' : ' y Windows te pedirá permiso de administrador.', ' No tendrás que abrir OBS.'));
    } else { main.textContent = 'Encender cámara'; info.replaceChildren(note('La cámara virtual está disponible en Windows y Mac.')); }
  }
  async function refresh() { st = desk ? await desk.vcamStatus().catch(() => null) || { state: 'no' } : { state: 'no' }; draw(); }
  const close = openDialog('Cámara virtual', [shapes, box, boxNote, info], [h('button', { onclick: () => close() }, 'Cerrar'), main]);
  draw(); refresh();
  let n = 0;
  const timer = setInterval(() => {
    if (!shapes.isConnected || !shapes.closest('dialog').open) { clearInterval(timer); onClose(); return; }
    pics.H.ctx.drawImage(engine.program, 0, 0, 320, 180);
    const { width: w, height: hh } = engine.vertical;
    if (w > 10) { const cv = pics.V.ctx.canvas; const k = Math.round((180 * hh) / w); if (cv.height !== k) cv.height = k; pics.V.ctx.drawImage(engine.vertical, 0, 0, 180, k); }
    if (++n % 15 === 0 && (st?.state !== 'lista')) refresh();
  }, 66);
}
