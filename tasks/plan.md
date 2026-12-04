# Plan d'implémentation — KanKre

Spec source : `SPEC.md`. Tâches détaillées : `tasks/todo.md`.

## État actuel (après T11)
Fait et déployé sur GitHub Pages (KanKre-app/KanKre) : photo -> recadrage -> transcription Gemini -> rendu ; schémas repassés à
l'encre en couleurs fidèles (noir/rouge/vert/bleu, encre pâle comprise) avec l'original toujours disponible ; bibliothèque
matières > chapitres > pages (IndexedDB, autosave, suppression, ordre par ▲▼ ou appui long + glisser) ; chapitre en pages
défilantes avec barre d'icônes et indicateur de page ; hors ligne (service worker) ; recherche plein texte ; sauvegarde/restauration ZIP.
Moteur Local abandonné (T12) : un seul moteur, Gemini. Bords de page détectés automatiquement (T13). Sécurité revue (T15). Reste : T14 mise en forme du manuscrit (reportée), `CONSTRAINTS.md`, retours de recherche (`todo.md`). Les sections « Diagnostic » et « Décisions » ci-dessous sont l'historique des choix.

## État (fin de la tranche 1)
Photo -> recadrage 4 coins -> transcription Gemini -> rendu (Markdown, KaTeX, Mermaid, SVG assaini). Texte et tableau OK
sur iPhone. Retours utilisateur après essai iPhone :
1. La clé API est ressaisie à la main trop souvent.
2. Recadrage : il faut que toucher l'image sélectionne le coin le plus proche, déplaçable.
3. Schémas illisibles : textes et flèches se superposent (exemple : `tests/TestIphone.jpg`, sortie `tests/Chapitre8Result.md`).

## Diagnostic des schémas (constaté sur la sortie réelle)
- Le modèle écrit tout le SVG en une seule passe, avec des coordonnées inventées « à l'aveugle » : deux libellés différents
  (« Detonation » / « Deflagration ») reçoivent le même x et se superposent.
- Il met du LaTeX (`$\uparrow$`) dans un `<text>` SVG, où il ne peut pas être rendu.
- Aucun contrôle de lisibilité n'existe après génération.
- Recherche : aucun modèle gratuit « croquis manuscrit -> schéma propre » n'a été trouvé. Les modèles de recherche
  image->SVG (ex. InternSVG) visent des icônes et ne tournent pas sur un iPhone ; aucun benchmark sur croquis manuscrits
  avec libellés. Les classements SVG trouvés mesurent la génération de SVG, pas la conversion de croquis.
- Gemini sait renvoyer des boîtes de localisation `box_2d = [ymin, xmin, ymax, xmax]` normalisées 0-1000 (documentation
  officielle). On peut donc s'appuyer sur des positions réelles plutôt que sur des positions inventées.

## Décisions d'architecture
- **Fallback garanti** : chaque schéma est découpé dans la photo et affiché à côté du schéma redessiné, avec un bouton
  pour passer de l'un à l'autre. L'utilisateur n'est jamais bloqué par un schéma raté.
- **Vectorisation fidèle plutôt que redessin par IA** (décision utilisateur, inspirée du lissage de formes d'une
  tablette graphique) : les formes viennent de la photo (extraction de l'encre, traits ajustés en droites/arcs/ellipses),
  les libellés sont replacés à leur position d'origine fournie par Gemini. Local, gratuit, hors quota. Le redessin par IA
  (coordonnées inventées) est abandonné. Test d'exploration sur photo réelle : encre et droites OK ; arcs/ellipses et
  séparation du texte à construire.
- **Mesure objective** : fonctions pures pour les chevauchements de libellés et la fidélité au dessin d'origine ;
  utilisées en test (TDD) et comme critère de décision.
- Pas de modèle « réflexion » ni de réglages non vérifiés dans le code : à tester d'abord via l'interface.
- Hébergement GitHub Pages dès que possible : origine stable + HTTPS. Sans cela, l'adresse change (IP/port du serveur de
  dev) et iOS efface les données des sites non installés après ~7 jours d'inactivité (à confirmer sur l'appareil).

