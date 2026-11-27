// Local clip analysis for the AI: a timestamped contact sheet with a 10% grid + a loudness curve.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

const FPS = 3;
const COLS = 5;
const num = (x) => String(+x.toFixed(3));
const escFont = (f) => String(f).replace(/\\/g, '/').replace(/:/g, '\\:');

export const sheetLayout = (duration) => {
  const frames = Math.ceil(duration * FPS);
  return { frames, cols: COLS, rows: Math.ceil(frames / COLS) };
};

// Frames start `margin` seconds before the clip; each tile shows its time relative to the clip start.
// The window never starts before 0 (imported clips start at the beginning of their file).
export const analysisWindow = (start, end, margin) => {
  const from = Math.max(0, start - margin);
  return { from, dur: end + margin - from, lead: start - from };
};

export function buildSheetArgs({ vod, start, end, margin, out, fontFile }) {
  const { from, dur, lead } = analysisWindow(start, end, margin);
  const { rows } = sheetLayout(dur);
  const vf = [
    `fps=${FPS}`, 'scale=384:216', 'drawgrid=w=iw/10:h=ih/10:t=1:c=white@0.35',
    `drawtext=fontfile='${escFont(fontFile)}':text='%{pts\\:flt\\:-${num(lead)}}':x=6:y=6:fontsize=20:fontcolor=yellow:box=1:boxcolor=black@0.7`,
    `tile=${COLS}x${rows}:padding=4`,
  ].join(',');
  return ['-hide_banner', '-loglevel', 'error', '-y', '-ss', num(from), '-t', num(dur), '-i', vod, '-vf', vf, '-frames:v', '1', '-q:v', '4', out];
}

// Reads duration, video size and audio presence from `ffmpeg -i` stderr; null if it isn't a video.
export function parseProbe(stderr) {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr);
  const v = /Stream #.*Video:.*?(\d{2,5})x(\d{2,5})/.exec(stderr);
  const hasAudio = /Stream #.*Audio:/.test(stderr);
  if (!d || (!v && !hasAudio)) return null;
  return {
    duration: +(Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])).toFixed(3),
    width: v ? Number(v[1]) : null, height: v ? Number(v[2]) : null, // null for audio-only (music)
    hasAudio,
  };
}

export function probeFile(file) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-i', file]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', () => resolve(parseProbe(err)));
  });
}

// astats prints "pts_time:X" then "RMS_level=Y" for every 0.25 s window.
export function parseLoudness(stderr, offset) {
  const out = [];
  let t = null;
  for (const line of String(stderr).split('\n')) {
    const pt = /pts_time:([\d.]+)/.exec(line);
    if (pt) { t = Number(pt[1]); continue; }
    const lv = /RMS_level=(-?[\d.]+|-inf)/.exec(line);
    if (lv && t != null) {
      out.push({ t: +(t + offset).toFixed(2), db: lv[1] === '-inf' ? -90 : +Number(lv[1]).toFixed(1) });
      t = null;
    }
  }
  return out;
}

function ff(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(err.trim().split('\n').slice(-3).join('\n')))));
  });
}

// Cached per clip window: re-generating a montage never re-analyses an unchanged clip.
export async function analyzeClip({ vod, clip, dir, margin, fontFile }) {
  await fs.mkdir(dir, { recursive: true });
  const key = `${clip.id}-${num(clip.start)}-${num(clip.end)}`.replace(/[^\w.-]/g, '_');
  const sheet = path.join(dir, `${key}.jpg`), meta = path.join(dir, `${key}.json`);
  try { return JSON.parse(await fs.readFile(meta, 'utf8')); } catch { /* not cached yet */ }
  await ff(buildSheetArgs({ vod, start: clip.start, end: clip.end, margin, out: sheet, fontFile }));
  const w = analysisWindow(clip.start, clip.end, margin);
  const stderr = await ff(['-hide_banner', '-nostats', '-ss', num(w.from), '-t', num(w.dur), '-i', vod,
    '-map', '0:a:0', '-af', 'asetnsamples=12000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level', '-f', 'null', '-']);
  const result = { sheet, loudness: parseLoudness(stderr, -w.lead), duration: clip.end - clip.start, lead: w.lead, layout: sheetLayout(w.dur) };
  await fs.writeFile(meta, JSON.stringify(result));
  return result;
}
