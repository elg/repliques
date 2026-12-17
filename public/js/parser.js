// Transforme le texte brut d'une pièce en répliques, titres et didascalies.
// Fonctions pures : aucune dépendance au navigateur.

const UP = 'A-ZÀ-ÖØ-ÞŒŸ';
const WORD = `[${UP}0-9][${UP}0-9'.]*`;
const NAME = `(?=[^a-zà-öø-ÿœ]*[${UP}])${WORD}(?:(?:-| )${WORD}){0,5}`;
const NOTE = `(?:\\s*\\([^)]{1,120}\\)|\\s*,\\s*[^:–—]{1,90}?)`;

const RE_INLINE = new RegExp(`^(${NAME})(\\s*\\([^)]{1,120}\\))?\\s*(?:[:–—]|\\.?\\s*-)\\s*(.*)$`);
const RE_INLINE_NOTE = new RegExp(`^(${NAME})(\\s*,\\s*[^:–—]{1,90}?)\\s*(?::|\\.?\\s*[–—]|[.)]\\s*-|\\s-)\\s*(.*)$`);
const RE_ALONE = new RegExp(`^(${NAME})(${NOTE})?\\s*[.:]?$`);
const RE_ALONE_BARE = new RegExp(`^(${NAME})\\s*[.:]?$`);
const RE_DOT = new RegExp(`^(${NAME})(\\s*\\([^)]{1,120}\\))?\\.\\s+(.+)$`);
const TITLE_WORD = `[${UP}][a-zà-öø-ÿœ']+`;
const TITLE_NAME = `${TITLE_WORD}(?:[- ](?:${TITLE_WORD}|[0-9]+|de|du|la|le)){0,3}`;
const RE_TITLECASE = new RegExp(`^(${TITLE_NAME})(\\s*\\([^)]{1,120}\\)|\\s*,\\s*[^:–—.!?]{1,60}?\\.?)?\\s*(?::|\\s[-–—]|[-–—]\\s)\\s*(.*)$`);
const RE_TITLE_ALONE = new RegExp(`^(${TITLE_NAME})\\s*:?$`);

