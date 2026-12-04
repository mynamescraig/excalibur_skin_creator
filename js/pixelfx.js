// Pixelated effects: the backdrop glow and small effect sprites are drawn at low
// resolution with ordered dithering, then scaled up with crisp pixels. UI shapes,
// text and icons are left alone; only bloom, gradients and shading go through here.

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]].map((r) => r.map((v) => (v + 0.5) / 16));

// Quantise a 0..255 channel to `step` levels, nudged by the dither threshold.
const dither = (v, x, y, step) => {
  const t = BAYER[y & 3][x & 3] - 0.5;
  return Math.max(0, Math.min(255, Math.round(v / step + t) * step));
};

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// Distance inside an ellipse: 0 at centre, 1 at the edge.
const ell = (x, y, cx, cy, rx, ry) => Math.hypot((x - cx) / rx, (y - cy) / ry);

// ---- the hall backdrop: spotlight on the character, warm haze, vignette, floor shadow ----
function drawBackdrop(canvas, stage, px) {
  const W = Math.ceil(innerWidth / px), H = Math.ceil(innerHeight / px);
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(W, H);
  const r = stage?.getBoundingClientRect();
  const cx = r && r.width ? (r.left + r.width / 2) / px : W * 0.44;
  const cy = r && r.height ? (r.top + r.height * 0.42) / px : H * 0.42;
  const floorY = r && r.height ? (r.top + r.height * 0.9) / px : H * 0.84;
  const base = [0x14, 0x10, 0x0c], haze = [0x2a, 0x1f, 0x15], ember = [122, 68, 34];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = base.slice();
      // warm haze around the stage
      const h = 1 - smooth(0, 0.75, ell(x, y, cx, cy, W * 0.7, H * 0.9));
      c = c.map((v, i) => v + (haze[i] - v) * h);
      // ember spotlight
      const s = (1 - smooth(0, 0.7, ell(x, y, cx, cy, W * 0.34, H * 0.6))) * 0.42;
      c = c.map((v, i) => v + (ember[i] - v) * s);
      // floor shadow under the feet
      const f = (1 - smooth(0, 0.7, ell(x, y, cx, floorY, W * 0.16, H * 0.06))) * 0.55;
      c = c.map((v) => v * (1 - f));
      // vignette
      const d = Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2)) / Math.SQRT2;
      const v = smooth(0.55, 1, d) * 0.6;
      c = c.map((val) => val * (1 - v));
      const o = (y * W + x) * 4;
      img.data[o] = dither(c[0], x, y, 6);
      img.data[o + 1] = dither(c[1], x, y, 6);
      img.data[o + 2] = dither(c[2], x, y, 6);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ---- small sprites, returned as data URLs for CSS backgrounds ----
function sprite(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const rgba = paint(x, y);
      if (!rgba) continue;
      const o = (y * w + x) * 4;
      img.data[o] = rgba[0]; img.data[o + 1] = rgba[1]; img.data[o + 2] = rgba[2]; img.data[o + 3] = rgba[3] ?? 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return `url("${c.toDataURL()}")`;
}

// Thumbnail frame: dithered radial glow, lighter towards the top-middle.
const tileBg = () => sprite(16, 16, (x, y) => {
  const d = ell(x + 0.5, y + 0.5, 8, 5.6, 10, 10);
  const t = smooth(0, 1, d);
  const a = [0x2e, 0x24, 0x19], b = [0x17, 0x12, 0x0d];
  return a.map((v, i) => dither(v + (b[i] - v) * t, x, y, 5));
});

// Gem shading: a hard pixel highlight top-left and shade bottom-right (transparent elsewhere).
const gemShade = () => sprite(12, 12, (x, y) => {
  const hl = ell(x + 0.5, y + 0.5, 4, 3.4, 2.6, 2.2);
  if (hl < 1) return [255, 255, 255, hl < 0.5 ? 130 : 80];
  const sh = ell(x + 0.5, y + 0.5, 7.5, 9.2, 5, 3.2);
  if (sh < 1) return [0, 0, 0, sh < 0.6 ? 80 : 45];
  return null;
});

export function initPixelFx() {
  const root = document.documentElement.style;
  root.setProperty("--px-tile", tileBg());
  root.setProperty("--px-gem", gemShade());

  const host = document.querySelector(".backdrop");
  if (!host) return;
  const canvas = document.createElement("canvas");
  canvas.className = "backdrop-px";
  host.append(canvas);
  const stage = document.getElementById("stage");
  const px = () => (innerWidth < 1000 ? 5 : 6);
  let queued = 0;
  const redraw = () => { queued = 0; drawBackdrop(canvas, stage, px()); };
  const schedule = () => { if (!queued) queued = requestAnimationFrame(redraw); };
  redraw();
  addEventListener("resize", schedule);
  addEventListener("scroll", schedule, { passive: true });   // phones: the stage scrolls under the fixed backdrop
  new ResizeObserver(schedule).observe(stage);
}