import { mkdir, readFile, writeFile, rm, rename, readdir, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';

/** Stockage sur disque, pour l'essai en local. */
export function fileStore(root) {
  const at = key => join(root, ...key.split('/'));
  // Écriture puis renommage : un lecteur ne voit jamais un fichier à moitié écrit.
  let n = 0;
  const write = async (path, data) => {
    const tmp = `${path}.${process.pid}-${++n}.meta`;
    await writeFile(tmp, data);
    for (let k = 0; ; k++) try { return await rename(tmp, path); } catch (e) { if (k > 20) throw e; await new Promise(r => setTimeout(r, 10)); }
  };
  const walk = async (dir, base) => {
    const out = [];
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const key = base + e.name;
      if (e.isDirectory()) out.push(...await walk(join(dir, e.name), key + '/'));
      else if (!key.endsWith('.meta')) { const s = await stat(join(dir, e.name)).catch(() => null); if (s) out.push({ key, etag: String(s.mtimeMs) }); }
    }
    return out;
  };
  return {
    async get(key) {
      const data = await readFile(at(key)).catch(() => null);
      return data && { data, meta: JSON.parse(await readFile(at(key) + '.meta', 'utf8').catch(() => '{}')) };
    },
    async set(key, data, meta = {}) {
      await mkdir(dirname(at(key)), { recursive: true });
      await write(at(key), new Uint8Array(data));
      await write(at(key) + '.meta', JSON.stringify(meta));
    },
    async del(key) { await rm(at(key), { force: true }); await rm(at(key) + '.meta', { force: true }); },
    list: prefix => walk(at(prefix.replace(/\/$/, '')), prefix),
  };
}

/** Stockage Netlify Blobs. */
export function blobStore(s) {
  return {
    async get(key) {
      const r = await s.getWithMetadata(key, { type: 'arrayBuffer' });
      return r && { data: r.data, meta: r.metadata };
    },
    set: (key, data, metadata = {}) => s.set(key, new Uint8Array(data).buffer, { metadata }),
    del: key => s.delete(key),
    list: async prefix => (await s.list({ prefix })).blobs.map(b => ({ key: b.key, etag: b.etag })),
  };
}
