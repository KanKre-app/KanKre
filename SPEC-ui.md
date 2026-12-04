# Spec Delta: Refonte UI/UX (niveau professionnel, sobre et académique)

Status: implemented (replié dans SPEC.md, section « Refonte UI/UX »)

Spec d'origine : `SPEC.md`. Aucune fonction nouvelle : on change l'apparence, l'ergonomie et l'accessibilité, pas le comportement. Un seul cycle plan → tâches → code. Références de design : skill `ui-ux-pro-max` (recommandations, jamais des ordres : tes décisions et `CONSTRAINTS.md` priment).

## Objective

Donner à KanKre l'allure et le confort d'une application aboutie, utilisable à une main sur iPhone, sobre et académique : un « cahier propre » lisible, calme, cohérent d'un écran à l'autre, clair ou sombre selon le réglage de l'iPhone.

Décisions de l'utilisateur :
- Ambiance **sobre et académique**.
- Thème **clair et sombre automatiques** (réglage système de l'iPhone).
- Ordre de travail : **1. accueil et bibliothèque, 2. lecture d'une page, 3. révision, 4. photo et recadrage.**
- On **garde le rouge** actuel (`#c8102e`) comme couleur d'accent.

## Current Behavior

- `src/style.css` (145 lignes) : un seul thème clair, police du système, quelques variables de couleur (`--accent` rouge) mais couleurs et espacements en dur ailleurs.
- Pas de thème sombre, pas de `prefers-reduced-motion`, focus clavier non travaillé.
- Plusieurs icônes sont des emoji ou des caractères (📷 ⚙︎ ✎ 🗑 ▲ ▼ ＋ ← ✓) ; la barre de page utilise déjà de vraies icônes SVG (`src/icons.js`).
- Onglets « Mes cours / Réviser » en haut ; composants de style différent selon l'écran (listes, cartes, séance de révision).
- Safe areas (haut) gérées ; pas de contrôle systématique des zones tactiles ni des contrastes.

## New Behavior

### Direction visuelle (style « Minimalisme sobre », rien de décoratif)
- **Ton** : papier chaud, encre noire, un seul accent rouge réservé aux actions et aux états importants. Pas de dégradé, pas d'ombre portée forte, bordures fines, coins arrondis modérés (8–12 px).
- **Typographie** : titres en **Crimson Pro** (empattements, académique), interface et texte courant en **Atkinson Hyperlegible** (très lisible). Embarquées dans l'application (aucun appel à Google Fonts : CSP et hors ligne), sous-ensemble latin/latin étendu pour le français. Corps 17 px, interligne 1,5 ; échelle de tailles fixée en jetons.
- **Couleurs en jetons sémantiques** (`--bg`, `--surface`, `--text`, `--text-muted`, `--line`, `--accent`, `--accent-text`, `--on-accent`, `--danger`), deux jeux (clair, sombre) choisis par `prefers-color-scheme`. Valeurs de départ (à valider par un test de contraste) :
  - clair : fond `#faf9f6`, surface `#ffffff`, texte `#1d1d22`, texte atténué `#5b5b66`, filet `#dcd9d0`, accent `#c8102e` (texte blanc dessus).
  - sombre : fond `#121214`, surface `#1c1c20`, texte `#ececef`, texte atténué `#a3a3ad`, filet `#33333a`, accent texte `#ff5a6e`, bouton accent `#c8102e` avec texte blanc.
- **Espacements** : échelle 4/8 px (4, 8, 12, 16, 24, 32, 48). **Rayons** et **durées de transition** (150–250 ms) en jetons.
- **Icônes** : famille unique en traits (24 px, trait 1,75), SVG, noms accessibles ; fin des emoji comme icônes. Ajouts à `src/icons.js` : appareil photo, réglages, crayon, corbeille, plus, flèches haut/bas, retour, coche, chevron.
- **Mouvement** : transitions courtes d'état (survol/appui, ouverture) ; `prefers-reduced-motion` supprime tout mouvement non essentiel. Pas de bibliothèque d'animation.
- **Rendu des notes** (« cahier propre », surlignage, soulignement, titres, listes) : conservé, simplement relié aux jetons clair/sombre.

### Navigation et mise en page
- **Barre d'onglets en bas** (« Mes cours », « Réviser » + pastille) sur les deux écrans de premier niveau, à portée du pouce, avec marge de sécurité en bas ; elle disparaît sur recadrage et lecture de chapitre. Le contenu n'est jamais caché derrière.
- En-tête sobre : titre de l'écran, actions (réglages) en icône avec zone tactile de 44 px.
- Largeur de lecture limitée (≈ 70 caractères) sur grand écran ; gouttières adaptées à l'orientation.

### Écrans, dans l'ordre
1. **Accueil et bibliothèque** : action principale « Photographier / importer » bien visible ; recherche ; arborescence matière › chapitre › page en cartes lisibles, actions (renommer, supprimer, déplacer) en icônes de 44 px, état vide soigné (« Aucun cours encore : photographie ta première page »).
2. **Lecture d'une page / chapitre** : barre d'icônes harmonisée, lecture confortable, indicateur de page, onglets Transcription / Image / Markdown clairs.
3. **Réviser** : liste du jour et séance reliées aux mêmes cartes et boutons ; notes 1–5 en contrôle segmenté lisible (≥ 44 px) ; états vide / terminé soignés.
4. **Photo et recadrage** : barre d'actions claire, poignées de coins visibles et grandes, messages d'état cohérents.

### Composants communs
Bouton (principal, secondaire, discret, danger), carte, champ de saisie, liste, boîte de dialogue, message d'état, pastille : un seul style chacun, états normal / appui / focus / désactivé / sombre.

## Success Criteria (testables)

1. **Contraste** : un test unitaire lit les jetons et vérifie, pour les deux thèmes, texte/fond ≥ 4,5:1, texte atténué/fond ≥ 4,5:1, texte sur bouton accent ≥ 4,5:1, accent-texte/fond ≥ 4,5:1, filets et icônes porteuses de sens ≥ 3:1.
2. **Thème** : test navigateur avec `prefers-color-scheme: dark` puis `light` émulés : le fond change, aucun texte noir sur fond sombre (contraste calculé sur les éléments principaux de chaque écran).
3. **Zones tactiles** : test navigateur sur 375 px : tous les boutons, liens et onglets visibles mesurent ≥ 44 × 44 px ; aucun défilement horizontal sur 375 px et en paysage.
4. **Plus d'emoji-icônes** : aucun bouton ne contient un emoji ou ▲▼✎✓ comme icône ; chaque bouton d'icône a un nom accessible ; les icônes décoratives sont masquées aux lecteurs d'écran.
5. **Polices embarquées** : aucune requête hors de l'origine (CSP intacte), polices servies par le service worker hors ligne ; poids total des polices ajoutées ≤ 250 Ko.
6. **Mouvement réduit** : avec `prefers-reduced-motion: reduce`, aucune transition ni animation active (test navigateur).
7. **Focus clavier** : un anneau de focus visible (≥ 3:1) sur chaque élément interactif ; aucun contenu fixe ne masque l'élément focalisé.
8. **Navigation** : barre d'onglets en bas sur Accueil et Réviser, absente ailleurs ; marge de sécurité respectée (`env(safe-area-inset-bottom)`).
9. **Non-régression** : les 237 tests unitaires et le test navigateur actuels restent verts (adaptés uniquement pour les sélecteurs changés, sans retirer d'assertion) ; `CONSTRAINTS.md` respecté.
10. **Revue visuelle** : captures (clair et sombre, 375 px) de chaque écran jointes à la fin de chaque tâche et validées par l'utilisateur sur iPhone au point de contrôle final.

## Commands

```
Tests unitaires : npm test
Fin de tâche : npm run check:task
Build : npm run build
Test navigateur : node tests/e2e/run.mjs   (après npm run build)
Avant de pousser : npm run check:full
Recherche de références design : python "C:\Users\Megaport\.claude\skills\ui-ux-pro-max\scripts\search.py" "<requête>" --domain <ux|style|typography|color>
```

## Project Structure (ajouts)

```
DESIGN.md                   → jetons et règles (couleurs, typo, espacements, composants), source de vérité du style
src/tokens.css              → variables sémantiques clair/sombre, échelles
src/fonts/                  → polices embarquées (woff2, licence OFL) + @font-face
src/style.css               → composants, reliés aux jetons
src/icons.js                → jeu d'icônes complété
tests/design.test.js        → contrastes des jetons, absence d'emoji-icônes
tests/e2e/run.mjs           → thèmes, zones tactiles, mouvement réduit, hors ligne
```

## Code Style
CSS en variables sémantiques (aucune couleur en dur dans les composants), DOM toujours construit en `textContent`, icônes SVG statiques écrites dans `icons.js` (aucune donnée utilisateur dedans) :

```css
.btn.primary { background: var(--accent); color: var(--on-accent); min-height: 44px; border-radius: var(--radius); }
.btn:focus-visible { outline: 3px solid var(--accent-text); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
```

## Testing Strategy
Logique mesurable en unitaire (contrastes calculés à partir des jetons, absence d'emoji dans le DOM construit) ; comportement visuel en test navigateur (puppeteer : émulation de thème et de mouvement, mesure des boîtes). Test d'abord pour chaque critère mesurable. Le jugement esthétique passe par des captures revues par l'utilisateur.

## Boundaries
- **Toujours** : jetons plutôt que couleurs en dur ; vérifier clair ET sombre ; zones tactiles ≥ 44 px ; icônes SVG avec nom accessible ; `textContent` pour tout texte ; relancer `npm run check:task` ; une tâche = un commit.
- **Demander d'abord** : ajouter une dépendance (par ex. un paquet de polices ou d'icônes) ; changer le comportement d'une fonction ; changer la couleur d'accent ; modifier la CSP.
- **Jamais** : appel réseau pour des polices ou icônes ; retirer une assertion de test pour faire passer un changement ; affaiblir `CONSTRAINTS.md` ; donnée personnelle ou clé dans le dépôt (les captures de cours restent hors dépôt).

## Out of Scope (Deferred)
- Animations riches (GSAP, transitions de page, geste de glisser pour revenir) : sobriété voulue.
- Choix manuel du thème dans les réglages (clair / sombre / auto) : on suit l'iPhone pour l'instant.
- Nouvelle icône d'application et écran de lancement : à traiter à part si tu le souhaites.
- Tablette et grand écran en mise en page multi-colonnes : la lecture reste en une colonne bornée.
- Réorganisation des fonctions (ex. nouveau parcours d'ajout de page) : hors périmètre, aucun changement de comportement.
- Traduction en d'autres langues, mode droite-à-gauche.

## Answers to Open Questions
1. Polices : paquets `@fontsource` en dépendances de build (approuvé).
2. Barre d'onglets en bas (approuvé).
3. Rouge = seul accent (approuvé).

## Open Questions (closed)
1. **Polices embarquées** : (a) paquets `@fontsource` en dépendances de build (propres, versionnés, licence OFL, rien d'exécuté chez l'utilisateur) ou (b) fichiers `woff2` téléchargés une fois et ajoutés au dépôt. Je recommande (a), mais c'est une dépendance : ton accord est requis.
2. **Barre d'onglets en bas** (confort au pouce, convention iPhone) plutôt qu'en haut comme aujourd'hui : je la recommande ; OK ?
3. **Le rouge** sert uniquement d'accent (boutons principaux, onglet actif, pastille, états importants) ; le reste est neutre. Pas de second accent. OK ?
