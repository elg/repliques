# Répliques

Application web pour répéter un rôle de théâtre : elle dit les répliques des autres personnages avec des voix artificielles, écoute la sienne et enchaîne quand elle est finie.

- Texte en .docx, .txt ou collé ; personnages, actes, scènes et didascalies reconnus automatiquement.
- Une voix par personnage, choisie d'après le prénom (un clic pour passer d'homme à femme).
- Fin de réplique détectée par la reconnaissance vocale du navigateur, ou à défaut par le silence.
- Souffleur, répliques floutées, reprise là où l’on s’est arrêté.
- Correction d’une ligne pour toute la troupe (crayon), avec retour au texte d’origine.
- Sa propre voix pour une réplique précise (micro), ou pour tout un rôle.
- Partagée par une troupe grâce à un lien d'invitation, sans compte.

Testée surtout dans Firefox et Chrome, sur Windows et Android.

## Essayer sur son ordinateur

Il faut [Node.js](https://nodejs.org) 20 ou plus récent.

    npm install
    npm run modele    # une fois : télécharge le modèle de voix (environ 400 Mo) dans .data/modele
    npm run dev

Puis ouvrir http://localhost:8114/#code=repetition. Les pièces et les voix sont stockées dans `.data/`.
Sans le modèle, l'appli marche aussi, mais les voix restent à préparer (la qualité réduite utilise les voix de l'appareil).

Tests : `npm test`.

## Organisation

- `public/` : l'application, en JavaScript sans outil de construction.
  `js/parser.js` lit le texte, `js/follow.js` et `js/listen.js` décident de la fin d'une réplique,
  `js/cast.js` attribue les voix, `js/voices.js` les lit, `js/repetition.js` est l'écran de répétition.
- `server/api.js` : le service partagé par la troupe, protégé par le code `TROUPE_CODE`.
- `server/voix.js` et `server/tts.js` : préparent les voix manquantes en arrière-plan et les stockent avec la pièce.
  Plafond mensuel de calcul : `MONTH_LIMIT`.
- `netlify/` : les fonctions en ligne. `server/dev.js` fait la même chose en local.
- `scripts/generer.js` : prépare sur son ordinateur les voix d'une pièce en ligne, sans consommer l'offre gratuite.

## Mettre en ligne sa propre version

L'appli est faite pour Netlify (l'offre gratuite suffit, sans carte bancaire).

1. Créer un site Netlify relié à ce dépôt, ou utiliser `npx netlify-cli deploy --prod`.
2. Dans les variables d'environnement du site, définir `TROUPE_CODE` : une suite de lettres et de chiffres difficile à deviner.
3. Le lien d'invitation est `https://<le-site>.netlify.app/#code=<TROUPE_CODE>`.

Chaque mise en production consomme une partie des crédits gratuits du mois : mieux vaut regrouper les modifications.
Ne jamais publier le fichier `.env`, qui contient le code de la troupe.

## Licence

Code sous licence GNU Affero General Public License, version 3 ou ultérieure : voir `LICENSE`.
Toute version modifiée mise à disposition en ligne doit aussi publier son code.

`server/tts.js` est adapté de l'exemple Node.js officiel de Supertonic (licence MIT).
Les voix, le modèle et les données de prénoms ont leurs propres conditions : voir `MODELE.md`.
