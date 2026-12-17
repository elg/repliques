// Écoute du comédien : reconnaissance vocale si elle existe, sinon volume du micro, sinon toucher.
import { LineFollower, SilenceFollower, speakingMs, words } from './follow.js';

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const canRecognize = !!Recognition;
const ANDROID = /Android/i.test(navigator.userAgent);
const DENIED = 'Micro non autorisé : appuyer sur « Suivant » à la fin de chaque réplique.';

export class Listener {
  constructor({ mode = 'auto', device = '', onNotice = () => {} } = {}) {
    this.device = device;
    this.mode = mode === 'auto' ? (canRecognize ? 'voix' : 'silence') : mode;
    if (this.mode === 'voix' && !canRecognize) this.mode = 'silence';
    this.onNotice = onNotice;
    this.levels = [];
  }
  /** Demande le micro une fois, au lancement, pour que le refus éventuel soit visible tout de suite. */
  async prepare() {
    if (this.mode === 'toucher') return;
    try {
      if (this.mode === 'silence' || !ANDROID) { await this.openMic(); await this.ctx.resume(); return; }
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach(t => t.stop()); // la reconnaissance ouvre ensuite le micro elle-même
    } catch { this.mode = 'toucher'; this.onNotice(DENIED); }
  }
  async listen(item, { signal, onProgress, said = 0 }) {
    if (this.mode === 'voix' && await this.byVoice(item, signal, onProgress, said)) return;
    if (signal.aborted) return;
    if (this.mode === 'silence' && await this.bySilence(item, signal, onProgress, said)) return;
    if (!signal.aborted) await new Promise(r => signal.addEventListener('abort', r, { once: true }));
  }

