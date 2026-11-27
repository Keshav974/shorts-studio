# Shorts Studio — Projets de Short (design)

## Intention
Pouvoir monter un Short à partir de **passages de plusieurs games**. Un **projet de Short** est soit :
- **une game** : les clips découpés dans ① Sélection sur une VOD (existant, un projet par VOD) ;
- **un condensé de clips importés** : des fichiers vidéo que l'utilisateur dépose dans l'app.

Les deux passent par la même machine de montage (② Montage : storyboard, cadrage manuel, Montage IA, textes, export).

## Décisions de l'utilisateur
- Deux types de projet : « une game » ou « clips importés ».
- Pas besoin d'envoyer des moments de ① Sélection vers un projet importé.

## Comportement
- ② Montage affiche un **sélecteur de projet** : la game ouverte dans ① Sélection, et chaque projet « clips importés » ; bouton **Nouveau Short** (nom demandé).
- Projet importé : zone **glisser-déposer / Parcourir** (plusieurs fichiers mp4/mkv/mov). Chaque fichier est copié dans `uploads/<projet>/`, analysé (durée, résolution, présence de son) et devient une carte du storyboard (clip entier, coché).
- Storyboard, cadrage manuel, Montage IA, édition des textes, export manuel : identiques aux projets « game ».
- Supprimer une carte retire le clip du projet (le fichier copié reste sur le disque).

## Arbitrages de Claude
- Import = copie locale (le navigateur ne donne pas le chemin des fichiers déposés) ; dossier `uploads/` ignoré par git.
- Pas de découpe des clips importés en V1 : l'IA coupe à l'intérieur des clips ; le cadrage manuel s'applique au clip entier.
- Chaque clip garde ses dimensions et sa durée : le cadrage, l'analyse et le rendu utilisent la taille de chaque fichier.
- Un clip qui commence au début de son fichier : l'analyse et la marge de débordement (1,5 s) sont bornées à 0.
- Un fichier sans piste son est refusé à l'import avec un message clair (le rendu mixe la piste 0 de chaque clip).

## Non-objectifs
Découpe des clips importés, import depuis une URL, envoi de moments de ① Sélection vers un projet importé, fusion de deux projets.
