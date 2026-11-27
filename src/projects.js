import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

// One JSON file per VOD: readable name + short hash of the full path,
// so two VODs with the same file name never share a project.
export function projectPath(dir, vodPath) {
  const base = path.basename(vodPath, path.extname(vodPath)).replace(/[^\w-]+/g, '_').slice(0, 60);
  const hash = createHash('sha1').update(path.resolve(vodPath).toLowerCase()).digest('hex').slice(0, 8);
  return path.join(dir, `${base}-${hash}.json`);
}

export async function loadProject(dir, vodPath) {
  try {
    return JSON.parse(await fs.readFile(projectPath(dir, vodPath), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return { vod: vodPath, clips: [] };
    throw e;
  }
}

// Read-modify-write, serialized per project file: the client's clip autosave and an AI job
// writing versions can never overwrite each other.
const queues = new Map();
export function updateProject(dir, vodPath, fn) {
  const key = projectPath(dir, vodPath);
  const next = (queues.get(key) || Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const updated = await fn(await loadProject(dir, vodPath));
      await saveProject(dir, { ...updated, vod: vodPath });
      return updated;
    });
  queues.set(key, next);
  return next;
}

// Write to a temp file then rename, so a crash mid-write never leaves a truncated project.
export async function saveProject(dir, project) {
  await fs.mkdir(dir, { recursive: true });
  const file = projectPath(dir, project.vod);
  await fs.writeFile(`${file}.tmp`, JSON.stringify(project, null, 2));
  await fs.rename(`${file}.tmp`, file);
}
