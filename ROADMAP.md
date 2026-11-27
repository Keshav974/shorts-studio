# Feuille de route — Shorts Studio

## V1 — Capturer le bon moment (en cours)
- [x] Design + spec (`docs/superpowers/specs/2026-11-27-shorts-studio-v1-design.md`)
- [x] Liste des VOD Medal, lecture streaming locale
- [x] Frise : début/fin au clavier (I/O), navigation rapide (J/L, flèches, image par image), zoom molette
- [x] Cadre 9:16 déplaçable par extrait
- [x] Liste d'extraits (réordonner, prévisualiser, modifier, supprimer), durée totale
- [x] Export MP4 1080×1920 60 i/s (AMF → repli libx264) — validé sur vidéo de test
- [ ] Test réel sur une VOD LoL Medal de ~3 Go

## V2 — Retrouver les moments plus vite
- [ ] Marqueurs manuels (touche pendant la game)
- [ ] Repères auto via API Riot Live Client (`localhost:2999`) : kills, morts, multi-kills, objectifs
- [ ] Miniatures sur la frise, zoom de frise

## V3 — Montage
- [ ] Modèles de mise en page : plein cadre, écran coupé en deux (duo), image entière + fond flou + titre, minimap/KDA réaffichés
- [ ] Texte/titre, zones sûres TikTok/Shorts/Reels
- [ ] Effets (zoom, ralenti, freeze), musique, sous-titres
- [ ] Cadre qui suit l'action (keyframes)

## Plus tard
- Fusion des deux POV du duo (synchro des deux VOD)
- Publication assistée
