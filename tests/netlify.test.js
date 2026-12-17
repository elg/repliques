import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { handle } from '../server/api.js';
import { blobStore } from '../server/stores.js';

test('cycle complet sur le stockage Netlify émulé', async () => {
  const server = new BlobsServer({ directory: mkdtempSync(join(tmpdir(), 'blobs-')), token: 't' });
  const { port } = await server.start();
  try {
    const store = blobStore(getStore({ name: 'repliques', siteID: 's', token: 't', edgeURL: `http://localhost:${port}`, uncachedEdgeURL: `http://localhost:${port}`, consistency: 'strong' }));
    const call = (method, path, body, type) => handle(new Request('http://x/api/' + path, { method, body, headers: { 'x-troupe': 'code-de-test', ...(type && { 'content-type': type }) } }), { store, code: 'code-de-test' });
    const p = await (await call('POST', 'plays', JSON.stringify({ title: 'Été', text: 'PIERRE- Oui.' }))).json();
    assert.equal((await (await call('GET', 'plays')).json())[0].title, 'Été');
    const at = `plays/${p.id}/audio/voix/abcdef12`;
    await call('PUT', at, new Uint8Array([9, 8, 7]), 'audio/webm');
    const list = await (await call('GET', `plays/${p.id}/audio`)).json();
    assert.equal(list[0].key, 'voix/abcdef12');
    assert.ok(list[0].v);
    const a = await call('GET', at);
    assert.equal(a.headers.get('content-type'), 'audio/webm');
    assert.deepEqual([...new Uint8Array(await a.arrayBuffer())], [9, 8, 7]);
    await call('DELETE', `plays/${p.id}`);
    assert.deepEqual(await (await call('GET', 'plays')).json(), []);
  } finally { await server.stop(); }
});
