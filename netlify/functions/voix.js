import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { blobStore } from '../../server/stores.js';
import { ensureModel } from '../../server/modele.js';
import { loadTts, toMp3 } from '../../server/tts.js';
import { work } from '../../server/voix.js';

const digest = s => createHash('sha256').update(s || '').digest();
let tts;
export default async req => {
  const code = process.env.TROUPE_CODE, start = Date.now();
  if (!code || !timingSafeEqual(digest(req.headers.get('x-troupe')), digest(code))) return;
  const job = await req.json();
  if (!/^[0-9a-f-]{36}$/.test(job.id) || !(job.of >= 1 && job.of <= 6 && job.shard >= 0 && job.shard < job.of)) return;
  try {
    tts ||= await loadTts(await ensureModel('/tmp/modele'));
    console.log('modele pret', Date.now() - start, 'ms', Math.round(process.memoryUsage().rss / 1e6), 'Mo');
    const store = blobStore(getStore({ name: 'repliques', consistency: 'strong' }));
    const more = await work({ ...job, store, tts, toMp3, until: start + 13 * 60_000 });
    console.log('fin', JSON.stringify(job), more, Date.now() - start, 'ms');
    if (more && (job.tour || 0) < 4) await fetch(new URL('/travail/voix', req.url), { method: 'POST', headers: { 'x-troupe': code, 'content-type': 'application/json' }, body: JSON.stringify({ ...job, tour: (job.tour || 0) + 1 }) });
  } catch (e) { console.error('voix', e); }
};
export const config = { path: '/travail/voix', background: true };
