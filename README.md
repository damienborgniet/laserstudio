# Laser Studio

Alternative simple et moderne à LightBurn pour préparer et piloter une **Creality Falcon 2 22W**.
Electron + React + TypeScript + Vite + Tailwind CSS + Lucide.

## État d'avancement

| Phase | Contenu | État |
|---|---|---|
| 1 | Architecture, design, 3 écrans de référence (données fictives signalées), navigation | Faite |
| 2 | Éditeur SVG : import (dialogue + glisser-déposer), dimensions réelles en mm, sélection, déplacement, rotation, redimensionnement, alignement, zoom/pan, annuler/rétablir | Faite |
| 3 | Matériaux + SQLite (réglages fabricant Creality 22W préchargés, source « fabricant ») | Faite |
| 4 | Imbrication automatique (3 stratégies, rotations, espacement, annulation) | Faite |
| 5 | Projets (.laserstudio), écran Fichiers, Bibliothèque, sauvegarde auto et récupération | Faite |
| 6 | Communication USB série (Falcon 2 / GRBL) | À faire |
| 7 | Génération et aperçu G-code | À faire |
| 8 | Caméra USB + calibration | À faire |
| 9 | Tableau de bord de découpe | À faire |
| 10 | Tests finaux | À faire |

**Important :** l'écran Matériaux et le tableau de bord Découpe affichent des valeurs **fictives** (badge orange). Rien n'est connecté à une machine ni à une caméra : l'application ne pilote pas encore le laser.

## Installation

Prérequis : Node.js ≥ 20.19, npm.

```powershell
npm install
```

## Lancer en développement

```powershell
npm run dev
```

## Vérifications

```powershell
npm run typecheck   # TypeScript
npm test            # Vitest (SVG, géométrie, transformations)
```

## Compiler

```powershell
npm run build   # compile vers out/
npm run dist    # installateur Windows (electron-builder)
```

## Utilisation de l'éditeur

- **Importer** : bouton « + », `Ctrl+O` ou glisser-déposer de fichiers `.svg`. Les SVG sont validés et nettoyés (scripts, événements et références externes retirés). Dimensions lues en mm (96 px = 25,4 mm si le SVG n'a pas d'unité) et resserrées sur le dessin réel.
- **Déplacer** : glisser ; `Maj` verrouille l'axe ; flèches = 1 mm (`Maj` = 10 mm). Une pièce ne peut pas sortir de la zone utilisable (plaque moins marge).
- **Redimensionner** : poignées d'angle (proportions conservées) ou champs Largeur/Hauteur (cadenas pour déformer volontairement).
- **Rotation** : poignée ronde (`Maj` = pas de 15°) ou champ Rotation.
- **Vue** : molette = zoom, `Espace` / outil Main / clic milieu = déplacer la vue.
- **Raccourcis** : `Ctrl+Z` / `Ctrl+Y` annuler/rétablir, `Ctrl+D` dupliquer, `Ctrl+A` tout sélectionner, `Suppr`, `Échap`, `V` sélection, `H` main.
- Le pourcentage d'utilisation est une **estimation** basée sur les boîtes englobantes des pièces.

## Architecture

```
src/main      process principal Electron (fenêtre, dialogue de fichiers, IPC)
src/preload   pont sécurisé (contextBridge) — API minimale
src/shared    contrat IPC typé
src/renderer  interface React (store Zustand, écrans, éditeur SVG)
```

Sécurité Electron : `contextIsolation` activé, `nodeIntegration` désactivé, `sandbox` activé, CSP stricte, navigation externe bloquée. Le renderer n'accédera jamais directement au port série (phase 6).

## Imbrication automatique

- Algorithme à grille d'occupation : chaque pièce est rasterisée d'après son vrai contour (courbes aplaties à 0,02 mm), à chaque rotation autorisée ; les pièces déjà posées sont élargies de l'espacement (distance exacte), puis chaque pièce prend la première position libre, haut-gauche d'abord.
- Stratégies : **économiser la matière** (rotations de 90°, 45° puis 15°, garde la disposition la plus compacte), **réduire le temps de coupe** (quarts de tour, garde la disposition aux déplacements à vide estimés les plus courts), **garder les orientations** (positions seules).
- Garanties testées : aucun chevauchement, distance entre pièces ≥ espacement (+ 0,1 mm de sécurité), boîte de chaque élément, rotation comprise, dans la zone utilisable (marge comprise).
- Limites : les trous d'une pièce sont comptés pleins (rien n'est posé dedans) ; la précision est celle de la grille (0,5 mm sur une plaque courante) ; les SVG avec `<use>` ou du texte n'ont pas de contour lisible et sont traités comme leur rectangle (signalé). Les pièces impossibles à placer sont rangées à droite de la plaque, en rouge.
- Annulation : Ctrl+Z ou « Annuler » dans le résultat.

## Projets et synchronisation future

- Un projet est un document autonome (SVG, positions, plaque, profil de matériau) stocké dans SQLite, exportable en `.laserstudio` (JSON).
- Ctrl+S enregistre, Ctrl+Maj+S enregistre sous. Pendant le travail, une copie de récupération est écrite 2 s après chaque modification (`recovery.json` dans le dossier de données) ; elle est proposée au démarrage suivant une fermeture inattendue et n'écrase jamais le projet enregistré.
- Prêt pour une synchronisation SFTP/FTPS (**non implémentée**) : chaque projet et modèle a un `uuid`, une révision, une date UTC, une empreinte et une pierre tombale en cas de suppression. Le contrat est dans `src/shared/sync.ts`. Restent à faire : un `uuid` pour les matériaux et profils, le fournisseur SFTP lui-même, et le chiffrement des identifiants (safeStorage).

## Sécurité laser

Le Falcon 2 est un laser de classe 4. Ne jamais le laisser sans surveillance ; la caméra ne remplace pas une surveillance humaine ; un arrêt logiciel n'est pas un arrêt d'urgence matériel.
