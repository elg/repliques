import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePlay } from '../public/js/parser.js';
import { Rehearsal } from '../public/js/engine.js';

const items = parsePlay(readFileSync(new URL('./piece.txt', import.meta.url), 'utf8')).items;
const wait = () => new Promise(s => setTimeout(s, 20));
const setup = (roleId, hold = false) => {
  const log = [], preloaded = [];
  const r = new Rehearsal({
    items, roleId, stageDelay: 0, gap: 0,
    player: { preload: l => preloaded.push(...l), play: async i => { log.push(`voix ${i.name}`); } },
    listener: { listen: (i, { signal }) => { log.push(`moi ${i.name}`); return hold ? new Promise(res => signal.addEventListener('abort', res)) : Promise.resolve(); } },
  });
  return { r, log, preloaded };
};

test('LUCIE : l’appli dit les autres et écoute LUCIE', async () => {
  const { r, log, preloaded } = setup('lucie');
  await r.start(0);
  assert.equal(r.status, 'fin');
  assert.deepEqual(log, ['voix PIERRE', 'moi LUCIE', 'voix PIERRE', 'voix MARIE', 'moi LUCIE', 'voix JEAN-LUC', 'voix PIERRE', 'voix JEAN-LUC', 'moi LUCIE', 'moi MARIE ET LUCIE', 'moi LUCIE', 'moi TOUS']);
  assert.ok(preloaded.length > 0);
});
test('toucher l’écran fait avancer une seule fois', async () => {
  const { r, log } = setup('lucie', true);
  r.start(0);
  await wait();
  assert.equal(r.status, 'ecoute');
  r.next();
  await wait();
  assert.deepEqual(log, ['voix PIERRE', 'moi LUCIE', 'voix PIERRE', 'voix MARIE', 'moi LUCIE']);
  r.pause();
  assert.equal(r.status, 'pause');
});
test('aucun rôle : refus', () => assert.throws(() => setup(undefined)));
test('voix manquante : la répétition s’arrête avec une raison, puis reprend', async () => {
  let ok = false; const states = [];
  const r = new Rehearsal({ items, roleId: 'lucie', stageDelay: 0, gap: 0, onState: s => states.push(s.status),
    player: { preload() {}, play: async () => { if (!ok) throw Object.assign(new Error('x'), { missing: true }); } }, listener: { listen: async () => {} } });
  await r.start(0);
  assert.equal(r.status, 'manque');
  ok = true; await r.resume();
  assert.equal(r.status, 'fin');
});
test('souffler puis reprendre l’écoute au bon mot', async () => {
  const heard = [], prompts = [];
  const r = new Rehearsal({ items, roleId: 'lucie', stageDelay: 0, gap: 0,
    player: { preload() {}, play: async () => {}, prompt: async (i, a, n) => prompts.push([i.name, a, n]) },
    listener: { listen: (i, { signal, said }) => { heard.push(said); return new Promise(res => signal.addEventListener('abort', res)); } } });
  r.start(0); await wait();
  r.prompt(2, 4); await wait();
  assert.deepEqual(prompts, [['LUCIE', 2, 4]]);
  assert.deepEqual(heard, [0, 2]);
  assert.equal(r.status, 'ecoute');
  r.stop();
});
