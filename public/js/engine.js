// Déroulé de la répétition. Ne connaît ni le navigateur ni l'affichage :
// la voix (player) et l'écoute (listener) lui sont fournies.
import { isMine } from './parser.js';

export class Rehearsal {
  /** items, roleId, player {play(item,signal), preload(items)}, listener {listen(item,{signal,onProgress})}, onState */
  constructor(o) {
    if (!o.roleId) throw new Error('Aucun rôle choisi.');
    Object.assign(this, { stageDelay: 700, gap: 120, onState() {} }, o);
    this.index = 0; this.status = 'arret'; this.run = 0; this.abort = null;
  }
  mine(item) { return isMine(item, this.roleId); }
  emit(status, extra = {}) { this.status = status; this.onState({ status, index: this.index, item: this.items[this.index], roleId: this.roleId, progress: 0, ...extra }); }
  stop() { this.run++; this.abort?.abort(); this.abort = null; }
  pause() { this.stop(); this.emit('pause'); }
  resume() { return this.start(this.index); }
  next() { return this.start(Math.min(this.index + 1, this.items.length)); }
  /** Revient à la réplique parlée précédente. */
  previous() {
    let i = this.index - 1;
    while (i > 0 && this.items[i].type !== 'replique') i--;
    return this.start(Math.max(0, i));
  }
  /** Souffle une partie de la réplique (ou toute), puis reprend l'écoute là où on en était. */
  async prompt(said, count) {
    if (this.status !== 'ecoute') return;
    this.stop();
    const run = this.run, abort = (this.abort = new AbortController()), item = this.items[this.index];
    this.emit('souffle', { progress: said });
    try { await this.player.prompt(item, said, count, abort.signal); } catch { /* pas de voix : le texte reste affiché */ }
    if (run === this.run) return this.start(this.index, said);
  }
  async start(index, said = 0) {
    this.stop();
    const run = this.run, live = () => run === this.run;
    this.index = index;
    while (live() && this.index < this.items.length) {
      const item = this.items[this.index], abort = (this.abort = new AbortController());
      const ahead = this.items.slice(this.index + 1, this.index + 16).filter(i => i.type === 'replique').slice(0, 6);
      this.player.preload(ahead);
      try {
        if (item.type !== 'replique') {
          this.emit('indication');
          await sleep(this.stageDelay, abort.signal);
        } else if (this.mine(item)) {
          this.emit('ecoute', { progress: said });
          await this.listener.listen(item, { said, signal: abort.signal, onProgress: p => live() && this.emit('ecoute', p) });
        } else {
          this.emit('partenaire');
          await this.player.play(item, abort.signal);
          const next = this.items[this.index + 1];
          await sleep(next && this.mine(next) ? 0 : this.gap, abort.signal);
        }
      } catch (e) {
        if (!live()) return;
        this.stop();
        this.emit(e.missing ? 'manque' : 'pause', { error: e.message });
        return;
      }
      if (!live()) return;
      this.index++;
      said = 0;
    }
    if (live()) this.emit('fin');
  }
}

export const sleep = (ms, signal) => new Promise(res => {
  if (signal?.aborted || ms <= 0) return res();
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
});
