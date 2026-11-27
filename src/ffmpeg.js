import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

const num = (x) => String(+x.toFixed(3));
const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));
// Widest even 9:16 width that fits the source height.
const CROP_W = 'trunc(ih*9/16/2)*2';

const ENCODERS = {
  h264_amf: ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-b:v', '12M', '-maxrate', '16M'],
  libx264: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'],
};

export function buildExportArgs({ segments, output, encoder }) {
  if (!segments?.length) throw new Error('No segments');
  const inputs = [];
  const filters = [];
  const pairs = [];
  let idx = 0;
  segments.forEach((s, i) => {
    const dur = s.end - s.start;
    if (!(dur > 0)) throw new Error(`Segment ${i + 1}: end must be after start`);
    inputs.push('-ss', num(s.start), '-t', num(dur), '-i', s.path);
    const v = idx++;
    let a = v;
    if (!s.hasAudio) {
      inputs.push('-f', 'lavfi', '-t', num(dur), '-i', 'anullsrc=r=48000:cl=stereo');
      a = idx++;
    }
    const x = `(iw-${CROP_W})*${num(clamp01(s.cropX))}`;
    filters.push(`[${v}:v]crop=w=${CROP_W}:h=ih:x=${x}:y=0,scale=1080:1920,fps=60,setsar=1[v${i}]`);
    filters.push(`[${a}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
    pairs.push(`[v${i}][a${i}]`);
  });
  filters.push(`${pairs.join('')}concat=n=${segments.length}:v=1:a=1[v][a]`);
  return [
    '-hide_banner', '-y', '-nostats', '-progress', 'pipe:1',
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[v]', '-map', '[a]',
    ...ENCODERS[encoder],
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart',
    output,
  ];
}

const audioCache = new Map();
export function hasAudio(path) {
  if (audioCache.has(path)) return Promise.resolve(audioCache.get(path));
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-i', path]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      const r = /Stream #.*Audio:/.test(err);
      audioCache.set(path, r);
      resolve(r);
    });
  });
}

function run(args, totalSec, onProgress) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args);
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    p.stdout.on('data', (d) => {
      const m = /out_time_us=(\d+)/.exec(String(d));
      if (m) onProgress(Math.min(1, Number(m[1]) / 1e6 / totalSec));
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-5).join('\n')))));
  });
}

// Tries the AMD GPU encoder first, falls back to CPU.
export async function runExport({ segments, output, onProgress = () => {} }) {
  const withAudio = await Promise.all(segments.map(async (s) => ({ ...s, hasAudio: await hasAudio(s.path) })));
  const total = withAudio.reduce((t, s) => t + (s.end - s.start), 0);
  try {
    await run(buildExportArgs({ segments: withAudio, output, encoder: 'h264_amf' }), total, onProgress);
    return 'h264_amf';
  } catch {
    onProgress(0);
    await run(buildExportArgs({ segments: withAudio, output, encoder: 'libx264' }), total, onProgress);
    return 'libx264';
  }
}
