# Shorts Studio

Local app: turn League of Legends VODs recorded by Medal into 9:16 Shorts (TikTok / YouTube Shorts / Instagram Reels). User is French — talk to them in French; code, comments and commits in English.

## Run
- `npm install` then `npm start` → http://localhost:4321
- `npm test` → node:test unit tests (pure functions only)
- Config: `config.json` (`videoDirs`, `exportDir`, `port`). Defaults to `~/Videos/Medal`.

## Architecture
- `server.js` — `node:http`, no framework. Routes: `/` static UI, `/api/videos` list, `/video?path=` range streaming, `/api/export` + `/api/jobs/:id`.
- `src/ffmpeg.js` — pure `buildExportArgs()` (tested) + `runExport()` spawning `ffmpeg-static`.
- `public/` — single-page vanilla JS UI (`index.html`, `app.js`, `style.css`).
- Videos never leave the disk; the browser streams them via HTTP Range. Never load a whole VOD into memory.

## Rules
- YAGNI: stdlib/native first, no framework, no build step.
- Only serve files inside configured `videoDirs` (path traversal check).
- Export target: H.264 + AAC, 1080×1920, 60 fps. Encoder `h264_amf` (AMD GPU) with fallback to `libx264`.
- Roadmap lives in `ROADMAP.md`; update checkboxes when features land.
