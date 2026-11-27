// Validates and bounds the montage ("edit decision list") returned by the AI.
// Times come relative to each clip; output segments are absolute VOD times, ready for buildMontageArgs.
export const MARGIN = 1.5;
const MIN_SEG = 0.2;
export const MAX_CAPTION = 60;

const clamp = (v, a, b, dflt) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : dflt;
};
const point = (p) => ({ cx: clamp(p?.cx, 0, 1, 0.5), cy: clamp(p?.cy, 0, 1, 0.5) });

export function normalizeEdl(edl, clips, vodDuration) {
  const segments = [];
  for (const s of Array.isArray(edl?.segments) ? edl.segments : []) {
    const clip = clips[Number(s.clip) - 1];
    if (!clip) continue;
    // Imported clips carry their own file duration and size; game clips share the VOD's.
    const fileEnd = clip.duration ?? vodDuration;
    const lo = Math.max(0, clip.start - MARGIN), hi = Math.min(fileEnd, clip.end + MARGIN);
    const start = clamp(clip.start + Number(s.start), lo, hi, NaN);
    const end = clamp(clip.start + Number(s.end), lo, hi, NaN);
    if (!(end - start >= MIN_SEG)) continue;
    const from = point(s.from);
    segments.push({
      path: clip.path, start: +start.toFixed(3), end: +end.toFixed(3),
      from, to: s.to ? point(s.to) : from,
      zoom: clamp(s.zoom, 1, 2.5, 1), speed: clamp(s.speed, 0.25, 1, 1),
      caption: String(s.caption ?? '').trim().slice(0, MAX_CAPTION),
      ...(clip.width && clip.height ? { srcW: clip.width, srcH: clip.height } : {}),
    });
  }
  if (!segments.length) throw new Error('Aucun segment valide dans le montage proposé par l’IA');
  // `hook` is the format of the first AI versions; read it as the title.
  const raw = edl?.title?.lines ?? edl?.hook?.lines;
  return {
    summary: String(edl?.summary || ''),
    title: (Array.isArray(raw) ? raw : []).map((l) => String(l).trim()).filter(Boolean).slice(0, 2),
    segments,
  };
}
