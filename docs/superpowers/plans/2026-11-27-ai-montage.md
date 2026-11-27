# AI Montage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native). Steps use checkbox (`- [ ]`) syntax.

**Goal:** In the Montage tab, generate a 9:16 Short from the checked clips with Claude Code (local CLI), preview it, and iterate by text prompts; every version persisted.

**Architecture:** Pure, tested builders (`cropAt`, `normalizeEdl`, `buildMontageArgs`, `buildSheetArgs`, `parseLoudness`) + thin I/O runners. One async server job per generation: analysis (cached) → `claude -p` (structured output, resumed session) → FFmpeg render. Versions live in the VOD's project under `ai`.

**Tech Stack:** Node 24 `node:http`, vanilla JS, `ffmpeg-static`, Claude Code CLI, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-27-shorts-studio-ai-montage-design.md`

## Global Constraints
- Output 1080×1920, 60 fps, H.264 yuv420p, AAC, `+faststart`, audio track 0, `loudnorm=I=-14:TP=-1.5:LRA=11`.
- EDL bounds: margin 1.5 s around a clip; zoom [1, 2.5]; speed [0.25, 1]; segments < 0.2 s dropped.
- Claude CLI spawned without a shell; path from `config.claudePath` or `%APPDATA%/npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe`.
- No new npm dependency; no commits without the user's request.

## Review Focus
- Claude returns an EDL with out-of-range times/zoom/speed or unknown clip numbers → clamped/dropped, never an FFmpeg crash (`normalizeEdl` tests).
- Action point at the frame edge at ×2.5 → crop stays inside the frame (`cropAt` test).
- Client autosave (PUT /api/project) while a job writes `ai` versions → neither clips nor versions lost (merge on server).
- `claude` missing or not logged in → job error with a readable French message.
- Hook text with quotes/apostrophes/colons → rendered verbatim (textfile, not inline text).

---

### Task 1: `cropAt` + `buildMontageArgs`
**Files:** `public/crop.js`, `src/ffmpeg.js`, `test/crop.test.js`, `test/montage.test.js`
**Produces:** `cropAt(srcW, srcH, { cx, cy, zoom }) -> { w, h, x, y }` (crop of `cropRect` size centered on the point, clamped). `buildMontageArgs({ segments, srcW, srcH, hookFiles, hookDuration, fontFile, output, encoder }) -> string[]` where segments are absolute `{ path, start, end, from, to, zoom, speed }`.
- [ ] Tests: `cropAt` centered on (0.5,0.5) at zoom 1 equals `cropRect` centered; (1,1) at 2.5 stays inside. Args: per segment `-ss/-t/-i`; crop x/y expressions interpolate between `cropAt(from)` and `cropAt(to)` (`min(t/d,1)`), constant when equal; `setpts=2*PTS` + `atempo=0.5` for speed 0.5; `concat=n=N`; one `drawtext` per hook line with `textfile=` and `enable='lt(t,D)'`; `loudnorm=I=-14`; output last.
- [ ] Watch fail → implement → pass.

### Task 2: analysis builders + `normalizeEdl`
**Files:** `src/analysis.js`, `src/edl.js`, `test/analysis.test.js`, `test/edl.test.js`
**Produces:** `buildSheetArgs({ vod, start, end, margin, out, fontFile }) -> string[]` (fps 3, 384×216 tiles, 5 columns, 10 % grid, timestamp relative to clip start), `parseLoudness(stderr, offset) -> [{ t, db }]`, `analyzeClip(...)` (runner, cached by clip window). `normalizeEdl(edl, clips, vodDuration) -> { summary, hook, segments(absolute) }`.
- [ ] Tests: sheet args contain `fps=3`, `tile=5x`, `drawgrid`, `%{pts` with offset −margin; `parseLoudness` maps astats lines; `normalizeEdl` converts relative→absolute, clamps margin/zoom/speed/center, drops unknown clip & < 0.2 s, throws `Aucun segment valide` when empty, keeps max 2 hook lines.
- [ ] Watch fail → implement → pass.

### Task 3: Claude Code runner + job + persistence
**Files:** `src/claude.js`, `src/ai-montage.js`, `src/projects.js`, `server.js`, `test/projects.test.js`, `test/claude.test.js`
**Produces:** `EDL_SCHEMA`, `buildClaudeArgs({ prompt, schema, sessionId, addDir, systemPrompt }) -> string[]`, `runClaude(...) -> { sessionId, output }` (spawn, parse JSON, error on `is_error` / not logged in). `runAiMontage({ project, clips, prompt, onStage })` (analysis → claude → render → version). `updateProject(dir, vod, fn)` serialized per file; `PUT /api/project` merges (keeps `ai`). Routes: `POST /api/ai-montage { vod, prompt, reset }` → job with `stage`; `GET /api/project` returns `ai`.
- [ ] Tests: `buildClaudeArgs` has `-p`, `--output-format json`, `--json-schema`, `--allowedTools Read`, `--add-dir`, `--resume <id>` only when id; `updateProject` concurrent calls both applied; PUT-merge keeps `ai`.
- [ ] Watch fail → implement → pass.

### Task 4: UI
**Files:** `public/index.html`, `public/montage.js`, `public/style.css`
- [ ] « Montage IA » panel: textarea, « Générer »/« Envoyer », « Nouveau montage », stage line (Analyse… / L'IA réfléchit… / Rendu…), versions list (prompt excerpt + summary), 9:16 player of selected version, « Ouvrir le dossier ».
- [ ] Verify in browser on the Captures VOD: 2 clips → generate → preview; one feedback → v2; reload → versions still there.
- [ ] Update `ROADMAP.md`, `CLAUDE.md`; `npm test` all green.
