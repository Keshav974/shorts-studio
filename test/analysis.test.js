import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheetArgs, parseLoudness, sheetLayout } from '../src/analysis.js';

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
