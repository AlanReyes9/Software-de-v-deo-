// Los cuatro botones de transición y la cortinilla.
import { h, field, select, openDialog } from './dom.js';
import { TRANSITIONS } from './transitions.js';

export function transitionsDialog(engine) {
  const touch = () => engine.changed(); const st = engine.stinger;
  const rows = engine.keys.map((k, i) => h('div', { class: 'two' },
    field(i ? `Botón ${i + 1}` : 'Botón 1, palanca e Intro', select(Object.entries(TRANSITIONS), k.type, (v) => { k.type = v; touch(); })),
    field('Duración (segundos)', h('input', { type: 'number', min: 0.1, max: 20, step: 0.1, value: k.ms / 1000, oninput: (e) => { const v = Number(e.target.value); if (v >= 0.05 && v <= 20) { k.ms = Math.round(v * 1000); touch(); } } }))));
  const cover = engine.sources.filter((s) => ['lista', 'web', 'imagen', 'rotulo'].includes(s.type));
  openDialog('Transiciones', [
    h('p', { class: 'note' }, '«Fusión» mueve cada imagen de su sitio en una escena a su sitio en la otra. Es la que amplía un recuadro de una pantalla dividida hasta llenar el programa.'), ...rows,
    h('h3', {}, 'Cortinilla'), h('p', { class: 'note' }, 'Un vídeo con transparencia (WebM) o una animación tapa el cambio. Sin vídeo se usa una cortinilla de bandas con tu color.'),
    h('div', { class: 'three' }, field('Entrada que tapa el cambio', select([['', 'Bandas de color'], ...cover.map((s) => [s.id, s.name])], st.src, (v) => { st.src = v; touch(); })),
      field('Color de las bandas', h('input', { type: 'color', value: st.color, oninput: (e) => { st.color = e.target.value; }, onchange: touch })),
      field('Cambio de escena en el (%)', h('input', { type: 'number', min: 5, max: 95, value: st.cut, oninput: (e) => { const v = Number(e.target.value); if (v >= 5 && v <= 95) { st.cut = v; touch(); } } })))
  ]);
}
