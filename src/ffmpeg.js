import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { cropRect, cropAt } from '../public/crop.js';

const num = (x) => String(+x.toFixed(3));

const ENCODERS = {
  h264_amf: ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-b:v', '20M', '-maxrate', '25M'],
  libx264: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18'],
};

// Cuts [start, end] out of `path` as-is (same framing and resolution), re-encoded to H.264
// so the cut is frame-accurate. All audio tracks are kept untouched.
export function buildClipArgs({ path, start, end, output, encoder }) {
  const dur = end - start;
  if (!(dur > 0)) throw new Error('End must be after start');
  return [
    '-hide_banner', '-y', '-nostats', '-progress', 'pipe:1',
    '-ss', num(start), '-t', num(dur), '-i', path,
    '-map', '0:v:0', '-map', '0:a?',
    ...ENCODERS[encoder],
    '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart',
    output,
  ];
}

function run(args, onProgress, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args, { cwd });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    p.stdout.on('data', (d) => {
      const m = /out_time_us=(\d+)/.exec(String(d));
      if (m) onProgress(Number(m[1]) / 1e6);
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-5).join('\n')))));
  });
}

// Exports each clip to its own file. Tries the AMD GPU encoder first, falls back to CPU.
export async function exportClips({ clips, onProgress = () => {} }) {
  const total = clips.reduce((t, c) => t + (c.end - c.start), 0);
  let encoder = 'h264_amf';
  let done = 0;
  for (const c of clips) {
    const report = (sec) => onProgress(Math.min(1, (done + sec) / total));
    try {
      await run(buildClipArgs({ ...c, encoder }), report);
    } catch (e) {
      if (encoder === 'libx264') throw e;
      encoder = 'libx264';
      await run(buildClipArgs({ ...c, encoder }), report);
    }
    done += c.end - c.start;
  }
  return encoder;
}

// One 9:16 Short: each clip cut from the VOD, cropped with the same formula as the preview,
// scaled to 1080x1920 60fps, audio track 0, then concatenated in order.
export function buildShortArgs({ clips, srcW, srcH, output, encoder }) {
  if (!clips?.length) throw new Error('No clips');
  const inputs = [];
  const filters = [];
  clips.forEach((c, i) => {
    const dur = c.end - c.start;
    if (!(dur > 0)) throw new Error(`Clip ${i + 1}: end must be after start`);
    inputs.push('-ss', num(c.start), '-t', num(dur), '-i', c.path);
    const r = cropRect(srcW, srcH, c.crop);
    filters.push(`[${i}:v]crop=${r.w}:${r.h}:${r.x}:${r.y},scale=1080:1920,fps=60,setsar=1[v${i}]`);
    filters.push(`[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
  });
  filters.push(`${clips.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${clips.length}:v=1:a=1[v][a]`);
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

export async function exportShort({ clips, srcW, srcH, output, onProgress = () => {} }) {
  const total = clips.reduce((t, c) => t + (c.end - c.start), 0);
  const report = (sec) => onProgress(Math.min(1, sec / total));
  try {
    await run(buildShortArgs({ clips, srcW, srcH, output, encoder: 'h264_amf' }), report);
    return 'h264_amf';
  } catch {
    onProgress(0);
    await run(buildShortArgs({ clips, srcW, srcH, output, encoder: 'libx264' }), report);
    return 'libx264';
  }
}

// atempo only accepts factors >= 0.5, so slower speeds are chained.
function atempoChain(speed) {
  const parts = [];
  let s = speed;
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  if (s !== 1) parts.push(`atempo=${num(s)}`);
  return parts.map((p) => `,${p}`).join('');
}

// AI montage: absolute segments with a crop that slides from an action point to another,
// optional slow motion, hook text lines (from files, so any characters are safe), loudness normalized.
// Bold caps average ~0.72 em per character: shrink the hook so the longest line fits ~1000 px of the 1080 px width.
export const hookFontSize = (lines) =>
  Math.min(96, Math.floor(1000 / (0.72 * Math.max(1, ...lines.map((l) => [...String(l)].length)))));

export function buildMontageArgs({ segments, srcW, srcH, hookFiles = [], hookDuration = 2.5, hookFontSize: fs = 96, fontFile, output, encoder }) {
  if (!segments?.length) throw new Error('No segments');
  const inputs = [];
  const f = [];
  segments.forEach((s, i) => {
    const d = s.end - s.start;
    if (!(d > 0)) throw new Error(`Segment ${i + 1}: end must be after start`);
    inputs.push('-ss', num(s.start), '-t', num(d), '-i', s.path);
    const a = cropAt(srcW, srcH, { ...s.from, zoom: s.zoom });
    const b = cropAt(srcW, srcH, { ...s.to, zoom: s.zoom });
    const lerp = (p, q) => (p === q ? String(p) : `'${p}+(${q - p})*min(t/${num(d)}\\,1)'`);
    const slow = s.speed < 1 ? `,setpts=${num(1 / s.speed)}*PTS` : '';
    f.push(`[${i}:v]setpts=PTS-STARTPTS,crop=${a.w}:${a.h}:${lerp(a.x, b.x)}:${lerp(a.y, b.y)}${slow},scale=1080:1920,fps=60,setsar=1[v${i}]`);
    f.push(`[${i}:a:0]asetpts=PTS-STARTPTS${s.speed < 1 ? atempoChain(s.speed) : ''},aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
  });
  f.push(`${segments.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${segments.length}:v=1:a=1[vc][ac]`);
  const font = String(fontFile).replace(/\\/g, '/').replace(/:/g, '\\:');
  const draw = hookFiles.map((file, i) =>
    `drawtext=fontfile='${font}':textfile=${file}:fontsize=${fs}:fontcolor=white:borderw=${Math.max(4, Math.round(fs / 14))}:bordercolor=black:x=(w-text_w)/2:y=h*0.12+${i * Math.round(fs * 1.2)}:enable='lt(t,${num(hookDuration)})'`);
  f.push(draw.length ? `[vc]${draw.join(',')}[v]` : '[vc]null[v]');
  f.push('[ac]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]');
  return [
    '-hide_banner', '-y', '-nostats', '-progress', 'pipe:1',
    ...inputs,
    '-filter_complex', f.join(';'),
    '-map', '[v]', '-map', '[a]',
    ...ENCODERS[encoder],
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart',
    output,
  ];
}

export async function renderMontage({ cwd, onProgress = () => {}, ...opts }) {
  const total = opts.segments.reduce((t, s) => t + (s.end - s.start) / s.speed, 0);
  const report = (sec) => onProgress(Math.min(1, sec / total));
  try {
    await run(buildMontageArgs({ ...opts, encoder: 'h264_amf' }), report, cwd);
    return 'h264_amf';
  } catch {
    onProgress(0);
    await run(buildMontageArgs({ ...opts, encoder: 'libx264' }), report, cwd);
    return 'libx264';
  }
}
