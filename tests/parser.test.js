import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { parsePlay, isMine, spokenText } from '../public/js/parser.js';
import { docxToText } from '../public/js/docx.js';

const piece = readFileSync(new URL('./piece.txt', import.meta.url), 'utf8');
const reps = p => p.items.filter(i => i.type === 'replique');
const brief = p => reps(p).map(r => `${r.speakers.join('+')}|${r.text}`);
const ids = p => p.characters.map(c => c.id).sort();

test('pièce complète : en-tête ignoré, rôles, scènes, didascalies', () => {
  const p = parsePlay(piece);
  assert.equal(p.title, 'LE PHARE ÉTEINT');
  assert.deepEqual(ids(p), ['jean-luc', 'lucie', 'marie', 'pierre']);
  assert.equal(p.items[0].text, 'ACTE I');
  assert.equal(reps(p).length, 12);
  assert.match(reps(p)[0].text, /^Tu entends le vent/);
  assert.deepEqual(p.items.filter(i => i.type === 'acte' || i.type === 'scene').map(i => i.text), ['ACTE I', 'Scène 1', 'Scène 2', 'ACTE II', 'SCÈNE 1']);
  const d = p.items.filter(i => i.type === 'didascalie').map(i => i.text);
  assert.deepEqual(d, ['Une pièce ronde. Le vent souffle.', 'Lucie ouvre la porte.', 'JEAN-LUC sort.', 'Rideau.']);
  assert.equal(reps(p)[2].note, 'à Marie');
  assert.match(reps(p).find(r => r.note === 'inquiet').text, /feu et racontez/);
});

test('LUCIE choisie : jamais les répliques de PIERRE', () => {
  const mine = parsePlay(piece).items.filter(i => isMine(i, 'lucie'));
  assert.deepEqual(mine.map(i => i.name), ['LUCIE', 'LUCIE', 'LUCIE', 'MARIE ET LUCIE', 'LUCIE', 'TOUS']);
  assert.ok(!mine.some(i => i.speakers.includes('pierre')));
  assert.equal(parsePlay(piece).items.filter(i => isMine(i, null)).length, 0);
});

test('LUC et JEAN-LUC sont deux rôles distincts', () => {
  const p = parsePlay('LUC- Bonjour.\nJEAN-LUC- Salut.\nLUC- Ça va ?\nJEAN-LUC- Oui.');
  assert.deepEqual(ids(p), ['jean-luc', 'luc']);
  assert.equal(p.items.filter(i => isMine(i, 'luc')).length, 2);
});

test('liste de personnages sans rubrique ni acte', () => {
  const p = parsePlay('Mon titre\n\nPIERRE- le père\nMARIE- sa fille\n\nPIERRE- Bonjour.\nMARIE- Bonsoir.');
  assert.deepEqual(brief(p), ['pierre|Bonjour.', 'marie|Bonsoir.']);
});

test('rubrique Personnages sans acte : la liste ne devient pas dialogue', () => {
  for (const list of ['PIERRE\nMARIE', 'PIERRE, 40 ans\nMARIE, 30 ans', 'Pierre : boulanger\nMarie : cliente', 'PIERRE MARTIN, boulanger\nMARIE DUPONT, cliente']) {
    const p = parsePlay(`Titre\nPersonnages :\n${list}\n\nPIERRE- Bonjour.\nMARIE- Bonsoir.\nPIERRE- Adieu.`);
    assert.deepEqual(brief(p), ['pierre|Bonjour.', 'marie|Bonsoir.', 'pierre|Adieu.'], list);
  }
});

test('dialogue direct sans en-tête', () => {
  assert.deepEqual(brief(parsePlay('PIERRE- Bonjour.\nMARIE- Oui.\nPIERRE- Bien.')), ['pierre|Bonjour.', 'marie|Oui.', 'pierre|Bien.']);
});

test('variantes de séparateur', () => {
  for (const s of ['- ', ' - ', ' : ', ': ', ' — ', '. – ', '. - ', '-'])
    assert.deepEqual(brief(parsePlay(`PIERRE${s}Bonjour toi.\nMARIE${s}Oui.\nPIERRE${s}Bien.`)), ['pierre|Bonjour toi.', 'marie|Oui.', 'pierre|Bien.'], JSON.stringify(s));
});

test('nom seul sur sa ligne, avec aparté', () => {
  const p = parsePlay('PIERRE\nBonjour.\nComment vas-tu ?\n\nMARIE, à part\nEncore lui.\n\nPIERRE (bas)\nPardon ?\n\nMARIE\nNON\n\nJEAN-LUC\nMoi.\n\nJEAN-LUC\nToujours moi.');
  assert.deepEqual(brief(p), ['pierre|Bonjour. Comment vas-tu ?', 'marie|Encore lui.', 'pierre|Pardon ?', 'marie|NON', 'jean-luc|Moi.', 'jean-luc|Toujours moi.']);
  assert.equal(reps(p)[1].note, 'à part');
});

