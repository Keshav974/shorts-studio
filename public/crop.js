// 9:16 crop formula shared by the browser preview and the FFmpeg export,
// so what the preview shows is exactly what gets exported.
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 2.5;

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
const even = (v) => Math.max(2, Math.floor(v / 2) * 2);
export const clampZoom = (z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z) || MIN_ZOOM));

// Size of the 9:16 crop at a given zoom (zoom 1 = full source height, or full width for tall sources).
// aspect = width / height of the crop (default 9:16).
function cropSize(srcW, srcH, zoom, aspect = 9 / 16) {
  let h = even(srcH / clampZoom(zoom));
  let w = even(h * aspect);
  if (w > srcW) { w = even(srcW / clampZoom(zoom)); h = even(w / aspect); }
  return { w, h };
}

// crop.x / crop.y in [0,1] = position inside the free margin (0 = left/top, 1 = right/bottom).
export function cropRect(srcW, srcH, { x = 0.5, y = 0.5, zoom = 1 } = {}) {
  const { w, h } = cropSize(srcW, srcH, zoom);
  return { w, h, x: Math.round((srcW - w) * clamp01(x)), y: Math.round((srcH - h) * clamp01(y)) };
}

// Inverse: pixel top-left of the crop back to normalized { x, y, zoom }, clamped to the frame.
export function cropFromRect(srcW, srcH, zoom, left, top) {
  const { w, h } = cropSize(srcW, srcH, zoom);
  const norm = (pos, free) => (free > 0 ? clamp01(pos / free) : 0.5);
  return { x: norm(left, srcW - w), y: norm(top, srcH - h), zoom: clampZoom(zoom) };
}

// 9:16 crop of the given zoom centered on an action point (cx, cy as fractions of the frame), clamped inside it.
export function cropAt(srcW, srcH, { cx = 0.5, cy = 0.5, zoom = 1 } = {}, aspect = 9 / 16) {
  const { w, h } = cropSize(srcW, srcH, zoom, aspect);
  const place = (c, size, total) => Math.round(Math.min(total - size, Math.max(0, (Number(c) || 0) * total - size / 2)));
  return { w, h, x: place(cx, w, srcW), y: place(cy, h, srcH) };
}
