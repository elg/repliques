// Distribution des voix. Partagé par l'application et le serveur : même calcul des deux côtés.
import { parsePlay, spokenText, stripAccents } from './parser.js';
import { FEMININS, MASCULINS } from './prenoms.js';

/** Identifiant stable d'une réplique : même rôle, même texte, même audio. */
export function lineKey(item) {
  const s = item.speakers.join('+') + '|' + spokenText(item.text);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(36).padStart(7, '0') + (a >>> 0).toString(36).padStart(7, '0');
}

const F = new Set((FEMININS + ' femme fille mme mlle madame mademoiselle la une soeur dame servante reine princesse comtesse duchesse mamie maman infirmiere serveuse voisine actrice').split(' '));
const M = new Set((MASCULINS + ' homme garcon monsieur m mr le un pere frere maitre oncle prince comte duc juge garde gendarme notaire docteur capitaine pretre roi papi papa commissaire concierge narrateur valet alceste oreste oronte philinte clitandre leandre valere geronte argante silvestre sganarelle').split(' '));
const SKIP = new Set(['voix', 'de', 'du', 'd', 'des', 'jeune', 'vieux', 'vieille', 'petit', 'petite', 'grand', 'grande', 'off', 'l']);
export function guessGender(name) {
  const ws = stripAccents(name).toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const w = ws.find(x => !SKIP.has(x)) || ws[0] || '';
  if (F.has(w)) return 'f';
  if (M.has(w)) return 'm';
  return /[ea]$/.test(w) ? 'f' : 'm';
}

const POOL = { f: ['F1', 'F2', 'F3', 'F4', 'F5'], m: ['M1', 'M2', 'M3', 'M4', 'M5'] };
const VARIANTS = ['', 'b', 'c']; // au-delà de cinq rôles du même sexe : timbre un peu plus grave ou plus aigu
export const PITCH = { '': 1, b: 0.92, c: 1.08 };
export const genderOf = v => (v[0] === 'F' ? 'f' : 'm');

function leastUsed(g, used) {
  const all = VARIANTS.flatMap(x => POOL[g].map(v => v + x));
  return all.reduce((best, v) => ((used.get(v) || 0) < (used.get(best) || 0) ? v : best), all[0]);
}
/** Attribue une voix à chaque personnage : { id: 'F3' }. */
export function assignVoices(characters, saved = {}) {
  const used = new Map(), out = {}, later = [];
  const take = (id, v) => { out[id] = v; used.set(v, (used.get(v) || 0) + 1); };
  for (const c of characters) if (saved[c.id]?.v) take(c.id, saved[c.id].v);
  for (const c of characters) {
    if (out[c.id]) continue;
    const m = /^voix-(?:de-|d-|du-)?(.+)$/.exec(c.id); // « VOIX DE PERRINE » parle comme PERRINE
    if (m && characters.some(k => k.id === m[1])) { later.push([c.id, m[1]]); continue; }
    take(c.id, leastUsed(saved[c.id]?.g || guessGender(c.name), used));
  }
  for (const [id, as] of later) out[id] = out[as] || 'F1';
  return out;
}
/** Change un personnage de sexe sans toucher aux autres voix. */
export function toggleVoice(characters, saved, id) {
  const now = assignVoices(characters, saved), used = new Map();
  for (const [k, v] of Object.entries(now)) if (k !== id) used.set(v, (used.get(v) || 0) + 1);
  const next = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, { v }]));
  next[id] = { v: leastUsed(genderOf(now[id]) === 'f' ? 'm' : 'f', used) };
  return next;
}
export const audioKey = (item, voices) => `synthese/${lineKey(item)}${(voices[item.speakers[0]] || 'F1').toLowerCase()}`;

/** Toutes les répliques à faire dire, sans doublon, dans l'ordre de la pièce. */
export function planLines(play) {
  const parsed = parsePlay(play.text, play.options), voices = assignVoices(parsed.characters, play.options?.voices), seen = new Set(), lines = [];
  for (const i of parsed.items) {
    if (i.type !== 'replique') continue;
    const text = spokenText(i.text), key = audioKey(i, voices);
    if (!/[\p{L}\p{N}]/u.test(text) || seen.has(key)) continue;
    seen.add(key);
    lines.push({ key, own: `voix/${lineKey(i)}`, n: i.n, text, voice: voices[i.speakers[0]] || 'F1' });
  }
  return lines;
}