## Phases
- **A — Corrections demandées** (T1, T2).
- **B — Schémas lisibles** (T3 à T7), avec mesure avant/après.
- **C — Produit** : stockage + arborescence, PWA, déploiement, hors ligne, recherche (faits, T8–T10) ; export ZIP (T11, fait) ; détection auto des bords (T13, fait) ; moteur Local abandonné.

## Risques
| Risque | Impact | Mitigation |
|---|---|---|
| Les schémas restent imparfaits même par figure | Élevé | Fallback image toujours disponible (T4) ; mesure objective (T3) pour décider |
| Une requête par schéma consomme le quota gratuit | Moyen | Compter les requêtes, afficher l'usage, option « redessiner » à la demande plutôt qu'automatique |
| Boîtes de localisation imprécises sur du manuscrit | Moyen | Marge autour du recadrage ; ajustement manuel possible ; test sur la page de référence |
| iOS purge le stockage / perd la clé | Élevé | Demande de stockage persistant, installation sur l'écran d'accueil, export ZIP |

## Décisions utilisateur
- Compte GitHub dédié : **KanKre-app** (à créer par l'utilisateur) pour GitHub Pages.
- Traitement des schémas : automatique pour chaque schéma détecté sur chaque page (possible car la vectorisation est locale).
- Schémas : lissage de formes fidèle à la photo, pas de redessin par IA ; finalement « tout repasser à l'encre » (aucun texte tapé), voir T6c.
- Le dépôt est public : jamais de photos, de clés ni de données personnelles committées. L'utilisateur pousse lui-même vers GitHub.

## Questions ouvertes
- Réglées : seuil de fidélité (jugement visuel de l'utilisateur) ; code JavaScript pur retenu pour le vectoriseur (pas d'OpenCV.js).
- Aucune.

# Plan — Révision espacée

Spec : `SPEC-revision.md` (approuvée). Tâches et critères : `tasks/todo.md`, Phase D (R1 à R7).

## Aperçu
Nouvel onglet « Réviser » : chaque jour, la liste des chapitres et des numéros de pages à restituer de tête, un bouton pour révéler les pages, une note de 1 à 5 par page qui décale sa prochaine révision (SM-2 simplifié, jours entiers). Tout reste sur l'appareil et dans la sauvegarde ZIP.

## Décisions d'architecture
- **Logique pure d'abord** (`src/srs.js`) : `(état, note, jour) -> état`, jour passé en paramètre (format `AAAA-MM-JJ` local). Testable sans navigateur ni horloge.
- **Planning dans une table à part `schedule`** (clé = id de la page) : les tables existantes ne sont pas modifiées, comme pour `photos` ; migration v1 -> v2 ne fait qu'ajouter la table et la remplir.
- **L'horloge est injectée** dans `openLibrary(factory, name, { today })` (défaut : jour local du système) : les tests simulent plusieurs jours, et le test navigateur remplace `Date` avant le chargement.
- **Correction de la note du jour** : l'état d'avant la révision est conservé dans l'enregistrement (`prev`) ; noter à nouveau le même jour recalcule depuis `prev`.
- **La liste du jour est fournie par la bibliothèque sans titre ni contenu** (`dueGroups`) : la règle « on ne voit pas la page avant de révéler » est garantie par les données renvoyées, pas seulement par l'affichage.
- **Révélation** : on réutilise le rendu de la vue chapitre (`createPage`) en lecture seule plutôt que d'écrire un second rendu ; si cela exige trop de changements dans `page-view.js`, on retient un rendu minimal (texte rendu + accès à la photo) et on le note.

## Ordre et dépendances
R1 (pur) -> R2 (stockage, migration) -> R3 (dues, notation) -> checkpoint D1 -> R4 (sauvegarde, parallélisable avec R5) / R5 (onglet, liste) -> R6 (révélation, notes) -> R7 (clôture) -> checkpoint D2.

## Risques
| Risque | Impact | Mitigation |
|---|---|---|
| Migration IndexedDB v1 -> v2 : si elle échoue ou est bloquée, l'utilisateur perd l'accès à ses cours | Élevé | Test sur une vraie base v1 fabriquée à la main ; la migration est dans la transaction de mise à jour (tout ou rien) ; message clair si une autre fenêtre bloque ; sauvegarde ZIP conseillée avant la mise à jour |
| Ancienne version du site en cache (service worker) face à la base v2 : erreur de version | Moyen | Le nouveau service worker prend la main tout de suite ; message explicite « recharge l'application » en cas d'erreur de version |
| Afflux le premier jour (toutes les pages demain) | Faible | Décision de l'utilisateur ; plafond quotidien reporté dans la spec |
| Changement de jour pendant que l'app est ouverte (minuit) | Faible | La liste se recalcule à l'ouverture de l'onglet et au retour au premier plan |
| Régression de la bibliothèque (ordre, suppression, sauvegarde) | Moyen | 169 tests + test navigateur existants restent verts à chaque tâche ; ajouts testés avant le code |

## Questions ouvertes
Aucune (réponses de l'utilisateur dans la spec).

# Plan — Refonte UI/UX

Spec : `SPEC-ui.md` (approuvée). Tâches et critères : `tasks/todo.md`, Phase E (U1 à U8).

## Aperçu
Donner à KanKre un style sobre et académique, clair/sombre selon l'iPhone, sans changer son comportement. On pose d'abord les fondations (jetons, polices, composants), puis on reprend les écrans un par un, dans l'ordre voulu : accueil et bibliothèque, lecture, révision, photo et recadrage.

## Décisions d'architecture
- **Jetons d'abord** (`src/tokens.css`) : toutes les couleurs, tailles, espacements, rayons et durées sont des variables sémantiques ; aucun composant n'a de valeur en dur. Le thème sombre ne redéfinit que les jetons.
- **Polices** : `@fontsource/crimson-pro` et `@fontsource/atkinson-hyperlegible` (devDependencies, build uniquement), seulement les graisses et sous-ensembles utiles (latin, latin étendu) ; Vite les embarque et le service worker les précache (hors ligne). Aucun appel externe, CSP inchangée.
- **Icônes** : un seul jeu SVG dans `src/icons.js` (déjà existant), complété ; aucune dépendance de plus.
- **Tranches verticales** : chaque tâche livre un écran complet (HTML + CSS + tests) en clair ET sombre, jamais « tout le CSS » puis « tout le HTML ».
- **Tests de design mesurables** : contraste calculé depuis les jetons (unitaire), thème / zones tactiles / mouvement réduit / hors ligne (navigateur). Le jugement esthétique passe par des captures (clair/sombre, 375 px) que tu valides.
- **Pas de changement de comportement** : les tests existants ne sont adaptés que pour les sélecteurs qui changent, sans retirer d'assertion (floor-guard).

## Ordre et dépendances
U1 (fondations) -> U2 (icônes et composants) -> U3 (navigation) -> checkpoint E1 -> U4 (accueil, bibliothèque) -> U5 (lecture) -> U6 (révision) -> U7 (photo, recadrage) -> checkpoint E2 -> U8 (clôture).

## Risques
| Risque | Impact | Mitigation |
|---|---|---|
| Régression visuelle ou fonctionnelle sur iPhone, invisible en test | Moyen | Captures clair/sombre à 375 px à chaque tâche ; e2e étendu ; validation de l'utilisateur aux checkpoints E1 et E2 |
| Polices trop lourdes ou non précachées (hors ligne cassé) | Moyen | Plafond 250 Ko testé, sous-ensembles latin ; test hors ligne dans l'e2e |
| Contrastes insuffisants dans l'un des thèmes | Moyen | Test unitaire sur les jetons, mesure sur les écrans en e2e |
| Anciennes feuilles de style en cache (service worker) | Faible | Le SW versionne par empreinte du build ; rechargement signalé comme pour la révision |
| Nouvelle dépendance | Faible | Deux paquets de polices, devDependencies, audit `npm audit` à chaque tâche |

## Questions ouvertes
Aucune (réponses de l'utilisateur dans la spec).