# DESIGN — KanKre

Source de vérité du style (spec : `SPEC-ui.md`). Ambiance : sobre et académique, un « cahier propre ». Clair et sombre automatiques selon l'iPhone.

## Règles
- **Jetons uniquement** : toute couleur, espacement, rayon, durée vient de `src/tokens.css`. Aucune couleur hexadécimale dans `src/style.css` (test `tests/design.test.js`). Le thème sombre ne redéfinit que des couleurs.
- **Un seul accent : le rouge** (`--accent`), réservé aux actions principales, à l'onglet actif, à la pastille et aux états importants. Pour du texte rouge, utiliser `--accent-text` (plus clair en sombre, contraste ≥ 4,5:1).
- **Typographie** : titres en Crimson Pro 600 (`--font-title`), interface et texte en Atkinson Hyperlegible 400/700 (`--font-ui`), corps 17 px (`--text-base`), interligne 1,5. Polices embarquées (`src/fonts.css`, paquets `@fontsource`), aucune requête externe.
- **Espacements** : échelle 4/8 (`--space-1` à `--space-7`). **Rayons** : 8 / 12 / 16 px. **Durée** des transitions : `--dur` (180 ms), supprimées si mouvement réduit.
- **Zones tactiles** ≥ 44 px (`--tap`). Contours de contrôles : `--control-line` (≥ 3:1). Filets décoratifs : `--line`.
- **Focus** : anneau de 3 px (`--focus`) sur `:focus-visible`, jamais supprimé.
- **Icônes** : SVG en traits (24 px, trait 1,75), un seul jeu (`src/icons.js`), nom accessible sur les boutons d'icône, `aria-hidden` sur les icônes décoratives. Pas d'emoji comme icône.
- **Texte affiché** : toujours via `textContent` ; le seul HTML interprété est celui des notes, assaini par `renderMarkdown`.

## Vérifications
Contrastes des deux thèmes : `tests/design.test.js`. Thèmes, polices, mouvement réduit, zones tactiles : `tests/e2e/run.mjs`. Références de recherche : skill `ui-ux-pro-max` (recommandations seulement).