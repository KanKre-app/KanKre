# Spec Delta: Révision espacée (onglet « Réviser »)

Status: implemented (replié dans SPEC.md, section « Révision espacée »)

Spec d'origine : `SPEC.md` (la fonction « Révision espacée » n'y figure pas ; ce delta l'ajoute). Une seule modification, un seul cycle plan → tâches → code.

## Objective

Aider à retenir durablement les cours en disant **chaque jour quelles pages revoir** (répétition espacée : on revoit d'autant moins souvent qu'on maîtrise), puis en laissant l'utilisateur **se noter de 1 à 5** ; la note décale la prochaine révision de chaque page.

Utilisateur : étudiant, iPhone, hors ligne possible. Succès = ouvrir l'onglet chaque jour, voir en quelques secondes quels chapitres et quelles pages restituer, réviser de tête, révéler les pages pour se corriger, se noter, et retrouver la page au bon moment les jours suivants.

Décisions de l'utilisateur :
- Notation de **1 à 5**.
- **Toutes** les pages entrent dans le planning ; **première révision le lendemain** de leur enregistrement.
- La liste du jour est **organisée par matière puis chapitre**. On y voit seulement le **chapitre et les numéros de pages** à restituer, **pas le contenu**. Un bouton **révèle** les pages pour se corriger, puis on se note.

## Current Behavior

- Application à deux niveaux d'écran : accueil (bibliothèque matières › chapitres › pages) et vue chapitre (pages à la suite, « Page n / N »). Pas de barre d'onglets.
- IndexedDB `kankre` version 1 : `subjects`, `chapters`, `notes` (champ `order`), `photos`. Rien ne dit quand une page a été relue.
- Sauvegarde ZIP (`kankre.json` version 1) : matières, chapitres, pages, photos.

## New Behavior

### Onglets
Une barre à deux onglets sous l'en-tête de l'accueil : **« Mes cours »** (la bibliothèque actuelle, inchangée) et **« Réviser »**, avec une **pastille** du nombre de pages à revoir aujourd'hui (absente si 0).

### Écran « Réviser » (liste du jour)
- Pages dues = pages dont la date de révision est **aujourd'hui ou avant** (jour calendaire local).
- Groupées **Matière › Chapitre**. Par chapitre : le nom, le **nombre de pages** et leurs **numéros** tels qu'ils sont dans le chapitre (« Pages 2, 3, 5 sur 6 »). Ni titre de page ni contenu ni photo.
- Ordre : chapitres contenant des pages **en retard** d'abord (la plus en retard en premier), puis ordre alphabétique matière › chapitre.
- Chaque chapitre a un bouton **« Réviser »** ; l'utilisateur essaie de restituer de tête les pages indiquées.
- Rien d'ici : « Rien à réviser aujourd'hui », avec la **prochaine date** et le nombre de pages concernées (ou « Aucune page planifiée » s'il n'y en a pas).

### Révéler et se noter
- Dans un chapitre : bouton **« Révéler les pages »** → les pages dues s'affichent (même rendu que la vue chapitre, en lecture seule, photo accessible).
- Sous **chaque** page révélée : cinq boutons **1 à 5** avec libellés (1 « Oublié », 2 « Très difficile », 3 « Difficile », 4 « Bien », 5 « Facile »). La note s'applique à la page ; une page non notée reste due.
- Une page notée affiche sa **prochaine date** (« Prochaine révision : dans 3 jours, le 07/12 »). **La note du jour peut être corrigée** : la changer recalcule à partir de l'état d'avant la révision, sans compter deux révisions.
- Quand toutes les pages du chapitre sont notées, la séance affiche « Chapitre terminé » et un bouton « Retour à la liste » (la dernière note reste corrigeable) ; le chapitre disparaît alors de la liste et la pastille se met à jour au fil des notes.

### Algorithme (dérivé de SM-2, jours entiers)
État par page : `due` (jour, `AAAA-MM-JJ`), `interval` (jours), `ease` (facilité, départ 2,5, min 1,3), `reps`, `lapses`, `last` (dernier jour de révision).
- **Nouvelle page** : `due` = lendemain du jour d'enregistrement, `interval` 0, `reps` 0.
- **Note 1 ou 2 (échec)** : `reps` = 0, `lapses` +1, `interval` = 1, `ease` −0,2 (min 1,3) ; revue demain.
- **Note 3** : `interval` = max(1, round(interval × 1,2)) ; `ease` −0,15.
- **Note 4** : `reps` +1 ; `interval` = 1 si `reps` = 1, 3 si `reps` = 2, sinon round(interval × ease).
- **Note 5** : comme 4 puis × 1,3 ; `ease` +0,1.
- Intervalle plafonné à **365 jours**. `due` = `last` + `interval` jours.
- **Pages déjà présentes à la mise à jour** : planifiées pour le lendemain du premier lancement de la nouvelle version, pour éviter un afflux ; leur date d'enregistrement n'est pas utilisée.
- Le calcul est **pur** (état, note, jour) → nouvel état : aucune horloge cachée.

