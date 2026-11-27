import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cropRect, cropFromRect, clampZoom, cropAt, MIN_ZOOM, MAX_ZOOM } from '../public/crop.js';

const inside = (r, W, H) => r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;

test('zoom 1 centered on 1920x1080', () => {
  assert.deepEqual(cropRect(1920, 1080, { x: 0.5, y: 0.5, zoom: 1 }), { w: 606, h: 1080, x: 657, y: 0 });
});

test('x=0 sticks left, x=1 sticks right', () => {
  assert.equal(cropRect(1920, 1080, { x: 0, y: 0.5, zoom: 1 }).x, 0);
  const r = cropRect(1920, 1080, { x: 1, y: 0.5, zoom: 1 });
  assert.equal(r.x, 1920 - r.w);
});

test('zoom 2 halves the height and uses y', () => {
  const r = cropRect(1920, 1080, { x: 0.5, y: 0.25, zoom: 2 });
  assert.equal(r.h, 540);
  assert.equal(r.w, 302);
  assert.equal(r.y, Math.round((1080 - 540) * 0.25));
});

test('clamps out-of-range values inside the frame', () => {
  const r = cropRect(1920, 1080, { x: -1, y: 5, zoom: 9 });
  assert.equal(r.h, 432); // 1080 / 2.5
  assert.ok(inside(r, 1920, 1080));
  assert.equal(r.x, 0);
  assert.equal(r.y, 1080 - r.h);
});

test('non-16:9 sources keep 9:16 and stay inside', () => {
  for (const [W, H] of [[2560, 1080], [2560, 1440], [1080, 1920]]) {
    for (const zoom of [1, 2.5]) {
      const r = cropRect(W, H, { x: 1, y: 1, zoom });
      assert.ok(inside(r, W, H), `${W}x${H} z${zoom}`);
      assert.ok(Math.abs(r.w - (r.h * 9) / 16) <= 2, `${W}x${H} ratio`);
      assert.equal(r.w % 2, 0); assert.equal(r.h % 2, 0);
    }
  }
});

test('cropFromRect inverts cropRect', () => {
  for (const zoom of [1, 1.7, 2.5]) for (const x of [0, 0.3, 1]) for (const y of [0, 0.3, 1]) {
    const r = cropRect(1920, 1080, { x, y, zoom });
    const c = cropFromRect(1920, 1080, zoom, r.x, r.y);
    assert.ok(Math.abs(c.x - x) < 0.01, `x ${x} z${zoom}`);
    if (zoom > 1) assert.ok(Math.abs(c.y - y) < 0.01, `y ${y} z${zoom}`);
    assert.equal(c.zoom, zoom);
  }
});

test('cropFromRect clamps a rectangle dragged off the frame', () => {
  const c = cropFromRect(1920, 1080, 2, -500, 99999);
  assert.deepEqual([c.x, c.y], [0, 1]);
});

test('clampZoom bounds', () => {
  assert.equal(MIN_ZOOM, 1); assert.equal(MAX_ZOOM, 2.5);
  assert.equal(clampZoom(0.2), 1); assert.equal(clampZoom(7), 2.5); assert.equal(clampZoom(1.3), 1.3);
});

test('cropAt centers the crop on the action point', () => {
  const r = cropAt(1920, 1080, { cx: 0.5, cy: 0.5, zoom: 1 });
  assert.deepEqual(r, cropRect(1920, 1080, { x: 0.5, y: 0.5, zoom: 1 }));
  const z = cropAt(1920, 1080, { cx: 0.6, cy: 0.3, zoom: 2 });
  assert.ok(Math.abs(z.x + z.w / 2 - 0.6 * 1920) <= 1);
  assert.ok(Math.abs(z.y + z.h / 2 - 0.3 * 1080) <= 1);
});

test('cropAt stays inside the frame at the edges', () => {
  const r = cropAt(1920, 1080, { cx: 1, cy: 1, zoom: 2.5 });
  assert.ok(r.x + r.w <= 1920 && r.y + r.h <= 1080 && r.x >= 0 && r.y >= 0);
  assert.equal(cropAt(1920, 1080, { cx: -2, cy: 0, zoom: 1 }).x, 0);
});

test('cropAt supports another aspect (3:4 game window)', () => {
  const r = cropAt(1920, 1080, { cx: 0.5, cy: 0.5, zoom: 1 }, 3 / 4);
  assert.equal(r.h, 1080);
  assert.equal(r.w, 810);
  const z = cropAt(1920, 1080, { cx: 1, cy: 1, zoom: 2.5 }, 3 / 4);
  assert.ok(z.x + z.w <= 1920 && z.y + z.h <= 1080);
});
