// Génère sur ce PC les voix manquantes d'une pièce en ligne, en qualité supérieure.
// node scripts/generer.js <identifiant de la pièce> [partie] [nombre de parties]
// Lit TROUPE_CODE et SITE_URL (adresse du site, par exemple https://ma-troupe.netlify.app) dans .env.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTts, toMp3 } from '../server/tts.js';
import { planLines, PITCH } from '../public/js/cast.js';
import { shiftPitch } from '../server/voix.js';

const [id, part = 0, of = 1] = process.argv.slice(2), root = fileURLToPath(new URL('../', import.meta.url));
const env = readFileSync(root + '.env', 'utf8'), read = k => process.env[k] || new RegExp(`^${k}=(\\S+)`, 'm').exec(env)?.[1];
const code = read('TROUPE_CODE'), site = read('SITE_URL');
if (!id || !code || !site) { console.error('Usage : node scripts/generer.js <identifiant> [partie] [parties], avec TROUPE_CODE et SITE_URL dans .env'); process.exit(1); }
const base = `${site.replace(/\/$/, '')}/api/plays/${id}`;
const call = async (path, o = {}) => {
  for (let n = 0; ; n++) {
    try {
      const r = await fetch(base + path, { ...o, headers: { 'x-troupe': code, ...o.headers } });
      if (r.ok) return r.json();
      throw new Error(`${r.status} ${await r.text()}`);
    } catch (e) { if (n >= 4) throw e; await new Promise(r => setTimeout(r, 2000 * 2 ** n)); }
  }
};
const tts = await loadTts(root + '.data/modele', { threads: 1 });
const lines = planLines(await call('')).filter((_, i) => i % of === +part);
const have = new Set((await call('/audio')).map(a => a.key));
const todo = lines.filter(l => !have.has(l.key));
let done = 0, sound = 0; const t0 = Date.now();
for (const l of todo) {
  const pitch = PITCH[l.voice.slice(2)] ?? 1;
  const pcm = shiftPitch(await tts.synth(l.text, l.voice.slice(0, 2), { steps: 16, speed: 1.05 / pitch }), pitch);
  sound += pcm.length / tts.rate;
  await call(`/audio/${l.key}`, { method: 'PUT', headers: { 'content-type': 'audio/mpeg' }, body: toMp3(pcm, tts.rate) });
  if (++done % 20 === 0 || done === todo.length) console.log(`partie ${part} : ${done}/${todo.length}, ${Math.round(sound)} s de son en ${Math.round((Date.now() - t0) / 1000)} s`);
}
console.log(`partie ${part} terminée`);
process.exit();