test('noms en minuscules et noms suivis d’un point', () => {
  assert.deepEqual(brief(parsePlay('Pierre : Bonjour.\nMarie : Oui.\nPierre : Bien.\nMarie : Voilà.')), ['pierre|Bonjour.', 'marie|Oui.', 'pierre|Bien.', 'marie|Voilà.']);
  assert.deepEqual(brief(parsePlay('PIERRE. Bonjour.\nMARIE. Oui.\nPIERRE. Bien.\nMARIE. Voilà.')), ['pierre|Bonjour.', 'marie|Oui.', 'pierre|Bien.', 'marie|Voilà.']);
});

test('noms avec titre, accent, numéro', () => {
  const p = parsePlay('MME DUPONT- Bonjour.\nM. LEFÈVRE- Oui.\nGARDE 1- Halte.\nÉLOÏSE- Moi.\nMME DUPONT- Bien.');
  assert.deepEqual(ids(p), ['eloise', 'garde-1', 'm-lefevre', 'mme-dupont']);
});

test('réplique en capitales et tiret collé', () => {
  const p = parsePlay('PIERRE- NON !\nMARIE- OUI\nPIERRE-OUI\nMARIE-Bon.\nPIERRE- Je viens demain - ou après.');
  assert.deepEqual(brief(p), ['pierre|NON !', 'marie|OUI', 'pierre|OUI', 'marie|Bon.', 'pierre|Je viens demain - ou après.']);
});

test('décor par acte dans l’en-tête, acte et scène sur une ligne', () => {
  const p = parsePlay('Titre\nActe I : le salon\nActe II : le jardin\n\nACTE I, SCÈNE 1\nPIERRE- Bonjour.\nMARIE- Oui.');
  assert.deepEqual(p.items.map(i => i.type), ['acte', 'scene', 'replique', 'replique']);
});

test('numéros de page ignorés, corrections manuelles', () => {
  assert.equal(reps(parsePlay('PIERRE- Bonjour\n- 12 -\ntoi.\nMARIE- Oui.'))[0].text, 'Bonjour toi.');
  const t = 'PIERRE- Voici.\nATTENTION: danger.\nPIERE- Encore.\nMARIE- Oui.';
  const p = parsePlay(t, { ignore: ['attention'], merge: { piere: 'pierre' } });
  assert.deepEqual(brief(p), ['pierre|Voici. ATTENTION: danger.', 'pierre|Encore.', 'marie|Oui.']);
});

test('texte dit sans indications', () => assert.equal(spokenText('Rien (elle rit) du tout.'), 'Rien du tout.'));

test('lecture d’un .docx compressé', async () => {
  const xml = Buffer.from('<w:body><w:p><w:r><w:t>PIERRE</w:t></w:r><w:r><w:t xml:space="preserve">- L&amp;été </w:t></w:r></w:p><w:p><w:r><w:t>MARIE- Oui.</w:t></w:r></w:p></w:body>');
  const name = Buffer.from('word/document.xml'), data = deflateRawSync(xml);
  const loc = Buffer.alloc(30); loc.writeUInt32LE(0x04034b50); loc.writeUInt16LE(8, 8); loc.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(data.length, 20); cen.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + data.length, 16);
  const z = Buffer.concat([loc, name, data, cen, name, end]);
  const t = await docxToText(z.buffer.slice(z.byteOffset, z.byteOffset + z.length));
  assert.deepEqual(brief(parsePlay(t)), ['pierre|L&été', 'marie|Oui.']);
});

test('présentation classique : ACTEURS, apartés, noms composés', () => {
  const p = parsePlay("LA FARCE\nACTEURS\nHARPIN, père de Cléon.\nCLÉON, fils d'Harpin.\nLA FLÈCHE, valet.\n\nACTE PREMIER\nSCÈNE PREMIÈRE. - CLÉON, HARPIN\n\nCLÉON. - Hé quoi ?\nHARPIN, bas, à part. - Hors d'ici !\nLA FLÈCHE, à part. - Je n'ai rien vu : rien.\nMAÎTRE JACQUES.- Monsieur.");
  assert.deepEqual(brief(p), ['cleon|Hé quoi ?', "harpin|Hors d'ici !", "la-fleche|Je n'ai rien vu : rien.", 'maitre-jacques|Monsieur.']);
});

test('noms seuls en minuscules, annoncés dans la liste', () => {
  const p = parsePlay('Personnages\nLucie\nPierre\n\nScène 1\nPierre\nBonjour.\nLucie\nOui.\nPierre\nBien.');
  assert.deepEqual(brief(p), ['pierre|Bonjour.', 'lucie|Oui.', 'pierre|Bien.']);
});

test('pages entre crochets, journées et séparateurs de scène', () => {
  const p = parsePlay('Titre\nPersonnages\nPIERRE\nLUCE\n[Page originale 9]\n\nPrologue\n\nDans le jardin.\n\nPIERRE.- Et voilà.\n\n[Page originale 10]\n\nLUCE.- Oui.\n\n* * *\n\nDans le parc, le matin.\n\nPIERRE.- Bon.\n\nDeuxième jour\n\nAu matin.\n\nLUCE.- Non.');
  assert.deepEqual(p.items.map(i => `${i.type}|${i.text}`), ['acte|Prologue', 'didascalie|Dans le jardin.', 'replique|Et voilà.', 'replique|Oui.', 'scene|* * *', 'didascalie|Dans le parc, le matin.', 'replique|Bon.', 'acte|Deuxième jour', 'didascalie|Au matin.', 'replique|Non.']);
});
