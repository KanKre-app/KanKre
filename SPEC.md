# SPEC — KanKre

Tous les fichiers du projet vivent dans `E:\ProjetCode\Kankre\` (spec, code, tests).

## Objectif
Photographier des notes de cours manuscrites et obtenir une version numérique propre, structurée,
rangée par matière / chapitre / exercice, consultable à tout moment sur iPhone. Coût : 0 €.

## Utilisateur et contenu
- Étudiant graduate en ingénierie aérospatiale, un seul utilisateur.
- Cours en français et en anglais, parfois mélangés.
- Contenu : texte, formules (maths, physique), schémas simples et complexes, code.

## Hypothèses
1. PWA (web app installable) utilisée depuis Safari iPhone, pas d'App Store (pas de compte développeur payant).
2. Stockage local (IndexedDB) = source de vérité. Pas de compte, pas de serveur à moi.
3. Transcription = deux moteurs interchangeables via un bouton :
   - **Cloud** : API de vision à quota gratuit (candidat : Gemini). Clé API de l'utilisateur, stockée localement.
     À VÉRIFIER avant de coder : quotas gratuits actuels, modèles disponibles, appel direct depuis le navigateur (CORS).
   - **Local** : modèle exécuté dans le navigateur (WebGPU/WASM). Qualité attendue nettement plus faible, surtout
     sur formules et schémas. Sert de comparaison.
4. Sortie normalisée = Markdown + LaTeX (formules) + blocs Mermaid/SVG (schémas) + blocs de code.
5. L'image originale est conservée et accessible via un switch permettant de passer de la transcription à l'image original (vérification et fallback).
6. iOS peut purger le stockage d'une PWA peu utilisée : export/import ZIP (Markdown + images) obligatoire.

## Hors périmètre (v1)
Écriture au stylet en direct, collaboration, synchronisation multi-appareils, flashcards/IA de révision.

## Fonctions v1 (par ordre de livraison)
1. Arborescence matière > chapitre > note (exercices = type de note), création/renommage/suppression.
2. Scan de page : capture photo ou import (JPEG iPhone, ~17 Mo / 7300x10000 px), puis recadrage précis de la page
   avec correction de perspective (4 coins déplaçables, détection automatique des bords en amélioration ultérieure).
   L'image est réduite (~2000 px, JPEG) avant transcription ; l'originale est conservée. Une ou plusieurs pages par note.
   Note : le scanner natif de l'app Notes d'iOS (VisionKit) n'est pas accessible à une PWA. Contournement possible :
   scanner via Fichiers > Scanner des documents, puis importer le résultat dans KanKre.
3. Transcription via moteur Cloud, résultat éditable (Markdown) à côté de la photo.
4. Rendu des formules (KaTeX), schémas (Mermaid), code (coloration).
5. Hors ligne : consultation et édition sans réseau (service worker).
6. Recherche plein texte dans toutes les notes.
7. ~~Moteur Local~~ : abandonné (mesure : lecture du manuscrit inutilisable, trop lent). Un seul moteur, Gemini.
8. Export / import ZIP.

## Critères d'acceptation
- Consulter une note déjà transcrite en mode avion : OK.
- Une page de test avec texte + 1 formule + 1 schéma simple donne une transcription que je corrige en < 2 min.
- Le même cliché peut être transcrit par les deux moteurs et les résultats s'affichent côte à côte.
- Export puis import sur un stockage vide restitue toute l'arborescence à l'identique.

## Risques
- Schémas complexes : la reconstruction en Mermaid/SVG sera approximative. Plan B : conserver l'image recadrée du schéma dans la note, avec légende transcrite.
- Quota gratuit de l'API susceptible de changer ou d'être limité en volume (un cours = beaucoup de pages).
- Le moteur Local peut s'avérer inutilisable sur iPhone (mémoire, WebGPU). On le mesure avant d'investir.
- Les photos partent chez un fournisseur tiers en mode Cloud.

## Questions ouvertes
## Décisions
- Nom : KanKre.
- Hébergement : GitHub Pages (dépôt public, code seul). Aucune donnée personnelle ni clé API dans le dépôt ;
  notes, photos et clé restent dans le stockage local de l'iPhone. Protection XSS obligatoire (la clé API est lisible
  par tout script injecté) : le contenu transcrit est filtré avant affichage.
- Utilisateur en Europe, d'accord pour envoyer ses photos de cours à Google en mode Cloud (niveau gratuit :
  les données peuvent y être traitées différemment du niveau payant, non vérifié).

## Résultats du test Gemini (page « Chapter 8 Premixed Laminar Flames »)
- CORS depuis le navigateur : OK. Texte, tableau et passages illisibles : corrects.
- Une lettre ambiguë (Π lu comme M) vient de l'écriture : prévoir la correction manuelle (onglet Markdown).
- Schémas : non évalués (pas de rendu dans un aperçu Markdown standard) -> rendu Mermaid/SVG intégré à KanKre.

## Révision espacée (onglet « Réviser »)

Livrée après la v1 (détail et décisions : `SPEC-revision.md`). Chaque page est planifiée dès son enregistrement, première révision le lendemain.
Le jour J, l'onglet « Réviser » liste par matière › chapitre les **numéros** des pages dues (jamais leur contenu) ; « Réviser » ouvre une séance :
l'utilisateur restitue de tête, « Révéler les pages » affiche les pages, puis il se note de 1 à 5 (corrigeable le jour même). Algorithme : SM-2 simplifié
en jours entiers, intervalle plafonné à 365 jours, calcul pur dans `src/srs.js`. Données : table IndexedDB `schedule` (base v2, migration sans toucher aux
autres tables), incluse dans la sauvegarde ZIP (champ facultatif `schedule`). Écart avec la spec delta : à la dernière note, la séance affiche « Chapitre terminé »
avec un bouton « Retour à la liste » au lieu de revenir seule (pour pouvoir corriger la dernière note).
## Refonte UI/UX (sobre et académique, clair/sombre)

Livrée après la révision espacée (détail et décisions : `SPEC-ui.md`, règles : `DESIGN.md`). Style « cahier propre » : jetons de design (`src/tokens.css`), thème clair et sombre selon l'iPhone,
polices Crimson Pro (titres) et Atkinson Hyperlegible (texte) embarquées, un seul accent rouge, icônes SVG uniques (plus d'emoji), barre d'onglets en bas (Mes cours, Réviser),
zones tactiles ≥ 44 px, focus visible, mouvement réduit respecté. Aucun changement de comportement. Contrôles automatiques : contrastes des deux thèmes (`tests/design.test.js`),
thèmes, polices hors ligne, zones tactiles, boîtes de dialogue à 375 px (`tests/e2e/run.mjs`).
## Avancement
- [x] Tranche 1 : photo -> recadrage 4 coins + perspective -> transcription Cloud -> rendu (Markdown, KaTeX, Mermaid, SVG assaini).
      Testée en navigateur (Chrome, vraie photo 7314x10082) avec API simulée ; PAS encore testée avec la vraie API depuis
      l'app, ni sur iPhone/Safari.
- [ ] Arborescence + stockage IndexedDB, [ ] hors ligne/PWA, [ ] recherche, [ ] moteur Local, [ ] export ZIP.
- [ ] Détection automatique des bords de la page. [ ] Mise en forme fidèle du manuscrit (reportée).

## Questions ouvertes
- Qualité réelle des schémas redessinés (SVG/Mermaid) par Gemini : à juger sur la page test dans l'app.
- Comportement de Safari iOS : mémoire canvas sur photos 73 Mpx, saisie de la clé, affichage.
