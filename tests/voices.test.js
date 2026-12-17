import test from 'node:test';
import assert from 'node:assert/strict';
import { trimBounds, promptSpan } from '../public/js/voices.js';

test('les blancs d’un enregistrement sont coupés', () => {
  const s = new Float32Array(3000); s.fill(0.5, 1000, 2000);
  const b = trimBounds(s, 1000);
  assert.ok(Math.abs(b.offset - 0.94) < 0.01 && Math.abs(b.duration - 1.18) < 0.01);
});
test('souffler : les mots suivants, ou toute la réplique', () => {
  const t = 'Je sais que même troublé demain il sera là.';
  assert.equal(promptSpan(t, 3, 3).text, 'meme trouble demain');
  assert.deepEqual([promptSpan(t, 0, Infinity).from, promptSpan(t, 0, Infinity).to], [0, 1]);
  assert.equal(promptSpan(t, 99, 4).text, 'la');
});
