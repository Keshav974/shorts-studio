// "Imported clips" Short projects: one JSON per project in the projects folder (short-<id>.json).
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const ID = /^[a-z0-9-]{1,80}$/;
const VIDEO_EXT = new Set(['.mp4', '.mkv', '.mov']);
const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg']);
const file = (dir, id) => path.join(dir, `short-${id}.json`);

const slug = (name) => String(name).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'short';

// File name for an uploaded video: no path, safe characters, known video extension (else null).
export function safeFileName(name, exts = VIDEO_EXT) {
  const base = path.basename(String(name).replace(/\\/g, '/'));
  const ext = path.extname(base).toLowerCase();
  if (!exts.has(ext)) return null;
  const stem = base.slice(0, -ext.length).replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'clip';
  return stem + ext;
}

export const safeAudioName = (name) => safeFileName(name, AUDIO_EXT);

async function write(f, data) {
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(`${f}.tmp`, JSON.stringify(data, null, 2));
  await fs.rename(`${f}.tmp`, f);
}

export async function loadShort(dir, id) {
  if (!ID.test(String(id))) throw new Error('Projet introuvable');
  try { return JSON.parse(await fs.readFile(file(dir, id), 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') throw new Error('Projet introuvable');
    throw e;
  }
}

export async function createShort(dir, name) {
  const short = { id: `${slug(name)}-${randomBytes(4).toString('hex').slice(0, 6)}`, kind: 'upload', name: String(name).trim() || 'Short', createdAt: new Date().toISOString(), clips: [] };
  await write(file(dir, short.id), short);
  return short;
}

export async function listShorts(dir) {
  let names = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  const shorts = [];
  for (const n of names.filter((n) => /^short-.*\.json$/.test(n))) {
    try {
      const s = JSON.parse(await fs.readFile(path.join(dir, n), 'utf8'));
      shorts.push({ id: s.id, name: s.name, createdAt: s.createdAt, clipCount: s.clips?.length || 0 });
    } catch { /* skip unreadable */ }
  }
  return shorts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// Serialized read-modify-write per project, like updateProject for game projects.
const queues = new Map();
export function updateShort(dir, id, fn) {
  const f = file(dir, id);
  const next = (queues.get(f) || Promise.resolve()).catch(() => {}).then(async () => {
    const updated = await fn(await loadShort(dir, id));
    await write(f, { ...updated, id, kind: 'upload' });
    return updated;
  });
  queues.set(f, next);
  return next;
}
