import { api, getCode, setCode } from './api.js';
import { parsePlay, spokenText } from './parser.js';
import { readPlayFile } from './docx.js';
import { sleep } from './engine.js';
import { canRecognize } from './listen.js';
import { assignVoices, toggleVoice, genderOf, lineKey } from './cast.js';
import { h, notice, go, pref, setPref, back, head, act, choice, inviteButton, VoiceWatch, duration } from './ecrans.js';
import { rehearsalView } from './repetition.js';

const root = document.getElementById('app');
let leave = null, drawing = 0;
const roleKey = id => 'role:' + id;
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

async function open(id) {
  const play = await api.play(id), parsed = parsePlay(play.text, play.options);
  let role = localStorage.getItem(roleKey(id));
  if (role && !parsed.characters.some(c => c.id === role)) { localStorage.removeItem(roleKey(id)); role = null; }
  localStorage.setItem('piece', id);
  return { play, parsed, role, nameOf: r => parsed.characters.find(c => c.id === r)?.name };
}
function scenesOf(items) {
  let act = '';
  return items.flatMap((i, n) => {
    if (i.type === 'acte') act = i.text;
    const next = items[n + 1];
    if (i.type !== 'scene' && !(i.type === 'acte' && next?.type !== 'scene')) return [];
    const place = next?.type === 'didascalie' ? next.text : '', own = /^\* \* \*$/.test(i.text) ? '' : i.text;
    return [{ n: i.n, label: [i.type === 'scene' ? act : '', own, place].filter(Boolean).join(' – ').slice(0, 70) }];
  });
}

