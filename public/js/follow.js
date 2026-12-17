// Décide quand une réplique est terminée. Fonctions pures, temps passé en paramètre.
import { stripAccents, spokenText } from './parser.js';

const DIGITS = ['zero', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];

export const words = t => stripAccents(spokenText(t)).toLowerCase()
  .replace(/\b(\d{1,2})\b/g, (m, d) => DIGITS[+d] || m)
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

// Les terminaisons muettes ne s'entendent pas : « entend / entends / entendent ».
const sound = w => w.length < 4 ? w : w.replace(/^(.{3,}?)(?:ent|er|ez|e|s|t|x|d)+$/, '$1').replace(/ph/g, 'f').replace(/(.)\1/g, '$1');

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
export function sameWord(a, b) {
  if (a === b) return true;
  const x = sound(a), y = sound(b);
  if (x === y) return true;
  const n = Math.min(x.length, y.length);
  return n >= 4 && Math.abs(x.length - y.length) <= 2 && distance(x, y) <= (n >= 7 ? 2 : 1);
}

/** Aligne ce qui est entendu sur le texte attendu. */
export function align(expected, heard) {
  const E = expected.length, H = heard.length;
  const t = Array.from({ length: E + 1 }, () => new Uint16Array(H + 1));
  for (let i = 1; i <= E; i++) for (let j = 1; j <= H; j++)
    t[i][j] = Math.max(t[i - 1][j], t[i][j - 1], t[i - 1][j - 1] + (sameWord(expected[i - 1], heard[j - 1]) ? 1 : 0));
  const hit = new Array(E).fill(false);
  let i = E, j = H;
  while (i && j) {
    if (t[i][j] === t[i - 1][j]) i--;
    else if (t[i][j] === t[i][j - 1]) j--;
    else { hit[i - 1] = true; i--; j--; }
  }
  // Position atteinte : un mot isolé loin devant (« de », « non ») ne suffit pas.
  let reached = 0;
  for (let k = 0; k < E; k++) if (hit[k] && (E < 3 || k - reached <= 2 || hit[k - 1] || hit[k - 2])) reached = k + 1;
  const tail = Math.min(4, E);
  return { coverage: E ? t[E][H] / E : 1, reached, last: !!hit[E - 1], tail: tail ? hit.slice(-tail).filter(Boolean).length / tail : 1 };
}

/** Suivi par reconnaissance vocale : derniers mots du texte + court silence. */
export class LineFollower {
  /** `said` : nombre de mots déjà dits ou soufflés avant de reprendre l'écoute. */
  constructor(text, said = 0) {
    this.expected = words(text); this.before = this.expected.slice(0, said); this.heard = ''; this.count = 0; this.changedAt = null;
    this.state = align(this.expected, this.before);
  }
  update(transcript, now) {
    const h = words(transcript);
    if (h.join(' ') === this.heard) return this.state;
    this.heard = h.join(' ');
    this.changedAt = now;
    this.count = this.before.length + h.length;
    this.state = align(this.expected, [...this.before, ...h]);
    return this.state;
  }
  /** Silence exigé en ms avant d'enchaîner, ou Infinity si la réplique n'est pas finie. */
  wait() {
    const { coverage, last, tail } = this.state, n = this.expected.length;
    if (!n) return 0;
    if (!this.heard) return Infinity;
    // Très court : c'est le dernier mot entendu qui compte, même après un faux départ.
    if (n <= 2) return last && sameWord(this.expected[n - 1], this.heard.split(' ').at(-1)) ? 350 : this.count <= n ? 1400 : Infinity; // mot court souvent mal reconnu
    if (last && tail >= 0.5 && coverage >= 0.5) return 350;
    if (tail >= 0.5 && coverage >= 0.6) return n >= 6 ? 900 : 2500; // court : un mot manquant pèse lourd
    if (last && coverage >= 0.4) return 1500;
    // Mal reconnu, mais assez de mots ont été dits : on ne bloque pas le comédien.
    if (this.count >= n * 0.75 && this.count <= n * 1.5 && coverage >= 0.45) return 1800;
    return Infinity;
  }
  finished(now) { return !this.expected.length || (this.changedAt !== null && now - this.changedAt >= this.wait()); }
}

export const speakingMs = t => Math.max(500, spokenText(t).length * 62);

/** Suivi sans reconnaissance (Firefox) : durée attendue + silence. Le seuil s'adapte au bruit de la pièce. */
export class SilenceFollower {
  /** `recent` : derniers niveaux du micro, partagés d'une réplique à l'autre pour connaître le bruit de la pièce. */
  constructor(text, saidRatio = 0, recent = []) { this.expectedMs = Math.max(350, speakingMs(text) * (1 - saidRatio)); this.recent = recent; this.startedAt = null; this.voiceAt = null; this.voiced = 0; this.prev = null; this.loud = 0; }
  threshold() {
    if (this.recent.length < 4) return 0.01;
    const s = [...this.recent].sort((a, b) => a - b), floor = s[Math.floor(s.length * 0.1)], peak = s[Math.floor(s.length * 0.95)];
    return Math.max(floor * 1.6 + 0.002, floor + 0.2 * (peak - floor)); // entre le bruit de fond et la voix, quel que soit le volume
  }
  update(level, now) {
    const dt = this.prev === null ? 0 : Math.min(200, now - this.prev);
    this.prev = now;
    const speaking = level > this.threshold();
    this.recent.push(level);
    if (this.recent.length > 160) this.recent.shift();
    if (!speaking) {
      this.loud = 0;
      if (this.voiceAt !== null && now - this.voiceAt < 250) this.voiced += dt; // creux entre deux syllabes
      return;
    }
    this.loud += dt;
    this.voiced += dt;
    if (this.loud < 80) return; // un claquement n'est pas une voix
    if (this.startedAt === null) this.startedAt = now;
    this.voiceAt = now;
  }
  ratio() { return Math.min(1, this.voiced / (this.expectedMs * 0.75)); }
  wait() {
    const r = this.ratio();
    if (this.startedAt === null || r < 0.35) return Infinity;
    return r >= 0.9 ? 700 : r >= 0.7 ? 1100 : r >= 0.5 ? 1800 : 2800;
  }
  finished(now) { return this.voiceAt !== null && now - this.voiceAt >= this.wait(); }
}
