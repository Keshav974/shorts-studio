# Shorts Studio

Local app: turn League of Legends VODs recorded by Medal into 9:16 Shorts (TikTok / YouTube Shorts / Instagram Reels). User is French — talk to them in French; code, comments and commits in English.

## Run
- `npm install` then `npm start` → http://localhost:4321
- `npm test` → node:test unit tests (pure functions only)
- Config: `config.json` (`videoDirs`, `exportDir`, `port`). Defaults to `~/Videos/Medal`.

## Architecture
- `server.js` — `node:http`, no framework. Routes: `/` static UI, `/api/videos` list, `/video?path=` range streaming, `/api/export` (16:9 clips) and `/api/export-short` (9:16 Short) + `/api/jobs/:id`, `/api/project` GET/PUT, `/api/thumb`, `/api/reveal`.
- `src/ffmpeg.js` — pure `buildClipArgs()` / `buildShortArgs()` (tested) + `exportClips()` / `exportShort()` spawning `ffmpeg-static`.
- `src/projects.js` — one JSON project per VOD in `projects/` (clips: id, start, end, included, crop).
- `public/crop.js` — the 9:16 crop formula (`cropRect`, `cropFromRect`, `clampZoom`), ES module shared by the preview and the export: the preview must never differ from the export.
- AI montage: `src/analysis.js` (contact sheets + loudness, cached in `%TEMP%/shorts-studio/analysis` — outside the repo so Claude Code doesn't load this CLAUDE.md), `src/claude.js` (headless `claude.exe -p` with `--json-schema`, `--resume` for feedback; path `config.claudePath`), `src/edl.js` (`normalizeEdl` bounds the AI output), `buildMontageArgs` in `src/ffmpeg.js`, `src/ai-montage.js` (job: analyse → ia → rendu → version in `project.ai`), routes `POST /api/ai-montage` and `POST /api/ai-montage/texts` (re-render with hand-edited title/captions, no AI). Videos in `exports/ai/<project>/vN.mp4`. Layout constants in `LAYOUT` (`src/ffmpeg.js`): 3:4 game window over a blurred 9:16 background, vignette, yellow/white title, one caption per segment.
- Two kinds of montage projects: a game (`src/projects.js`, keyed by VOD path, clips share the VOD) and an imported-clips Short (`src/shorts.js`, `projects/short-<id>.json`, files copied to `uploads/<id>/`, each clip has its own `path`, `duration`, `width`, `height`). `gameStore` / `shortStore` in `src/ai-montage.js` abstract them; routes `/api/shorts`, `/api/shorts/:id`, `/api/shorts/:id/upload`; AI routes take `{ vod }` or `{ shortId }`. In the UI, `montage.js` reads clips through `P` (`clips()`, `clipPath()`, `target()`).
- Music: one per project (`project.music` = { path, name, duration, volume, offset }), uploaded to `uploads/music/` via `POST /api/music/upload`, saved via `PUT /api/montage-music`; `buildMontageArgs({ music })` trims it to the Short, fades it, mixes it under the game audio (`amix`) before `loudnorm`. Copyrighted tracks can get a Short muted on TikTok/YouTube: the user chose to upload their own music.
- Publishing is semi-automatic on purpose (official APIs need audits: YouTube uploads locked private, TikTok direct post private-only, Instagram needs a pro account + Meta app): `src/post.js` asks Claude Code (text only) for per-platform texts (`POST_SCHEMA`), `normalizePost` caps lengths and adds #Shorts, saved on `version.post`; route `/api/post-texts` (POST generate, PUT save). The user copies texts and uploads the file in each platform's page.
- Project writes go through `updateProject` (serialized per file; PUT /api/project merges clips and keeps `ai`).
- `public/` — single-page vanilla JS UI: `app.js` (① Sélection tab, global `state`), `montage.js` (② Montage tab), `index.html`, `style.css`.
- Videos never leave the disk; the browser streams them via HTTP Range. Never load a whole VOD into memory.

## Rules
- YAGNI: stdlib/native first, no framework, no build step.
- Only serve files inside configured `videoDirs` (path traversal check).
- Scope: step 1 (selection, 16:9 clip export with all audio tracks) + montage V1 (storyboard, per-clip pan/zoom ×1–×2.5, 9:16 Short export 1080×1920 60 fps, audio track 0). Templates, titles, audio choice, transitions are not started (see `ROADMAP.md`).
- Encoder `h264_amf` (AMD GPU) with fallback to `libx264`.
- Medal VODs: HEVC 1080p60, 5 audio tracks (track 0 = main mix).
- Roadmap lives in `ROADMAP.md`; update checkboxes when features land.
