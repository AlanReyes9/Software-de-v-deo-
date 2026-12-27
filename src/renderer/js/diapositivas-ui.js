// Ajustes de una presentación: todas las diapositivas en pequeño para ir a cualquiera de ellas.
import { h, field } from './dom.js';
import { pickFiles } from './dialogs.js';
import { drawPage } from './diapositivas.js';

export function slideGrid(s, run) {
  const grid = h('div', { class: 'gallery titles slides' }); const note = h('p', { class: 'note', role: 'status' }); const root = h('div', { class: 'f' });
  let shown = null;
  const fill = async (doc) => {
    const list = Array.from({ length: s.count }, (_, i) => h('button', { 'data-slide': i, onclick: () => s.jump(i) }, h('canvas', { width: 240, height: 135 }), String(i + 1)));
    grid.replaceChildren(...list);
    for (const [i, b] of list.entries()) {
      if (!root.isConnected || s.doc !== doc) return;
      try { const c = await drawPage(doc, i, 240, 135); b.firstChild.width = c.width; b.firstChild.height = c.height; b.firstChild.getContext('2d').drawImage(c, 0, 0); } catch { /* diapositiva dañada */ }
    }
  };
  const draw = () => {
    if (s.doc !== shown) { shown = s.doc; if (s.doc) fill(s.doc); else grid.replaceChildren(); }
    note.textContent = s.error || (s.doc ? `${s.count} diapositivas. Con Av Pág y Re Pág, o con un mando de presentaciones, pasas a la siguiente o a la anterior.` : s.status);
    note.classList.toggle('bad', !!s.error);
    [...grid.children].forEach((b, i) => b.classList.toggle('on', i === s.index));
  };
  const change = run(async () => { const [f] = await pickFiles('slides', false); if (f) { Object.assign(s, { path: f.path, url: f.url || '', name: f.name, index: 0 }); await s.start(); s.engine.changed(); } });
  root.append(note, grid, h('div', { class: 'two' }, h('button', { onclick: run(async () => { await s.start(true); s.engine.changed(); }) }, 'Volver a leer el archivo'), h('button', { onclick: change }, 'Cambiar presentación')),
    field('Fundido entre diapositivas (milésimas de segundo)', h('input', { type: 'number', min: 0, max: 3000, step: 100, value: s.fade, onchange: (e) => { s.fade = Math.min(3000, Math.max(0, Number(e.target.value) || 0)); e.target.value = s.fade; s.engine.changed(); } })));
  setTimeout(() => { draw(); const t = setInterval(() => { if (root.isConnected) draw(); else clearInterval(t); }, 200); });
  return root;
}
