# Shorts Studio — V1 design (capture du bon moment)

## Intention
Duo LoL (combos atypiques : Zoe+Lux, Jhin+Xerath…) qui veut publier ses plays en Shorts 9:16 sur TikTok, YouTube Shorts, Instagram Reels. Medal enregistre la game entière (VOD ~25-40 min, ~3-8 Go). Après la game, on choisit soi-même les bons moments, on les coupe, on les recadre en 9:16, on exporte un MP4 prêt à poster.

## Objectifs V1
- Lister les vidéos du dossier Medal (configurable), les plus récentes en premier.
- Lire une VOD de 3+ Go fluidement dans le navigateur (streaming local par plages, aucun upload).
- Poser début/fin d'un extrait au clavier et à la souris, précision à l'image.
- Positionner un cadre 9:16 sur l'image (horizontal), par extrait.
- Empiler plusieurs extraits (d'une ou plusieurs VOD) → un Short.
- Exporter : MP4 H.264/AAC, 1080×1920, 60 i/s, via FFmpeg (encodeur AMD AMF, repli CPU libx264).

## Non-objectifs V1
- Détection auto des kills (API Riot Live Client) — plus tard.
- Effets, textes, sous-titres, musique, transitions — module montage, plus tard.
- Publication automatique sur les plateformes.
- Suivi de caméra animé (cadre qui bouge pendant l'extrait).

## Anti-objectifs
- Envoyer une vidéo sur internet.
- Copier/charger la VOD entière en mémoire ou la dupliquer avant export.
- Dépendre d'une install système compliquée (Python, FFmpeg global…).

## Choix techniques (décision de Claude)
- Node.js (déjà installé), serveur `node:http` sans framework.
- FFmpeg via npm `ffmpeg-static` (binaire dans le projet).
- UI : une page HTML + JS vanilla servie en local (`http://localhost:4321`).
- Export : une commande FFmpeg, un `-ss/-t` par extrait en entrée, `crop → scale → fps` puis `concat`.
- Repères de durée : alerte au-delà de 60 s (sweet spot 15-45 s, max 3 min Shorts/Reels).

## Laissé au builder
Ergonomie fine de la frise, raccourcis exacts, style visuel.
