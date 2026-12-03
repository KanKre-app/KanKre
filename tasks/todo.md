# Tâches KanKre

Définition de « terminé » : tests unitaires verts, `node tests/e2e/run.mjs` vert, `npm run build` sans erreur,
comportement vérifié à l'exécution, SPEC/plan mis à jour.

## Phase A — Corrections demandées après essai iPhone

- [x] **T1 — Clé API et réglages persistants** (fait ; validé sur iPhone par l'utilisateur)
- [x] **T2 — Recadrage : le coin le plus proche suit le doigt** (fait ; validé sur iPhone par l'utilisateur)

### Checkpoint A — fait

## Phase B — Schémas fidèles (« lissage de formes », principe d'une tablette graphique)

Décision utilisateur : on abandonne le redessin par IA (coordonnées inventées -> chevauchements) pour une
**vectorisation fidèle de la photo** : les formes sont celles du dessin, lissées/parfaites, les libellés replacés à
leur position d'origine. Lancé automatiquement pour chaque schéma détecté (c'est local et gratuit : pas de quota).

Résultat du test d'exploration (photo réelle, schéma du tube) : extraction de l'encre excellente (lignes du cahier
supprimées, noir/rouge séparés) ; droites bien détectées ; ellipses et arcs mal détectés ; le texte manuscrit crée de
fausses formes -> il faut masquer les zones de texte avant d'ajuster les formes.

- [x] **T3 — Mesures de qualité (pures, testées)** (fait, commit 4ebf4b2 ; 14 tests)
  - Critères : `findTextCollisions(boxes)` (chevauchements de libellés) ; `coverageScore(inkMask, svgRaster)`
    (fidélité : part de l'encre d'origine retrouvée + part de traits SVG sans encre en face) ; tests unitaires.
  - Dépendances : aucune. Fichiers : `src/quality.js`, `tests/quality.test.js`. Taille : S.
- [x] **T4 — Détecter et découper les schémas + libellés positionnés** (fait ; 14 tests unitaires + 7 contrôles e2e avec API simulée ;
  À VALIDER avec la vraie API : Gemini renvoie-t-il des `box_2d` justes et des libellés séparés avec le prompt actuel ?
  La bascule « Redessiné » est désactivée jusqu'à T6.)
  - Retour d'essai iPhone (1re version) et corrections T4b, faites : format de bloc par lignes au lieu de JSON (les antislashs
    LaTeX cassaient ou déformaient le JSON) ; découpe sur dessin + libellés (plus de libellés coupés) ; consigne « un mot =
    un libellé », libellé `math` en LaTeX pour `T_{high}`, croix/points/flèches exclus des libellés ; « schéma » réduit à
    un libellé fusionné dans le schéma voisin ; bloc illisible -> un nouvel essai automatique + bloc brut consultable.
  - À valider sur iPhone : « flame front » et « DTD » dans le schéma 1 ; 3 libellés « Zone » séparés dans le schéma 2.
  - Critères : la requête de transcription renvoie, pour chaque schéma, `box_2d` (0-1000, ordre ymin,xmin,ymax,xmax)
    et la liste de ses libellés (texte + `box_2d`) ; le schéma est découpé dans la photo avec une marge ; chaque schéma
    s'affiche avec bascule « Original / Redessiné » (l'original est toujours disponible) ; boîte invalide -> pas de découpe.
  - Vérification : test unitaire de la conversion box_2d -> pixels (ordre, bornes, marge) ; e2e avec réponse simulée.
  - Dépendances : aucune. Fichiers : `src/figures.js`, `src/gemini.js`, `src/prompt.js`, `src/render.js`, `src/main.js`. Taille : M.
- [ ] **T5 — Prototype du vectoriseur (Python/OpenCV, hors application)** — porte de décision
  - Étapes : extraction de l'encre (normaliser l'éclairage, seuil, rouge par teinte) ; masquage des zones de libellés ;
    amincissement des traits -> graphe de traits -> découpe aux jonctions et aux coins ; ajustement droite / arc /
    ellipse avec seuil d'erreur (sinon courbe lissée) ; pointes de flèches ; rendu SVG + libellés replacés.
  - Critères : sur les 2 schémas de la page de référence, aucun chevauchement de libellés, fidélité mesurée par T3
    au-dessus d'un seuil fixé avec l'utilisateur, et jugement visuel de l'utilisateur (« même schéma, en propre »).
  - Décision à la fin : porter en JavaScript (OpenCV.js ~10 Mo à charger une fois, ou code JS pur testable) ou abandonner.
  - Dépendances : T3 (mesures), T4 (positions des libellés). Fichiers : hors dépôt d'abord (dossier temporaire). Taille : M.
- [ ] **T6 — Port JavaScript du vectoriseur + intégration automatique**
  - Critères : modules purs testés (seuillage, amincissement, ajustement) ; exécution sur iPhone en temps raisonnable
    (mesuré, avec indicateur de progression) ; lancé pour chaque schéma détecté ; en cas d'échec, l'original reste affiché.
  - Dépendances : T5 validé. Taille : L -> à redécouper après T5.
- [ ] **T7 — Évaluation par l'utilisateur sur iPhone** (page de référence « Chapter 8 », 2 schémas)

### Checkpoint B
- [ ] Schémas de la page de référence fidèles et lisibles, OU décision de s'en tenir à l'original + libellés.

## Phase C — Produit (ordre à confirmer après B)

- [ ] T8 — Dépôt GitHub sous le compte **KanKre-app** (créé par l'utilisateur) + déploiement GitHub Pages + installation sur l'écran d'accueil (PWA, manifeste, icône)
- [ ] T9 — Stockage IndexedDB : matières > chapitres > notes (exercices = type de note), photo originale conservée
- [ ] T10 — Hors ligne (service worker), recherche plein texte
- [ ] T11 — Export / import ZIP
- [ ] T12 — Moteur Local (mesurer d'abord la faisabilité sur iPhone ; le vectoriseur de T5/T6 en fait partie)
- [ ] T13 — Détection automatique des bords de la page (même brique d'extraction d'encre/contours)
- [ ] T14 — Mise en forme fidèle du manuscrit (reportée par l'utilisateur)
- [ ] T15 — Revue de sécurité (clé API, XSS, CSP) et revue de code avant publication

## Process
- [ ] `git init` + premier commit propre (le `.gitignore` protège déjà photos et clés)
- [ ] `CONSTRAINTS.md` : niveau de qualité écrit (tests, accessibilité, performance) via le skill constraint-driven-development
