// Dithering in the empty spaces of the framed panels, for a hand-made Excalibur feel.
//
// The motifs are Craig's (assets/program/frame/): against_border_dithering sits flush against
// the frame's inner edge; messy_dithering and random_dithers are scattered over open space.
// Each panel's content (text, buttons, swatches, sliders...) is measured, and motifs only go
// where nothing is. They're drawn at the frame's own pixel size and scroll with the content.
// The same layout always gives the same pattern; it's only redone when the content changes.

import { decodePNG } from "./png.js";

// Pixels -> an image URL, right away (not async), so the dithering lands in the same frame the
// panel or menu first shows in, instead of popping in a moment later.
let scratch = null;
function imageURL(W, H, px) {
  scratch ??= document.createElement("canvas");
  scratch.width = W; scratch.height = H;
  scratch.getContext("2d").putImageData(new ImageData(px, W, H), 0, 0);
  return scratch.toDataURL("image/png");
}
// Run fn once before the next paint, however many times this is asked for in between.
function beforePaint(fn) {
  let queued = false;
  return () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fn(); }); } };
}

const MOTIFS = {
  border: "assets/program/frame/against_border_dithering.png",
  messy: "assets/program/frame/messy_dithering.png",
  specks: "assets/program/frame/random_dithers.png",
};

// a motif: its opaque pixels cropped to their box, as [w, h, rgba]
async function loadMotif(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const im = await decodePNG(await res.arrayBuffer());
  let x0 = im.w, y0 = im.h, x1 = -1, y1 = -1;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
    if (im.data[(y * im.w + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) px.set(im.data.subarray(((y + y0) * im.w + x0) * 4, ((y + y0) * im.w + x1 + 1) * 4), y * w * 4);
  return { w, h, px };
}

// Only the motifs' darker pixels are drawn: their panel-coloured pixels would add nothing,
// and over the frame's edge they'd cover its own detail.
const BODY = [56, 42, 37];
const isBody = (px, o) => px[o] === BODY[0] && px[o + 1] === BODY[1] && px[o + 2] === BODY[2];

// mirrored copies (flipX, flipY)
function variant(m, fx, fy) {
  const px = new Uint8ClampedArray(m.px.length);
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const sx = fx ? m.w - 1 - x : x, sy = fy ? m.h - 1 - y : y;
    px.set(m.px.subarray((sy * m.w + sx) * 4, (sy * m.w + sx) * 4 + 4), (y * m.w + x) * 4);
  }
  return { w: m.w, h: m.h, px };
}

// small seeded random numbers, so a layout always gets the same pattern
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}
const hash = (str) => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// Where's the content? Text runs and anything you'd see or touch: rectangles in the
// element's scrolling content, in art pixels.
const SOLID = "button, input, select, textarea, img, canvas, svg, output, hr, progress, .gem, .part, [role=slider]";
function obstacles(el, scale) {
  const box = el.getBoundingClientRect();
  const ox = box.left + el.clientLeft - el.scrollLeft, oy = box.top + el.clientTop - el.scrollTop;
  const out = [];
  const add = (r) => {
    if (r.width < 1 || r.height < 1) return;
    out.push([Math.floor((r.left - ox) / scale) - 1, Math.floor((r.top - oy) / scale) - 1,
      Math.ceil((r.right - ox) / scale) + 1, Math.ceil((r.bottom - oy) / scale) + 1]);
  };
  for (const e of el.querySelectorAll(SOLID)) if (e.offsetParent !== null || e.getClientRects().length) add(e.getBoundingClientRect());
  // text: the lines it actually covers
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) add(r);
  }
  // anything with its own background or border (chips, boxes)
  for (const e of el.querySelectorAll("*")) {
    const cs = getComputedStyle(e);
    if ((cs.backgroundImage !== "none" || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent")
      || parseFloat(cs.borderTopWidth) > 0) && e.getClientRects().length) add(e.getBoundingClientRect());
  }
  return out;
}

