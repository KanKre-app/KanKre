# Constraints

Dernière revue : 2026-12-04. Projet : KanKre (PWA publique, Vite + Vitest, GitHub Pages). Ce fichier est la source de vérité ;
les scripts `npm run check:*` en sont le reflet. Ne jamais l'affaiblir pour faire passer un changement.

## Socle (toujours appliqué)

- Aucune nouvelle suppression de contrôle : `eslint-disable`, `@ts-ignore`, `istanbul ignore`, `nosemgrep`, `gitleaks:allow`…
- Aucun stub non implémenté, aucun `catch {}` vide, aucun `TODO` laissé à la place d'une implémentation.
- Aucun test ignoré (`.skip`, `.todo`, `xit`) ni supprimé, aucune assertion retirée d'un test conservé, sans raison dans le message de commit.
- Aucun secret ni donnée personnelle dans le dépôt (il est public) : pas de clé API, pas de photo de cours, pas de transcription (`tests/*.md`, `tests/*.jpg` restent dans `.gitignore`).
- Ce fichier n'est pas affaibli pour faire passer un changement (seuil abaissé, règle retirée, exception ajoutée sans discussion).

## Appliqué, avec chiffres

| Dimension | Règle | Vérifié par | Exécuté |
|-----------|-------|-------------|---------|
| Socle | Aucune violation du socle sur le diff | `node scripts/floor-guard.mjs` | à chaque tâche, CI |
| Tests | Tous verts (>= 169 tests unitaires) | `npm test` | fin de tâche, CI |
| Test navigateur | Vert (parcours complet, hors ligne, CSP) | `node tests/e2e/run.mjs` (après `npm run build`) | avant de pousser (`npm run check:full`), pas en CI : il utilise le Chrome de cette machine |
| Couverture | Lignes (unitaire) >= 57.7 % (référence 58.2 % moins 0.5 de tolérance) | `vitest run --coverage` + `node scripts/check-coverage.mjs` | fin de tâche, CI |
| Sécurité : dépendances | Rien de niveau high ou plus | `npm audit --audit-level=high` | CI |
| Sécurité : secrets | Aucun secret dans le dépôt | `gitleaks` (action GitHub) | CI uniquement |

Placement : les vérifications rapides (socle, tests unitaires avec couverture, environ 10 s) tournent en fin de tâche, sous 90 s ;
le test navigateur (environ 1 min) tourne avant de pousser ; l'audit des dépendances et gitleaks tournent en CI, sans limite.
Pourquoi ces chiffres : la couverture de départ (58.2 %) est une mesure, pas un objectif inventé : on ne recule pas.
Elle ne compte que les tests unitaires ; `main.js`, `page-view.js` et `library-ui.js` sont surtout couverts par le test navigateur.
`npm audit` et gitleaks sont des avis externes (base de vulnérabilités, règles de détection) que le code du projet ne peut pas contourner.

Période d'avertissement : jusqu'au 2026-12-18, un recul de couverture est signalé sans bloquer (`CONSTRAINTS_ENFORCE=1` force le blocage). Le socle bloque dès maintenant.

## Mesuré, pas encore bloquant

| Métrique | Aujourd'hui | Direction |
|----------|-------------|-----------|
| Couverture du projet (lignes) | 58.2 % | must not fall (ne doit pas baisser) |
| Couverture du projet (instructions) | 62.5 % | must not fall (ne doit pas baisser) |
| Tests unitaires | 169 | must not fall (ne doivent pas diminuer) |

## Hors périmètre (décision, pas oubli)

- Accessibilité (axe-core) et performance (Lighthouse, budget de bundle) : non retenus pour l'instant ; à rouvrir si l'usage change.
- Linter et typage : le projet est en JavaScript sans linter ; pas de règle chiffrée tant qu'il n'y en a pas.

## Exceptions

| ID | Règle | Chemin | Raison | Responsable | Expire |
|----|-------|--------|--------|-------------|--------|
| (aucune) | | | | | |