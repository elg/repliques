// Génération des voix en arrière-plan, par plusieurs travailleurs qui se partagent la pièce.
import { planLines, PITCH } from '../public/js/cast.js';

const MONTH_LIMIT = 36000; // secondes de calcul par mois, soit environ 100 des 300 crédits gratuits
const WORKERS = 6, FRESH = 90_000;
const enc = o => new TextEncoder().encode(JSON.stringify(o));
const dec = r => (r ? JSON.parse(new TextDecoder().decode(r.data)) : null);
const month = () => new Date().toISOString().slice(0, 7);

const audioKeys = async (store, id) => new Set((await store.list(`audio/${id}/`)).map(b => b.key.slice(`audio/${id}/`.length)));
// Répliques que le modèle n'a pas su dire : mises de côté un jour, pour ne pas relancer le calcul sans fin.
const failures = async (store, id) => new Set((await Promise.all((await store.list(`travail/${id}/echec/`)).map(async b => { const f = dec(await store.get(b.key)); return f && Date.now() - f.t < 86_400_000 ? f.key : null; }))).filter(Boolean));
const missing = (lines, have, failed) => lines.filter(l => !have.has(l.key) && !have.has(l.own) && !failed.has(l.key));
async function spent(store) {
  const all = await Promise.all((await store.list(`usage/${month()}/`)).map(async b => dec(await store.get(b.key))?.s || 0));
  return all.reduce((a, b) => a + b, 0);
}

/** Lance la génération si besoin et dit où elle en est. */
export async function requestVoices({ store, id, play, from = 0, enqueue }) {
  const lines = planLines(play), todo = missing(lines, await audioKeys(store, id), await failures(store, id));
  const info = { total: lines.length, manquantes: todo.length, secondes: Math.round(todo.reduce((s, l) => s + l.text.length * 0.065, 0)) };
  if (!todo.length) return { etat: 'pret', ...info };
  await store.set(`travail/${id}/depuis`, enc({ n: +from || 0 }));
  const beats = await Promise.all((await store.list(`travail/${id}/w/`)).map(async b => dec(await store.get(b.key))?.t || 0));
  if (beats.some(t => Date.now() - t < FRESH)) return { etat: 'encours', ...info };
  if (await spent(store) >= MONTH_LIMIT) {
    const d = new Date();
    return { etat: 'limite', reprise: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString(), ...info };
  }
  const of = Math.min(WORKERS, Math.ceil(todo.length / 8));
  for (let shard = 0; shard < of; shard++) await store.set(`travail/${id}/w/${shard}`, enc({ t: Date.now() + 60_000 })); // le temps de charger le modèle
  await Promise.all(Array.from({ length: of }, (_, shard) => enqueue({ id, shard, of })));
  return { etat: 'encours', ...info };
}

export function shiftPitch(pcm, p) {
  if (p === 1) return pcm;
  const out = new Float32Array(Math.floor(pcm.length / p));
  for (let i = 0; i < out.length; i++) { const x = i * p, k = Math.floor(x), f = x - k; out[i] = pcm[k] * (1 - f) + (pcm[k + 1] ?? 0) * f; }
  return out;
}

/** Un travailleur : renvoie true s'il reste des répliques à faire. */
export async function work({ store, id, shard, of, tts, toMp3, steps = 8, until = Infinity, worker = `${Date.now()}-${shard}` }) {
  const started = Date.now(), beat = () => Promise.all([
    store.set(`travail/${id}/w/${shard}`, enc({ t: Date.now() })),
    store.set(`usage/${month()}/${worker}`, enc({ s: Math.round((Date.now() - started) / 1000) }))]);
  let play = dec(await store.get(`pieces/${id}`)), lines = [], queue = [], have = new Set(), done = 0;
  const refresh = async () => {
    play = dec(await store.get(`pieces/${id}`));
    if (!play) return false;
    lines = planLines(play); have = await audioKeys(store, id);
    queue = missing(lines.filter((_, k) => k % of === shard), have, await failures(store, id));
    return true;
  };
  if (!await refresh()) return false;
  while (Date.now() < until) {
    if (!queue.length && (!await refresh() || !queue.length)) break;
    const from = dec(await store.get(`travail/${id}/depuis`))?.n || 0;
    let k = queue.findIndex(l => l.n >= from);
    if (k < 0) k = 0;
    const [l] = queue.splice(k, 1), base = l.voice.slice(0, 2), pitch = PITCH[l.voice.slice(2)] ?? 1;
    try {
      const pcm = shiftPitch(await tts.synth(l.text, base, { steps, speed: 1.05 / pitch }), pitch);
      await store.set(`audio/${id}/${l.key}`, toMp3(pcm, tts.rate), { type: 'audio/mpeg' });
    } catch (e) {
      console.error('réplique', l.n, e.message);
      await store.set(`travail/${id}/echec/${l.key.split('/')[1]}`, enc({ t: Date.now(), key: l.key }));
    }
    await beat();
    if (++done % 12 === 0 && !await refresh()) return false; // pièce supprimée ou voix changées
  }
  if (!queue.length) await store.del(`travail/${id}/w/${shard}`);
  return queue.length > 0;
}
