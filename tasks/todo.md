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
- [x] **T5 — Prototype du vectoriseur (Python/OpenCV, hors application)** — porte de décision (clos ci-dessous)
  - Résultat prototype : F1 0,99 sur les 2 schémas (rappel 0,985–0,990, précision 0,988–0,998, tolérance 3 px),
    0 collision de libellés, identique avec boîtes de libellés décalées de ±16 % ; reste : jugement visuel utilisateur.
  - Retour utilisateur (v1 refusée) : pointillés cassés/non rouges, doubles flèches fausses, jonctions du tube ouvertes,
    police variable -> catalogue de formes ajustables (v2 dans le dossier temporaire : t5_vec2.py). Police : une seule taille, pas de style.
  - État v2 : pointillés (chaînes + stroke-dasharray + couleur), têtes de flèche par analyse de l'encre, jonctions fermées,
    tube parallèle. Reste : pointillés fig1 perdus, flèche courbe « close » sans tête, fausses têtes sur arcs, croix « x », zigzag rouge fig2.
  - v2.1 : têtes de flèche par ajustement de gabarit (pointe, angles, longueurs) sur l'encre + vérification de l'encre expliquée ;
    pointillés plus sensibles. Bon sur la plupart des doubles flèches, mais réglage fragile (seuil trop strict = têtes perdues,
    trop souple = fausses têtes). Décision à prendre avec l'utilisateur : poursuivre les règles, ou approche hybride.
  - Décision utilisateur : continuer jusqu'au dessin parfait + chercher l'état de l'art.
  - v3 (état de l'art : points clés de flèches à la Arrow R-CNN + gabarit ajusté ; jonctions) : Gemini fournira les extrémités des flèches
    (et lesquelles ont une tête), le gabarit de pointe est ajusté sur l'encre autour. 9/9 et 3/3 têtes correctes, y compris avec
    points clés décalés de ±10 px (1 tête perdue sur 12). Croix « x » = libellé. Pointillés : chaînage + ajustement de courbe (RANSAC).
    Reste : miettes près des jonctions (triangle fig1, crochet rouge fig2), pointillé fig2 x=735 incomplet, tête perdue si point clé trop décalé,
    prompt Gemini à étendre (arrows: extrémités + tête) en T6.
  - Technique « repasser sur le dessin » (t5_trace.py, proposée par l'utilisateur) : encre du dessin sans fond/quadrillage/texte,
    classée par couleur de trait (noir/rouge/bleu/vert, couleur = pixels les plus foncés de la couche), contours lissés (x3 + flou + seuil)
    en chemins SVG sur fond blanc, libellés replacés en texte. Aucune règle par forme : fidèle à tout schéma. Robuste aux boîtes de libellés
    imprécises (effacement par amas dont ≥55 % est dans la boîte). À valider par l'utilisateur ; remplace la reconnaissance de formes si accepté.
  - Étapes : extraction de l'encre (normaliser l'éclairage, seuil, rouge par teinte) ; masquage des zones de libellés ;
    amincissement des traits -> graphe de traits -> découpe aux jonctions et aux coins ; ajustement droite / arc /
    ellipse avec seuil d'erreur (sinon courbe lissée) ; pointes de flèches ; rendu SVG + libellés replacés.
  - Critères : sur les 2 schémas de la page de référence, aucun chevauchement de libellés, fidélité mesurée par T3
    au-dessus d'un seuil fixé avec l'utilisateur, et jugement visuel de l'utilisateur (« même schéma, en propre »).
  - Décision à la fin : porter en JavaScript (OpenCV.js ~10 Mo à charger une fois, ou code JS pur testable) ou abandonner.
  - Dépendances : T3 (mesures), T4 (positions des libellés). Fichiers : hors dépôt d'abord (dossier temporaire). Taille : M.
- [x] **T5 clos** : méthode retenue par l'utilisateur = « repasser sur le dessin » (version v1 : extraction + lissage d'origine, couleurs libres
  pour le dessin et les libellés). La reconnaissance de formes (catalogue, flèches par points clés) est abandonnée : le prompt n'a donc
  PAS besoin de l'extension `arrows:`. Limites connues : encre très pâle (jaune clair) perdue en partie ; croix « x » = libellé ; quelques
  tronçons de quadrillage collés au dessin peuvent subsister.
