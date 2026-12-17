import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assignVoices, toggleVoice, guessGender, planLines, genderOf, lineKey } from '../public/js/cast.js';
import { requestVoices, work } from '../server/voix.js';
import { fileStore } from '../server/stores.js';
import { chunks } from '../server/tts.js';

const cs = (...n) => n.map(name => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name }));
test('sexe deviné d’après le prénom', () => {
  const want = { PIERRE: 'm', LUCE: 'f', ESTHER: 'f', PERRINE: 'f', 'HOMME 1': 'm', FEMME: 'f', "VOIX D'ESTHER": 'f', 'JEAN-LUC': 'm', MANON: 'f', 'MME DUPONT': 'f', 'M. LEFÈVRE': 'm', 'LE PÈRE': 'm', LUCA: 'm', 'INÈS': 'f' };
  for (const [n, g] of Object.entries(want)) assert.equal(guessGender(n), g, n);
});
test('voix toutes différentes, et un clic ne change qu’un personnage', () => {
  const c = cs('PIERRE', 'HOMME 2', 'HOMME 1', 'LUCE', 'PERRINE', 'FEMME', 'KAROL', 'ESTHER', 'VOIX DE PERRINE');
  const v = assignVoices(c, {});
  assert.equal(new Set(Object.values(v)).size, 8);
  assert.equal(v['voix-de-perrine'], v.perrine);
  const t = assignVoices(c, toggleVoice(c, {}, 'karol'));
  assert.equal(genderOf(t.karol), 'f');
  for (const k in v) if (k !== 'karol') assert.equal(t[k], v[k]);
  assert.equal(new Set(Object.values(assignVoices(cs(...Array.from({ length: 12 }, (_, i) => `HOMME ${i}`)), {}))).size, 12);
});
test('clé de réplique : dépend du rôle et du texte dit', () => {
  const k = (s, text) => lineKey({ speakers: [s], text });
  assert.equal(k('lucie', 'Oui (bas).'), k('lucie', 'Oui.'));
  assert.notEqual(k('lucie', 'Oui.'), k('pierre', 'Oui.'));
});
test('longues répliques découpées sans perte', () => {
  const t = 'Un mot, puis un autre. '.repeat(40) + 'x'.repeat(10);
  assert.ok(chunks(t).every(c => c.length <= 262));
  assert.equal(chunks(t).join('').replace(/\s/g, ''), t.replace(/\s/g, ''));
});
test('génération : tout est produit une seule fois, la partie demandée d’abord', async () => {
  const store = fileStore(mkdtempSync(join(tmpdir(), 'voix-'))), id = '00000000-0000-0000-0000-000000000000';
  const play = { text: readFileSync(new URL('./piece.txt', import.meta.url), 'utf8'), options: {} };
  await store.set(`pieces/${id}`, new TextEncoder().encode(JSON.stringify(play)));
  const jobs = [], enqueue = async j => jobs.push(j), said = [];
  const a = await requestVoices({ store, id, play, from: 12, enqueue });
  assert.equal(a.etat, 'encours');
  assert.equal(a.manquantes, planLines(play).length);
  assert.equal((await requestVoices({ store, id, play, enqueue: () => assert.fail('double lancement') })).etat, 'encours');
  await requestVoices({ store, id, play, from: 12, enqueue });
  const tts = { rate: 100, synth: async t => { said.push(t); return new Float32Array(10); } };
  for (const j of jobs) await work({ ...j, store, tts, toMp3: () => new Uint8Array([1]) });
  assert.equal(said.length, planLines(play).length);
  assert.equal(new Set(said).size, said.length);
  assert.match(said[0], /Entrez donc|Et les autres|Une vague/);
  assert.equal((await requestVoices({ store, id, play, enqueue })).etat, 'pret');
});
test('une réplique impossible à dire n’arrête pas les autres et n’est pas relancée', async () => {
  const store = fileStore(mkdtempSync(join(tmpdir(), 'voix-'))), id = '00000000-0000-0000-0000-000000000001';
  const play = { text: readFileSync(new URL('./piece.txt', import.meta.url), 'utf8'), options: {} };
  await store.set(`pieces/${id}`, new TextEncoder().encode(JSON.stringify(play)));
  const bad = planLines(play)[2].text, log = console.error; console.error = () => {};
  const tts = { rate: 100, synth: async t => { if (t === bad) throw new Error('non'); return new Float32Array(10); } };
  assert.equal(await work({ id, shard: 0, of: 1, store, tts, toMp3: () => new Uint8Array([1]) }), false);
  console.error = log;
  assert.equal((await store.list(`audio/${id}/`)).length, planLines(play).length - 1);
  assert.equal((await requestVoices({ store, id, play, enqueue: () => assert.fail('relance') })).etat, 'pret');
});
test('stockage en ligne : seuls les octets du son sont envoyés', async () => {
  let sent; const { blobStore } = await import('../server/stores.js');
  await blobStore({ set: async (k, v) => { sent = v; } }).set('a', Buffer.concat([Buffer.from([1, 2]), Buffer.from([3])]));
  assert.deepEqual([...new Uint8Array(sent)], [1, 2, 3]);
});
