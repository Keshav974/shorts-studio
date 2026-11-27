import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMontageArgs, textFontSize, captionTimeline, wrapCaption, LAYOUT } from '../src/ffmpeg.js';
import { cropAt } from '../public/crop.js';

const seg = (o) => ({ path: 'C:/v/game.mp4', start: 100, end: 101.5, from: { cx: 0.6, cy: 0.3 }, to: { cx: 0.6, cy: 0.3 }, zoom: 1.2, speed: 1, ...o });
const build = (segments, extra = {}) => buildMontageArgs({
  segments, srcW: 1920, srcH: 1080, titleFiles: ['title1.txt', 'title2.txt'], titleFontSize: 64,
  captions: [{ file: 'cap1.txt', start: 0, end: 1.5 }], captionFontSize: 52,
  fontFile: 'C:/Windows/Fonts/arialbd.ttf', output: 'out.mp4', encoder: 'libx264', ...extra,
});
const fc = (args) => args[args.indexOf('-filter_complex') + 1];

test('layout: 3:4 game window (1080x1440) centered on a 1080x1920 frame', () => {
  assert.deepEqual(LAYOUT, { W: 1080, H: 1920, gameW: 1080, gameH: 1440, gameTop: 240 });
});

test('montage: one seeked input per segment, output last', () => {
  const args = build([seg(), seg({ start: 200, end: 200.5 })]);
  const s = args.join(' ');
  assert.match(s, /-ss 100 -t 1\.5 -i C:\/v\/game\.mp4/);
  assert.match(s, /-ss 200 -t 0\.5 -i C:\/v\/game\.mp4/);
  assert.equal(args.at(-1), 'out.mp4');
});

test('montage: game window is a 3:4 crop on the action, color graded', () => {
  const r = cropAt(1920, 1080, { cx: 0.6, cy: 0.3, zoom: 1.2 }, 3 / 4);
  const f = fc(build([seg()]));
  assert.ok(f.includes(`[s0b]crop=${r.w}:${r.h}:${r.x}:${r.y},scale=1080:1440,eq=contrast=1.10:saturation=1.30`), f);
  assert.match(f, /unsharp=5:5:0\.6\[fg0\]/);
});

test('montage: blurred, darkened 9:16 background behind the game window', () => {
  const b = cropAt(1920, 1080, { cx: 0.6, cy: 0.3, zoom: 1 });
  const f = fc(build([seg()]));
  assert.ok(f.includes(`[s0a]crop=${b.w}:${b.h}:${b.x}:${b.y},scale=1080:1920,boxblur=22:2,eq=brightness=-0.06:saturation=1.35[bg0]`), f);
  assert.match(f, /\[bg0\]\[fg0\]overlay=0:240,fps=60,setsar=1\[v0\]/);
});

test('montage: moving crop interpolates from -> to over the segment', () => {
  const a = cropAt(1920, 1080, { cx: 0.6, cy: 0.3, zoom: 1.2 }, 3 / 4), b = cropAt(1920, 1080, { cx: 0.8, cy: 0.5, zoom: 1.2 }, 3 / 4);
  const f = fc(build([seg({ to: { cx: 0.8, cy: 0.5 } })]));
  assert.ok(f.includes(`'${a.x}+(${b.x - a.x})*min(t/1.5\\,1)'`), f);
});

test('montage: slow motion stretches video (after compositing) and audio', () => {
  const f = fc(build([seg({ speed: 0.5 })]));
  assert.match(f, /overlay=0:240,setpts=2\*PTS,fps=60/);
  assert.match(f, /\[0:a:0\]asetpts=PTS-STARTPTS,atempo=0\.5,/);
  assert.match(fc(build([seg({ speed: 0.25 })])), /atempo=0\.5,atempo=0\.5/);
});

test('montage: edges darkened, title for the whole video, captions timed', () => {
  const f = fc(build([seg(), seg()]));
  assert.match(f, /concat=n=2:v=1:a=1\[vc\]\[ac\]/);
  assert.match(f, /\[vc\]vignette=angle=PI\/4\.5,/);
  assert.match(f, /textfile=title1\.txt:fontsize=64:fontcolor=0xFFD21F/);
  assert.match(f, /textfile=title2\.txt:fontsize=64:fontcolor=white/);
  assert.doesNotMatch(f.match(/textfile=title1\.txt[^,]*/)[0], /enable/);
  assert.match(f, /textfile=cap1\.txt:fontsize=52:.*enable='between\(t,0,1\.5\)'/);
  assert.match(f, /\[ac\]loudnorm=I=-14:TP=-1\.5:LRA=11/);
});