/* ---------- Entrée ---------- */
function pageCode(message) {
  const input = h('input', { id: 'code', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  return [head('Répliques'),
    h('form', { onsubmit: e => { e.preventDefault(); setCode(input.value.trim()); render(); } },
      h('p', {}, message || 'Ouvrir le lien d’invitation de la troupe, ou saisir le code.'),
      h('label', { for: 'code' }, 'Code de troupe'), input,
      h('div', { class: 'rangee' }, h('button', { class: 'principal' }, 'Entrer')))];
}
/** Première visite : on ajoute un texte. Ensuite : on retombe sur sa pièce. */
async function pageStart() {
  const plays = await api.plays(), last = plays.find(p => p.id === localStorage.getItem('piece')) || (plays.length === 1 ? plays[0] : null);
  if (last) { history.replaceState(null, '', `#/piece/${last.id}`); return pagePlay(last.id); }
  return plays.length ? listPlays(plays) : pageAdd();
}
const pageList = async () => listPlays(await api.plays());
function listPlays(plays) {
  return [head('Les pièces', null, inviteButton()),
    h('ul', { class: 'liste' }, plays.map(p => {
      const role = localStorage.getItem(roleKey(p.id));
      return h('li', {}, h('a', { class: 'piece', href: `#/piece/${p.id}` }, p.title), role && h('span', { class: 'doux' }, `Mon rôle : ${role.replace(/-/g, ' ').toUpperCase()}`));
    })),
    h('div', { class: 'rangee' }, h('a', { class: 'bouton principal', href: '#/ajouter' }, 'Ajouter une pièce'))];
}

function pageAdd() {
  const status = h('p', { role: 'status' }), text = h('textarea', { id: 'texte', placeholder: 'PIERRE- Bonjour…' });
  const create = async (raw, fallback) => {
    status.className = ''; status.textContent = 'Lecture du texte…';
    try {
      const p = parsePlay(raw), n = p.items.filter(i => i.type === 'replique').length;
      if (!n) throw new Error('Aucune réplique reconnue. Le texte doit indiquer le nom du personnage avant chaque réplique.');
      const made = await api.create({ title: p.title || fallback, text: raw, options: { voices: {} } });
      go(`/piece/${made.id}`);
    } catch (e) { status.className = 'alerte'; status.textContent = e.message; }
  };
  return [head('Ajouter une pièce', back('#/pieces', 'Pièces'), inviteButton()),
    h('label', { class: 'depot' }, h('strong', {}, 'Choisir le fichier de la pièce'), h('span', { class: 'doux' }, 'Format .docx ou .txt'),
      h('input', { type: 'file', accept: '.txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document', onchange: async e => {
        const f = e.target.files[0];
        if (!f) return;
        try { await create(await readPlayFile(f), f.name.replace(/\.[^.]+$/, '')); } catch (err) { status.className = 'alerte'; status.textContent = err.message; }
        e.target.value = '';
      } })), status,
    h('details', {}, h('summary', {}, 'Coller le texte à la place'), h('label', { for: 'texte' }, 'Texte de la pièce'), text,
      h('div', { class: 'rangee' }, h('button', { onclick: act(() => create(text.value, 'Pièce sans titre')) }, 'Utiliser ce texte'))),
    h('p', { class: 'doux' }, 'La pièce est enregistrée dans l’espace en ligne de la troupe : une seule personne l’ajoute, tout le monde en profite.')];
}

/* ---------- La pièce ---------- */
async function pagePlay(id) {
  const { play, parsed, role: saved, nameOf } = await open(id);
  let role = saved, watch = null;
  const scenes = scenesOf(parsed.items), last = +localStorage.getItem('position:' + id) || 0;
  let from = last && last < parsed.items.length ? last : 0;
  const status = h('p', { class: 'doux', role: 'status' }, 'Vérification des voix…');
  const startButton = h('button', { class: 'principal large', onclick: () => go(`/repeter/${id}/${from}/jouer`) });
  const cards = h('div', { class: 'roles' });
  const follow = () => {
    watch?.close();
    watch = new VoiceWatch(id, from, s => {
      status.textContent = s.erreur ? s.erreur : s.etat === 'pret' ? 'Toutes les voix sont prêtes.'
        : s.etat === 'limite' ? `Voix prêtes : ${s.total - s.manquantes} sur ${s.total}. La limite gratuite du mois est atteinte.`
          : `Voix prêtes : ${s.total - s.manquantes} sur ${s.total}. Le reste dans ${duration(s.attente)}. Il est possible de commencer avant.`;
    });
  };
  const draw = () => {
    const voices = assignVoices(parsed.characters, play.options.voices);
    cards.replaceChildren(...parsed.characters.map(c => {
      const f = genderOf(voices[c.id]) === 'f';
      return h('div', { class: `carte-role${c.id === role ? ' choisi' : ''}` },
        h('button', { class: 'nom-role', 'aria-pressed': String(c.id === role), onclick: () => { role = c.id; localStorage.setItem(roleKey(id), role); draw(); } }, c.name, h('small', {}, c.id === role ? 'Mon rôle' : plural(c.count, 'réplique'))),
        h('button', { class: 'sexe', 'aria-label': `${c.name} : voix ${f ? 'de femme' : 'd’homme'}. Changer.`, onclick: async () => {
          const before = play.options.voices;
          play.options.voices = toggleVoice(parsed.characters, before, c.id); draw();
          try { await api.update(id, play); follow(); } catch (e) { play.options.voices = before; draw(); notice(e.message); }
        } }, f ? 'Femme' : 'Homme'));
    }));
    startButton.disabled = !role;
    startButton.textContent = role ? `Commencer avec ${nameOf(role)}` : 'Choisir son rôle pour commencer';
  };
  draw(); follow();
  leave = () => watch?.close();
  const start = choice('depart', 'Point de départ', [...(last && from ? [[String(last), 'Là où la répétition s’est arrêtée']] : []), ['0', 'Début de la pièce'], ...scenes.filter(s => s.n).map(s => [String(s.n), s.label])], String(from), v => { from = +v; if (watch) watch.from = from; });
  return [head(play.title, back('#/pieces', 'Pièces'), inviteButton()),
    h('h2', {}, 'Qui joues-tu ?'),
    h('p', { class: 'doux' }, 'Toucher un nom pour choisir son rôle. Toucher « Homme » ou « Femme » pour changer une voix.'),
    cards, start,
    h('div', { class: 'depart' }, startButton, status),
    h('details', {}, h('summary', {}, 'Plus d’options'),
      choice('ecoute', 'Détecter la fin de mes répliques', [['auto', canRecognize ? 'Automatique, en suivant mes mots' : 'Automatique, d’après la durée et le silence'], ...(canRecognize ? [['silence', 'D’après la durée et le silence']] : []), ['toucher', 'Je touche « Suivant »']], pref('ecoute', 'auto'), v => setPref('ecoute', v)),
      choice('blanc', 'Proposer de souffler', [['2', 'Après 2 secondes de blanc'], ['3', 'Après 3 secondes de blanc'], ['5', 'Après 5 secondes de blanc'], ['0', 'Jamais']], pref('blanc', '3'), v => setPref('blanc', v)),
      h('div', { class: 'rangee' },
        h('a', { class: 'bouton', href: `#/personnages/${id}` }, 'Corriger les personnages'),
        h('a', { class: 'bouton', href: `#/enregistrer/${id}` }, 'Enregistrer ma propre voix')),
      h('h2', {}, 'Où est-ce enregistré ?'),
      h('p', { class: 'doux' }, 'Le texte et les voix sont dans l’espace en ligne de la troupe, hébergé par Netlify. Le rôle choisi, le point d’arrêt et les options restent sur cet appareil.'),
      h('p', { class: 'doux' }, canRecognize ? 'Pour suivre les mots, le navigateur peut envoyer la voix à son éditeur. Elle n’est pas conservée ici.' : 'Pendant la répétition, la voix n’est ni envoyée ni conservée.'),
      h('p', { class: 'doux' }, 'Les voix des partenaires sont artificielles. Modèle : Supertonic 3, de Supertone.'),
      h('div', { class: 'rangee' },
        h('button', { class: 'discret danger', onclick: act(async () => {
          if (!confirm(`Supprimer « ${play.title} » et toutes ses voix pour toute la troupe ? Cette action est définitive.`)) return;
          watch?.close(); await api.remove(id); localStorage.removeItem('piece'); go('/pieces');
        }) }, 'Supprimer la pièce'),
        h('button', { class: 'discret danger', onclick: () => { setCode(''); go('/'); render(); } }, 'Quitter la troupe sur cet appareil')))];
}

/* ---------- Correction des personnages ---------- */
async function pageCast(id) {
  const { play, parsed } = await open(id), o = play.options;
  const save = async () => { await api.update(id, play); render(); };
  return [head('Corriger les personnages', back(`#/piece/${id}`)),
    h('p', { class: 'doux' }, 'À utiliser si un nom est mal reconnu ou apparaît deux fois.'),
    h('ul', { class: 'liste' }, parsed.characters.map(c => h('li', { class: 'perso' },
      h('div', {}, h('strong', {}, c.name), h('div', { class: 'doux' }, plural(c.count, 'réplique'))),
      h('select', { 'aria-label': `Corriger ${c.name}`, onchange: e => {
        const v = e.target.value;
        if (v === '!') o.ignore.push(c.id); else if (v) o.merge[c.id] = v;
        save().catch(x => notice(x.message));
      } }, h('option', { value: '' }, 'Nom correct'), h('option', { value: '!' }, 'Pas un personnage'),
        parsed.characters.filter(k => k.id !== c.id).map(k => h('option', { value: k.id }, `C’est ${k.name}`)))))),
    (o.ignore.length || Object.keys(o.merge).length) ? h('button', { class: 'discret', onclick: act(async () => { o.ignore = []; o.merge = {}; await save(); }) }, 'Annuler les corrections') : null,
    parsed.silent.length ? h('p', { class: 'doux' }, `Dans la liste, mais sans réplique : ${parsed.silent.join(', ')}.`) : null,
    h('h2', {}, 'En-tête ignoré'), h('p', { class: 'doux' }, parsed.header.join(' · ').slice(0, 600) || 'Aucun.')];
}

/* ---------- Répétition ---------- */
async function pageRehearse(id, start, auto) {
  const { play, parsed, role, nameOf } = await open(id);
  if (!role) { go(`/piece/${id}`); return []; }
  if (auto) history.replaceState(null, '', `#/repeter/${id}/${start}`); // un rechargement ne relance pas la lecture
  const r = await rehearsalView({ id, parsed, role, roleName: nameOf(role), voices: assignVoices(parsed.characters, play.options.voices), start, auto: !!auto });
  leave = () => r.close();
  return r.view;
}

/* ---------- Enregistrement de sa propre voix ---------- */
async function pageRecord(id, who) {
  const { parsed, role, nameOf } = await open(id), chosen = who && nameOf(who) ? who : role, top = head('Enregistrer ma voix', back(`#/piece/${id}`));
  const select = choice('qui', 'Personnage', [...(chosen ? [] : [['', 'Choisir un personnage']]), ...parsed.characters.map(c => [c.id, c.name])], chosen || '', v => v && go(`/enregistrer/${id}/${v}`));
  const intro = h('p', {}, 'Facultatif. Lire ses répliques une par une : la troupe entendra cette voix à la place de la voix artificielle. Les enregistrements sont gardés dans l’espace en ligne de la troupe.');
  if (!globalThis.MediaRecorder || !navigator.mediaDevices) return [top, h('p', { class: 'alerte' }, 'Ce navigateur ne permet pas d’enregistrer.')];
  if (!chosen) return [top, intro, ...select];

  const done = new Map((await api.audioList(id)).filter(a => a.key.startsWith('voix/')).map(a => [a.key, a.v])), seen = new Set();
  const lines = parsed.items.filter(i => i.type === 'replique' && i.speakers.includes(chosen) && spokenText(i.text) && !seen.has(lineKey(i)) && seen.add(lineKey(i)));
  const keyOf = i => 'voix/' + lineKey(i);
  let at = Math.max(0, lines.findIndex(i => !done.has(keyOf(i)))), phase = 'repos', rec = null, stream = null, sound = null;
  const box = h('div'), hush = () => { sound?.pause(); sound = null; };
  const move = d => { hush(); at += d; draw(); };
  const draw = () => {
    const i = lines[at], has = done.has(keyOf(i)), busy = phase !== 'repos', cue = parsed.items.slice(0, i.n).reverse().find(x => x.type === 'replique');
    const etat = { encours: 'Enregistrement en cours', envoi: 'Envoi…', repos: has ? 'Enregistrée et partagée avec la troupe' : 'Pas encore enregistrée' }[phase];
    const main = h('button', { class: `large ${phase === 'encours' ? 'arret' : has ? '' : 'principal'}`, disabled: phase === 'envoi' }, phase === 'encours' ? 'Arrêter et garder' : has ? 'Refaire' : 'Enregistrer cette réplique');
    main.addEventListener('click', act(() => (phase === 'encours' ? stop() : record())));
    box.replaceChildren(
      h('p', {}, h('strong', {}, `Répliques enregistrées : ${lines.filter(x => done.has(keyOf(x))).length} sur ${lines.length}`)),
      h('div', { class: 'carte' }, h('p', { class: `puce ${phase === 'repos' ? (has ? 'oui' : 'non') : 'rouge'}`, role: 'status' }, etat),
        cue ? h('p', { class: 'doux' }, `${cue.name} : … ${cue.text.slice(-100)}`) : null, h('strong', {}, `${i.name}, réplique ${at + 1}`), h('p', { class: 'dit' }, i.text)), main,
      h('div', { class: 'rangee' },
        h('button', { disabled: busy || at === 0, onclick: () => move(-1) }, 'Précédente'),
        h('button', { disabled: busy || at >= lines.length - 1, onclick: () => move(1) }, 'Suivante')),
      has ? h('div', { class: 'rangee' },
        h('button', { disabled: busy, onclick: act(async () => { hush(); sound = new Audio(URL.createObjectURL(new Blob([await api.audio(id, keyOf(i), done.get(keyOf(i)))]))); await sound.play(); }) }, 'Réécouter'),
        h('button', { class: 'danger', disabled: busy, onclick: act(async () => { hush(); await api.removeAudio(id, keyOf(i)); done.delete(keyOf(i)); draw(); }) }, 'Supprimer cet enregistrement')) : '');
  };
  const record = async () => {
    hush();
    try { if (!stream?.active) stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
    catch { throw new Error('Micro non autorisé. L’autoriser dans les réglages du navigateur.'); }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)), parts = [];
    rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 40000 });
    rec.parts = parts;
    rec.ondataavailable = e => parts.push(e.data);
    rec.start(); phase = 'encours'; draw();
  };
  const stop = async () => {
    const r = rec, i = lines[at], ended = new Promise(res => { r.onstop = res; });
    phase = 'envoi'; draw();
    await sleep(150); r.stop(); await ended; rec = null;
    try {
      await api.putAudio(id, keyOf(i), new Blob(r.parts, { type: r.mimeType.split(';')[0] }));
      done.set(keyOf(i), String(Date.now()));
      if (at < lines.length - 1) at++; else notice('Dernière réplique enregistrée.');
    } finally { phase = 'repos'; draw(); }
  };
  leave = () => { if (rec?.state === 'recording') rec.stop(); hush(); stream?.getTracks().forEach(t => t.stop()); };
  draw();
  return [top, intro, ...select, box];
}

/* ---------- Navigation ---------- */
const routes = { '': pageStart, pieces: pageList, ajouter: pageAdd, piece: pagePlay, personnages: pageCast, repeter: pageRehearse, enregistrer: pageRecord };
async function render() {
  const invite = /^#code=(.+)$/.exec(location.hash);
  if (invite) { setCode(decodeURIComponent(invite[1])); history.replaceState(null, '', location.pathname + '#/'); }
  const n = ++drawing;
  leave?.(); leave = null;
  globalThis.speechSynthesis?.cancel();
  const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  let view;
  try {
    view = getCode() ? await (routes[name] || pageStart)(...args) : pageCode();
  } catch (e) {
    if (e.status === 404) localStorage.removeItem('piece');
    view = e.status === 401 ? (setCode(''), pageCode('Ce code de troupe n’est pas reconnu. Demander un nouveau lien d’invitation.'))
      : [head('Répliques', back('#/pieces', 'Pièces')), h('p', { class: 'alerte' }, e.message), h('button', { onclick: render }, 'Réessayer')];
  }
  if (n !== drawing) return;
  root.replaceChildren(...view.flat().filter(Boolean));
  if (name !== 'repeter') scrollTo(0, 0);
}
addEventListener('hashchange', render);
render();
