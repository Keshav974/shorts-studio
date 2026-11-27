import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExportArgs } from '../src/ffmpeg.js';

const seg = (o) => ({ path: 'C:/v/game.mp4', start: 10, end: 25, cropX: 0.5, hasAudio: true, ...o });

test('one input per segment with input seeking', () => {
  const args = buildExportArgs({ segments: [seg(), seg({ start: 100, end: 108.5 })], output: 'out.mp4', encoder: 'libx264' });
  const s = args.join(' ');
  assert.match(s, /-ss 10 -t 15 -i C:\/v\/game\.mp4/);
  assert.match(s, /-ss 100 -t 8\.5 -i C:\/v\/game\.mp4/);
  assert.equal(args.at(-1), 'out.mp4');
});

test('filter crops 9:16 at cropX, scales 1080x1920 60fps and concats', () => {
  const args = buildExportArgs({ segments: [seg({ cropX: 0.25 }), seg({ cropX: 1 })], output: 'o.mp4', encoder: 'libx264' });
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.match(fc, /\[0:v\]crop=w=trunc\(ih\*9\/16\/2\)\*2:h=ih:x=\(iw-trunc\(ih\*9\/16\/2\)\*2\)\*0\.25:y=0,scale=1080:1920,fps=60,setsar=1\[v0\]/);
  assert.match(fc, /\*1:y=0/);
  assert.match(fc, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[v\]\[a\]/);
});

test('cropX is clamped to [0,1]', () => {
  const fc = (x) => { const a = buildExportArgs({ segments: [seg({ cropX: x })], output: 'o.mp4', encoder: 'libx264' }); return a[a.indexOf('-filter_complex') + 1]; };
  assert.match(fc(-3), /\*0:y=0/);
  assert.match(fc(7), /\*1:y=0/);
});

test('segment without audio gets a silent track', () => {
  const args = buildExportArgs({ segments: [seg({ hasAudio: false })], output: 'o.mp4', encoder: 'libx264' });
  const s = args.join(' ');
  assert.match(s, /-f lavfi -t 15 -i anullsrc=r=48000:cl=stereo/);
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.match(fc, /\[1:a\]aresample=48000/);
});

test('encoder settings', () => {
  const amf = buildExportArgs({ segments: [seg()], output: 'o.mp4', encoder: 'h264_amf' }).join(' ');
  assert.match(amf, /-c:v h264_amf/);
  const x264 = buildExportArgs({ segments: [seg()], output: 'o.mp4', encoder: 'libx264' }).join(' ');
  assert.match(x264, /-c:v libx264 -preset veryfast -crf 20/);
  assert.match(x264, /-pix_fmt yuv420p/);
  assert.match(x264, /-c:a aac/);
  assert.match(x264, /-movflags \+faststart/);
});

test('rejects empty or invalid segments', () => {
  assert.throws(() => buildExportArgs({ segments: [], output: 'o.mp4', encoder: 'libx264' }));
  assert.throws(() => buildExportArgs({ segments: [seg({ start: 20, end: 10 })], output: 'o.mp4', encoder: 'libx264' }));
});
