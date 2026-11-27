import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createShort, listShorts, loadShort, updateShort, safeFileName, safeAudioName } from '../src/shorts.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ss-short-'));

test('createShort makes an empty imported-clips project with a readable id', async () => {
  const dir = tmp();
  const s = await createShort(dir, 'Best-of semaine !');
  assert.match(s.id, /^best-of-semaine-[a-z0-9]{6}$/);
  assert.equal(s.kind, 'upload');
  assert.equal(s.name, 'Best-of semaine !');
  assert.deepEqual(s.clips, []);
  assert.deepEqual(await loadShort(dir, s.id), s);
});

test('listShorts returns newest first with clip counts', async () => {
  const dir = tmp();
  const a = await createShort(dir, 'A');
  await new Promise((r) => setTimeout(r, 5));
  const b = await createShort(dir, 'B');
  await updateShort(dir, a.id, (p) => ({ ...p, clips: [{ id: 'c1' }, { id: 'c2' }] }));
  const list = await listShorts(dir);
  assert.deepEqual(list.map((s) => [s.id, s.name, s.clipCount]), [[b.id, 'B', 0], [a.id, 'A', 2]]);
});

test('updateShort serializes concurrent updates', async () => {
  const dir = tmp();
  const s = await createShort(dir, 'X');
  await Promise.all([
    updateShort(dir, s.id, (p) => ({ ...p, clips: [...p.clips, { id: '1' }] })),
    updateShort(dir, s.id, (p) => ({ ...p, clips: [...p.clips, { id: '2' }] })),
  ]);
  assert.deepEqual((await loadShort(dir, s.id)).clips.map((c) => c.id).sort(), ['1', '2']);
});

test('loadShort rejects ids that could escape the folder', async () => {
  await assert.rejects(() => loadShort(tmp(), '../../etc'), /introuvable/i);
});

test('safeFileName keeps the extension and strips dangerous characters', () => {
  assert.equal(safeFileName('../../My clip: Vi*.MP4'), 'My_clip_Vi_.mp4');
  assert.equal(safeFileName('noext'), null);
  assert.equal(safeFileName('virus.exe'), null);
});

test('safeAudioName accepts common music formats only', () => {
  assert.equal(safeAudioName('Mon son (remix).MP3'), 'Mon_son_remix_.mp3');
  assert.equal(safeAudioName('beat.wav'), 'beat.wav');
  assert.equal(safeAudioName('clip.mp4'), null);
});
