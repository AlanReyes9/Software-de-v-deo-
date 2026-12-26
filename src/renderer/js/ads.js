// Publicidad y Auto TV: al terminar el tema en el aire, entra la lista de anuncios y después
// se vuelve a la lista original en el tema siguiente.
export class Ads {
  constructor(engine) {
    this.engine = engine;
    Object.assign(this, { listId: '', count: 1, every: 3, auto: false, armed: false, run: null, played: 0 });
  }
  get list() { const s = this.engine.get(this.listId); return s?.type === 'lista' && s.items.length ? s : null; }
  get current() { const s = this.engine.get(this.engine.airId); return s?.type === 'lista' ? s : null; }
  // Si el operador cambia de entrada a mano durante la pausa publicitaria, manda el operador.
  check() { if (this.run && this.engine.airId !== this.run.list.id) { this.run = null; this.engine.changed(); } }

  itemEnded(src) {
    if (this.run) {
      if (src !== this.run.list) return false;
      this.run.left -= 1;
      if (this.run.left > 0) return false;
      this.finish();
      return true;
    }
    if (src.id !== this.engine.airId || !this.list || src === this.list) return false;
    this.played += 1;
    if (!this.armed && !(this.auto && this.played >= this.every)) return false;
    this.launch(true);
    return true;
  }

  launch(ended = false) {
    const list = this.list;
    const back = this.engine.get(this.engine.airId);
    if (!list) { this.engine.notify('Elige primero una lista de publicidad con archivos'); return; }
    if (this.run || back === list) return;
    this.armed = false; this.played = 0;
    this.run = { list, back, left: this.count, resume: back?.type === 'lista' && (ended || back.playing) };
    if (ended) { back.want = false; back.load(back.index + 1); }
    this.engine.cut(list.id);
    list.play(); // también cuando la lista tiene desactivada la reproducción automática
  }

  finish() {
    const { list, back, resume } = this.run;
    this.run = null;
    if (this.engine.get(back?.id)) {
      this.engine.cut(back.id);
      if (resume) back.play();
    }
    list.want = false;
    list.load(list.index + 1); // la próxima pausa empieza en el anuncio siguiente
  }
  toJSON() { const { listId, count, every, auto } = this; return { listId, count, every, auto }; }
}