const ORD = '(?:[0-9]+(?:ère|ere|er|re|ème|eme|e)?|[IVXL]+|premi[eè]re?|premier|une?|deux(?:i[eè]me)?|seconde?|trois(?:i[eè]me)?|quatre|quatri[eè]me|cinq(?:ui[eè]me)?|six(?:i[eè]me)?|sept(?:i[eè]me)?|huit(?:i[eè]me)?|neuf|neuvi[eè]me|dix(?:i[eè]me)?|derni[eè]re?|unique)';
const END = '(?![a-zà-öø-ÿœ0-9])';
const RE_ACTE = new RegExp(`^(?:acte|partie|tableau)\\s+${ORD}${END}|^(?:premier|premi[eè]re|deuxi[eè]me|second|seconde|troisi[eè]me|quatri[eè]me|cinqui[eè]me)\\s+(?:acte|partie|tableau)${END}|^(?:premi[eè]re?|deuxi[eè]me|seconde?|troisi[eè]me|quatri[eè]me|cinqui[eè]me|sixi[eè]me|septi[eè]me|huiti[eè]me|neuvi[eè]me|dixi[eè]me|derni[eè]re?)\\s+(?:jour|journ[ée]e|nuit|matin|soir|soir[ée]e|mouvement|[ée]poque)\\s*\\.?$`, 'i');
const RE_SCENE = new RegExp(`^sc[eèé]ne\\s+${ORD}${END}|^(?:premi[eè]re|deuxi[eè]me|seconde|troisi[eè]me|quatri[eè]me|cinqui[eè]me|derni[eè]re)\\s+sc[eèé]ne${END}`, 'i');
const RE_OTHER_HEAD = /^(prologue|[ée]pilogue|entracte|interm[eè]de)\s*[.:]?$/i;
const RE_CAST = /^(?:(?:liste|noms?)\s+(?:des?\s+)?)?(?:les\s+|des\s+)?(personnages?|distribution|r[oô]les|acteurs)(?:\s+(?:de la pi[eè]ce|principaux|par ordre[^:]*))?\s*(?:\([^)]*\))?\s*:?\s*$/i;
const RE_CAST_INLINE = /^(?:les\s+)?(?:personnages|distribution)\s*:\s*(.+)$/i;
const RE_BREAK = /^(?:[*•·~#_=–—-]\s*){3,}$|^\*+$/;
const RE_PAGE = /^\[?(?:[-–—]\s*)?(?:page\s+(?:[a-zà-ÿ]+\s+)?)?\d{1,4}(?:\s*[/|]\s*\d{1,4})?(?:\s*[-–—])?\]?$/i;
const RE_PAREN = /^[([].*[)\]]\.?$/s;
const RE_STAGE = /^(noir|rideau|silence|un temps|pause|fin)(\s+(final|complet|sur .*|de (la|l').*))?\s*\.?$/i;
const STAGE_VERB = "(?:entrent?|sort(?:ent)?|s'[a-zà-öø-ÿœ]+|se |regarde|prend|pose|va |vont |revient|reviennent|arrive|rit|rient|pleure|hésite|ouvre|ferme|court|reste|traverse|attend|disparaît|apparaît|monte|descend|quitte|allume|éteint)";

const RE_STAGE_NOTE = /^(à|au|aux|bas|haut|seule?|entrant|sortant|riant|en|avec|criant)(?![a-zà-öø-ÿœ])/i;

const NOT_NAMES = new Set(['TITRE', 'AUTEUR', 'AUTEURE', 'AUTRICE', 'PERSONNAGE', 'PERSONNAGES', 'DISTRIBUTION', 'DECOR', 'DECORS', 'COSTUME', 'COSTUMES', 'DUREE', 'GENRE', 'LIEU', 'EPOQUE', 'SYNOPSIS', 'RESUME', 'NOTE', 'NOTES', 'PUBLIC', 'MUSIQUE', 'NOIR', 'RIDEAU', 'FIN', 'LUMIERE', 'LUMIERES', 'ACTE', 'SCENE', 'TABLEAU', 'PROLOGUE', 'EPILOGUE', 'ENTRACTE', 'INTERMEDE', 'ACCESSOIRES', 'CONTACT', 'DATE', 'VERSION', 'COPYRIGHT', 'SILENCE', 'DIDASCALIE', 'MISE EN SCENE', 'TEXTE', 'SON', 'ROLES', 'L\'ACTION', 'ACTION']);
const EVERYONE = new Set(['tous', 'toutes', 'ensemble', 'tous-ensemble', 'tout-le-monde', 'tous-les-deux']);

export const stripAccents = s => s.replace(/[Œœ]/g, c => (c === 'Œ' ? 'OE' : 'oe')).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const slug = s => stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const cleanName = s => s.replace(/\s+/g, ' ').replace(/[\s.:]+$/, '').trim();
const cleanNote = s => (s || '').trim().replace(/^[,(\s]+|[)\s.]+$/g, '').trim();
const isStop = n => NOT_NAMES.has(stripAccents(cleanName(n)).toUpperCase());
const isAct = l => RE_ACTE.test(l);
const isScene = l => RE_SCENE.test(l);
const isHeading = l => l.length < 160 && (isAct(l) || isScene(l) || RE_OTHER_HEAD.test(l));

export function normalizeText(raw) {
  return String(raw).replace(/^\uFEFF/, '').replace(/\r\n?|\u2028|\u2029|\f/g, '\n')
    .replace(/[\u00A0\u202F\u2009\u2007\t]/g, ' ').replace(/[\u200B\u00AD]/g, '')
    .replace(/[\u2010\u2011\u2012\u2212]/g, '-').replace(/[’‘ʼ]/g, "'").normalize('NFC');
}

// Nom isolé ou nom + texte, en capitales.
function strong(line) {
  if (isHeading(line) || RE_ALONE_BARE.test(line)) return null;
  let m = RE_INLINE.exec(line);
  if (!m) { m = RE_INLINE_NOTE.exec(line); if (m && !m[3]) m = null; if (m) m.noted = true; }
  if (!m || isStop(m[1])) return null;
  const s = { name: cleanName(m[1]), note: cleanNote(m[2]), text: m[3].trim(), noted: !!m.noted };
  // Une indication scénique reconnaissable suffit à identifier un nom encore inconnu.
  if (RE_STAGE_NOTE.test(s.note)) s.noted = false;
  // Tiret collé des deux côtés : peut-être un nom composé (« JEAN-LUC sort »).
  const word = new RegExp(`^[${UP}]+(?![a-zà-öø-ÿœ])`).exec(s.text);
  if (word && line.startsWith(`${s.name}-${word[0]}`)) s.compound = slug(`${s.name}-${word[0]}`);
  return s;
}

function castEntry(line) {
  const l = line.replace(/^[-–—•*·]\s*/, '');
  if (isHeading(l) || RE_PAGE.test(l)) return null;
  const m = new RegExp(`^(${NAME})(?=\\s*(?:[,(:–—.]|-|$))`).exec(l)
    || new RegExp(`^(${TITLE_NAME})(?=\\s*(?:[,(:–—]|\\s-|-\\s|$))`).exec(l);
  if (!m || isStop(m[1])) return null;
  return cleanName(m[1]);
}

// Repère où finit l'en-tête. Renvoie { start, cast }.
function findStart(lines) {
  const cast = new Map();
  const add = n => cast.set(slug(n), n);
  const has = n => {
    const s = slug(n);
    if (cast.has(s)) return true;
    for (const c of cast.keys()) if (c.startsWith(s + '-') || c.endsWith('-' + s)) return true;
    return false;
  };
  const speaker = l => {
    if (isHeading(l)) return null;
    const s = strong(l);
    if (s) return s.name;
    const b = RE_ALONE_BARE.exec(l);
    if (b && !isStop(b[1])) return cleanName(b[1]);
    const t = RE_TITLECASE.exec(l) || RE_TITLE_ALONE.exec(l);
    return t && !isStop(t[1]) ? cleanName(t[1]) : null;
  };
  // Dans une liste de décors (« Acte I : … / Acte II : … »), seul le dernier acte avant
  // la première réplique ouvre vraiment la pièce.
  const settleHeading = h => {
    let start = h;
    for (let i = h + 1; i < lines.length; i++) {
      if (isAct(lines[i]) && isAct(lines[start])) start = i;
      else if (lines[i] && speaker(lines[i])) break;
    }
    return start;
  };

  let castAt = lines.findIndex(l => RE_CAST.test(l) || RE_CAST_INLINE.test(l));
  const limit = Math.max(200, Math.floor(lines.length / 3));
  if (castAt > limit) castAt = -1;

  if (castAt >= 0) {
    const inline = RE_CAST_INLINE.exec(lines[castAt]);
    if (inline) inline[1].split(/[,;]| et /).map(s => castEntry(s.trim())).filter(Boolean).forEach(add);
    for (let i = castAt + 1; i < lines.length; i++) {
      const l = lines[i];
      if (!l) continue;
      if (isHeading(l)) return { start: settleHeading(i), cast };
      const n = speaker(l);
      if (n && has(n)) return { start: i, cast };
      const e = castEntry(l);
      if (e && !has(e)) add(e);
    }
    return { start: castAt + 1, cast: new Map() };
  }

  // Pas de rubrique « Personnages » : une suite de noms tous différents, aux
  // descriptions sans ponctuation finale, est une liste et non un dialogue.
  const seen = new Map();
  let first = -1, unpunctuated = 0, repeat = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    if (isHeading(l)) {
      if (seen.size < 2 || unpunctuated / seen.size >= 0.7) {
        if (seen.size >= 2) for (const [k, v] of seen) cast.set(k, v);
        return { start: settleHeading(i), cast };
      }
      return { start: first, cast };
    }
    const n = speaker(l);
    if (!n) continue;
    if (first < 0) first = i;
    if (seen.has(slug(n))) { repeat = i; break; }
    seen.set(slug(n), n);
    const body = strong(l)?.text ?? RE_TITLECASE.exec(l)?.[3] ?? '';
    let next = '';
    if (!body) for (let j = i + 1; j < lines.length && !next; j++) next = lines[j];
    const speech = /[.!?…»"]$/.test(body) || (next && !isHeading(next) && !speaker(next));
    if (!speech) unpunctuated++;
  }
  if (repeat > 0 && seen.size >= 2 && unpunctuated / seen.size >= 0.7) {
    const bodies = [...lines.slice(first, repeat)].filter(l => strong(l)?.text);
    if (bodies.length >= 2) { for (const [k, v] of seen) cast.set(k, v); return { start: repeat, cast }; }
  }
  return { start: Math.max(0, first), cast };
}

function scan(lines, start, cast) {
  const inline = new Map(), bare = new Map(), dot = new Map(), title = new Map();
  const inc = (m, n) => m.set(slug(n), (m.get(slug(n)) || 0) + 1);
  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (!l || isHeading(l)) continue;
    const s = strong(l);
    if (s) { if (!s.noted && !s.compound) inc(inline, s.name); continue; }
    let m = RE_ALONE_BARE.exec(l);
    if (m) { if (!isStop(m[1])) inc(bare, m[1]); continue; }
    m = RE_ALONE.exec(l);
    if (m && !isStop(m[1]) && (/^\s*\(/.test(m[2]) || RE_STAGE_NOTE.test(cleanNote(m[2])))) { inc(bare, m[1]); continue; }
    if ((m = RE_DOT.exec(l)) && !isStop(m[1])) inc(dot, m[1]);
    if ((m = RE_TITLECASE.exec(l) || RE_TITLE_ALONE.exec(l)) && !isStop(m[1])) inc(title, m[1]);
  }
  const sum = m => [...m.values()].reduce((a, b) => a + b, 0);
  const repeated = m => [...m.entries()].filter(([k, v]) => v >= 2 || cast.has(k));
  const nInline = sum(inline);
  const nBare = repeated(bare).reduce((a, [, v]) => a + v, 0);
  const aloneMode = nBare >= 2 && nBare > nInline;
  const known = new Set(cast.keys());
  for (const k of inline.keys()) if (!aloneMode || inline.get(k) >= 2) known.add(k);
  if (aloneMode) for (const [k] of repeated(bare)) known.add(k);
  const nDot = repeated(dot).reduce((a, [, v]) => a + v, 0);
  const dotMode = !aloneMode && nDot >= 3 && nDot > nInline;
  if (dotMode) for (const [k] of repeated(dot)) known.add(k);
  const titleMode = !aloneMode && !dotMode && nInline < 3;
  if (titleMode) for (const [k] of repeated(title)) known.add(k);
  return { known, inline, aloneMode, dotMode, titleMode };
}

/**
 * @param {string} raw texte de la pièce
 * @param {{ignore?: string[], merge?: Record<string,string>}} options corrections faites à l'écran de contrôle
 */
export function parsePlay(raw, options = {}) {
  const ignore = new Set(options.ignore || []);
  const merge = options.merge || {};
  const lines = normalizeText(raw).split('\n').map(l => l.replace(/\s+/g, ' ').trim());
  const { start, cast } = findStart(lines);
  const ctx = scan(lines, start, cast);
  const known = new Set([...ctx.known].filter(k => !ignore.has(k)));
  const labels = new Map();
  const items = [];
  let current = null, blank = true;

  const label = (id, name) => { if (!labels.has(id)) labels.set(id, name); };
  const resolve = id => { let n = 0; while (merge[id] && n++ < 10) id = merge[id]; return id; };
  const speakersOf = name => {
    const id = slug(name);
    if (merge[id]) return [resolve(id)];
    if (EVERYONE.has(id)) { label(id, name); return [id]; }
    const parts = name.split(/\s+ET\s+|\s+et\s+|\s*&\s*/).map(cleanName);
    if (parts.length > 1 && parts.every(p => known.has(slug(p)) || cast.has(slug(p)))) {
      parts.forEach(p => label(slug(p), p));
      return parts.map(p => resolve(slug(p)));
    }
    label(id, name);
    return [id];
  };
  const speak = (name, note, text) => {
    current = { type: 'replique', speakers: speakersOf(name), name, note, text };
    items.push(current);
  };
  const push = (type, text) => { current = null; items.push({ type, text }); };

  const nextText = i => { for (let j = i + 1; j < lines.length; j++) if (lines[j]) return lines[j]; return ''; };
  const stageRe = () => {
    const names = [...labels.values()].map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return names ? new RegExp(`^(?:${names})(?: et (?:${names}))?\\s+${STAGE_VERB}`, 'i') : null;
  };

  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (!l) { blank = true; continue; }
    const wasBlank = blank;
    blank = false;
    if (RE_PAGE.test(l)) { blank = wasBlank; continue; }
    if (RE_BREAK.test(l)) { push('scene', '* * *'); continue; }

    if (isHeading(l)) {
      const m = /^(.*?)[\s,.–—:-]+(sc[eèé]ne\s+.*)$/i.exec(l);
      if (isAct(l) && m && isScene(m[2])) { push('acte', m[1]); push('scene', m[2]); }
      else push(isScene(l) ? 'scene' : 'acte', l);
      continue;
    }

    let s = strong(l);
    if (s && ignore.has(slug(s.name))) s = null;
    if (s?.compound && (known.has(s.compound) || !known.has(slug(s.name)))) s = null;
    // « ATTENTION : … » au milieu d'une réplique : une annotation n'est admise qu'après un nom connu.
    if (s && s.noted && !known.has(slug(s.name))) s = null;
    if (s && ctx.aloneMode && !known.has(slug(s.name))) s = null;
    if (s) { speak(s.name, s.note, s.text); continue; }

    const a = RE_ALONE.exec(l);
    if (a && !isStop(a[1])) {
      const bare = RE_ALONE_BARE.test(l), id = slug(a[1]);
      const nxt = nextText(i);
      const follows = nxt && !isHeading(nxt);
      if (known.has(id) && follows && (ctx.aloneMode || (bare && !strong(nxt) && (wasBlank || !current)))) {
        speak(cleanName(a[1]), cleanNote(a[2]), '');
        continue;
      }
      // « PIERRE-OUI » : le tiret collé appartient à la réplique, pas au nom.
      const cut = l.indexOf('-');
      if (bare && cut > 0 && !known.has(id) && known.has(slug(l.slice(0, cut)))) {
        speak(cleanName(l.slice(0, cut)), '', l.slice(cut + 1).trim());
        continue;
      }
    }
    if (ctx.dotMode) {
      const d = RE_DOT.exec(l);
      if (d && known.has(slug(d[1]))) { speak(cleanName(d[1]), cleanNote(d[2]), d[3]); continue; }
    }
    const ta = ctx.titleMode && RE_TITLE_ALONE.exec(l);
    if (ta && cast.has(slug(ta[1])) && known.has(slug(ta[1])) && nextText(i) && !isHeading(nextText(i))) {
      speak(cleanName(ta[1]), '', '');
      continue;
    }
    const t = RE_TITLECASE.exec(l);
    if (t && known.has(slug(t[1])) && (ctx.titleMode || cast.has(slug(t[1])))) {
      speak(cleanName(t[1]), cleanNote(t[2]), t[3]);
      continue;
    }

    if (RE_PAREN.test(l) && !/[)\]].*[([]/.test(l)) {
      if (current && !current.text) { current.note = [current.note, cleanNote(l)].filter(Boolean).join(', '); continue; }
      items.push({ type: 'didascalie', text: l.replace(/^[([]\s*|\s*[)\]]\.?$/g, '') });
      // La réplique peut reprendre après une didascalie intercalée.
      if (current) current = { ...current, text: '', pending: true };
      continue;
    }
    const ended = !current || /[.!?…»")]$/.test(current.text);
    if (RE_STAGE.test(l) && ended && (!current || current.text)) { push('didascalie', l); continue; }
    if (current && current.text && ended && stageRe()?.test(l) && l.length < 200) { push('didascalie', l); continue; }

    if (current) {
      if (current.pending) { delete current.pending; items.push(current); }
      current.text = current.text ? `${current.text} ${l}` : l;
    } else items.push({ type: 'didascalie', text: l });
  }

  const out = items.filter(it => it.type !== 'replique' || it.text);
  const counts = new Map();
  for (const it of out) if (it.type === 'replique') for (const id of it.speakers) counts.set(id, (counts.get(id) || 0) + 1);
  out.forEach((it, n) => { it.n = n; delete it.pending; });
  // Corrections faites dans l'appli : appliquées seulement si la ligne d'origine n'a pas changé.
  for (const [n, e] of Object.entries(options.edits || {})) {
    const it = out[n];
    if (it && it.type !== 'acte' && it.type !== 'scene' && it.text === e.from && e.to) { it.original = it.text; it.text = e.to; }
  }

  const header = lines.slice(0, start).filter(l => l && !RE_PAGE.test(l));
  const characters = [...counts].filter(([id]) => !EVERYONE.has(id))
    .map(([id, count]) => ({ id, name: labels.get(id) || cast.get(id) || id.toUpperCase(), count, listed: cast.has(id) }))
    .sort((a, b) => b.count - a.count);
  const silent = [...cast].filter(([id]) => !counts.has(id)).map(([, n]) => n);
  return { title: guessTitle(header), header, items: out, characters, silent };
}

function guessTitle(header) {
  for (const l of header.slice(0, 6)) {
    const m = /^titre\s*[:–—-]\s*(.+)$/i.exec(l);
    if (m) return m[1];
  }
  const at = header.findIndex(x => RE_CAST.test(x) || RE_CAST_INLINE.test(x));
  const l = header.slice(0, at < 0 ? header.length : at).find(x => x.length < 90);
  return l ? l.replace(/^["«\s]+|["»\s]+$/g, '') : '';
}

/** Une réplique appartient au rôle choisi, y compris « PIERRE ET MARIE » et « TOUS ». */
export const isMine = (item, roleId) => item.type === 'replique' && !!roleId
  && (item.speakers.includes(roleId) || item.speakers.some(s => EVERYONE.has(s)));

/** Ce qui se dit vraiment : sans les indications entre parenthèses. */
export const spokenText = t => t.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.…])/g, '$1').trim();
