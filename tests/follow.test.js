import test from 'node:test';
import assert from 'node:assert/strict';
import { LineFollower, SilenceFollower } from '../public/js/follow.js';

const line = 'Tu entends le vent ? Il tourne. Il va falloir allumer la lampe avant la nuit.';
const after = (text, heard, ms) => { const f = new LineFollower(text); f.update(heard, 1000); return f.finished(1000 + ms); };

test('fin de réplique : enchaîne vite', () => {
  assert.equal(after(line, 'tu entends le vent il tourne il va falloir allumer la lampe avant la nuit', 400), true);
  assert.equal(after(line, 'tu entends le vent il tourne il va falloir allumer la lampe avant la nuit', 200), false);
});
test('pause dramatique au milieu : n’enchaîne jamais', () => {
  assert.equal(after(line, 'tu entends le vent', 60000), false);
  assert.equal(after(line, 'tu entends le vent il tourne il va falloir', 60000), false);
});
test('erreurs de reconnaissance et petits écarts tolérés', () => {
  assert.equal(after(line, 'tu entend le vend il tourne il faut allumer la lampe avant la nuit', 400), true);
  assert.equal(after(line, 'il tourne il va falloir allumer la lampe avant la nuits', 400), true);
  assert.equal(after(line, 'tu entends le vent il tourne il va falloir allumer la lampe avant', 1000), true);
});
test('mot final répété au début : ne trompe pas', () => {
  assert.equal(after('Non, je ne partirai pas ce soir, je te dis que non.', 'non', 60000), false);
  assert.equal(after('La nuit tombe sur le port et je marche seul dans la nuit.', 'la nuit', 60000), false);
});
test('réplique très courte', () => {
  assert.equal(after('Oui.', 'oui', 400), true);
  assert.equal(after('Oui.', 'huit', 500), false);
  assert.equal(after('Oui.', 'huit', 1500), true);
  assert.equal(new LineFollower('Oui.').finished(99999), false);
});
test('un autre texte ne déclenche rien', () => assert.equal(after(line, 'bonjour je commande une pizza pour ce soir merci', 60000), false));
test('les indications ne sont pas attendues', () => assert.equal(after('Rien du tout (elle sort en pleurant).', 'rien du tout', 400), true));

const simulate = (text, plan) => {
  const f = new SilenceFollower(text); let now = 0;
  for (const [ms, level] of plan) for (let t = 0; t < ms; t += 50) { now += 50; f.update(level, now); if (f.finished(now)) return now; }
  return null;
};
test('mode silence : une pause précoce est ignorée, la fin est détectée', () => {
  assert.equal(simulate(line, [[500, 0.002], [1000, 0.1], [8000, 0.002]]), null);
  const t = simulate(line, [[500, 0.002], [1500, 0.1], [2000, 0.002], [3000, 0.1], [3000, 0.002]]);
  assert.ok(t > 7000 && t < 7900, String(t));
  assert.equal(simulate(line, [[10000, 0.002]]), null);
});
test('pause avant le dernier mot d’une réplique courte', () => {
  assert.equal(after('Et les autres ?', 'et les', 1800), false);
  assert.equal(after('Et les autres ?', 'et les autres', 400), true);
});
test('après un souffle, on ne redemande pas le début', () => {
  const f = new LineFollower(line, 8);
  assert.equal(f.finished(99999), false);
  f.update('allumer la lampe avant la nuit', 1000);
  assert.equal(f.finished(1400), true);
});
test('texte mal reconnu mais dit en entier : on enchaîne après un silence plus long', () => {
  const heard = 'tu attends le temps il tombe il faudrait une rampe avant le bruit là';
  assert.equal(after(line, heard, 1000), false);
  assert.equal(after(line, heard, 2600), true);
});
test('mode silence : voix faible de téléphone détectée', () => {
  const t = simulate(line, [[400, 0.001], ...Array.from({ length: 14 }, () => [[250, 0.014], [100, 0.003]]).flat(), [2000, 0.001]]);
  assert.ok(t && t > 5000 && t < 6400, String(t));
});
test('mode silence : fonctionne malgré un bruit de fond fort', () => {
  const t = simulate(line, [[1000, 0.04], ...Array.from({ length: 14 }, () => [[250, 0.13], [100, 0.05]]).flat(), [3000, 0.04]]);
  assert.ok(t && t > 5600 && t < 7500, String(t));
});
test('dire autre chose ne fait pas avancer, dire ensuite la réplique si', () => {
  const faux = "un deux un deux ici sur Firefox ça a l'air de marcher";
  for (const t of ["Allons mon cœur bien sûr qu'il va revenir. Depuis le temps tu le connais.", 'Enfin.', 'Et les autres ?']) {
    assert.equal(after(t, faux, 20000), false, t);
    assert.equal(after(t, faux + ' ' + t, 1000), true, t);
  }
});