  /** Micros disponibles, et celui qui est utilisé. */
  async mics() {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId));
    return { all, current: this.stream?.getAudioTracks()[0]?.getSettings().deviceId, name: this.stream?.getAudioTracks()[0]?.label || '' };
  }
  async useMic(device) { this.device = device; this.close(); this.levels.length = 0; await this.openMic(); await this.ctx.resume(); }

  // Renvoie true si la réplique est finie (ou interrompue), false s'il faut changer de mode.
  byVoice(item, signal, onProgress, said) {
    return new Promise(resolve => {
      const f = new LineFollower(item.text, said);
      let opened = Date.now(), spoke = false;
      let committed = '', session = '', rec = null, over = false, quick = 0, startedAt = 0, retry = 0, timer = 0;
      const finish = v => {
        if (over) return;
        over = true; stopLevel(); clearInterval(timer); clearTimeout(retry);
        if (rec) { rec.onend = rec.onresult = rec.onerror = null; try { rec.abort(); } catch { /* déjà arrêté */ } }
        resolve(v);
      };
      // Sur ordinateur, on mesure aussi le volume : voyant du micro, et secours si les mots ne viennent pas.
      const vol = new SilenceFollower(item.text, said / (words(item.text).length || 1), this.levels);
      const stopLevel = this.analyser && !ANDROID ? this.watchLevel(level => { vol.update(level, Date.now()); onProgress({ progress: f.state.reached, level, speaking: vol.loud > 0 }); }) : () => {};
      const give = (mode, msg) => { this.mode = mode; this.onNotice(msg); finish(false); };
      const begin = () => {
        if (over) return;
        rec = new Recognition();
        rec.lang = 'fr-FR'; rec.interimResults = true; rec.maxAlternatives = 1;
        rec.continuous = !ANDROID; // sur Android, le mode continu répète les mêmes mots
        startedAt = Date.now();
        rec.onresult = e => {
          this.deaf = 0;
          session = Array.from(e.results, r => r[0].transcript).join(' ');
          const heard = `${committed} ${session}`.trim();
          onProgress({ progress: f.update(heard, Date.now()).reached, heard });
        };
        rec.onspeechstart = () => { spoke = true; };
        rec.onerror = e => {
          if (['not-allowed', 'audio-capture'].includes(e.error)) give('toucher', DENIED);
          else if (['network', 'language-not-supported', 'service-not-allowed'].includes(e.error)) give('silence', 'Reconnaissance vocale indisponible : l’appli se base sur le silence.');
        };
        rec.onend = () => {
          if (over) return;
          committed = `${committed} ${session}`.trim(); session = '';
          quick = Date.now() - startedAt < 400 ? quick + 1 : 0;
          if (quick > 5) return give('silence', 'Reconnaissance vocale instable : l’appli se base sur le silence.');
          retry = setTimeout(begin, quick ? 250 : 20);
        };
        const track = this.stream?.getAudioTracks()[0];
        try {
          // Sans cette précision, Chrome écoute le micro par défaut du système, parfois muet.
          if (track?.readyState === 'live' && !ANDROID) try { rec.start(track); return; } catch (e) { if (e.name === 'InvalidStateError') throw e; }
          rec.start();
        } catch { retry = setTimeout(begin, 250); }
      };
      if (signal.aborted) return finish(true);
      signal.addEventListener('abort', () => finish(true), { once: true });
      const patience = speakingMs(item.text) * 1.5 + 7000;
      timer = setInterval(() => {
        const now = Date.now();
        if (f.finished(now)) return finish(true);
        // Une voix a duré le temps de la réplique, mais aucun mot n'est arrivé : on enchaîne quand même.
        // Dès que des mots arrivent, eux seuls décident : dire autre chose ne fait pas avancer.
        if (!f.heard && vol.finished(now - 1500)) {
          if ((this.deaf = (this.deaf || 0) + 1) >= 2) return give('silence', 'La reconnaissance vocale ne répond pas : l’appli se base maintenant sur le silence.');
          return finish(true);
        }
        // Une voix mais aucun mot, plusieurs fois de suite : la reconnaissance ne marche pas ici.
        // Sans voix détectée, c'est peut-être un trou de mémoire : on attend plus longtemps avant de conclure.
        if (!f.heard && (ANDROID || spoke) && Date.now() - opened > patience) {
          opened = Infinity;
          this.deaf = (this.deaf || 0) + (spoke ? 1 : 0.5);
          if (this.deaf >= 1) give('silence', 'La reconnaissance vocale n’entend rien : l’appli se base maintenant sur le silence.');
        }
      }, 50);
      begin();
    });
  }

  async openMic() {
    if (this.stream?.active) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(this.device ? { deviceId: { ideal: this.device } } : {}), echoCancellation: true, noiseSuppression: false, autoGainControl: true } });
    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    // On ne garde que la bande de la voix : ni ronflement, ni souffle.
    const low = this.ctx.createBiquadFilter(), high = this.ctx.createBiquadFilter();
    low.type = 'highpass'; low.frequency.value = 150;
    high.type = 'lowpass'; high.frequency.value = 4000;
    this.ctx.createMediaStreamSource(this.stream).connect(low).connect(high).connect(this.analyser);
  }
  async bySilence(item, signal, onProgress, said) {
    try { await this.openMic(); await this.ctx.resume(); } catch {
      this.mode = 'toucher';
      this.onNotice(DENIED);
      return false;
    }
    const f = new SilenceFollower(item.text, said / (words(item.text).length || 1), this.levels);
    return new Promise(resolve => {
      let stop = () => {};
      const end = () => { stop(); resolve(true); };
      if (signal.aborted) return end();
      signal.addEventListener('abort', end, { once: true });
      stop = this.watchLevel(level => {
        f.update(level, Date.now());
        onProgress({ progress: said, ratio: f.ratio(), level, speaking: f.loud > 0 });
        if (f.finished(Date.now())) end();
      });
    });
  }
  /** Mesure le volume toutes les 50 ms. */
  watchLevel(fn) {
    const data = new Float32Array(this.analyser.fftSize);
    const t = setInterval(() => {
      if (!this.analyser) return;
      this.analyser.getFloatTimeDomainData(data);
      let s = 0; for (const x of data) s += x * x;
      fn(Math.sqrt(s / data.length));
    }, 50);
    return () => clearInterval(t);
  }
  close() { this.stream?.getTracks().forEach(t => t.stop()); this.ctx?.close(); this.stream = this.ctx = this.analyser = null; }
}
