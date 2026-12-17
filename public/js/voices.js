// Lecture des répliques : enregistrement d'un comédien, sinon voix générée, sinon (sur demande) voix de l'appareil.
import { api } from './api.js';
import { spokenText } from './parser.js';
import { speakingMs, words } from './follow.js';
import { lineKey, audioKey, genderOf } from './cast.js';

let waited = false;
async function systemVoice(g) {
  const all = () => speechSynthesis.getVoices();
  if (!all().length && !waited) { waited = true; await new Promise(r => { speechSynthesis.addEventListener('voiceschanged', r, { once: true }); setTimeout(r, 1500); }); }
  const fr = all().filter(v => /^fr/i.test(v.lang));
  const own = g === 'f' ? /hortense|julie|denise|am[ée]lie|audrey|marie|vivienne|female/i : /paul|thomas|nicolas|henri|claude|r[ée]m[iy]|\bmale/i;
  return fr.find(v => own.test(v.name)) || fr[0] || null;
}
const sentences = t => (t.match(/[^.!?…;]+[.!?…;]*\s*/g) || [t]).reduce((a, s) => {
  if (a.length && (a[a.length - 1] + s).length < 180) a[a.length - 1] += s; else a.push(s);
  return a;
}, []);

/** Qualité réduite : la voix de l'appareil. */
export async function speakSystem(text, voiceId, signal) {
  const synth = globalThis.speechSynthesis;
  if (!synth) throw new Error('Cet appareil n’a pas de voix de synthèse.');
  synth.cancel();
  const g = genderOf(voiceId), voice = await systemVoice(g);
  for (const part of sentences(text)) {
    if (signal?.aborted) return;
    await new Promise((res, rej) => {
      const u = new SpeechSynthesisUtterance(part.trim());
      u.lang = voice?.lang || 'fr-FR';
      if (voice) u.voice = voice;
      u.pitch = (g === 'f' ? 1.1 : 0.8) + (+voiceId[1] - 3) * 0.08;
      const done = () => { clearTimeout(guard); signal?.removeEventListener('abort', stop); res(); };
      const stop = () => { synth.cancel(); done(); };
      const guard = setTimeout(stop, speakingMs(part) * 2.5 + 4000); // certains navigateurs n'annoncent pas la fin
      u.onend = done;
      u.onerror = e => {
        if (signal?.aborted || e.error === 'interrupted' || e.error === 'canceled') return done();
        clearTimeout(guard);
        rej(new Error('La voix de l’appareil ne répond pas. Vérifier qu’une voix française est installée.'));
      };
      signal?.addEventListener('abort', stop, { once: true });
      globalThis.__voix = u; // évite que le navigateur oublie la phrase en cours
      synth.speak(u);
    });
  }
}

/** Bornes utiles d'un son, pour supprimer les blancs de début et de fin. */
export function trimBounds(samples, rate, threshold = 0.015) {
  let a = 0, b = samples.length - 1;
  while (a < b && Math.abs(samples[a]) < threshold) a++;
  while (b > a && Math.abs(samples[b]) < threshold) b--;
  if (a >= b) return { offset: 0, duration: samples.length / rate };
  const from = Math.max(0, a / rate - 0.06), to = Math.min(samples.length / rate, b / rate + 0.12);
  return { offset: from, duration: to - from };
}

/** Passage à souffler : fractions de la réplique entre le mot `said` et `count` mots plus loin. */
export function promptSpan(text, said, count) {
  const w = words(text), len = k => w.slice(0, k).reduce((s, x) => s + x.length + 1, 0), total = len(w.length) || 1;
  const a = Math.min(said, Math.max(0, w.length - 1)), b = Math.min(w.length, a + count);
  return { from: len(a) / total, to: len(b) / total, text: w.slice(a, b).join(' ') };
}

export class Player {
  constructor({ playId, audio, voices }) { this.playId = playId; this.voices = voices; this.cache = new Map(); this.reduced = false; this.setAudio(audio); }
  setAudio(list) { this.audio = new Map(list.map(a => [a.key, a.v])); }
  source(item) {
    const own = `voix/${lineKey(item)}`, made = audioKey(item, this.voices);
    return this.audio.has(own) ? own : this.audio.has(made) ? made : null;
  }
  voiceOf(item) { return this.voices[item.speakers[0]] || 'F1'; }
  unlock() { this.ctx ||= new AudioContext(); return this.ctx.resume(); }
  load(item) {
    const key = this.source(item);
    if (!key) return Promise.resolve(null);
    if (!this.cache.has(key)) {
      this.ctx ||= new AudioContext();
      const p = api.audio(this.playId, key, this.audio.get(key)).then(b => this.ctx.decodeAudioData(b))
        .then(buffer => ({ buffer, ...trimBounds(buffer.getChannelData(0), buffer.sampleRate) }))
        .catch(() => { this.cache.delete(key); return null; });
      this.cache.set(key, p);
      if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(key);
  }
  preload(items) { items.forEach(i => this.load(i)); }
  async sound(a, from, to, signal) {
    await this.unlock();
    await new Promise(res => {
      const s = this.ctx.createBufferSource();
      s.buffer = a.buffer; s.connect(this.ctx.destination);
      s.onended = res;
      signal?.addEventListener('abort', () => { try { s.stop(); } catch { /* déjà fini */ } res(); }, { once: true });
      const start = a.offset + a.duration * from;
      s.start(0, start, Math.min(a.offset + a.duration, a.offset + a.duration * to + 0.08) - start);
    });
  }
  async play(item, signal) {
    if (!/[\p{L}\p{N}]/u.test(spokenText(item.text))) return;
    const a = await this.load(item);
    if (signal?.aborted) return;
    if (a) return this.sound(a, 0, 1, signal);
    if (this.reduced) return speakSystem(spokenText(item.text), this.voiceOf(item), signal);
    throw Object.assign(new Error('Réplique sans voix.'), { missing: true });
  }
  async prompt(item, said, count, signal) {
    const span = promptSpan(item.text, said, count), a = await this.load(item);
    if (signal?.aborted) return;
    if (a) return this.sound(a, span.from, span.to, signal);
    return speakSystem(count === Infinity ? spokenText(item.text) : span.text, this.voiceOf(item), signal);
  }
  close() { globalThis.speechSynthesis?.cancel(); this.ctx?.close(); this.ctx = null; this.cache.clear(); }
}
