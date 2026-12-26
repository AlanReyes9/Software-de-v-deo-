// Plugins nativos de OBS: instalación y manejo del motor.
import { h, field, select, openDialog, toast, cleanError } from './dom.js';

const desk = window.cabina;
const NAMES = {
  dshow_input: 'Cámara o capturadora', av_capture_input: 'Cámara', av_capture_input_v2: 'Cámara', 'macos-avcapture': 'Cámara', 'macos-avcapture-fast': 'Capturadora', v4l2_input: 'Cámara',
  monitor_capture: 'Pantalla', window_capture: 'Ventana', game_capture: 'Juego', screen_capture: 'Pantalla o ventana', display_capture: 'Pantalla', xshm_input: 'Pantalla', xcomposite_input: 'Ventana', 'pipewire-screen-capture-source': 'Pantalla (PipeWire)', 'pipewire-camera-source': 'Cámara (PipeWire)',
  image_source: 'Imagen', slideshow: 'Pase de imágenes', color_source: 'Color', ffmpeg_source: 'Vídeo o música', vlc_source: 'Vídeo VLC', browser_source: 'Navegador', text_gdiplus: 'Texto', text_ft2_source: 'Texto', scene: 'Escena', group: 'Grupo',
  wasapi_input_capture: 'Micrófono', wasapi_output_capture: 'Sonido del equipo', wasapi_process_output_capture: 'Sonido de un programa', coreaudio_input_capture: 'Micrófono', coreaudio_output_capture: 'Sonido del equipo', sck_audio_capture: 'Sonido del equipo', pulse_input_capture: 'Micrófono', pulse_output_capture: 'Sonido del equipo', alsa_input_capture: 'Micrófono (ALSA)', jack_output_capture: 'JACK', 'decklink-input': 'Blackmagic DeckLink', 'syphon-input': 'Syphon',
  mask_filter: 'Máscara', crop_filter: 'Recortar', gain_filter: 'Ganancia', basic_eq_filter: 'Ecualizador', color_filter: 'Corrección de color', hdr_tonemap_filter: 'HDR', scale_filter: 'Escalar', scroll_filter: 'Desplazar', gpu_delay: 'Retardo de imagen', color_key_filter: 'Clave de color', clut_filter: 'LUT', sharpness_filter: 'Nitidez', chroma_key_filter: 'Croma (fondo verde)', async_delay_filter: 'Retardo', luma_key_filter: 'Clave de luminancia', noise_suppress_filter: 'Reducción de ruido', invert_polarity_filter: 'Invertir polaridad', noise_gate_filter: 'Puerta de ruido', compressor_filter: 'Compresor', limiter_filter: 'Limitador', expander_filter: 'Expansor', upward_compressor_filter: 'Compresor ascendente', nvidia_audiofx_filter: 'NVIDIA audio', nv_greenscreen_filter: 'NVIDIA fondo', nvidia_blur_filter: 'NVIDIA desenfoque', nvidia_background_blur_filter: 'NVIDIA desenfoque de fondo', vst_filter: 'VST 2'
};
const known = (k) => NAMES[k] || NAMES[k.replace(/_v\d+$/, '')];
const pretty = (k) => known(k) || k.replace(/[-_]+/g, ' ').replace(/ (source|filter)$| v\d+$/g, '').replace(/^./, (c) => c.toUpperCase());
// Primero lo que aportan los plugins instalados: es lo que se viene a buscar.
const options = (kinds) => [...kinds].map((k) => [k, known(k) ? pretty(k) : `Plugin: ${pretty(k)}`]).sort((a, b) => !!known(a[0]) - !!known(b[0]) || a[1].localeCompare(b[1]));
const run = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(cleanError(e), true); return null; } };

