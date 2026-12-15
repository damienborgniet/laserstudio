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
| 6 | Communication USB série (Falcon 2 / GRBL) | Faite côté logiciel, **jamais testée sur le vrai Falcon 2** (voir ci-dessous) |
| 7 | Génération du G-code et aperçu du parcours | Faite (validée par tests et émulateur, pas sur le vrai Falcon 2) |
| 8 | Caméra USB (getUserMedia), calibration par perspective, superposition des contours | Faite (testée avec un flux de test, **pas encore avec une vraie caméra USB**) |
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

## Communication avec le laser (phase 6)

- Couches : `SerialService` (seul accès au port, via `serialport`) → `LaserService` (état, file de commandes, travaux) → IPC restreint (`listPorts`, `connect`, `disconnect`, `snapshot`). L'interface n'a accès ni au port ni à aucune commande de mouvement ou de tir.
- Protocole GRBL 1.1 : un seul « ok » attendu par commande de contrôle ; lignes d'un travail envoyées par comptage de caractères (tampon de réception lu dans `$I`, 128 octets par défaut) ; rapports d'état `?` toutes les 250 ms ; erreurs et alarmes traduites en français ; lignes `# Laser Studio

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
| 6 | Communication USB série (Falcon 2 / GRBL) | Faite côté logiciel, **jamais testée sur le vrai Falcon 2** (voir ci-dessous) |
| 7 | Génération et aperçu G-code | Faite (tests + émulateur, **pas sur le vrai Falcon 2**) |
| 8 | Caméra USB (getUserMedia), calibration par perspective, superposition des contours | Faite (testée avec un flux de test, **pas encore avec une vraie caméra USB**) |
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

, caractères temps réel et lignes de plus de 80 caractères refusés.
- Sécurité : une erreur du contrôleur pendant un travail l'arrête (gel puis réinitialisation) ; une perte de liaison (câble, silence de 3 s) est signalée et **jamais suivie d'une reprise automatique** ; un travail ne démarre que sur appel explicite et seulement si la machine est « Prête ». L'arrêt logiciel n'est pas un arrêt d'urgence.
- **Ce qui n'est PAS vérifié** : tout le code a été testé contre un **émulateur GRBL** (`src/main/dev/GrblEmulator.ts`) qui suit la documentation GRBL 1.1, pas contre le Falcon 2. Les réponses réelles du firmware (version, réglages, comportement de la pause, de la reprise et de l'arrêt, mode laser) restent à constater avec la machine. Le déverrouillage d'une alarme (`$X`) n'est volontairement pas proposé.
- **Cadre « Contrôle laser »** (écran Préparer, colonne de droite) : position, déplacement par pas (0,1 à 50 mm, 1 000 à 6 000 mm/min), Home (X0 Y0), coin max, « Définir l'origine ici », air assist (M8/M9), arrêt logiciel et tracés de repérage (plaque, pièces, contours). Les déplacements et tracés sont refusés hors de la zone de la machine et tant que la machine n'est pas « Prête ».
- **Faisceau visible** : case à cocher, 1 à 5 % de $30, vitesse d'au moins 1 500 mm/min, uniquement pendant un tracé (M4 : le laser s'éteint à l'arrêt, M5 en fin de tracé), jamais à l'arrêt, et seulement si le mode laser ($32) est activé. Une confirmation rappelle les lunettes de protection. Ce n'est pas une garantie de ne rien marquer : testez sur une chute. Le comportement de M4 sur le Falcon 2 n'est pas vérifié.
- **Origine de travail** : coin avant gauche de la plaque (bas gauche à l'écran) ; X vers la droite, Y vers l'arrière. La future génération de G-code utilisera la même convention. L'interface ne peut pas envoyer de G-code libre : les commandes sont fabriquées côté serveur à partir de nombres validés.
- Émulateur pour voir l'interface sans machine : lancer avec `LASERSTUDIO_SIM=1` (PowerShell : `$env:LASERSTUDIO_SIM=1; npm run dev`). Il apparaît comme port « SIMULATEUR », et l'interface affiche « SIMULATION » tant qu'il est connecté.

## G-code (phase 7)

- Chaque pièce est « Découper » (contour) ou « Graver » (remplissage par lignes de l'intervalle du profil, ou contour en mode « Ligne ») : réglage dans le panneau « Élément sélectionné », sauvegardé dans le projet.
- Ordre : gravure puis découpe ; trous avant contour extérieur ; plus proche voisin. Passes = répétition complète de l'opération. Puissance S = pourcentage × `$30`. L'air assist (M8/M9) suit le réglage « Air Assist » de la découpe du profil.
- Sous-ensemble volontairement minimal : `G21 G90 G0 G1 M4 M5 M8 M9` et les mots X, Y, F, S. M4 (puissance dynamique) allume le laser seulement pendant les G1, M5 le coupe à la fin de chaque passe.
- `validateProgram` (src/shared/gcode.ts) refuse tout autre mot, tout point hors course, tout S ou F excessif, et un programme qui laisse le laser allumé : il servira de barrière avant le lancement (phase 9).
- Aperçu dans Découpe > « Aperçu (G-code) » : parcours coloré (découpe, gravure, déplacements à vide), curseur d'avancement, durée estimée (longueur ÷ vitesse, sans accélérations : une estimation), texte du G-code. Rien n'est envoyé à la machine.
- Limites : le mode « Image (trame) » (photos) n'est pas généré ; pas encore d'export en fichier ; le lancement depuis l'interface arrive en phase 9.

## Projets et synchronisation future

- Un projet est un document autonome (SVG, positions, plaque, profil de matériau) stocké dans SQLite, exportable en `.laserstudio` (JSON).
- Ctrl+S enregistre, Ctrl+Maj+S enregistre sous. Pendant le travail, une copie de récupération est écrite 2 s après chaque modification (`recovery.json` dans le dossier de données) ; elle est proposée au démarrage suivant une fermeture inattendue et n'écrase jamais le projet enregistré.
- Prêt pour une synchronisation SFTP/FTPS (**non implémentée**) : chaque projet et modèle a un `uuid`, une révision, une date UTC, une empreinte et une pierre tombale en cas de suppression. Le contrat est dans `src/shared/sync.ts`. Restent à faire : un `uuid` pour les matériaux et profils, le fournisseur SFTP lui-même, et le chiffrement des identifiants (safeStorage).

## Sécurité laser

Le Falcon 2 est un laser de classe 4. Ne jamais le laisser sans surveillance ; la caméra ne remplace pas une surveillance humaine ; un arrêt logiciel n'est pas un arrêt d'urgence matériel.

## Caméra et calibration (phase 8)

- **Liste des caméras :** l'écran Découpe liste toutes les caméras vidéo détectées par Windows (menu « Caméra », bouton ⟳ pour actualiser). Le choix, la résolution et l'affichage de la superposition sont mémorisés.
- **Fonctions :** activer/désactiver, résolution, capture PNG (dialogue d'enregistrement), plein écran. La caméra est libérée en quittant l'écran.
- **Calibration :** 4 à 12 points. Pour chacun, cliquez sur l'image puis saisissez ses coordonnées machine (mm), ou utilisez « Tête » (position lue sur le laser connecté) ou « Remplir avec les coins de la plaque ». L'appli calcule une homographie par moindres carrés et affiche l'erreur moyenne/maximale en mm. Au-delà de 10 mm d'erreur moyenne, elle refuse d'enregistrer.
- **Superposition :** zone machine, plaque et contours des pièces (découpe en turquoise, gravure en orange), origine X0 Y0, position de la tête et cible. Réglage fin du décalage et de l'échelle (affichage seulement).
- **« Amener la tête ici » :** déplace la tête, laser éteint, après confirmation.
- **Limites :** la calibration vaut pour le plan des points (une matière épaisse est vue décalée), la distorsion de l'objectif n'est pas corrigée, il faut recalibrer si la caméra bouge. **La caméra n'est jamais un dispositif de sécurité.**
- **Non vérifié :** aucune vraie caméra USB n'a été essayée. Les essais ont utilisé un flux de test dessiné sur un canvas.

## Gravure de photos (trame)

- **Importer :** icône « photo » du panneau Éléments, ou glisser-déposer d'un PNG, JPEG, WebP, BMP ou GIF sur la plaque. L'image est réduite à 2000 px au plus et conservée dans le projet (PNG intégré).
- **Assistant de réglage :** méthode (tramage Floyd-Steinberg, Atkinson, ordonné, noir et blanc par seuil, niveaux de gris à puissance variable), luminosité, contraste, gamma, seuil, inversion, intervalle de lignes, marge de lancement, largeur en mm (proportions conservées). Un réglage automatique de départ étire les tons de l'image. Des réglages se retouchent plus tard via « Réglages de la photo… ».
- **Simulation selon le matériau :** l'aperçu colore la gravure avec une teinte indicative du matériau choisi dans la bibliothèque (bois, contreplaqué, MDF, acrylique noir ou transparent, carton, cuir…). **C'est une illustration, pas un calcul** : l'effet réel dépend de la puissance, de la vitesse, de la mise au point et du lot de matériau. Testez toujours sur une chute. Les vues « Points laser » et « Original » sont aussi proposées.
- **G-code :** une ligne de balayage par ligne de l'image, laser éteint (`M5`) pendant les déplacements d'approche, puissance variable par point (`M4` + `S`). Les lignes vides sont sautées. Le programme est validé par la même liste blanche de commandes que les découpes.
- **Limites à connaître :**
  - La puissance variable suppose le **mode laser du contrôleur (`$32=1`)** : l'appli refuse si le contrôleur annonce `$32=0`, et avertit tant que ce réglage n'est pas connu. **Non vérifié sur le Falcon 2.**
  - Un tramage fin produit beaucoup de lignes (jusqu'à 400 000 au maximum). À 115 200 bauds, l'envoi peut être plus lent que le mouvement : l'aperçu l'indique et propose de grossir l'intervalle.
  - La durée est une estimation (longueur / vitesse, ou débit série si plus lent).
  - Une photo se grave toujours (pas de découpe de son cadre) ; elle ne peut pas être enregistrée comme modèle de la Bibliothèque.
  - Une seule photo à la fois dans l'assistant.

## Création de boîtes

Bouton « Créer une boîte » (icône boîte) du panneau Éléments de l'écran Préparer.

- **Réglages :** dimensions intérieures (volume utile) ou extérieures, épaisseur du matériau (reprise du matériau choisi en un clic), trait de laser, largeur des doigts, type de couvercle. Quatre modèles de départ (petite boîte, rangement ouvert, coffret à charnière, boîte fermée) ; les derniers réglages sont mémorisés.
- **Couvercles :** sans couvercle, fermé (assemblé par doigts comme le fond), posé à rebord (plaque pleine + rebord intérieur qui la centre, jeu réglable), ou à **charnière souple** (zone fendue qui se plie, d'un seul tenant avec la face arrière ; longueur de zone, de fente, pont et pas réglables).
- **Assemblage :** les doigts sont calculés sur chaque arête avec un nombre impair de segments, de sorte qu'aucun coin n'est revendiqué deux fois. Le fond et le couvercle fermé se placent à l'intérieur des quatre parois. Le trait de laser est compensé : les languettes grossissent et les encoches rétrécissent de la valeur du trait, pour un assemblage serré.
- **Aperçus en direct :** pièces à plat (avec leurs dimensions) et boîte assemblée. Les erreurs (boîte trop petite, doigts plus fins que le trait) bloquent l'ajout et les avertissements (doigts très courts, plaque presque pleine, charnière) sont affichés.
- **Ajout :** chaque pièce devient un élément « Boîte · … » à découper, à sa **taille exacte** (jamais réduite : une pièce réduite ne s'assemblerait plus). Si une pièce ne tient pas sur la plaque, même tournée, l'ajout est refusé. Les pièces sont rangées ensuite par l'imbrication automatique (case à cocher), en une seule étape d'annulation.
- **Vérifié :** les contours sont testés par un assemblage en 3D (aucun chevauchement, coque complète, cavité vide) pour les couvercles sans, fermé et à rebord, avec plusieurs dimensions et épaisseurs, et pour les parois et le fond de la version à charnière. La longueur dépliée de la charnière correspond à la boîte repliée.
- **Non vérifié sur de vraies planches :** le serrage réel dépend du trait de laser de votre machine et du matériau. Mesurez le trait sur une chute (découpez un carré de 20 mm : trait = 20 − mesure) et testez un assemblage avant la pièce entière. Une charnière souple dépend de l'épaisseur, du sens du fil et de l'essence : à valider sur une chute, un bois qui ne plie pas se casse. Les coins arrière du couvercle à charnière restent ouverts sur la longueur de la zone souple.
- **Pas disponible :** coins arrondis, séparations intérieures, autres assemblages (queues d'aronde, tenons), couvercle coulissant.
- **Fentes de charnière :** le générateur de G-code coupe un trait ouvert placé à l'intérieur d'un contour avant le contour extérieur, comme un trou. Il signale aussi les pièces qui dépassent de la plaque (par exemple celles mises de côté par l'imbrication), qui seraient sinon découpées hors du matériau.
