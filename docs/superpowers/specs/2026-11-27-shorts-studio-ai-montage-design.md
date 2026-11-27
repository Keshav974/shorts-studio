# Shorts Studio — Montage IA (design)

## Intention
Le spike manuel (montage test de 2 clips : accroche, cadrage qui suit l'action, zooms d'impact, ralentis, son normalisé) a plu. L'utilisateur veut l'obtenir **dans l'app** : un montage auto avec **prévisualisation**, et une **zone de texte pour prompter** l'IA (brief puis retours itératifs). L'IA passe par **Claude Code installé localement** (abonnement de l'utilisateur, option B), pas par une clé API.

## Décisions de l'utilisateur
- Option B : appel de `claude` (Claude Code CLI, connecté au compte de l'utilisateur).
- Itérations **uniquement par commentaires** à l'IA (pas de retouche manuelle du montage IA pour l'instant).
- Prévisualisation de chaque rendu dans l'app + zone de texte de prompt.

## Comportement
1. Onglet ② Montage, panneau « Montage IA » : zone de texte, bouton « Générer » (1er montage) / « Envoyer » (retour), état de la tâche, liste des versions, lecteur 9:16 de la version choisie, « Ouvrir le dossier », « Nouveau montage » (repart de zéro).
2. Entrées : clips cochés « dans le Short » de la VOD ouverte, dans l'ordre du storyboard, + le texte saisi.
3. Génération = tâche serveur en 3 étapes affichées : **analyse** (planches contact horodatées avec grille 10 %, 3 i/s, marge 1,5 s autour du clip ; courbe de volume par 0,25 s ; mise en cache par clip) → **IA** (Claude Code lit les planches, répond un montage au format JSON imposé) → **rendu** (FFmpeg, 1080×1920 60 i/s, accroche incrustée, son normalisé −14 LUFS).
4. Retour : la même conversation Claude Code est reprise (`--resume`), l'IA renvoie le montage complet corrigé, nouveau rendu, nouvelle version.
5. Chaque version (texte du prompt, montage JSON, résumé de l'IA, vidéo) est enregistrée dans le projet de la VOD et survit au redémarrage.

## Format du montage (sortie IA)
`{ summary, hook: { lines[1-2], duration }, segments: [{ clip, start, end, from: {cx, cy}, to: {cx, cy}, zoom, speed }] }`
- `clip` = numéro du clip (1..n) ; `start`/`end` en secondes **relatives au début du clip**, marge autorisée −1,5 s / +1,5 s.
- `from`/`to` = point d'action (fractions de l'image 16:9) au début / fin du segment ; le cadre 9:16 est centré dessus (borné à l'image) et glisse linéairement.
- `zoom` ∈ [1 ; 2,5] ; `speed` ∈ [0,25 ; 1] (1 = normal).
- Le serveur valide et borne tout ; segments < 0,2 s ignorés ; erreur claire si rien de valide.

## Format visuel (décidé par l'utilisateur après la référence YouTube « Only Old Players Remember Pray »)
- 9:16 1080×1920 : fenêtre de jeu **3:4 (1080×1440)** centrée (y = 240), recadrée sur l'action ; **fond flou** (même image 9:16, flou + légèrement assombri) en haut et en bas, **pas de bandeaux pleins** ; **bords assombris** (vignettage).
- Étalonnage inspiré de la référence : contraste +10 %, saturation +30 %, netteté.
- **Titre** 2 lignes dans le flou du haut, affiché **toute la vidéo** : ligne 1 jaune `#FFD21F`, ligne 2 blanche, contour noir, taille ajustée à la longueur (≤ 72 px).
- **Commentaire** : une phrase par plan (style caster), en bas de la fenêtre de jeu, calée sur la durée du plan (ralentis compris), phrases identiques consécutives fusionnées, retour à la ligne équilibré sur 2 lignes (24 caractères/ligne, ≤ 58 px), jamais de ponctuation en début de ligne.
- **Les deux zones de texte sont modifiables dans l'app** (titre ligne 1/2, phrase de chaque plan) → « Appliquer les textes » refait le rendu **sans appel à l'IA** (nouvelle version « textes ») ; au retour suivant, l'IA est prévenue et garde ces textes.

## Non-objectifs
Retouche manuelle du montage IA, choix de piste audio, musique, sous-titres, transitions animées, zoom progressif (les changements de zoom sont des coupes franches), clé API.

## Anti-objectifs
- Envoyer la vidéo : seules des images fixes et des nombres partent vers Claude.
- Bloquer l'app pendant la génération (tâche asynchrone avec progression).
- Perdre les versions ou les clips (fusion côté serveur du projet, pas d'écrasement).

## Contraintes
- `claude` CLI : `%APPDATA%/npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe` (configurable `claudePath`), appelé sans shell. Options : `-p`, `--output-format json`, `--json-schema`, `--allowedTools Read`, `--add-dir`, `--system-prompt`, `--resume`.
- Police de l'accroche : `C:/Windows/Fonts/arialbd.ttf` (configurable `fontFile`).
- Chaque appel consomme le quota de l'abonnement (~0,4 $ notionnel mesuré par appel).

## Arbitrages de Claude
- Un seul montage IA « en cours » par VOD (une conversation) ; « Nouveau montage » en démarre un autre, les anciennes versions restent listées.
- Le brief initial et les règles de montage (accroche < 1 s, zooms d'impact ×1,3–1,7, ralentis courts, couper les temps morts, action au centre/haut, 10–30 s sauf demande) sont dans le prompt système.