function decorate(el, motifs) {
  const frame = el.closest(".frame");
  const scale = parseFloat(getComputedStyle(frame || el).getPropertyValue("--frame-px")) || 3;
  const W = Math.ceil(el.scrollWidth / scale), H = Math.ceil(el.scrollHeight / scale);
  if (W < 8 || H < 8) return;
  const taken = new Uint8Array(W * H);
  const block = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) taken.fill(1, y * W + Math.max(0, x0), y * W + Math.min(W, x1));
  };
  for (const r of obstacles(el, scale)) block(...r);
  const free = (m, x, y, pad) => {
    if (x < 0 || y < 0 || x + m.w > W || y + m.h > H) return false;
    for (let j = -pad; j < m.h + pad; j++) {
      const yy = y + j;
      if (yy < 0 || yy >= H) continue;
      for (let i = -pad; i < m.w + pad; i++) {
        const xx = x + i;
        if (xx >= 0 && xx < W && taken[yy * W + xx]) return false;
      }
    }
    return true;
  };
  const out = new Uint8ClampedArray(W * H * 4);
  const stamp = (m, x, y) => {
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
      const s = (j * m.w + i) * 4;
      if (!m.px[s + 3] || isBody(m.px, s)) continue;
      out.set(m.px.subarray(s, s + 4), ((y + j) * W + x + i) * 4);
    }
    block(x - 2, y - 2, x + m.w + 2, y + m.h + 2);   // keep motifs apart
  };
  const rand = rng(hash(`${el.className}|${W}x${H}`));

  // scattered over open space
  const loose = [];
  for (const key of ["messy", "specks"]) {
    const m = motifs[key];
    if (!m) continue;
    for (const fx of [false, true]) for (const fy of [false, true]) loose.push({ m: variant(m, fx, fy), big: key === "messy" });
  }
  if (loose.length) {
    const want = Math.round((W * H) / 3200);
    for (let n = 0, tries = 0; n < want && tries < want * 40; tries++) {
      const pick = loose[Math.floor(rand() * loose.length)];
      if (pick.big && rand() < 0.5) continue;   // the big smudges a bit rarer
      const x = Math.floor(rand() * (W - pick.m.w)), y = Math.floor(rand() * (H - pick.m.h));
      if (free(pick.m, x, y, 1)) { stamp(pick.m, x, y); n++; }
    }
  }
  return { W, H, out, scale };
}

// Against the border: on a layer over the frame's own background that reaches 3 art pixels into
// the border slice, so the pieces sit right against the visible border line.
const BAND = 3;   // art pixels of fill inside frame.png's border slice
function decorateEdges(frame, motif) {
  const scale = parseFloat(getComputedStyle(frame).getPropertyValue("--frame-px")) || 3;
  const W = Math.round(frame.clientWidth / scale) + BAND * 2, H = Math.round(frame.clientHeight / scale) + BAND * 2;
  if (W < motif.w + 8 || H < motif.h + 8) return null;
  const taken = new Uint8Array(W * H);
  const block = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) taken.fill(1, y * W + Math.max(0, x0), y * W + Math.min(W, x1));
  };
  // the frame's own corner shading, and what's showing inside right now
  for (const [x, y] of [[0, 0], [W - 5, 0], [0, H - 5], [W - 5, H - 5]]) block(x, y, x + 5, y + 5);
  // and the cut lines across the top and bottom
  block(0, 0, W, 5); block(0, H - 5, W, H);
  const fb = frame.getBoundingClientRect();
  const ox = fb.left + frame.clientLeft - BAND * scale, oy = fb.top + frame.clientTop - BAND * scale;
  const scroller = frame.querySelector(".frame-scroll") || frame;
  for (const r of obstacles(scroller, scale)) {
    // obstacles() gives scroller-content coordinates; bring them back to the screen, then here
    const sb = scroller.getBoundingClientRect();
    const sx = sb.left + scroller.clientLeft - scroller.scrollLeft, sy = sb.top + scroller.clientTop - scroller.scrollTop;
    block(Math.floor((r[0] * scale + sx - ox) / scale), Math.floor((r[1] * scale + sy - oy) / scale),
      Math.ceil((r[2] * scale + sx - ox) / scale), Math.ceil((r[3] * scale + sy - oy) / scale));
  }
  const free = (m, x, y) => {
    if (x < 0 || y < 0 || x + m.w > W || y + m.h > H) return false;
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) if (taken[(y + j) * W + x + i]) return false;
    return true;
  };
  const out = new Uint8ClampedArray(W * H * 4);
  const rand = rng(hash(`${frame.className}|edge|${W}x${H}`));
  // only against the side borders, its vertical strip along the border and the band reaching
  // into the panel: as drawn on the right side, mirrored on the left
  const edges = [
    [variant(motif, false, false), () => [W - motif.w - 1, Math.floor(rand() * (H - motif.h))]],
    [variant(motif, false, true), () => [W - motif.w - 1, Math.floor(rand() * (H - motif.h))]],
    [variant(motif, true, false), () => [1, Math.floor(rand() * (H - motif.h))]],
    [variant(motif, true, true), () => [1, Math.floor(rand() * (H - motif.h))]],
  ];

  const want = Math.max(1, Math.round(H / 90));
  for (let n = 0, tries = 0; n < want && tries < want * 40; tries++) {
    const [m, at] = edges[Math.floor(rand() * edges.length)];
    const [x, y] = at();
    if (!free(m, x, y)) continue;
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
      const s2 = (j * m.w + i) * 4;
      if (m.px[s2 + 3] && !isBody(m.px, s2)) out.set(m.px.subarray(s2, s2 + 4), ((y + j) * W + x + i) * 4);
    }
    block(x - 6, y - 6, x + m.w + 6, y + m.h + 6);
    n++;
  }
  return { W, H, out };
}

