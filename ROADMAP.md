# Feuille de route — Shorts Studio

## V1 — Étape 1 : sélectionner les clips (en cours)
- [x] Design + spec (`docs/superpowers/specs/2026-11-27-shorts-studio-v1-design.md`)
- [x] Liste des VOD (Medal, Captures), lecture streaming locale — HEVC OK
- [x] Fenêtre de 15 s : vue d'ensemble + loupe de détail, bords glissables, décalage clavier
- [x] Liste de clips (revoir, modifier, supprimer)
- [x] Export de chaque clip en MP4 16:9 (AMF → repli libx264), toutes pistes audio
- [ ] Valider à l'usage sur de vraies games

## V2 — Retrouver les moments plus vite
- [ ] Marqueurs manuels (touche pendant la game)
- [ ] Repères auto via API Riot Live Client (`localhost:2999`) : kills, morts, multi-kills, objectifs
- [ ] Miniatures sur la frise de détail

## Montage V1 — Étape 2 : du clip au Short 9:16 (spec `docs/superpowers/specs/2026-11-27-shorts-studio-montage-v1-design.md`)
- [x] Onglets ① Sélection / ② Montage
- [x] Clips enregistrés par VOD (`projects/`), rechargés à l'ouverture
- [x] Storyboard : miniatures, glisser pour l'ordre, case « dans le Short »
- [x] Aperçu téléphone 9:16 : glisser = cadrer, Ctrl+molette = zoom ×1–×2,5, lecture du Short enchaîné
- [x] Export du Short 1080×1920 60 i/s (même formule de cadrage que l'aperçu)
- [ ] Valider à l'usage (Ctrl+molette à la souris réelle)

## Montage IA (spec `docs/superpowers/specs/2026-11-27-shorts-studio-ai-montage-design.md`)
- [x] Panneau « Montage IA » : zone de prompt (brief puis retours), Générer / Envoyer le retour / Nouveau
- [x] Analyse locale des clips (planches horodatées + grille, courbe de volume), en cache
- [x] Claude Code local (abonnement) : montage JSON imposé, conversation reprise à chaque retour
- [x] Rendu : cadre qui suit l'action, zooms d'impact, ralentis, accroche auto-dimensionnée, son −14 LUFS
- [x] Versions enregistrées dans le projet, prévisualisation 9:16
- [x] Format « fond flou » : fenêtre de jeu 3:4, flou haut/bas, bords assombris, couleurs boostées
- [x] Titre jaune/blanc toute la vidéo + commentaire par plan, éditables dans l'app (rendu sans IA)
- [ ] Spec de la 1ʳᵉ génération : réponses au questionnaire `docs/questionnaire-montage-v1.md`
- [ ] Retouche manuelle du cadrage d'une version IA
- [ ] Zoom progressif (aujourd'hui coupes franches)

## Projets de Short (spec `docs/superpowers/specs/2026-11-27-shorts-studio-short-projects-design.md`)
- [x] Sélecteur de projet dans ② Montage : la game ouverte, ou un projet « clips importés »
- [x] Nouveau Short + import par glisser-déposer / parcourir (copie locale dans `uploads/`)
- [x] Clips de résolutions/durées différentes : cadrage, analyse, IA, rendu et export par clip
- [ ] Supprimer / renommer un projet de Short depuis l'app
- [ ] Raccourcir un clip importé

## Son
- [x] Musique par projet : import (mp3/wav/m4a/aac/ogg), volume, point de départ, fondus, mixée sous le son du jeu puis −14 LUFS
- [x] « Refaire le rendu avec cette musique » sans appel à l'IA
- [ ] Choix de la piste Medal (jeu seul, voix Discord/micro) et mise en avant des voix
- [ ] Effets sonores (whoosh, impact) et baisse auto de la musique sur les voix

## Publication (semi-automatique)
- [x] Panneau « Publier » : textes YouTube (titre + description #Shorts), TikTok, Instagram rédigés par l'IA, modifiables, enregistrés sur la version
- [x] Boutons Copier, Ouvrir la page d'upload, Montrer le fichier
- [ ] Instagram Reels par API (compte pro + app Meta en mode développement)
- [ ] TikTok en brouillon par API (app TikTok for Developers validée)
- [ ] YouTube par API (projet Google Cloud ; public seulement après audit)
- [ ] Planning de publication dans l'app

## V3 — Montage avancé
- [ ] Cadre qui suit l'action (keyframes)
- [ ] Transitions entre clips
- [ ] Modèles de mise en page : plein cadre, écran coupé en deux (duo), image entière + fond flou + titre, minimap/KDA réaffichés
- [ ] Choix de la piste audio (mix, jeu seul, voix)
- [ ] Texte/titre, zones sûres TikTok/Shorts/Reels, effets, musique, sous-titres
- [ ] Export final 1080×1920 60 i/s

## Plus tard
- Fusion des deux POV du duo (synchro des deux VOD)
- Publication assistée