export async function obsDialog(engine) {
  if (!desk) { toast('Los plugins de OBS requieren la aplicación de escritorio.', true); return; }
  const root = h('div', { class: 'f', id: 'obs' });
  const source = () => engine.sources.find((s) => s.type === 'motor');
  let busy = ''; let shown = ''; let st;
  const act = (label, fn) => run(async () => {
    if (busy) return;
    busy = label; await refresh();
    try { await fn(); } finally { busy = ''; await refresh(true); }
  });
  const install = act('Instalando plugin…', async () => {
    const r = await desk.obsInstall();
    if (!r) return;
    if (r.failed?.length) toast(`OBS no pudo cargar ${r.failed.join(', ')}. Puede ser para otra versión de OBS (el motor es ${st.version}) o le faltan archivos: prueba con el .zip completo.`, true);
    else toast(`Plugin instalado: ${r.names.join(', ')}${r.warning ? `. ${r.warning}` : ''}`);
    if (!source()) await engine.add({ type: 'motor', name: 'Plugins de OBS' });
  });
  const importAll = act('Importando…', async () => { const r = await desk.obsImport(); toast(r.names.length ? `Plugins importados: ${r.names.join(', ')}` : 'No hay plugins añadidos en tu OBS'); });
  const edit = (...a) => run(async () => { await desk.obsEdit(...a); await refresh(true); });

  async function refresh(force) {
    if (!root.isConnected && shown) return;
    st = await desk.obsStatus();
    const content = st.state === 'activo' && !busy ? await desk.obsContent().catch(() => null) : null;
    const key = JSON.stringify([st, content, busy, !!source()]);
    if ((key === shown && !force) || root.contains(document.activeElement) && document.activeElement.tagName === 'SELECT' && !force) return;
    shown = key;
    const dll = st.platform === 'darwin' ? '.pkg, .zip o .plugin' : '.dll o .zip';
    const out = [];
    if (!st.supported) out.push(h('p', { class: 'note bad' }, 'El motor OBS solo está disponible para Windows y Mac Intel.'));
    else if (!st.installed) {
      out.push(h('p', { class: 'note' }, `Para ejecutar plugins de OBS, Cabina usa el motor oficial de OBS Studio en segundo plano. Se descarga una sola vez (${Math.round(st.size / 1e6)} MB) y no toca el OBS que ya tengas instalado.`),
        st.progress === null ? h('button', { class: 'accent', id: 'obs-setup', onclick: act('Preparando el motor…', () => desk.obsSetup()) }, 'Descargar motor OBS')
          : h('label', { class: 'f' }, h('span', {}, st.progress < 0.95 ? `Descargando… ${Math.round(st.progress * 100)} %` : 'Descomprimiendo…'), h('progress', { max: 1, value: st.progress })));
    } else {
      out.push(h('div', { class: 'items' }, st.plugins.length ? st.plugins.map((p) => h('div', {}, h('span', {}, p.name), p.loaded === false && h('small', { class: 'note bad' }, 'No compatible'), p.loaded && h('small', { class: 'note' }, 'Cargado'), h('button', { disabled: !!busy, onclick: act('Quitando plugin…', () => desk.obsRemove(p.name)) }, 'Quitar'))) : h('div', {}, h('span', {}, 'Todavía no hay plugins instalados'))),
        h('div', { class: 'two' }, h('button', { class: 'accent', id: 'obs-install', disabled: !!busy, onclick: install }, `Instalar plugin (${dll})…`), h('button', { disabled: !!busy, onclick: importAll }, 'Importar de mi OBS')),
        h('p', { class: 'note' }, 'Un plugin es un programa con acceso a tu equipo: instala solo los que vengan de su página oficial.'));
      if (busy) out.push(h('p', { class: 'note' }, busy));
      else if (!source()) out.push(h('button', { id: 'obs-start', onclick: act('Iniciando el motor…', () => engine.add({ type: 'motor', name: 'Plugins de OBS' })) }, 'Añadir los plugins como entrada'));
      else if (st.state === 'error') out.push(h('p', { class: 'note bad' }, st.error), h('button', { onclick: act('Iniciando el motor…', () => desk.obsRestart(false)) }, 'Volver a iniciar'));
      else if (!content) out.push(h('p', { class: 'note' }, 'Iniciando el motor…'));
      else {
        const target = h('select', { id: 'obs-target' }, content.items.map((i) => h('option', { value: i.name }, i.name)));
        const kind = select(options(content.inputs.filter((k) => !['scene', 'group'].includes(k))), '', () => {}); kind.id = 'obs-kind'; kind.selectedIndex = 0;
        const filter = select(options(content.filters), '', () => {}); filter.id = 'obs-filter'; filter.selectedIndex = 0;
        out.push(h('h3', {}, 'Qué se ve en la entrada'),
          h('div', { class: 'items' }, content.items.length ? content.items.map((i) => h('div', {},
            h('input', { type: 'checkbox', checked: i.on, 'aria-label': `Mostrar ${i.name}`, onchange: edit('show', { id: i.id, on: !i.on }) }),
            h('span', { title: i.filters.join(', ') }, i.name, i.filters.length ? h('small', { class: 'note' }, `  ${i.filters.join(', ')}`) : null),
            h('button', { onclick: edit('properties', { source: i.name }) }, 'Ajustar'), h('button', { onclick: edit('filters', { source: i.name }) }, 'Filtros'), h('button', { title: 'Ajustar al cuadro', onclick: edit('fill', { source: i.name }) }, 'Llenar'), h('button', { 'aria-label': `Quitar ${i.name}`, onclick: edit('remove', { source: i.name }) }, '✕'))) : h('div', {}, h('span', {}, 'Vacío: añade una fuente aquí abajo'))),
          h('div', { class: 'two' }, field('Añadir fuente', kind), h('button', { class: 'low', id: 'obs-add', onclick: run(async () => { await desk.obsEdit('add', { kind: kind.value, name: pretty(kind.value) }); await refresh(true); }) }, 'Añadir')),
          content.items.length ? h('div', { class: 'two' }, field('Filtro o efecto', filter), field('Aplicar a', target)) : null,
          content.items.length ? h('button', { id: 'obs-addf', onclick: run(async () => { await desk.obsEdit('filter', { kind: filter.value, name: pretty(filter.value), source: target.value }); await refresh(true); }) }, 'Añadir filtro') : null,
          h('p', { class: 'note' }, 'Los ajustes se abren en una ventana de OBS. Algunos plugins solo se manejan desde su ventana principal:'),
          h('button', { onclick: act('Abriendo OBS…', () => desk.obsRestart(true)) }, 'Abrir la ventana completa de OBS'));
      }
    }
    root.replaceChildren(...out.filter(Boolean));
  }
  await refresh(true);
  const close = openDialog('Plugins de OBS', root, [h('button', { class: 'accent', onclick: () => close() }, 'Listo')]);
  const timer = setInterval(() => { if (!root.isConnected || !root.closest('dialog').open) clearInterval(timer); else refresh().catch(() => {}); }, 1000);
}
