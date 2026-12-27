// Elección y ajuste de los sets virtuales. Comparte el editor de recuadros con las pantallas divididas.
import { h, field, check, select } from './dom.js';
import { icon } from './icons.js';
import { pickFiles } from './dialogs.js';
import { splitDialog } from './division-ui.js';
import { MAX_SHOTS, SETS, SPEEDS, cleanShot, fillSet } from './sets.js';

const gallery = (onPick) => h('div', { class: 'gallery titles' }, Object.entries(SETS).map(([k, d]) => h('button', { 'data-set': k, onclick: () => onPick(k) },
  k === 'propio' ? h('span', { class: 'mini own' }, icon('folder')) : h('img', { src: `/sets/${k}-mini.webp`, alt: '' }), d.name)));

export function setPicker(engine, close) {
  return [h('p', { class: 'note' }, 'Un estudio en 3D para quien graba delante de una tela verde o azul. Tus cámaras se colocan detrás de la mesa y el resto, en las pantallas del plató.'), gallery(async (set) => {
    close();
    setDialog(engine, await engine.add({ type: 'set', name: `Set ${SETS[set].name}`.slice(0, 60), set, split: { boxes: fillSet(set, engine.sources) } }));
  })];
}

export function setDialog(engine, s) {
  const touch = () => engine.changed(); let sel = s.shot;
  const shots = h('div', { class: 'f' }); const own = h('div', { class: 'two' });
  const drawOwn = () => {
    own.hidden = s.set !== 'propio';
    const pick = (k, label) => h('button', { 'data-own': k, onclick: async () => { const [f] = await pickFiles('image', false); if (f) { s[k] = f.path; if (k === 'front') front.firstChild.checked = s.desk = true; s.load(); touch(); drawOwn(); } } }, icon('folder'), s[k] ? `Cambiar ${label}` : `Elegir ${label}`);
    own.replaceChildren(pick('back', 'el fondo'), pick('front', 'lo de delante (PNG)'));
  };
  const drawShots = () => {
    sel = Math.min(sel, s.shots.length - 1); const k = s.shots[sel];
    const put = (o) => { Object.assign(k, cleanShot({ ...k, ...o })); if (s.shot === sel && !s.move) s.cam = { ...k }; };
    const slide = (n, label, min, max, step) => field(label, h('input', { type: 'range', min, max, step, value: k[n], 'data-cam': n, oninput: (e) => put({ [n]: Number(e.target.value) }), onchange: touch }));
    shots.replaceChildren(h('div', { class: 'row chips' }, s.shots.map((x, i) => h('button', { class: i === sel ? 'on' : '', onclick: () => { sel = i; s.go(i); drawShots(); } }, x.name)),
      s.shots.length < MAX_SHOTS && h('button', { id: 'shot-add', onclick: () => { s.shots.push(cleanShot({ ...k, name: `Plano ${s.shots.length + 1}` })); sel = s.shots.length - 1; s.go(sel, 'corte'); drawShots(); } }, icon('plus'), 'Plano')),
    h('div', { class: 'two' }, field('Nombre del plano', h('input', { value: k.name, maxLength: 20, oninput: (e) => { k.name = e.target.value || 'Plano'; touch(); }, onchange: drawShots })), slide('z', 'Acercar', 1, 5, 0.05)),
    h('div', { class: 'two' }, slide('x', 'Izquierda a derecha', 0, 100, 0.5), slide('y', 'Arriba a abajo', 0, 100, 0.5)),
    h('div', { class: 'two' }, field('Movimiento entre planos', select(Object.entries(SPEEDS).map(([v, [n]]) => [v, n]), s.speed, (v) => { s.speed = v; touch(); })),
      h('button', { class: 'low', disabled: s.shots.length < 2, onclick: () => { s.shots.splice(sel, 1); s.go(Math.max(0, sel - 1), 'corte'); sel = s.shot; drawShots(); } }, 'Quitar este plano')));
  };
  const front = check('Mostrar la mesa o la imagen de delante', s.desk, (v) => { s.desk = v; touch(); });
  drawOwn(); drawShots();
  splitDialog(engine, s, {
    title: 'Set virtual', over: true,
    left: (redraw) => [h('h3', {}, 'Planos de cámara'), shots, h('h3', {}, 'Plató'), gallery((k) => { s.use(k); front.firstChild.checked = s.desk; sel = 0; drawOwn(); drawShots(); redraw(); touch(); }), own, front],
    right: () => [],
    render: (ctx) => {
      s.render(ctx, 960, 540, { x: 50, y: 50, z: 1 });
      // Lo que ve la cámara en el plano elegido.
      const k = s.shots[sel]; if (!k || k.z <= 1.001) return;
      const w = 960 / k.z; const hh = 540 / k.z; const x = (k.x / 100) * 960 - w / 2; const y = (k.y / 100) * 540 - hh / 2;
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.rect(0, 0, 960, 540); ctx.rect(x, y, w, hh); ctx.fill('evenodd'); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, hh); ctx.restore();
    }
  });
}