export async function ditherFrames(selector = ".frame-scroll") {
  const loaded = await Promise.all(Object.entries(MOTIFS).map(async ([k, url]) => [k, await loadMotif(url).catch(() => null)]));
  const motifs = Object.fromEntries(loaded);
  if (!motifs.border && !motifs.messy && !motifs.specks) return;

  if (motifs.border) {
    for (const frame of document.querySelectorAll(".frame")) {
      let lastKey = "";
      const made = new Map();   // size -> image: a menu that opens again at the same size reuses it
      const redo = () => {
        if (frame.hidden || !frame.clientWidth) return;
        const key = `${frame.clientWidth}x${frame.clientHeight}`;
        if (key === lastKey) return;   // the edge pieces only move when the frame's size changes
        let url = made.get(key);
        if (!url) {
          const d = decorateEdges(frame, motifs.border);
          if (!d) return;
          url = imageURL(d.W, d.H, d.out);
          if (made.size > 8) made.clear();
          made.set(key, url);
        }
        lastKey = key;
        frame.style.setProperty("--dither-edge", `url("${url}")`);
      };
      const soon = beforePaint(redo);
      // a size change is seen after layout but before it's painted: draw for it straight away
      new ResizeObserver(redo).observe(frame);
      new MutationObserver(soon).observe(frame, { attributes: true, attributeFilter: ["hidden"] });
      soon();
    }
  }

  for (const el of document.querySelectorAll(selector)) {
    let lastKey = "";
    const redo = () => {
      const key = `${el.scrollWidth}x${el.scrollHeight}|${el.childElementCount}|${el.textContent.length}`;
      if (key === lastKey) return;
      lastKey = key;
      const d = decorate(el, motifs);
      if (!d) return;
      el.style.backgroundImage = `url("${imageURL(d.W, d.H, d.out)}")`;
      el.style.backgroundSize = `${d.W * d.scale}px ${d.H * d.scale}px`;
      el.style.backgroundRepeat = "no-repeat";
      el.style.backgroundAttachment = "local";   // scrolls with the content
      el.style.imageRendering = "pixelated";
    };
    const soon = beforePaint(redo);
    new ResizeObserver(redo).observe(el);
    // content changes (not a name changing while you hover a swatch)
    new MutationObserver((records) => {
      if (records.some((r) => !r.target.closest?.(".palette-name") && !(r.target.parentElement?.closest?.(".palette-name")))) soon();
    }).observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
    soon();
  }
}
