import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheetArgs, parseLoudness, sheetLayout, parseProbe } from '../src/analysis.js';

const args = () => buildSheetArgs({ vod: 'C:/v/game.mp4', start: 1000, end: 1007, margin: 1.5, out: 'sheet.jpg', fontFile: 'C:/Windows/Fonts/arialbd.ttf' });

test('sheet covers the clip plus margin', () => {
  const s = args().join(' ');
  assert.match(s, /-ss 998\.5 -t 10 -i C:\/v\/game\.mp4/);
  assert.equal(args().at(-1), 'sheet.jpg');
});

test('sheet: 3 fps tiles with a 10% grid and clip-relative timestamps', () => {
  const vf = args()[args().indexOf('-vf') + 1];
  assert.match(vf, /fps=3/);
  assert.match(vf, /scale=384:216/);
  assert.match(vf, /drawgrid=w=iw\/10:h=ih\/10/);
  assert.ok(vf.includes('%{pts\\:flt\\:-1.5}'), vf);
  assert.match(vf, /tile=5x6/);
});

test('sheetLayout counts frames and rows', () => {
  assert.deepEqual(sheetLayout(10), { frames: 30, cols: 5, rows: 6 });
  assert.deepEqual(sheetLayout(4.2), { frames: 13, cols: 5, rows: 3 });
});

test('parseLoudness maps astats lines to clip-relative times', () => {
  const stderr = [
    '[Parsed_ametadata_2 @ 0] frame:0    pts:0       pts_time:0',
    '[Parsed_ametadata_2 @ 0] lavfi.astats.Overall.RMS_level=-55.1',
    '[Parsed_ametadata_2 @ 0] frame:1    pts:12000   pts_time:0.25',
    '[Parsed_ametadata_2 @ 0] lavfi.astats.Overall.RMS_level=-inf',
  ].join('\n');
  assert.deepEqual(parseLoudness(stderr, -1.5), [{ t: -1.5, db: -55.1 }, { t: -1.25, db: -90 }]);
});

test('sheet near the start of a file: seek clamped at 0, labels still clip-relative', () => {
  const a = buildSheetArgs({ vod: 'a.mp4', start: 0.5, end: 7, margin: 1.5, out: 's.jpg', fontFile: 'f.ttf' });
  assert.match(a.join(' '), /-ss 0 -t 8\.5 -i a\.mp4/);
  assert.ok(a[a.indexOf('-vf') + 1].includes('%{pts\\:flt\\:-0.5}'));
});

test('parseProbe reads duration, size and audio presence from ffmpeg -i output', () => {
  const err = [
    '  Duration: 00:01:02.50, start: 0.000000, bitrate: 15360 kb/s',
    '  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p(tv), 2560x1440 [SAR 1:1 DAR 16:9], 60 fps',
    '  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo, fltp, 193 kb/s (default)',
  ].join('\n');
  assert.deepEqual(parseProbe(err), { duration: 62.5, width: 2560, height: 1440, hasAudio: true });
  assert.equal(parseProbe(err.split('\n').slice(0, 2).join('\n')).hasAudio, false);
  assert.equal(parseProbe('garbage'), null);
});

test('parseProbe accepts audio-only files (music) without a video size', () => {
  const err = '  Duration: 00:03:10.00, start: 0.0, bitrate: 320 kb/s\n  Stream #0:0: Audio: mp3, 44100 Hz, stereo, fltp, 320 kb/s';
  assert.deepEqual(parseProbe(err), { duration: 190, width: null, height: null, hasAudio: true });
});
