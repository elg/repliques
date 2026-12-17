import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handle } from '../server/api.js';
import { fileStore } from '../server/stores.js';

const store = fileStore(mkdtempSync(join(tmpdir(), 'repliques-')));
const code = 'code-de-test';
const call = (method, path, body, headers = {}) => handle(new Request('http://x/api/' + path, { method, body: body && !(body instanceof Uint8Array) ? JSON.stringify(body) : body, headers: { 'x-troupe': code, ...headers } }), { store, code });

test('sans le bon code, rien ne passe', async () => {
  assert.equal((await call('GET', 'plays', undefined, { 'x-troupe': 'faux' })).status, 401);
  assert.equal((await handle(new Request('http://x/api/plays'), { store, code })).status, 401);
  assert.equal((await handle(new Request('http://x/api/plays'), { store, code: '' })).status, 503);
});
test('pièce et enregistrements : cycle complet', async () => {
  const p = await (await call('POST', 'plays', { title: 'Essai', text: 'PIERRE- Oui.' })).json();
  assert.deepEqual(await (await call('GET', 'plays')).json(), [{ id: p.id, title: 'Essai' }]);
  await call('PUT', `plays/${p.id}`, { ...p, options: { merge: { a: 'b' } } });
  assert.deepEqual((await (await call('GET', `plays/${p.id}`)).json()).options.merge, { a: 'b' });
  const at = `plays/${p.id}/audio/voix/abcdef12`;
  assert.equal((await call('PUT', at, new Uint8Array([1, 2, 3]), { 'content-type': 'text/html' })).status, 415);
  assert.equal((await call('PUT', at, new Uint8Array([1, 2, 3]), { 'content-type': 'audio/webm;codecs=opus' })).status, 200);
  const a = await call('GET', at);
  assert.equal(a.headers.get('content-type'), 'audio/webm;codecs=opus');
  assert.deepEqual([...new Uint8Array(await a.arrayBuffer())], [1, 2, 3]);
  assert.equal((await (await call('GET', `plays/${p.id}/audio`)).json())[0].key, 'voix/abcdef12');
  assert.equal((await call('GET', `plays/${p.id}/audio/voix/..%2F..`)).status, 404);
  await call('DELETE', `plays/${p.id}`);
  assert.deepEqual(await store.list('audio/'), []);
  assert.equal((await call('GET', `plays/${p.id}`)).status, 404);
});
test('texte vide refusé', async () => assert.equal((await call('POST', 'plays', { title: 'x', text: ' ' })).status, 400));
