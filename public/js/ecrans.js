// Outils communs aux écrans.
import { api, getCode } from './api.js';

const avis = document.getElementById('avis');
let avisTimer = 0;

export function h(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return e;
}
export function notice(text, ms = 6000) { avis.textContent = text; clearTimeout(avisTimer); avisTimer = setTimeout(() => { avis.textContent = ''; }, ms); }
export const go = path => { location.hash = path; };
export const pref = (k, d) => localStorage.getItem('pref:' + k) ?? d;
export const setPref = (k, v) => localStorage.setItem('pref:' + k, v);
export const back = (href, text = 'Retour') => h('a', { class: 'bouton discret', href }, text);
export const head = (title, left, right) => h('header', { class: 'page' }, left, h('h1', {}, title), right);
/** Exécute une action en bloquant son bouton, et affiche l'erreur éventuelle. */
export const act = fn => async e => {
  const b = e.currentTarget;
  b.disabled = true;
  try { await fn(e); } catch (err) { notice(err.message); } finally { b.disabled = false; }
};
export const choice = (id, label, options, value, onchange) => [h('label', { for: id }, label),
  h('select', { id, onchange: e => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)))];

export function inviteButton() {
  return h('button', { class: 'inviter', onclick: () => {
    const link = `${location.origin}/#code=${encodeURIComponent(getCode())}`;
    const field = h('input', { readonly: 'readonly', value: link, 'aria-label': 'Lien d’invitation', onfocus: e => e.target.select() });
    const box = h('dialog', { onclose: () => box.remove() },
      h('h2', {}, 'Inviter la troupe'),
      h('p', {}, 'Envoyer ce lien. Il ouvre l’application directement, sans compte ni mot de passe.'), field,
      h('p', { class: 'doux' }, 'Toute personne qui a ce lien peut voir et modifier les pièces.'),
      h('div', { class: 'rangee' },
        h('button', { class: 'principal', onclick: act(async () => { await navigator.clipboard.writeText(link); notice('Lien copié.'); }) }, 'Copier'),
        navigator.share ? h('button', { onclick: act(async () => { try { await navigator.share({ title: 'Répliques', url: link }); } catch { /* partage annulé */ } }) }, 'Partager') : null,
        h('button', { onclick: () => box.close() }, 'Fermer')));
    document.body.append(box);
    box.showModal();
  } }, 'Inviter');
}

export function duration(seconds) {
  const m = Math.ceil(seconds / 60);
  return m <= 1 ? 'environ une minute' : m < 90 ? `environ ${m} minutes` : `environ ${Math.round(m / 60)} heures`;
}

/** Lance la génération des voix et suit son avancée jusqu'au bout. */
export class VoiceWatch {
  constructor(id, from, onchange) { this.id = id; this.from = from; this.onchange = onchange; this.start = null; this.timer = 0; this.closed = false; this.tick(); }
  async tick() {
    clearTimeout(this.timer);
    let s;
    try { s = await api.voices(this.id, this.from); } catch (e) { s = { ...this.state, erreur: e.message }; }
    if (this.closed) return;
    const now = Date.now();
    if (!this.start && s.secondes !== undefined) this.start = { t: now, left: s.secondes };
    const gone = this.start ? this.start.left - s.secondes : 0, rate = gone > 20 ? gone / ((now - this.start.t) / 1000) : 3;
    s.attente = s.secondes / rate + (gone > 20 ? 0 : 45);
    this.state = s;
    await this.onchange(s);
    if (!this.closed && s.etat !== 'pret') this.timer = setTimeout(() => this.tick(), s.etat === 'limite' ? 60_000 : 6000);
  }
  close() { this.closed = true; clearTimeout(this.timer); }
}
/** Pourquoi une voix manque, et quand elle sera là. */
export function whyMissing(s) {
  if (!s || s.erreur) return `Raison : connexion au serveur impossible. ${s?.erreur || ''}`;
  if (s.etat === 'limite') return `Raison : la limite gratuite du mois est atteinte. La préparation reprendra le ${new Date(s.reprise).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }).replace(/^1 /, '1er ')}.`;
  if (s.etat === 'pret') return 'Raison : cette réplique n’a pas pu être préparée. Elle sera retentée demain.';
  return `Raison : la répétition va plus vite que la préparation des voix. Il reste ${s.manquantes} répliques, prêtes dans ${duration(s.attente)}.`;
}
