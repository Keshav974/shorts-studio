import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClipArgs, buildShortArgs } from '../src/ffmpeg.js';

const clip = (o) => ({ path: 'C:/v/game.mp4', start: 100, end: 108.5, output: 'out.mp4', encoder: 'libx264', ...o });
const str = (o) => buildClipArgs(clip(o)).join(' ');

test('cuts with input seeking, output last', () => {
  const args = buildClipArgs(clip());
  assert.match(args.join(' '), /-ss 100 -t 8\.5 -i C:\/v\/game\.mp4/);
  assert.equal(args.at(-1), 'out.mp4');
});

test('keeps source framing: no crop, no scale', () => {
  assert.doesNotMatch(str(), /crop|scale|filter/);
});

test('keeps first video stream and every audio track (Medal records several)', () => {
  assert.match(str(), /-map 0:v:0 -map 0:a\?/);
  assert.match(str(), /-c:a copy/);
});

test('encoder settings', () => {
  assert.match(str({ encoder: 'h264_amf' }), /-c:v h264_amf/);
  assert.match(str(), /-c:v libx264 -preset veryfast -crf 18/);
  assert.match(str(), /-pix_fmt yuv420p/);
  assert.match(str(), /-movflags \+faststart/);
});

test('rejects invalid range', () => {
  assert.throws(() => buildClipArgs(clip({ start: 20, end: 10 })));
});

// ---------- Short (9:16 montage) ----------
const sclip = (o) => ({ path: 'C:/v/game.mp4', start: 10, end: 25, crop: { x: 0.5, y: 0.5, zoom: 1 }, ...o });
const short = (clips, encoder = 'libx264') => buildShortArgs({ clips, srcW: 1920, srcH: 1080, output: 'short.mp4', encoder });
const fc = (args) => args[args.indexOf('-filter_complex') + 1];

test('short: one seeked input per clip, output last', () => {
  const args = short([sclip(), sclip({ start: 100, end: 108.5 })]);
  const s = args.join(' ');
  assert.match(s, /-ss 10 -t 15 -i C:\/v\/game\.mp4/);
  assert.match(s, /-ss 100 -t 8\.5 -i C:\/v\/game\.mp4/);
  assert.equal(args.at(-1), 'short.mp4');
});

test('short: crop numbers come from cropRect, then 1080x1920 60fps', () => {
  const f = fc(short([sclip(), sclip({ crop: { x: 0, y: 1, zoom: 2 } })]));
  assert.match(f, /\[0:v\]crop=606:1080:657:0,scale=1080:1920,fps=60,setsar=1\[v0\]/);
  assert.match(f, /\[1:v\]crop=302:540:0:540,scale=1080:1920,fps=60,setsar=1\[v1\]/);
});

test('short: audio track 0 of each clip, concatenated', () => {
  const args = short([sclip(), sclip()]);
  const f = fc(args);
  assert.match(f, /\[0:a:0\]aresample=48000,aformat=channel_layouts=stereo\[a0\]/);
  assert.match(f, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[v\]\[a\]/);
  assert.match(args.join(' '), /-map \[v\] -map \[a\]/);
  assert.match(args.join(' '), /-c:a aac/);
});

test('short: encoders and container flags', () => {
  assert.match(short([sclip()], 'h264_amf').join(' '), /-c:v h264_amf/);
  const s = short([sclip()]).join(' ');
  assert.match(s, /-c:v libx264/);
  assert.match(s, /-pix_fmt yuv420p/);
  assert.match(s, /-movflags \+faststart/);
});

test('short: rejects empty list and inverted clip', () => {
  assert.throws(() => short([]));
  assert.throws(() => short([sclip({ start: 30, end: 20 })]));
});

test('short: a clip with its own source size is cropped with it', () => {
  const f = fc(short([sclip(), sclip({ srcW: 2560, srcH: 1440 })]));
  assert.match(f, /\[1:v\]crop=810:1440:875:0,/);
});