test('montage: title lines sit in the top blur, captions near the bottom of the game window', () => {
  const f = fc(build([seg()]));
  const y = (file) => Number(new RegExp(`textfile=${file}[^,]*:y=(\\d+)`).exec(f)[1]);
  assert.ok(y('title1.txt') > 0 && y('title2.txt') + 64 < 240, `${y('title1.txt')} ${y('title2.txt')}`);
  assert.ok(y('cap1.txt') > 240 + 1440 - 200 && y('cap1.txt') < 240 + 1440, String(y('cap1.txt')));
});

test('wrapCaption splits long captions on words into at most 2 balanced lines', () => {
  assert.deepEqual(wrapCaption('Et c\'est le KILL !', 24), ["Et c'est le KILL !"]);
  const two = wrapCaption('Le meilleur jungler du jeu, vous validez ?', 24);
  assert.equal(two.length, 2);
  assert.equal(two.join(' '), 'Le meilleur jungler du jeu, vous validez ?');
  assert.ok(two.every((l) => l.length <= 24), JSON.stringify(two));
});

test('wrapCaption never starts a line with French spaced punctuation', () => {
  const two = wrapCaption('Meilleur jungler du jeu ? Dites-le en commentaire', 24);
  assert.ok(!/^[?!:;»]/.test(two[1]), JSON.stringify(two));
  assert.equal(two.join(' '), 'Meilleur jungler du jeu ? Dites-le en commentaire');
});

test('montage: a 2-line caption is drawn as two centered lines, the last one on the base line', () => {
  const f = fc(build([seg()], { captions: [{ file: 'c1a.txt', start: 0, end: 1, line: 0, lines: 2 }, { file: 'c1b.txt', start: 0, end: 1, line: 1, lines: 2 }] }));
  const y = (file) => Number(new RegExp(`textfile=${file}[^,]*:y=(\\d+)`).exec(f)[1]);
  assert.ok(y('c1a.txt') < y('c1b.txt'));
  assert.equal(y('c1b.txt'), 240 + 1440 - 60 - 52);
});

test('montage: no texts → no drawtext', () => {
  assert.doesNotMatch(fc(build([seg()], { titleFiles: [], captions: [] })), /drawtext/);
});

test('montage: rejects empty and inverted segments', () => {
  assert.throws(() => build([]));
  assert.throws(() => build([seg({ start: 5, end: 4 })]));
});

test('textFontSize shrinks long lines to fit the width, capped', () => {
  assert.equal(textFontSize(['CE COMBO'], 72), 72);
  const fs = textFontSize(['VI ULT DANS 5 MECS', 'ET PERSONNE NE SURVIT'], 72);
  assert.ok(fs <= 72 && fs * 0.72 * 21 <= 1000, String(fs));
});

test('captionTimeline maps captions to output time (slow motion counts double) and merges repeats', () => {
  const segs = [
    seg({ start: 0, end: 2, caption: 'A' }),
    seg({ start: 5, end: 6, speed: 0.5, caption: 'A' }),
    seg({ start: 9, end: 10, caption: '' }),
    seg({ start: 20, end: 21.5, caption: 'B' }),
  ];
  assert.deepEqual(captionTimeline(segs), [
    { text: 'A', start: 0, end: 4 },
    { text: 'B', start: 5, end: 6.5 },
  ]);
});

test('montage: a segment with its own source size is cropped with it', () => {
  const r = cropAt(2560, 1440, { cx: 0.6, cy: 0.3, zoom: 1.2 }, 3 / 4);
  const f = fc(build([seg(), seg({ srcW: 2560, srcH: 1440 })]));
  assert.ok(f.includes(`[s1b]crop=${r.w}:${r.h}:${r.x}:${r.y},`), f);
});

test('music: extra input seeked to the chosen offset', () => {
  const args = build([seg(), seg()], { music: { path: 'C:/m/song.mp3', volume: 0.25, offset: 12 } });
  assert.match(args.join(' '), /-ss 12 -i C:\/m\/song\.mp3/);
  assert.ok(args.indexOf('C:/m/song.mp3') > args.lastIndexOf('C:/v/game.mp4'));
});

test('music: trimmed to the Short, faded, at its volume, mixed under the game then normalized', () => {
  const f = fc(build([seg(), seg({ speed: 0.5 })], { music: { path: 'm.mp3', volume: 0.25, offset: 0 } }));
  // total output = 1.5 + 3 = 4.5 s; music input index = 2
  assert.match(f, /\[2:a\]atrim=0:4\.5,asetpts=PTS-STARTPTS,afade=t=in:d=0\.5,afade=t=out:st=3:d=1\.5,volume=0\.25,aresample=48000,aformat=channel_layouts=stereo\[mus\]/);
  assert.match(f, /\[ac\]\[mus\]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14/);
});

test('music: none → no extra input, game audio normalized alone', () => {
  const f = fc(build([seg()]));
  assert.doesNotMatch(f, /amix|\[mus\]/);
  assert.match(f, /\[ac\]loudnorm=I=-14/);
});
