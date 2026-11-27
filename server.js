import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import { exportClips, exportShort } from './src/ffmpeg.js';
import { loadProject, updateProject } from './src/projects.js';
import { runAiMontage, retextVersion, gameStore, shortStore } from './src/ai-montage.js';
import { createShort, listShorts, loadShort, updateShort, safeFileName, safeAudioName } from './src/shorts.js';
import { probeFile } from './src/analysis.js';
import { generatePostTexts, savePostTexts } from './src/post.js';
import { randomUUID } from 'node:crypto';
import { defaultClaudePath } from './src/claude.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const expand = (p) => path.resolve(p.replace(/^~/, os.homedir()));

const defaults = { port: 4321, videoDirs: ['~/Videos/Medal'], exportDir: './exports', claudePath: defaultClaudePath(), fontFile: 'C:/Windows/Fonts/arialbd.ttf' };
const cfgFile = path.join(ROOT, 'config.json');
const cfg = { ...defaults, ...(fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8').replace(/^﻿/, '')) : {}) };
const videoDirs = cfg.videoDirs.map(expand);
const exportDir = path.resolve(ROOT, expand(cfg.exportDir));
fs.mkdirSync(exportDir, { recursive: true });
const projectsDir = path.join(ROOT, 'projects');
const uploadsDir = path.join(ROOT, 'uploads');

const VIDEO_EXT = new Set(['.mp4', '.mkv', '.mov']);
const SKIP_DIRS = new Set(['temp', 'thumbnails', 'databases', 'recordingbuffer']);
const MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.mov': 'video/mp4', '.mkv': 'video/x-matroska', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

const norm = (p) => path.resolve(p).toLowerCase();
const allowed = (p) => [...videoDirs, exportDir, uploadsDir].some((d) => norm(p).startsWith(norm(d) + path.sep));

async function listVideos(dir, out = []) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name.toLowerCase())) await listVideos(full, out); }
    else if (VIDEO_EXT.has(path.extname(e.name).toLowerCase())) {
      const st = await fsp.stat(full);
      out.push({ path: full, name: e.name, folder: path.basename(dir), size: st.size, mtime: st.mtimeMs });
    }
  }
  return out;
}

function streamFile(req, res, file) {
  const { size } = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (!m) {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    return fs.createReadStream(file).pipe(res);
  }
  const start = m[1] ? Number(m[1]) : size - Number(m[2]);
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file, { start, end }).pipe(res);
}

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok, ko) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { ko(e); } }); });

