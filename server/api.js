// Service partagé par Netlify et le serveur local. Le stockage est fourni par l'appelant.
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { requestVoices } from './voix.js';

const MAX_TEXT = 1_500_000, MAX_AUDIO = 4_000_000, MAX_PLAYS = 60;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, message) => json({ erreur: message }, status);
const digest = s => createHash('sha256').update(s).digest();
const encode = o => new TextEncoder().encode(JSON.stringify(o));
const decode = b => JSON.parse(new TextDecoder().decode(b));
const ID = /^[0-9a-f-]{36}$/, KEY = /^[a-z0-9]{6,40}$/, KIND = /^(voix|synthese)$/;

async function readLimited(req, max) {
  if (+req.headers.get('content-length') > max) return null;
  const b = await req.arrayBuffer();
  return b.byteLength > max ? null : b;
}

export async function handle(req, { store, code, enqueue }) {
  if (!code || code.length < 8) return fail(503, 'Le code de troupe n’est pas configuré sur le serveur.');
  if (!timingSafeEqual(digest(req.headers.get('x-troupe') || ''), digest(code))) return fail(401, 'Code de troupe incorrect.');

  const path = new URL(req.url).pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const m = req.method;
  if (path[0] === 'check') return json({ ok: true });
  if (path[0] !== 'plays') return fail(404, 'Adresse inconnue.');

  if (path.length === 1) {
    if (m === 'GET') {
      const list = await Promise.all((await store.list('titres/')).map(async b => {
        const r = await store.get(b.key);
        return r && decode(r.data);
      }));
      return json(list.filter(Boolean).sort((a, b) => a.title.localeCompare(b.title, 'fr')));
    }
    if (m === 'POST') {
      const body = await readPlay(req);
      if (body.error) return body.error;
      if ((await store.list('titres/')).length >= MAX_PLAYS) return fail(409, 'Trop de pièces enregistrées. En supprimer une avant d’en ajouter.');
      return json(await save(store, randomUUID(), body), 201);
    }
    return fail(405, 'Action impossible.');
  }

  const id = path[1];
  if (!ID.test(id)) return fail(404, 'Pièce inconnue.');
  const play = await store.get(`pieces/${id}`);
  if (!play) return fail(404, 'Pièce introuvable.');

  if (path.length === 2) {
    if (m === 'GET') return json(decode(play.data));
    if (m === 'PUT') {
      const body = await readPlay(req);
      return body.error || json(await save(store, id, body));
    }
    if (m === 'DELETE') {
      await store.del(`pieces/${id}`); // d'abord la pièce : les travailleurs s'arrêtent
      for (const p of [`audio/${id}/`, `travail/${id}/`]) {
        const all = await store.list(p);
        for (let i = 0; i < all.length; i += 40) await Promise.all(all.slice(i, i + 40).map(b => store.del(b.key)));
      }
      await store.del(`titres/${id}`);
      return json({ ok: true });
    }
    return fail(405, 'Action impossible.');
  }

  if (path[2] === 'voix' && path.length === 3 && m === 'POST') {
    const body = await req.json().catch(() => ({}));
    return json(await requestVoices({ store, id, play: decode(play.data), from: body.depuis, enqueue }));
  }
  if (path[2] !== 'audio') return fail(404, 'Adresse inconnue.');
  if (path.length === 3 && m === 'GET') {
    const prefix = `audio/${id}/`;
    return json((await store.list(prefix)).map(b => ({ key: b.key.slice(prefix.length), v: b.etag })));
  }
  const [, , , kind, key] = path;
  if (path.length !== 5 || !KIND.test(kind) || !KEY.test(key)) return fail(404, 'Enregistrement inconnu.');
  const at = `audio/${id}/${kind}/${key}`;
  if (m === 'GET') {
    const a = await store.get(at);
    if (!a) return fail(404, 'Enregistrement introuvable.');
    return new Response(a.data, { headers: { 'content-type': a.meta?.type || 'application/octet-stream', 'cache-control': 'private, max-age=31536000, immutable', vary: 'x-troupe', 'x-content-type-options': 'nosniff' } });
  }
  if (m === 'PUT') {
    const type = (req.headers.get('content-type') || '').toLowerCase();
    if (!/^audio\/(webm|mp4|mpeg|ogg|wav|x-wav|aac)(;|$)/.test(type)) return fail(415, 'Format audio non accepté.');
    const data = await readLimited(req, MAX_AUDIO);
    if (!data) return fail(413, 'Enregistrement trop long.');
    if (!data.byteLength) return fail(400, 'Enregistrement vide.');
    await store.set(at, data, { type });
    return json({ ok: true });
  }
  if (m === 'DELETE') { await store.del(at); return json({ ok: true }); }
  return fail(405, 'Action impossible.');
}

async function readPlay(req) {
  const raw = await readLimited(req, MAX_TEXT);
  if (!raw) return { error: fail(413, 'Texte trop long.') };
  let b;
  try { b = decode(raw); } catch { return { error: fail(400, 'Demande illisible.') }; }
  if (typeof b?.title !== 'string' || !b.title.trim() || typeof b.text !== 'string' || !b.text.trim()) return { error: fail(400, 'Il manque le titre ou le texte.') };
  const o = b.options && typeof b.options === 'object' ? b.options : {};
  return { title: b.title.trim().slice(0, 150), text: b.text, options: { ignore: o.ignore || [], merge: o.merge || {}, voices: o.voices || {} } };
}

async function save(store, id, body) {
  await store.set(`pieces/${id}`, encode({ id, ...body }));
  await store.set(`titres/${id}`, encode({ id, title: body.title }));
  return { id, ...body };
}