### Données
- Nouvelle table IndexedDB `schedule` (clé = `noteId`). Migration `kankre` v1 → v2 **sans toucher aux autres tables** ; création du planning des pages existantes lors de la migration.
- Supprimer une page supprime son planning. Déplacer une page entre chapitres le conserve. Modifier son texte ou son ordre ne le change pas (les numéros de page affichés suivent l'ordre du chapitre).
- Sauvegarde ZIP : le planning est inclus (`kankre.json` : champ facultatif `schedule`, version inchangée = lisible par l'ancienne version). L'import fusionne : un planning existant n'est pas écrasé ; une page importée sans planning est planifiée pour le lendemain.

## Success Criteria (testables)

1. `srs` pur, tests unitaires : états initiaux ; chaque note 1 à 5 donne l'intervalle, la facilité et la date attendus (tableau de cas, y compris `ease` plancher 1,3 et plafond 365 j) ; enchaînement 4, 4, 4 → intervalles 1, 3, round(3 × 2,5) = 8 ; un échec remet à 1 jour ; correction d'une note du jour = résultat identique à une seule note ; aucune dépendance à l'heure courante.
2. Bibliothèque (tests unitaires, IndexedDB simulée) : une page créée a `due` demain ; `dueGroups(today)` regroupe par matière › chapitre avec numéros de pages corrects après réordonnancement, ne renvoie ni titres ni contenus ; ordre « en retard d'abord » ; suppression d'une page supprime son planning ; déplacement le conserve ; migration v1 → v2 conserve matières, chapitres, pages et photos et planifie les pages existantes.
3. Sauvegarde : aller-retour avec planning identique ; import d'une sauvegarde sans `schedule` (ancienne) accepté ; import ne remplace pas un planning existant ; `schedule` hostile (types faux, dates invalides, id inconnu) rejeté ou ignoré sans rien écrire de partiel.
4. Test navigateur : onglet « Réviser » et pastille ; la liste du jour montre chapitre et numéros mais **aucun titre ni contenu de page** ; « Révéler les pages » affiche les pages ; noter 1–5 met à jour la prochaine date et retire la page de la liste ; corriger la note du jour ; état vide avec prochaine date ; l'onglet fonctionne hors ligne.
5. Qualité : `CONSTRAINTS.md` respecté (socle propre, couverture des lignes ≥ référence, `npm audit` sans niveau élevé) ; pas de nouveau HTML interprété (tout en `textContent`) ; aucune donnée personnelle ni clé dans le dépôt.
6. Rien de ce qui existe ne régresse : les 169 tests unitaires et le test navigateur actuels restent verts.

## Commands

```
Tests unitaires : npm test
Avec couverture : npm run check:task
Build : npm run build
Test navigateur : node tests/e2e/run.mjs   (après npm run build)
Tout vérifier avant de pousser : npm run check:full
```

## Project Structure (ajouts)

```
src/srs.js            → algorithme pur (état initial, note, jour → nouvel état ; regroupement des pages dues)
src/library.js        → table schedule, migration v2, getDue / rate / dump-restore du planning
src/review-ui.js      → onglet Réviser (liste du jour)
src/review-session.js → séance d'un chapitre (révélation, notes 1–5)
src/backup.js         → champ `schedule` facultatif
tests/srs.test.js, tests/library.test.js, tests/backup.test.js, tests/e2e/run.mjs
```

## Code Style
Modules ES natifs, fonctions pures testées à part, DOM construit en `textContent`, texte d'interface en français, jours calendaires `AAAA-MM-JJ` locaux passés en paramètre (jamais `Date.now()` dans le calcul) :

```js
export function nextState(state, grade, today) { /* pur : (état, 1..5, "2026-12-05") -> nouvel état */ }
```

## Testing Strategy
Pyramide du projet : logique pure en unitaire (vitest), stockage avec `fake-indexeddb`, parcours complet en test navigateur (puppeteer). Écrire chaque test avant le code (échec d'abord).

## Boundaries
- **Toujours** : tests d'abord ; calcul pur ; tout texte affiché en `textContent` ; la liste du jour ne montre ni titre ni contenu ; relancer `npm run check:task`.
- **Demander d'abord** : changer les règles de l'algorithme (intervalles, facilités) après approbation ; ajouter une dépendance ; changer la version du format de sauvegarde ; notifications.
- **Jamais** : toucher aux tables existantes pendant la migration au-delà de l'ajout de `schedule` ; écraser un planning à l'import ; affaiblir `CONSTRAINTS.md` ; envoyer des données de révision à un service externe (tout reste sur l'appareil).

## Out of Scope (Deferred)
- Notifications / rappels quotidiens : iOS exige un serveur de push pour les PWA ; l'app ne peut qu'afficher une pastille à l'ouverture.
- Limite de pages par jour (plafond de charge) et étalement des retards : à rouvrir si la liste devient trop longue.
- Statistiques et historique (courbe de rétention, série de jours) : V2.
- Choisir quelles pages entrent dans le planning (exclure des exercices) : décision actuelle = toutes ; à rouvrir si besoin.
- Révision par question/réponse générée par l'IA, cartes à trous : hors sujet pour cette version.
- Changement de fuseau horaire ou de jour (« la journée commence à 4 h ») : jour civil local simple pour l'instant.

## Answers to Open Questions
1. **Pages en retard très nombreuses** (plusieurs jours sans ouvrir l'app) : tout apparaît d'un coup, les plus en retard d'abord. Acceptable pour la V1.
2. **Libellés des notes** (1 « Oublié » … 5 « Facile ») : ok.
3. **Numéros de page** : ok.
4. **Première version des pages existantes** : Tout mettre le lendemain même si cela fait beaucoup.