const jobs = new Map();
let jobSeq = 0;

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (req.method === 'GET' && p === '/api/videos') {
    const all = (await Promise.all(videoDirs.map((d) => listVideos(d)))).flat().sort((a, b) => b.mtime - a.mtime);
    return json(res, 200, { videoDirs, exportDir, videos: all });
  }

  if (req.method === 'GET' && p === '/video') {
    const file = url.searchParams.get('path') || '';
    if (!allowed(file) || !fs.existsSync(file)) return json(res, 404, { error: 'Not found' });
    return streamFile(req, res, file);
  }

  if (req.method === 'POST' && p === '/api/export') {
    const { segments, name } = await readBody(req);
    if (!Array.isArray(segments) || !segments.length) return json(res, 400, { error: 'Aucun clip' });
    if (segments.some((s) => !allowed(s.path))) return json(res, 403, { error: 'Fichier hors des dossiers autorisés' });
    const safe = String(name || 'clip').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'clip';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const clips = segments.map((s, i) => ({ ...s, output: path.join(exportDir, `${safe}_${stamp}_${String(i + 1).padStart(2, '0')}.mp4`) }));
    const id = String(++jobSeq);
    const job = { id, status: 'running', progress: 0, outputs: clips.map((c) => c.output), encoder: null, error: null };
    jobs.set(id, job);
    exportClips({ clips, onProgress: (x) => (job.progress = x) })
      .then((enc) => Object.assign(job, { status: 'done', progress: 1, encoder: enc }))
      .catch((e) => Object.assign(job, { status: 'error', error: e.message }));
    return json(res, 202, job);
  }

  const jm = /^\/api\/jobs\/(\d+)$/.exec(p);
  if (req.method === 'GET' && jm) {
    const job = jobs.get(jm[1]);
    return job ? json(res, 200, job) : json(res, 404, { error: 'Job inconnu' });
  }

  if (req.method === 'POST' && p === '/api/export-short') {
    const { name, srcW, srcH, clips } = await readBody(req);
    if (!Array.isArray(clips) || !clips.length) return json(res, 400, { error: 'Aucun clip dans le Short' });
    if (clips.some((c) => !allowed(c.path))) return json(res, 403, { error: 'Fichier hors des dossiers autorisés' });
    if (!(srcW > 0 && srcH > 0)) return json(res, 400, { error: 'Taille de la vidéo inconnue' });
    const safe = String(name || 'short').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'short';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const output = path.join(exportDir, `${safe}_${stamp}.mp4`);
    const id = String(++jobSeq);
    const job = { id, status: 'running', progress: 0, output, encoder: null, error: null };
    jobs.set(id, job);
    exportShort({ clips, srcW, srcH, output, onProgress: (x) => (job.progress = x) })
      .then((enc) => Object.assign(job, { status: 'done', progress: 1, encoder: enc }))
      .catch((e) => Object.assign(job, { status: 'error', error: e.message }));
    return json(res, 202, job);
  }

  if (req.method === 'GET' && p === '/api/thumb') {
    const file = url.searchParams.get('path') || '';
    const t = Math.max(0, Number(url.searchParams.get('t')) || 0);
    if (!allowed(file)) return json(res, 403, { error: 'Interdit' });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' });
    const ff = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=-2:180', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1']);
    ff.stdout.pipe(res);
    req.on('close', () => ff.kill());
    return;
  }

  if (p === '/api/project') {
    if (req.method === 'GET') {
      const vod = url.searchParams.get('vod') || '';
      if (!allowed(vod)) return json(res, 403, { error: 'Interdit' });
      return json(res, 200, await loadProject(projectsDir, vod));
    }
    if (req.method === 'PUT') {
      const { vod, clips } = await readBody(req);
      if (!allowed(vod) || !Array.isArray(clips)) return json(res, 403, { error: 'Interdit' });
      await updateProject(projectsDir, vod, (p) => ({ ...p, clips })); // keeps AI versions
      return json(res, 200, { ok: true });
    }
  }

  // ---------- imported-clips Short projects ----------
  if (p === '/api/shorts' && req.method === 'GET') return json(res, 200, await listShorts(projectsDir));
  if (p === '/api/shorts' && req.method === 'POST') {
    const { name } = await readBody(req);
    return json(res, 201, await createShort(projectsDir, String(name || 'Short').slice(0, 80)));
  }
  const sm = /^\/api\/shorts\/([a-z0-9-]+)(\/upload)?$/.exec(p);
  if (sm && !sm[2] && req.method === 'GET') return json(res, 200, await loadShort(projectsDir, sm[1]));
  if (sm && !sm[2] && req.method === 'PUT') {
    // Only order, inclusion and framing come from the client; file facts stay server-side.
    const { clips } = await readBody(req);
    if (!Array.isArray(clips)) return json(res, 400, { error: 'clips manquants' });
    await updateShort(projectsDir, sm[1], (s) => {
      const byId = new Map(s.clips.map((c) => [c.id, c]));
      return { ...s, clips: clips.filter((c) => byId.has(c.id)).map((c) => ({ ...byId.get(c.id), included: !!c.included, crop: c.crop || byId.get(c.id).crop })) };
    });
    return json(res, 200, { ok: true });
  }
  if (sm && sm[2] && req.method === 'POST') {
    await loadShort(projectsDir, sm[1]); // 404s on unknown ids
    const fileName = safeFileName(url.searchParams.get('name') || '');
    if (!fileName) return json(res, 400, { error: 'Format non pris en charge (mp4, mkv ou mov)' });
    const dir = path.join(uploadsDir, sm[1]);
    await fsp.mkdir(dir, { recursive: true });
    let dest = path.join(dir, fileName);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(dir, fileName.replace(/(\.\w+)$/, `-${i}$1`));
    await new Promise((ok, ko) => { const w = fs.createWriteStream(dest); req.pipe(w); w.on('finish', ok); w.on('error', ko); req.on('error', ko); });
    const info = await probeFile(dest);
    const reject = async (msg) => { await fsp.rm(dest, { force: true }); return json(res, 400, { error: msg }); };
    if (!info?.width) return reject('Ce fichier n’est pas une vidéo lisible');
    if (!info.hasAudio) return reject('Cette vidéo n’a pas de son : le montage a besoin d’une piste audio');
    const clip = {
      id: randomUUID(), path: dest, name: url.searchParams.get('name'), start: 0, end: info.duration,
      duration: info.duration, width: info.width, height: info.height, included: true, crop: { x: 0.5, y: 0.5, zoom: 1 },
    };
    await updateShort(projectsDir, sm[1], (s) => ({ ...s, clips: [...s.clips, clip] }));
    return json(res, 201, clip);
  }

  // A montage request targets either a game ({ vod }) or an imported-clips Short ({ shortId }).
  const storeFor = async (body) => {
    if (body.shortId) { await loadShort(projectsDir, body.shortId); return shortStore(projectsDir, body.shortId); }
    if (!allowed(body.vod || '')) throw Object.assign(new Error('Interdit'), { status: 403 });
    return gameStore(projectsDir, body.vod);
  };

  // ---------- music (one per project, mixed under the game sound at render time) ----------
  if (req.method === 'POST' && p === '/api/music/upload') {
    const fileName = safeAudioName(url.searchParams.get('name') || '');
    if (!fileName) return json(res, 400, { error: 'Format non pris en charge (mp3, wav, m4a, aac, ogg)' });
    const dir = path.join(uploadsDir, 'music');
    await fsp.mkdir(dir, { recursive: true });
    let dest = path.join(dir, fileName);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(dir, fileName.replace(/(\.\w+)$/, `-${i}$1`));
    await new Promise((ok, ko) => { const w = fs.createWriteStream(dest); req.pipe(w); w.on('finish', ok); w.on('error', ko); req.on('error', ko); });
    const info = await probeFile(dest);
    if (!info?.hasAudio) { await fsp.rm(dest, { force: true }); return json(res, 400, { error: 'Ce fichier n’est pas un audio lisible' }); }
    return json(res, 201, { path: dest, name: url.searchParams.get('name'), duration: info.duration });
  }
  if (req.method === 'PUT' && p === '/api/montage-music') {
    const body = await readBody(req);
    const store = await storeFor(body);
    const m = body.music;
    const musicDir = path.join(uploadsDir, 'music');
    if (m && !norm(m.path || '').startsWith(norm(musicDir) + path.sep)) return json(res, 403, { error: 'Interdit' });
    const music = m ? {
      path: m.path, name: String(m.name || ''), duration: Number(m.duration) || null,
      volume: Math.min(1, Math.max(0, Number(m.volume) || 0)), offset: Math.max(0, Number(m.offset) || 0),
    } : null;
    await store.update((proj) => ({ ...proj, music }));
    return json(res, 200, { ok: true, music });
  }

  // ---------- publishing texts (semi-automatic posting) ----------
  if (p === '/api/post-texts' && (req.method === 'POST' || req.method === 'PUT')) {
    const body = await readBody(req);
    const store = await storeFor(body);
    const post = req.method === 'POST'
      ? await generatePostTexts({ store, versionId: body.versionId, claudePath: cfg.claudePath, channel: cfg.channel })
      : await savePostTexts({ store, versionId: body.versionId, post: body.post });
    return json(res, 200, post);
  }

  if (req.method === 'POST' && p === '/api/ai-montage/texts') {
    const body = await readBody(req);
    const { versionId, title, captions, srcW, srcH } = body;
    const store = await storeFor(body);
    const id = String(++jobSeq);
    const job = { id, status: 'running', stage: 'rendu', progress: 0, version: null, error: null };
    jobs.set(id, job);
    retextVersion({ store, exportDir, versionId, title, captions, srcW, srcH, fontFile: cfg.fontFile, onProgress: (x) => (job.progress = x) })
      .then((version) => Object.assign(job, { status: 'done', progress: 1, version }))
      .catch((e) => Object.assign(job, { status: 'error', error: e.message }));
    return json(res, 202, job);
  }

  if (req.method === 'POST' && p === '/api/ai-montage') {
    const body = await readBody(req);
    const { prompt, reset, srcW, srcH, duration } = body;
    const store = await storeFor(body);
    if (!body.shortId && !(srcW > 0 && srcH > 0 && duration > 0)) return json(res, 400, { error: 'Vidéo pas encore chargée' });
    const id = String(++jobSeq);
    const job = { id, status: 'running', stage: 'analyse', progress: 0, version: null, error: null };
    jobs.set(id, job);
    runAiMontage({
      store, exportDir, prompt, reset: !!reset, srcW, srcH, duration,
      claudePath: cfg.claudePath, fontFile: cfg.fontFile,
      onStage: (s) => Object.assign(job, { stage: s, progress: 0 }), onProgress: (x) => (job.progress = x),
    })
      .then((version) => Object.assign(job, { status: 'done', progress: 1, version }))
      .catch((e) => Object.assign(job, { status: 'error', error: e.message }));
    return json(res, 202, job);
  }

  if (req.method === 'POST' && p === '/api/reveal') {
    const { path: file } = await readBody(req);
    if (!allowed(file)) return json(res, 403, { error: 'Interdit' });
    spawn('explorer.exe', [`/select,${file}`], { detached: true, stdio: 'ignore' }).unref();
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET') {
    const rel = p === '/' ? 'index.html' : p.slice(1);
    const file = path.join(ROOT, 'public', path.normalize(rel));
    if (file.startsWith(path.join(ROOT, 'public')) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
  }
  json(res, 404, { error: 'Not found' });
}

http.createServer((req, res) => handle(req, res).catch((e) => json(res, e.status || (/introuvable/i.test(e.message) ? 404 : 500), { error: e.message })))
  .listen(cfg.port, '127.0.0.1', () => {
    console.log(`Shorts Studio → http://localhost:${cfg.port}`);
    console.log(`Dossiers vidéo : ${videoDirs.join(', ')}`);
    console.log(`Exports : ${exportDir}`);
  });