- [x] **T6 — Port JavaScript du vectoriseur + intégration automatique** (fait ; reste à valider sur iPhone : durée réelle, rendu)
  - `src/vectorize.js` (pur, 12 tests), `src/vectorize.worker.js` (calcul hors fil principal), `src/redraw.js` (conversion box_2d -> pixels, 3 tests),
    bouton « Redessiné » activé automatiquement pour chaque schéma découpé, original toujours disponible, échec -> original conservé.
  - Mesuré sur PC (Chrome) : ~1,3 s par schéma ; rendu identique au prototype Python sur les 2 schémas de référence.
- [x] **T6b — Redessin robuste aux boîtes imprécises du modèle** (retours iPhone : texte voisin dans le schéma, libellés dessinés ET écrits, chevauchements)
  - locateText : l'encre de chaque libellé est retrouvée sur l'image (amas attribué au libellé qui le contient ; à égalité, plus petite boîte), lettres collées à un trait découpées ; texte propre posé sur la boîte mesurée.
  - keepFigureClusters : groupes d'encre hors de la boîte du schéma écartés ; isForeignLabel : libellés à côté du dessin (paragraphes) non redessinés ; cadre du SVG resserré ; spreadLabels : textes qui se chevauchent écartés.
  - Limites : les libellés « étrangers » ne sont pas encore remis dans la transcription ; un trait coupé sous un mot collé laisse un petit vide ; seuils (6 % / 50 %) à valider sur iPhone.
- [x] **T6c — Tout repasser à l'encre, sans texte tapé** (décision utilisateur après 2e essai iPhone : boîtes de libellés trop imprécises)
  - Le texte manuscrit du schéma est repassé comme le dessin ; plus de libellés tapés (donc plus de superposition ni de placement). Retiré : locateText, spreadLabels, isForeignLabel, labelColor.
  - Texte du cours voisin (« Step 1 »…) : keepFigureClusters ne garde que les groupes d'encre en majorité dans la boîte du schéma OU dans la boîte (agrandie de 30 px) d'un de ses libellés ; le cadre du SVG est resserré sur ce qui reste. Original inchangé.
  - Limite : un élément du dessin isolé (> 41 px) hors boîte et hors libellés serait perdu ; l'original reste disponible.
- [x] **T7 — Évaluation par l'utilisateur sur iPhone** (faite par itérations : essais iPhone successifs sur « Chapter 8 », schémas 1 à 3, retours intégrés en T6b/T6c/T9c)

