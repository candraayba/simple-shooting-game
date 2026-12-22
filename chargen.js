// Turns any image into body-part canvases (head, torso, legL, legR) for the player character.
(function (root) {
  'use strict';
  const TARGET_H = 96, MAX_W = 160;

  function hasTransparency(img) {
    const d = img.data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++;
    return n > img.width * img.height * 0.01;
  }

  // Flood-fill from the image edges: pixels close to a corner color become transparent.
  // Only edge-connected pixels are removed, so same-colored areas inside the character stay.
  function removeBackground(img, tol) {
    const w = img.width, h = img.height;
    const d = new Uint8ClampedArray(img.data);
    const corners = [0, w - 1, (h - 1) * w, h * w - 1].map(p => [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
    const t2 = tol * tol;
    const isBg = p => {
      const i = p * 4;
      if (d[i + 3] < 20) return true;
      for (const c of corners) {
        const dr = d[i] - c[0], dg = d[i + 1] - c[1], db = d[i + 2] - c[2];
        if (dr * dr + dg * dg + db * db <= t2) return true;
      }
      return false;
    };
    const seen = new Uint8Array(w * h);
    const stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const p = stack.pop();
      if (seen[p]) continue;
      seen[p] = 1;
      if (!isBg(p)) continue;
      d[p * 4 + 3] = 0;
      const x = p % w, y = (p / w) | 0;
      if (x > 0) stack.push(p - 1);
      if (x < w - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - w);
      if (y < h - 1) stack.push(p + w);
    }
    return { data: d, width: w, height: h };
  }

  function bbox(img) {
    const w = img.width, h = img.height, d = img.data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] >= 20) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // Part rects inside a w×h crop. Every part keeps at least 1px.
  function split(h, w, headR, legR) {
    const headH = Math.min(h - 2, Math.max(1, Math.round(h * headR)));
    const legY = Math.min(h - 1, Math.max(headH + 1, Math.round(h * legR)));
    const half = Math.max(1, Math.floor(w / 2));
    return {
      head: { x: 0, y: 0, w, h: headH },
      torso: { x: 0, y: headH, w, h: legY - headH },
      legL: { x: 0, y: legY, w: half, h: h - legY },
      legR: { x: half, y: legY, w: Math.max(1, w - half), h: h - legY },
    };
  }

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function avgColor(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    if (!n) return '#444';
    const k = 0.75 / n;
    return `rgb(${(r * k) | 0},${(g * k) | 0},${(b * k) | 0})`;
  }

  // src: Image or canvas. opts: { headR, legR, tol }. Throws on tainted canvas (file://) or empty result.
  function build(src, opts) {
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    const s = Math.min(TARGET_H / sh, MAX_W / sw);
    const w = Math.max(2, Math.round(sw * s)), h = Math.max(2, Math.round(sh * s));
    const c = canvas(w, h), x = c.getContext('2d');
    x.imageSmoothingEnabled = s < 1; // smooth photos when shrinking, keep pixel art crisp when growing
    x.drawImage(src, 0, 0, w, h);
    let img = x.getImageData(0, 0, w, h);
    if (!hasTransparency(img)) img = removeBackground(img, opts.tol);
    const b = bbox(img);
    if (!b || b.h < 6 || b.w < 2) throw new Error('Gambar kosong setelah background dihapus. Kecilkan slider background.');
    x.putImageData(new ImageData(img.data, w, h), 0, 0);
    const rects = split(b.h, b.w, opts.headR, opts.legR);
    const parts = {};
    for (const k in rects) {
      const q = rects[k], pc = canvas(q.w, q.h);
      pc.getContext('2d').drawImage(c, b.x + q.x, b.y + q.y, q.w, q.h, 0, 0, q.w, q.h);
      parts[k] = pc;
    }
    return { parts, rects, w: b.w, h: b.h, armColor: avgColor(parts.torso) };
  }

  // Code-drawn fallback soldier, used until assets/player.png exists.
  function placeholder() {
    const c = canvas(48, 96), x = c.getContext('2d');
    x.fillStyle = '#3b4a2a'; x.fillRect(12, 58, 10, 32); x.fillRect(26, 58, 10, 32);
    x.fillStyle = '#2a1d12'; x.fillRect(10, 88, 13, 8); x.fillRect(25, 88, 13, 8);
    x.fillStyle = '#5e7a3a'; x.fillRect(9, 29, 30, 30);
    x.fillStyle = '#4a6030'; x.fillRect(9, 48, 30, 4);
    x.fillStyle = '#e0b48a'; x.fillRect(14, 8, 20, 21);
    x.fillStyle = '#46582c'; x.fillRect(11, 2, 26, 10);
    x.fillStyle = '#222'; x.fillRect(27, 16, 3, 3);
    return c;
  }

  function loadImage(url) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Gagal memuat gambar'));
      i.src = url;
    });
  }

  // Shrinks an uploaded file to a small PNG data URL so it fits in localStorage.
  async function fileToDataURL(file, max = 256) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = canvas(Math.max(1, Math.round(img.naturalWidth * s)), Math.max(1, Math.round(img.naturalHeight * s)));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const api = { hasTransparency, removeBackground, bbox, split, build, placeholder, loadImage, fileToDataURL };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CharGen = api;
})(this);
