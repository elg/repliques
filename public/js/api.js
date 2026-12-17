// Dialogue avec le serveur de la troupe.
export const getCode = () => localStorage.getItem('code') || '';
export const setCode = c => c ? localStorage.setItem('code', c) : localStorage.removeItem('code');

async function call(method, path, { body, type, raw } = {}) {
  let r;
  try {
    r = await fetch('/api/' + path, { method, headers: { 'x-troupe': getCode(), ...(body ? { 'content-type': type || 'application/json' } : {}) }, body: body && !type ? JSON.stringify(body) : body });
  } catch { throw new Error('Connexion impossible. Vérifier le réseau.'); }
  if (!r.ok) {
    const e = new Error((await r.json().catch(() => ({}))).erreur || `Erreur du serveur (${r.status}).`);
    e.status = r.status;
    throw e;
  }
  return raw ? r.arrayBuffer() : r.json();
}
export const api = {
  check: () => call('GET', 'check'),
  plays: () => call('GET', 'plays'),
  play: id => call('GET', `plays/${id}`),
  create: p => call('POST', 'plays', { body: p }),
  update: (id, p) => call('PUT', `plays/${id}`, { body: p }),
  remove: id => call('DELETE', `plays/${id}`),
  audioList: id => call('GET', `plays/${id}/audio`),
  audio: (id, key, v) => call('GET', `plays/${id}/audio/${key}?v=${encodeURIComponent(v || '')}`, { raw: true }),
  putAudio: (id, key, blob) => call('PUT', `plays/${id}/audio/${key}`, { body: blob, type: blob.type || 'audio/webm' }),
  editLine: (id, n, from, to) => call('PATCH', `plays/${id}/texte`, { body: { n, from, to } }),
  voices: (id, depuis) => call('POST', `plays/${id}/voix`, { body: { depuis } }),
  removeAudio: (id, key) => call('DELETE', `plays/${id}/audio/${key}`),
};
