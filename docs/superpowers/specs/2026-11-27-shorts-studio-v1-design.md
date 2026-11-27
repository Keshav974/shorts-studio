# Shorts Studio — V1 design (étape 1 : sélectionner les clips)

## Intention
Duo LoL (combos atypiques : Zoe+Lux, Jhin+Xerath…) qui veut publier ses plays en Shorts 9:16 sur TikTok, YouTube Shorts, Instagram Reels. Medal enregistre la game entière (VOD ~25-40 min, ~3-8 Go, HEVC 1080p60, plusieurs pistes audio). Le module se découpe en étapes ; la V1 ne couvre que l'étape 1 : **retrouver et sélectionner les bons moments** dans la VOD, et les sortir en clips.

## Objectifs V1
- Lister les vidéos des dossiers configurés (Medal, Captures…), les plus récentes en premier.
- Lire une VOD de 3+ Go fluidement dans le navigateur (streaming local par plages, aucun upload).
- Fenêtre de sélection de 15 s par défaut :
  - vue d'ensemble (toute la game) : clic/glisser = centrer la fenêtre, Maj+clic = aller au moment ;
  - détail (loupe ~2 min autour de la fenêtre) : clic = aller au moment, Ctrl+glisser = déplacer la fenêtre, bords glissables, molette = taille de la loupe ;
  - clavier : I/O bords, Ctrl+←/→ ou [ ] décaler la fenêtre, lecture/navigation.
- Liste des clips sélectionnés (revoir, modifier, supprimer).
- Export : chaque clip devient un MP4 séparé, cadrage d'origine (16:9), H.264, toutes les pistes audio conservées ; encodeur AMD AMF, repli libx264.

## Non-objectifs V1 (étapes suivantes)
- Recadrage 9:16, mises en page, assemblage de clips, texte, effets — module montage.
- Détection auto des kills (API Riot Live Client).
- Publication automatique.

## Anti-objectifs
- Envoyer une vidéo sur internet.
- Charger la VOD entière en mémoire ou la dupliquer.
- Dépendre d'une install système compliquée (Python, FFmpeg global…).

## Choix techniques (décision de Claude)
- Node.js, serveur `node:http` sans framework ; FFmpeg via npm `ffmpeg-static`.
- UI : HTML + JS vanilla servie en local (`http://localhost:4321`).
- Export : réencodage (coupe à l'image près ; la copie directe ne couperait qu'aux images-clés du HEVC).
