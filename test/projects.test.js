import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projectPath, loadProject, saveProject, updateProject } from '../src/projects.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ss-proj-'));

test('round-trip keeps order, included and crop', async () => {
  const dir = tmp();
  const project = {
    vod: 'C:/a/game.mp4',
    clips: [
      { id: 'b', start: 100, end: 115, included: false, crop: { x: 0.2, y: 0.5, zoom: 1 } },
      { id: 'a', start: 10, end: 22.5, included: true, crop: { x: 0.8, y: 0.1, zoom: 2.2 } },
    ],
  };
  await saveProject(dir, project);
  assert.deepEqual(await loadProject(dir, 'C:/a/game.mp4'), project);
});

test('missing project gives empty clips', async () => {
  assert.deepEqual(await loadProject(tmp(), 'C:/x/none.mp4'), { vod: 'C:/x/none.mp4', clips: [] });
});

test('distinct files for same name in different folders', () => {
  const a = projectPath('P', 'C:/a/game.mp4'), b = projectPath('P', 'C:/b/game.mp4');
  assert.notEqual(a, b);
  assert.ok(path.basename(a).startsWith('game-'));
  assert.ok(path.basename(b).startsWith('game-'));
  assert.ok(a.endsWith('.json'));
});

test('updateProject serializes concurrent updates (none lost)', async () => {
  const dir = tmp(), vod = 'C:/a/game.mp4';
  await Promise.all([
    updateProject(dir, vod, (p) => ({ ...p, clips: [{ id: 'x' }] })),
    updateProject(dir, vod, (p) => ({ ...p, ai: { versions: [{ id: 'v1' }] } })),
  ]);
  const p = await loadProject(dir, vod);
  assert.deepEqual(p.clips, [{ id: 'x' }]);
  assert.deepEqual(p.ai, { versions: [{ id: 'v1' }] });
});
