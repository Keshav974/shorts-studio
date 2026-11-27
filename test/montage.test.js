import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMontageArgs, hookFontSize } from '../src/ffmpeg.js';
import { cropAt } from '../public/crop.js';

const seg = (o) => ({ path: 'C:/v/game.mp4', start: 100, end: 101.5, from: { cx: 0.6, cy: 0.3 }, to: { cx: 0.6, cy: 0.3 }, zoom: 1.2, speed: 1, ...o });
const build = (segments, extra = {}) => buildMontageArgs({
  segments, srcW: 1920, srcH: 1080, hookFiles: ['hook1.txt', 'hook2.txt'], hookDuration: 2.8,
  fontFile: 'C:/Windows/Fonts/arialbd.ttf', output: 'out.mp4', encoder: 'libx264', ...extra,
});
const fc = (args) => args[args.indexOf('-filter_complex') + 1];

test('montage: one seeked input per segment, output last', () => {
  const args = build([seg(), seg({ start: 200, end: 200.5 })]);
  const s = args.join(' ');
  assert.match(s, /-ss 100 -t 1\.5 -i C:\/v\/game\.mp4/);
  assert.match(s, /-ss 200 -t 0\.5 -i C:\/v\/game\.mp4/);
  assert.equal(args.at(-1), 'out.mp4');
});

test('montage: static crop uses cropAt numbers', () => {
  const r = cropAt(1920, 1080, { cx: 0.6, cy: 0.3, zoom: 1.2 });
  assert.match(fc(build([seg()])), new RegExp(`\\[0:v\\]setpts=PTS-STARTPTS,crop=${r.w}:${r.h}:${r.x}:${r.y},scale=1080:1920`));
});

test('montage: moving crop interpolates from -> to over the segment', () => {
  const a = cropAt(1920, 1080, { cx: 0.6, cy: 0.3, zoom: 1.2 }), b = cropAt(1920, 1080, { cx: 0.8, cy: 0.5, zoom: 1.2 });
  const f = fc(build([seg({ to: { cx: 0.8, cy: 0.5 } })]));
  assert.ok(f.includes(`'${a.x}+(${b.x - a.x})*min(t/1.5\\,1)'`), f);
  assert.ok(f.includes(`'${a.y}+(${b.y - a.y})*min(t/1.5\\,1)'`), f);
});

test('montage: slow motion stretches video and audio', () => {
  const f = fc(build([seg({ speed: 0.5 })]));
  assert.match(f, /,setpts=2\*PTS,scale=1080:1920/);
  assert.match(f, /\[0:a:0\]asetpts=PTS-STARTPTS,atempo=0\.5,/);
});

test('montage: very slow speeds chain atempo (min 0.5 per filter)', () => {
  assert.match(fc(build([seg({ speed: 0.25 })])), /atempo=0\.5,atempo=0\.5/);
});

test('montage: hook lines drawn from text files, audio normalized', () => {
  const f = fc(build([seg(), seg()]));
  assert.match(f, /concat=n=2:v=1:a=1\[vc\]\[ac\]/);
  assert.match(f, /drawtext=fontfile='C\\:\/Windows\/Fonts\/arialbd\.ttf':textfile=hook1\.txt.*enable='lt\(t,2\.8\)'/);
  assert.match(f, /textfile=hook2\.txt/);
  assert.match(f, /\[ac\]loudnorm=I=-14:TP=-1\.5:LRA=11/);
});

test('hookFontSize shrinks long lines so they fit 1080 px', () => {
  assert.equal(hookFontSize(['CE COMBO']), 96);
  const long = hookFontSize(['VI ULT DANS 5 MECS', 'ET PERSONNE NE SURVIT']);
  assert.ok(long < 96 && long * 0.72 * 21 <= 1000, String(long));
});

test('montage: hook uses the given font size and line spacing', () => {
  const f = fc(build([seg()], { hookFontSize: 64 }));
  assert.match(f, /textfile=hook1\.txt:fontsize=64:.*y=h\*0\.12\+0:/);
  assert.match(f, /textfile=hook2\.txt:fontsize=64:.*y=h\*0\.12\+77:/);
});

test('montage: no hook files → no drawtext', () => {
  assert.doesNotMatch(fc(build([seg()], { hookFiles: [] })), /drawtext/);
});

test('montage: rejects empty and inverted segments', () => {
  assert.throws(() => build([]));
  assert.throws(() => build([seg({ start: 5, end: 4 })]));
});
