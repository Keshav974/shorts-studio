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
    const r = cropRect(c.srcW || srcW, c.srcH || srcH, c.crop); // imported clips may differ in size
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

// AI montage layout: a 3:4 game window centered on a blurred, darkened copy of the action,
// title in the top blur (yellow line + white line) for the whole video, one caption per shot
// near the bottom of the game window, darkened edges. Texts come from files so any character is safe.
export const LAYOUT = { W: 1080, H: 1920, gameW: 1080, gameH: 1440, gameTop: 240 };
const GAME_ASPECT = LAYOUT.gameW / LAYOUT.gameH;
const GRADE = 'eq=contrast=1.10:saturation=1.30:brightness=0.01,unsharp=5:5:0.6';
const BG = 'boxblur=22:2,eq=brightness=-0.06:saturation=1.35';

// Bold caps average ~0.72 em per character: shrink so the longest line fits ~1000 px of the 1080 px width.
export const textFontSize = (lines, max) =>
  Math.min(max, Math.floor(1000 / (0.72 * Math.max(1, ...lines.map((l) => [...String(l)].length)))));

// Long captions go on two lines (split on the space that balances them best) instead of shrinking.
export function wrapCaption(text, max) {
  const t = String(text).trim();
  if (t.length <= max) return [t];
  let best = null;
  for (let i = t.indexOf(' '); i > 0; i = t.indexOf(' ', i + 1)) {
    const cand = [t.slice(0, i), t.slice(i + 1)];
    if (/^[?!:;»]/.test(cand[1])) continue; // French spaced punctuation stays with its word
    const worst = Math.max(cand[0].length, cand[1].length);
    if (!best || worst < best.worst) best = { cand, worst };
  }
  return best ? best.cand : [t];
}

// Output-time window of each caption: slow motion lasts longer on screen; consecutive shots
// with the same caption show it once.
export function captionTimeline(segments) {
  const out = [];
  let t = 0;
  for (const s of segments) {
    const d = (s.end - s.start) / s.speed;
    const text = String(s.caption || '').trim();
    const last = out.at(-1);
    if (text && last && last.text === text && Math.abs(last.end - t) < 1e-6) last.end = +(t + d).toFixed(3);
    else if (text) out.push({ text, start: +t.toFixed(3), end: +(t + d).toFixed(3) });
    t += d;
  }
  return out;
}

export function buildMontageArgs({ segments, srcW, srcH, titleFiles = [], titleFontSize = 64, captions = [], captionFontSize = 52, music = null, fontFile, output, encoder }) {
  if (!segments?.length) throw new Error('No segments');
  const { gameW, gameH, gameTop } = LAYOUT;
  const inputs = [];
  const f = [];
  segments.forEach((s, i) => {
    const d = s.end - s.start;
    if (!(d > 0)) throw new Error(`Segment ${i + 1}: end must be after start`);
    inputs.push('-ss', num(s.start), '-t', num(d), '-i', s.path);
    const W = s.srcW || srcW, H = s.srcH || srcH; // imported clips may differ in size
    const a = cropAt(W, H, { ...s.from, zoom: s.zoom }, GAME_ASPECT);
    const b = cropAt(W, H, { ...s.to, zoom: s.zoom }, GAME_ASPECT);
    const bg = cropAt(W, H, { ...s.from, zoom: 1 });
    const lerp = (p, q) => (p === q ? String(p) : `'${p}+(${q - p})*min(t/${num(d)}\\,1)'`);
    const slow = s.speed < 1 ? `,setpts=${num(1 / s.speed)}*PTS` : '';
    f.push(`[${i}:v]setpts=PTS-STARTPTS,split[s${i}a][s${i}b]`);
    f.push(`[s${i}a]crop=${bg.w}:${bg.h}:${bg.x}:${bg.y},scale=1080:1920,${BG}[bg${i}]`);
    f.push(`[s${i}b]crop=${a.w}:${a.h}:${lerp(a.x, b.x)}:${lerp(a.y, b.y)},scale=${gameW}:${gameH},${GRADE}[fg${i}]`);
    f.push(`[bg${i}][fg${i}]overlay=0:${gameTop}${slow},fps=60,setsar=1[v${i}]`);
    f.push(`[${i}:a:0]asetpts=PTS-STARTPTS${s.speed < 1 ? atempoChain(s.speed) : ''},aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
  });
  f.push(`${segments.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${segments.length}:v=1:a=1[vc][ac]`);
  const font = String(fontFile).replace(/\\/g, '/').replace(/:/g, '\\:');
  const text = (file, fs, color, y, extra = '') =>
    `drawtext=fontfile='${font}':textfile=${file}:fontsize=${fs}:fontcolor=${color}:borderw=${Math.max(4, Math.round(fs / 12))}:bordercolor=black:x=(w-text_w)/2:y=${y}${extra}`;
  const titleTop = Math.round((gameTop - 2.3 * titleFontSize) / 2);
  const draw = [
    ...titleFiles.map((file, i) => text(file, titleFontSize, i === 0 ? '0xFFD21F' : 'white', titleTop + i * Math.round(1.15 * titleFontSize))),
    // Multi-line captions grow upwards from the base line; each line is centered on its own.
    ...captions.map((c) => text(c.file, captionFontSize, 'white',
      gameTop + gameH - 60 - captionFontSize - ((c.lines || 1) - 1 - (c.line || 0)) * Math.round(1.2 * captionFontSize),
      `:enable='between(t,${num(c.start)},${num(c.end)})'`)),
  ];
  f.push(`[vc]vignette=angle=PI/4.5${draw.map((d) => `,${d}`).join('')}[v]`);
  // Optional music: cut to the Short's length, faded in/out, at its volume, mixed under the game sound.
  if (music?.path) {
    const total = segments.reduce((t, s) => t + (s.end - s.start) / s.speed, 0);
    const mi = segments.length;
    inputs.push('-ss', num(music.offset || 0), '-i', music.path);
    f.push(`[${mi}:a]atrim=0:${num(total)},asetpts=PTS-STARTPTS,afade=t=in:d=0.5,afade=t=out:st=${num(Math.max(0, total - 1.5))}:d=1.5,volume=${num(music.volume ?? 0.25)},aresample=48000,aformat=channel_layouts=stereo[mus]`);
    f.push('[ac][mus]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]');
  } else {
    f.push('[ac]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]');
  }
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
