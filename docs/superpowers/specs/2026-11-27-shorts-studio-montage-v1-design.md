# Shorts Studio — Montage V1 design (étape 2 : du clip au Short 9:16)

## Intention
Après l'étape 1 (sélection des moments dans une VOD Medal), transformer les clips choisis en **un Short 9:16** prêt à poster (TikTok, YouTube Shorts, Instagram Reels). Le duo veut aller vite après une game : un seul écran, gameplay plein cadre, rien d'autre pour l'instant.

## Décisions de l'utilisateur
- Parcours **C : storyboard + aperçu** sur un seul écran (pas d'éditeur multipiste, pas d'assistant pas à pas).
- Contenu du Short : **juste le gameplay**, plein cadre 9:16. Pas de titre, pseudo, minimap, 2ᵉ POV.
- **Zoom ajustable** par clip avec **Ctrl + molette** sur l'aperçu.
- **Audio : plus tard.** En attendant, piste principale (piste audio 0 = mix Medal).

## Objectifs
1. **Navigation** : deux onglets en haut, « ① Sélection » et « ② Montage ». Le Montage travaille sur la VOD ouverte dans Sélection.
2. **Persistance** : la liste de clips d'une VOD est enregistrée sur disque et rechargée à l'ouverture de cette VOD (survit au rechargement de page et au redémarrage de l'app). Inclut l'ordre, l'inclusion et le cadrage de chaque clip.
3. **Storyboard** (colonne gauche) : une carte par clip — miniature, intervalle, durée, case « dans le Short ». Glisser-déposer pour réordonner. Clic = clip actif. Durée totale du Short affichée (clips inclus).
4. **Aperçu téléphone** (centre) : cadre 9:16 qui montre le rendu final.
   - Lecture ▶/❚❚ du **Short entier** enchaîné (clips inclus, dans l'ordre), et lecture du clip actif seul.
   - **Glisser** l'image = déplacer le cadrage (X et Y) du clip actif.
   - **Ctrl + molette** = zoom du clip actif, de ×1 (cadre 9:16 sur toute la hauteur de la source) à ×2,5, centré sur le curseur.
   - Bouton « Réinitialiser le cadrage » (centré, ×1).
5. **Export** (colonne droite) : nom du Short + « Exporter le Short » → un MP4 1080×1920, 60 i/s, H.264, AAC, clips inclus concaténés dans l'ordre, cadrage/zoom de chacun appliqués. Encodeur AMD AMF, repli libx264. Progression, puis aperçu du fichier et « Ouvrir le dossier ».
6. L'export « clips 16:9 séparés » de l'étape 1 reste disponible dans l'onglet Sélection.

## Modèle de données (décision de Claude)
Projet = un fichier JSON par VOD dans `projects/` à la racine de l'app, nom dérivé du nom de la VOD.
```json
{ "vod": "C:/…/MedalTV….mp4",
  "clips": [ { "id": "…", "start": 612.4, "end": 629.8, "included": true,
               "crop": { "x": 0.5, "y": 0.5, "zoom": 1 } } ] }
```
- `crop.x`, `crop.y` ∈ [0,1] : position du centre du cadre dans la marge disponible (0 = bord gauche/haut, 1 = bord droit/bas). À ×1, `y` n'a pas d'effet (cadre sur toute la hauteur).
- Cadre source : hauteur `H/zoom`, largeur `H/zoom × 9/16`.
- Sauvegarde automatique à chaque changement (debounce ~300 ms).

## Non-objectifs (plus tard, cf. ROADMAP V3)
Modèles de mise en page, titre/texte, pseudos, minimap, 2ᵉ POV, choix de piste audio, musique, transitions, effets, sous-titres, cadre animé qui suit l'action, plusieurs Shorts par VOD, clips de plusieurs VOD dans un même Short.

## Anti-objectifs
- Réencoder plusieurs fois : l'aperçu lit la VOD directement ; un seul encodage, à l'export final.
- Écraser ou modifier la VOD.
- Un aperçu qui ment : ce que montre le téléphone = ce que produit l'export (même formule de cadrage).

## Contraintes
- VOD HEVC 1080p60 ~3 Go, 5 pistes audio. Lecture navigateur déjà validée.
- Machine : AMD RX 9060 XT (h264_amf disponible).
- Stack existante : Node `node:http`, JS vanilla, `ffmpeg-static`, pas de build.

## Arbitrages de Claude (relecture constructeur)
- **Plusieurs Shorts par game** : une seule liste de clips par VOD ; pour faire un 2ᵉ Short, on coche d'autres clips et on réexporte (le nom du fichier distingue les Shorts).
- **Glisser l'image** dans l'aperçu la déplace « comme une photo » : l'image suit la souris, le cadre bouge à l'inverse.
- Modifier début/fin d'un clip dans Sélection **conserve** son cadrage ; supprimer un clip le retire du projet.
- « Exporter les clips » (onglet Sélection) exporte **tous** les clips, cochés ou non.
- Export désactivé si aucun clip n'est coché.
- Projets enregistrés dans `projects/` (ignoré par git, comme `exports/`).

## Laissé au builder
Style visuel, taille exacte de l'aperçu, génération des miniatures (image du navigateur ou FFmpeg), mécanique de lecture enchaînée dans l'aperçu (un `<video>` + sauts, ou deux en alternance), format exact des messages d'erreur.