### Checkpoint B
- [x] Schémas fidèles et lisibles (repassés à l'encre, original toujours disponible) ; petits traits parasites de quadrillage laissés de côté par l'utilisateur.

## Phase C — Produit (ordre à confirmer après B)

- [x] T8 (fait : dépôt KanKre-app/KanKre, déploiement Pages par `.github/workflows/pages.yml` — les tests tournent avant le build —, installé sur l'iPhone) — Dépôt GitHub sous le compte **KanKre-app** (créé par l'utilisateur) + déploiement GitHub Pages + installation sur l'écran d'accueil (PWA, manifeste, icône)
- [x] T9 (fait ; à valider sur iPhone) — Stockage IndexedDB : matières > chapitres > notes (exercices = type de note), photo originale conservée
- [x] **T9b — Pages à la suite dans un chapitre** (défilement, barre d'icônes par page, indicateur « Page n / N » 2 s, ajout de page au chapitre ; à valider sur iPhone)
- [x] **T9c — Couleurs pâles (vert) + suppression d'une page + réordonnancement** (à valider sur iPhone)
  - Couleurs : couleur d'un trait mesurée sur la moyenne locale et par rapport au « noir » de la photo (encre pâle, vert/bleu fin) ; une teinte à peine différente du noir n'est plus une couche. Limite : partie très pâle du trait vert de `schema3` encore en noir.
  - Suppression : corbeille dans la barre de chaque page (confirmation, photos supprimées, renumérotation, retour à l'accueil si dernière page).
  - Ordre : ▲ ▼ et **appui long + glisser-déposer** dans la bibliothèque (`moveNote`, `reorderNotes`, `src/sortable.js`) ; champ `order` par page.
- [x] **T10 — Hors ligne + recherche plein texte** (à valider sur iPhone : ouvrir en ligne, mode avion, relancer)
  - Service worker `sw.js` généré au build (`vite.config.js` + `src/sw.template.js`) : pré-cache de tout le build, version = empreinte des fichiers, ancien cache supprimé ; seule l'origine de l'app est servie (Gemini jamais en cache). Absent en développement.
  - Recherche (`lib.search`) : titre, texte, chapitre, matière ; sans accents ni casse ; tous les mots ; extrait + chemin ; champ au-dessus de la bibliothèque.
  - Pas de recherche sur le texte des schémas (repassés à l'encre, aucun texte tapé).
- [x] **T11 — Export / import ZIP** (réglages > Sauvegarde ; à valider sur iPhone : « Enregistrer le fichier » puis Fichiers/partage)
  - ZIP : `kankre.json` (inventaire, seul fichier lu à l'import) + `Matière/Chapitre/01 - Titre.md` lisibles + `photos/` (original et page recadrée). Jamais de réglages ni de clé API.
  - Import : fusion par identifiants (relancer ne duplique rien), tout validé avant écriture (une erreur n'écrit rien), tailles bornées, types d'image restreints (jpeg/png/webp).
  - Limite : le ZIP se construit en mémoire (une bibliothèque de plusieurs centaines de Mo peut être lourde sur iPhone) ; une photo de téléphone pèse ~15 Mo.
- [x] **T12 — Moteur Local : abandonné** (décision utilisateur). Mesure PC : Florence-2 illisible sur le manuscrit (95 s de chargement, 115 s par page). Page de test, dépendance et bouton « Local » supprimés ; un seul moteur : Gemini (Cloud).
- [x] **T13 — Détection automatique des bords de la page** (à valider sur iPhone avec de vraies photos : bureau clair, ombres, page de livre)
  - `src/page-detect.js` (pur, 7 tests) : la feuille = plus grande tache claire (Otsu), écriture comblée, coins = extrêmes dans les deux diagonales ; renvoie `null` si contraste faible, trop petit ou forme douteuse (on garde alors le cadre par défaut + message). Page qui remplit la photo : coins de l'image.
  - Écran de recadrage : coins placés automatiquement, message, bouton « Détecter la page » (après « Page entière » ou un mauvais réglage). Toujours ajustables à la main.
  - Limites connues : feuille plus sombre que le fond (bureau blanc), page tournée de plus de ~45°, bords très courbes (livre ouvert) -> détection refusée ou approximative ; non testé sur de vraies photos de bureau (seulement synthétiques).
- [x] **T14 — Mise en forme fidèle du manuscrit** (à valider sur iPhone avec de vraies pages : le prompt est à ajuster selon ce que Gemini rend)
  - Prompt : section « Formatting » (niveaux de titres selon la hiérarchie de la page, `++souligné++`, `==surligné==`, gras pour le stylo d'emphase, encadrés en citation, listes à puces/numérotées/lettres/cases ☐ imbriquées, séparateurs `---`, interdiction d'ajouter une structure absente de la page).
  - Rendu : `==x==` -> surlignage jaune, `++x++` -> soulignement (marked, assaini, combinables avec gras/italique/formules, sans effet dans le code) ; 7 tests.
  - Mise en page « cahier propre » (CSS) : titre centré à double filet, sections à barre d'accent, puces colorées, encadrés bleutés, tableaux zébrés. Les anciennes pages enregistrées en profitent pour le style, pas pour les marqueurs (à retranscrire).
  - Limites : la fidélité dépend de Gemini (cases à cocher en texte ☐, couleurs de stylo = gras seulement) ; les marqueurs `==`/`++` apparaissent tels quels dans les extraits de recherche (voir « Plus tard »).
- [x] **T15 — Revue de sécurité** (faite ; revue de code générale non faite : voir `/code-review` si souhaité)
  - Vérifié : aucun secret ni donnée personnelle dans l'historique git (un seul auteur, adresse « noreply ») ; `npm audit` : 0 vulnérabilité ; clé API envoyée en en-tête (jamais dans l'adresse), absente des messages d'erreur et de l'export ZIP ; sortie du modèle toujours assainie (DOMPurify, KaTeX sans `trust`, Mermaid `strict`, SVG redessiné affiché via `<img>` donc sans script) ; DOM construit en `textContent` ; CSP : scripts `self` seulement, connexions limitées à Gemini, images `self/blob/data`.
  - Corrigé : liste des modèles construite sans HTML (`new Option`) ; nom de modèle validé avant d'entrer dans l'adresse ; liens du texte transcrit en `target=_blank rel="noopener noreferrer"` ; `referrer: no-referrer`. 6 tests ajoutés.
  - Limites acceptées : GitHub Pages ne permet pas d'en-têtes HTTP (pas de `frame-ancestors`, la CSP est en `<meta>`) ; la clé reste lisible par tout script de l'origine (d'où l'assainissement) ; consigne cachée dans une photo (injection) = au pire un texte faux, jamais du code ; les photos partent chez Google en mode Cloud (selon les conditions du palier gratuit, elles peuvent servir à l'amélioration des modèles : à garder en tête pour des documents confidentiels).

## Plus tard (retours utilisateur)
- [x] Recherche : l'arborescence reste affichée sous le champ et les résultats ; extrait en texte lisible (blocs ``` et schémas retirés, formules simplifiées : `$L_e$` -> `L_e`) ; mot trouvé en gras (`src/snippet.js`, 13 tests ; e2e).
- (aucun autre retour en attente)

## Process
- [x] Dépôt git initialisé, un commit par tranche ; `.gitignore` protège photos, clés et `tests/*.md` ; poussée faite par l'utilisateur
- [x] `CONSTRAINTS.md` (socle, couverture en cliquet 58.2 %, `npm audit`, gitleaks en CI ; accessibilité et performance écartées) + `scripts/floor-guard.mjs`, `scripts/check-coverage.mjs`, `npm run check:fast|task|full`, `CLAUDE.md`. À vérifier au premier push : l'action gitleaks tourne bien en CI (non testable en local).

## Phase D — Révision espacée (spec : `SPEC-revision.md`, plan : `tasks/plan.md`)

- [x] **R1 — Algorithme pur `src/srs.js`** (S)
  - Acceptance : états initiaux ; notes 1 à 5 -> intervalle/facilité/date attendus (tableau) ; 4,4,4 -> 1, 3, 8 jours ; échec -> 1 jour ; `ease` plancher 1,3 ; intervalle plafonné à 365 ; corriger la note du jour = une seule révision ; aucune horloge cachée.
  - Verify : `npx vitest run tests/srs.test.js` (échec d'abord) ; `npm run check:task`.
  - Files : `src/srs.js`, `tests/srs.test.js`.
- [x] **R2 — Stockage : table `schedule`, migration v1 -> v2, cycle de vie** (M)
  - Acceptance : base v2 ; pages existantes planifiées pour demain à la migration, sans toucher aux autres tables (matières, chapitres, pages, photos intacts) ; une page créée est due demain ; supprimer page/chapitre/matière supprime les plannings ; déplacer une page entre chapitres conserve le sien.
  - Verify : `npx vitest run tests/library.test.js` (migration testée en ouvrant une vraie base v1 fabriquée à la main) ; `npm run check:task`.
  - Files : `src/library.js`, `tests/library.test.js`.
  - Dépend de : R1.
- [x] **R3 — Pages dues, regroupement et notation** (M)
  - Acceptance : `dueGroups(today)` -> matière › chapitre, numéros de pages = position dans le chapitre, retard d'abord, sans titre ni contenu ; `dueCount(today)` ; `nextDue(today)` pour l'état vide ; `rate(noteId, grade, today)` applique `srs` et conserve l'état d'avant pour la correction du jour ; note invalide ou page inconnue rejetée.
  - Verify : tests `library` (réordonnancement, retard, correction) ; `npm run check:task`.
  - Files : `src/library.js`, `src/srs.js` (regroupement pur), tests.
  - Dépend de : R2.

### Checkpoint D1 (logique complète)
- [x] Tests verts, build sans erreur, `check:task` propre ; migration v1 -> v2 vérifiée ; rien de l'existant ne régresse (169 tests + test navigateur).

- [x] **R4 — Sauvegarde ZIP avec planning** (S)
  - Acceptance : `dump`/`restore` incluent `schedule` ; `kankre.json` : champ facultatif `schedule` (version inchangée, ancienne sauvegarde acceptée) ; l'import n'écrase jamais un planning existant, planifie pour demain une page importée sans planning ; planning hostile (types faux, date invalide, id inconnu) ignoré ou rejeté sans écriture partielle.
  - Verify : `npx vitest run tests/library.test.js tests/backup.test.js`.
  - Files : `src/library.js`, `src/backup.js`, tests.
  - Dépend de : R2.
- [x] **R5 — Onglets « Mes cours » / « Réviser », pastille et liste du jour** (M)
  - Acceptance : barre d'onglets sous l'en-tête de l'accueil ; pastille = pages dues (absente à 0) ; liste groupée matière › chapitre avec « Pages 2, 3, 5 sur 6 » et bouton « Réviser » ; aucun titre ni contenu de page ; état vide avec prochaine date ; textContent partout.
  - Verify : test navigateur (liste, pastille, état vide, aucun titre/contenu dans le DOM de la liste) ; build.
  - Files : `index.html`, `src/review-ui.js`, `src/main.js`, `src/style.css`, `tests/e2e/run.mjs`.
  - Dépend de : R3.
- [x] **R6 — Révéler les pages et se noter (1 à 5), correction du jour** (M)
  - Acceptance : « Révéler les pages » affiche les pages dues du chapitre (rendu de la vue chapitre, lecture seule) ; boutons 1 à 5 avec libellés sous chaque page ; la prochaine date s'affiche ; corriger la note du jour ; page non notée reste due ; chapitre terminé -> retour à la liste et pastille mise à jour.
  - Verify : test navigateur (parcours complet, horloge simulée sur plusieurs jours) ; build ; `check:task`.
  - Files : `src/review-ui.js`, `src/page-view.js` (lecture seule si nécessaire), `src/main.js`, `src/style.css`, `tests/e2e/run.mjs`.
  - Dépend de : R5.
- [x] **R7 — Clôture** (S)
  - Acceptance : e2e hors ligne de l'onglet ; `SPEC-revision.md` -> `Status: implemented` et fonction repliée dans `SPEC.md` ; `CONSTRAINTS.md` : références (couverture, nombre de tests) mises à jour sans les abaisser ; `tasks/*` à jour ; revue de sécurité rapide (textContent, import hostile) ; `npm run check:full` vert.
  - Dépend de : R4, R6.

### Checkpoint D2 (fonction complète)
- [x] Parcours réel : photo -> page enregistrée -> due le lendemain -> révision -> note -> prochaine date ; sauvegarde/import avec planning ; à valider par l'utilisateur sur iPhone.

## Phase E — Refonte UI/UX (spec : `SPEC-ui.md`, plan : `tasks/plan.md`)

- [x] **U1 — Fondations : jetons clair/sombre, polices embarquées, base** (M)
  - Acceptance : `src/tokens.css` (couleurs sémantiques, espacements 4/8, rayons, durées) ; deux thèmes via `prefers-color-scheme` ; polices Crimson Pro + Atkinson Hyperlegible embarquées (≤ 250 Ko) ; corps 17 px / interligne 1,5 ; focus visible global ; `prefers-reduced-motion` ; `DESIGN.md` ; `theme-color` par thème.
  - Verify : test unitaire de contraste des jetons (deux thèmes) ; e2e thème clair/sombre et aucune requête externe ; `npm audit` ; `check:task`.
  - Files : `package.json`, `src/tokens.css`, `src/style.css`, `index.html`, `DESIGN.md`, `tests/design.test.js`, `tests/e2e/run.mjs`.
- [x] **U2 — Icônes SVG et composants communs** (M)
  - Acceptance : jeu d'icônes complété (appareil photo, réglages, crayon, corbeille, plus, haut, bas, retour, coche, chevron) ; boutons (principal, secondaire, discret, danger), cartes, champs, dialogues, messages : un style chacun, états appui/focus/désactivé, clair et sombre ; zones ≥ 44 px.
  - Verify : test unitaire (icônes : noms, `aria-hidden`/`aria-label`, aucune donnée utilisateur) ; e2e zones tactiles ; `check:task`.
  - Files : `src/icons.js`, `src/style.css`, `tests/`.
  - Dépend de : U1.
- [x] **U3 — Navigation : en-tête et barre d'onglets en bas** (S)
  - Acceptance : barre d'onglets en bas (Mes cours, Réviser + pastille) sur les deux écrans de premier niveau, absente ailleurs ; marge de sécurité ; contenu jamais masqué ; en-tête sobre avec réglages en icône 44 px.
  - Verify : e2e (barre visible/masquée selon l'écran, safe-area, 375 px sans défilement horizontal) ; captures ; `check:task`.
  - Files : `index.html`, `src/main.js`, `src/style.css`, `tests/e2e/run.mjs`.
  - Dépend de : U2.

### Checkpoint E1 (fondations et navigation)
- [x] Tests verts, captures clair/sombre validées par l'utilisateur, aucune régression.

- [x] **U4 — Accueil et bibliothèque** (M)
  - Acceptance : action « Photographier / importer » mise en avant ; recherche et résultats ; arborescence en cartes ; actions en icônes 44 px (plus d'emoji ni de ▲▼✎) ; état vide soigné ; glisser-déposer inchangé.
  - Verify : unitaire (library-ui) + e2e (bibliothèque, recherche, tri) ; captures ; `check:task`.
  - Files : `index.html`, `src/library-ui.js`, `src/style.css`, tests.
  - Dépend de : U3.
- [x] **U5 — Lecture d'une page et d'un chapitre** (M)
  - Acceptance : barre d'icônes harmonisée ; onglets Transcription/Image/Markdown clairs ; rendu des notes relié aux jetons (clair/sombre, surlignage et soulignement lisibles) ; indicateur de page ; largeur de lecture bornée.
  - Verify : e2e (rendu en sombre : contraste du texte des notes) ; captures ; `check:task`.
  - Files : `src/page-view.js`, `src/style.css`, `src/render.js` (styles uniquement), tests.
  - Dépend de : U4.
- [x] **U6 — Révision** (S)
  - Acceptance : liste du jour et séance sur les composants communs ; notes 1–5 en contrôle segmenté ≥ 44 px ; états vide, en avance et terminé soignés ; pastille accessible.
  - Verify : unitaire (review-ui, review-session adaptés sans retirer d'assertion) + e2e ; captures ; `check:task`.
  - Files : `src/review-ui.js`, `src/review-session.js`, `src/style.css`, tests.
  - Dépend de : U4.
- [x] **U7 — Photo, recadrage et réglages** (M)
  - Acceptance : barre d'actions claire ; poignées de coins grandes et visibles (clair/sombre) ; messages d'état cohérents ; boîtes « Enregistrer » et « Réglages » sur les composants communs.
  - Verify : e2e (recadrage automatique et manuel inchangés) ; captures ; `check:task`.
  - Files : `index.html`, `src/main.js`, `src/style.css`, tests.
  - Dépend de : U2.

### Checkpoint E2 (tous les écrans)
- [x] Parcours complet validé sur iPhone en clair et en sombre.

- [ ] **U8 — Clôture** (S)
  - Acceptance : audit global (contrastes, zones tactiles, focus, mouvement réduit, aucun emoji-icône) ; polices précachées hors ligne ; `SPEC-ui.md` -> `implemented` et plié dans `SPEC.md` ; `tasks/*` à jour ; revue de sécurité rapide (aucun nouveau HTML interprété) ; `npm run check:full` vert.
  - Dépend de : U5, U6, U7.