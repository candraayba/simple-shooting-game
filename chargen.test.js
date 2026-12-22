// Self-check for the pure image functions. Run: node chargen.test.js
const assert = require('assert');
const C = require('./chargen.js');

function img(w, h, fill) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(fill(i % w, (i / w) | 0), i * 4);
  return { data: d, width: w, height: h };
}
const WHITE = [255, 255, 255, 255], RED = [200, 0, 0, 255];
const alpha = (o, x, y) => o.data[(y * o.width + x) * 4 + 3];

// Red 6x6 square at (3,3) with a white 2x2 hole inside, on a white background.
const a = img(12, 12, (x, y) =>
  x >= 3 && x <= 8 && y >= 3 && y <= 8 && !(x >= 5 && x <= 6 && y >= 5 && y <= 6) ? RED : WHITE);
assert(!C.hasTransparency(a));
const out = C.removeBackground(a, 40);
assert.strictEqual(alpha(out, 0, 0), 0, 'background removed');
assert.strictEqual(alpha(out, 4, 4), 255, 'character kept');
assert.strictEqual(alpha(out, 5, 5), 255, 'enclosed white kept');
assert.strictEqual(alpha(a, 0, 0), 255, 'input not mutated');
assert(C.hasTransparency(out));
assert.deepStrictEqual(C.bbox(out), { x: 3, y: 3, w: 6, h: 6 });
assert.strictEqual(C.bbox(img(4, 4, () => [0, 0, 0, 0])), null);

const r = C.split(100, 40, 0.3, 0.6);
assert.deepStrictEqual(r.head, { x: 0, y: 0, w: 40, h: 30 });
assert.deepStrictEqual(r.torso, { x: 0, y: 30, w: 40, h: 30 });
assert.deepStrictEqual(r.legL, { x: 0, y: 60, w: 20, h: 40 });
assert.deepStrictEqual(r.legR, { x: 20, y: 60, w: 20, h: 40 });

// Leg line above head line, tiny width: every part still at least 1px.
const r2 = C.split(10, 3, 0.5, 0.2);
for (const k in r2) assert(r2[k].w >= 1 && r2[k].h >= 1, k);
assert.strictEqual(r2.torso.y + r2.torso.h, r2.legL.y);

console.log('chargen ok');
