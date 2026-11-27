import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEdl, MARGIN } from '../src/edl.js';

const clips = [
  { path: 'C:/v/game.mp4', start: 1000, end: 1007 },
  { path: 'C:/v/game.mp4', start: 1300, end: 1307 },
];
const seg = (o) => ({ clip: 1, start: 1, end: 2, from: { cx: 0.6, cy: 0.3 }, to: { cx: 0.6, cy: 0.3 }, zoom: 1.2, speed: 1, ...o });
const edl = (segments, hook = { lines: ['CE COMBO', "N'A AUCUN SENS"], duration: 2.8 }) => ({ summary: 'ok', hook, segments });

test('converts clip-relative times to absolute VOD times', () => {
  const out = normalizeEdl(edl([seg(), seg({ clip: 2, start: 0.5, end: 3 })]), clips, 3000);
  assert.deepEqual(out.segments.map((s) => [s.path, s.start, s.end]), [['C:/v/game.mp4', 1001, 1002], ['C:/v/game.mp4', 1300.5, 1303]]);
});

test('allows the margin around a clip but clamps beyond it', () => {
  assert.equal(MARGIN, 1.5);
  const [s] = normalizeEdl(edl([seg({ start: -5, end: 99 })]), clips, 3000).segments;
  assert.equal(s.start, 1000 - 1.5);
  assert.equal(s.end, 1007 + 1.5);
});

test('clamps to the VOD itself', () => {
  const [s] = normalizeEdl(edl([seg({ start: -1, end: 2 })]), [{ path: 'v', start: 0.5, end: 5 }], 3000).segments;
  assert.equal(s.start, 0);
});

test('clamps zoom, speed and action points', () => {
  const [s] = normalizeEdl(edl([seg({ zoom: 9, speed: 0.01, from: { cx: -1, cy: 2 }, to: { cx: 'x', cy: 0.4 } })]), clips, 3000).segments;
  assert.equal(s.zoom, 2.5);
  assert.equal(s.speed, 0.25);
  assert.deepEqual(s.from, { cx: 0, cy: 1 });
  assert.deepEqual(s.to, { cx: 0.5, cy: 0.4 });
});

test('drops unknown clips, inverted and too-short segments', () => {
  const out = normalizeEdl(edl([seg({ clip: 7 }), seg({ start: 3, end: 2 }), seg({ start: 1, end: 1.1 }), seg()]), clips, 3000);
  assert.equal(out.segments.length, 1);
});

test('throws a readable error when nothing is usable', () => {
  assert.throws(() => normalizeEdl(edl([seg({ clip: 9 })]), clips, 3000), /Aucun segment valide/);
  assert.throws(() => normalizeEdl({}, clips, 3000), /Aucun segment valide/);
});

test('title: at most two non-empty lines', () => {
  const out = normalizeEdl({ segments: [seg()], title: { lines: ['A', '  ', 'B', 'C'] } }, clips, 3000);
  assert.deepEqual(out.title, ['A', 'B']);
  assert.deepEqual(normalizeEdl({ segments: [seg()] }, clips, 3000).title, []);
});

test('old versions: hook lines are read as the title', () => {
  assert.deepEqual(normalizeEdl(edl([seg()]), clips, 3000).title, ['CE COMBO', "N'A AUCUN SENS"]);
});

test('captions: trimmed, capped at 60 characters, empty allowed', () => {
  const out = normalizeEdl({ segments: [seg({ caption: '  Le fight commence  ' }), seg({ caption: 'x'.repeat(90) }), seg({})] }, clips, 3000);
  assert.deepEqual(out.segments.map((s) => s.caption.length), [17, 60, 0]);
  assert.equal(out.segments[0].caption, 'Le fight commence');
});

test('imported clips: bounded by their own file duration and carry their own size', () => {
  const files = [{ path: 'C:/u/a.mp4', start: 0, end: 12, duration: 12, width: 2560, height: 1440 }];
  const [s] = normalizeEdl({ segments: [seg({ start: -3, end: 50 })] }, files, undefined).segments;
  assert.equal(s.start, 0);
  assert.equal(s.end, 12);
  assert.equal(s.srcW, 2560);
  assert.equal(s.srcH, 1440);
});

test('game clips keep the request size (no per-clip size)', () => {
  const [s] = normalizeEdl(edl([seg()]), clips, 3000).segments;
  assert.equal(s.srcW, undefined);
});
