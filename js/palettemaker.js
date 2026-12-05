// Palette maker: one base colour -> an 8-shade palette, following the pattern the hand-made
// palettes share (measured across all 66 of them):
//   - lightness (CIE L*) climbs in even steps, dark to light (about 6 L* per slot by default);
//   - saturation is a bell curve, peaking at slots 5-6 and greying out at both ends;
//   - hue can drift as it lightens (skin tones warm about 11 degrees towards yellow).
// Saved palettes (up to 20) live in this browser's localStorage and are offered in every
// category, next to the Base palette.

import { decodePNG, encodePNG } from "./png.js";

const STORE_KEY = "excalibur-skin-creator:custom-palettes";
export const MAX_CUSTOM = 20;
export const CUSTOM_SET = "_custom";

// Average saturation per slot across the hand-made palettes, scaled so the peak is 1.
const BELL = [0.46, 0.63, 0.79, 0.92, 1.0, 0.99, 0.86, 0.69];
// The Excalibur curve: the measured averages themselves (66 hand-made palettes), slot by
// slot. Lightness is CIE L*; chroma is the average across the colourful ones.
export const CANON_L = [22.0, 27.9, 33.7, 40.1, 45.9, 51.2, 56.4, 61.8];
export const CANON_C = [17.2, 23.8, 29.8, 34.5, 37.5, 37.0, 32.3, 26.0];
const BASE_SLOT = 4;   // the picked colour becomes slot 5 (index 4), the most saturated one

// ---------- colour maths (sRGB <-> CIE Lab / LCh, D65) ----------
const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const WX = 0.95047, WZ = 1.08883;

export function rgbToLch([r, g, b]) {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / WX;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / WZ;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const L = 116 * f(y) - 16, a = 500 * (f(x) - f(y)), bb = 200 * (f(y) - f(z));
  return [L, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

function lchToRgbRaw(L, C, H) {
  const h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const x = inv(fx) * WX, y = inv(fy), z = inv(fz) * WZ;
  return [
    toSrgb(3.2406 * x - 1.5372 * y - 0.4986 * z),
    toSrgb(-0.9689 * x + 1.8758 * y + 0.0415 * z),
    toSrgb(0.0557 * x - 0.2040 * y + 1.0570 * z),
  ];
}
// Keep lightness and hue; lower the saturation until the colour exists in sRGB.
export function lchToRgb(L, C, H) {
  let lo = 0, hi = C, rgb = lchToRgbRaw(L, C, H);
  const ok = (c) => c.every((v) => v >= -0.5 && v <= 255.5);
  if (!ok(rgb)) {
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2, t = lchToRgbRaw(L, mid, H);
      if (ok(t)) { lo = mid; rgb = t; } else hi = mid;
    }
    rgb = lchToRgbRaw(L, lo, H);
  }
  return rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))));
}

export const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgbToHex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

// base: "#rrggbb"; contrast: total L* from darkest to lightest (default 40);
// saturation: multiplier (1 = as picked); hueShift: degrees from darkest to lightest
// (positive warms towards yellow for reds/oranges; it simply rotates the hue).
// canon: follow the Excalibur curve 1:1 instead. Lightness and saturation come straight
// from the measured averages (Saturation still scales it, 100% = exactly the curve); the
// picked colour only supplies the hue. A grey pick stays grey.
export function makeRamp({ base = "#8a5a3c", contrast = 40, saturation = 1, hueShift = 0, canon = false } = {}) {
  const [L0, C0, H0] = rgbToLch(hexToRgb(base));
  if (canon) {
    const grey = Math.min(1, C0 / 8);   // near-grey picks fade the colour out
    return CANON_L.map((L, i) => lchToRgb(L, CANON_C[i] * saturation * grey, (H0 + hueShift * ((i - 3.5) / 7) + 360) % 360));
  }
  const step = contrast / 7;
  let Ls = Array.from({ length: 8 }, (_, i) => L0 + (i - BASE_SLOT) * step);
  // keep the whole ramp inside black..white by sliding it, not squashing it
  const over = Math.max(0, Ls[7] - 97), under = Math.max(0, 3 - Ls[0]);
  Ls = Ls.map((L) => L - over + under);
  return Ls.map((L, i) => {
    const C = (C0 / BELL[BASE_SLOT]) * BELL[i] * saturation;
    const H = H0 + hueShift * ((i - 3.5) / 7);
    return lchToRgb(Math.max(0, Math.min(100, L)), C, (H + 360) % 360);
  });
}

// Brightness: lift or lower every shade by the same amount of lightness (CIE L*), keeping
// hue and saturation. Works the same on generated, curve-based and imported palettes.
export function shiftLightness(colors, delta) {
  if (!delta) return colors;
  return colors.map((c) => {
    const [L, C, H] = rgbToLch(c);
    return lchToRgb(Math.max(0, Math.min(100, L + delta)), C, H);
  });
}

// ---------- protected colours ----------
// Some exact colours mean something to the creator (the #ff0000 eye-white key, the shadower
// blues). A palette must never produce one, so any that turn up are nudged by 1 in a single
// channel: invisible, but no longer an exact match.
const pack = ([r, g, b]) => (r << 16) | (g << 8) | b;
export function nudgeProtected(colors, isProtected) {
  let nudged = 0;
  const out = colors.map((c) => {
    if (!isProtected?.(pack(c))) return c;
    for (const ch of [2, 1, 0]) for (const d of [1, -1]) {
      const t = [...c]; t[ch] = Math.max(0, Math.min(255, t[ch] + d));
      if (!isProtected(pack(t))) { nudged++; return t; }
    }
    return c;
  });
  return { colors: out, nudged };
}

// ---------- images in and out ----------
// Save as an 8x1 PNG: the same format as the palette files in assets/palettes/, so a saved
// palette can be shared, imported again, or dropped straight into the repo.
export async function exportPalette(name, colors) {
  const rgba = new Uint8ClampedArray(8 * 4);
  colors.forEach(([r, g, b], i) => rgba.set([r, g, b, 255], i * 4));
  let blob = await encodePNG(8, 1, rgba).catch(() => null);
  if (!blob) {                                   // no CompressionStream: use a canvas
    const c = document.createElement("canvas"); c.width = 8; c.height = 1;
    c.getContext("2d").putImageData(new ImageData(rgba, 8, 1), 0, 0);
    blob = await new Promise((r) => c.toBlob(r, "image/png"));
  }
  const slug = (name || "palette").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "palette";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `${slug}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function readImage(file) {
  const buf = await file.arrayBuffer();
  const own = await decodePNG(buf).catch(() => null);     // exact pixels when it's a PNG
  if (own) return own;
  const bmp = await createImageBitmap(new Blob([buf]));    // JPEG/GIF/WebP etc.
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(bmp, 0, 0);
  return { w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
}

const lightness = (c) => rgbToLch(c)[0];
// Any image -> 8 colours, darkest first.
//  - a single row (like our palette files): its opaque pixels in order, up to 8;
//  - anything else: its distinct colours sorted dark -> light, 8 picked evenly if more;
//  - fewer than 8: the gaps are filled smoothly; one colour builds a ramp around it.
export function paletteFromImage({ w, h, data }) {
  const px = [];
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] > 127) px.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  if (!px.length) return null;
  let cols;
  if (h === 1) cols = px.slice(0, 8);
  else {
    const seen = new Map();
    for (const c of px) seen.set(pack(c), c);
    cols = [...seen.values()].sort((a, b) => lightness(a) - lightness(b));
    if (cols.length > 8) cols = Array.from({ length: 8 }, (_, i) => cols[Math.round((i * (cols.length - 1)) / 7)]);
  }
  if (cols.length === 1) return makeRamp({ base: rgbToHex(cols[0]) });
  if (cols.length < 8) {
    const lch = cols.map(rgbToLch), out = [];
    for (let i = 0; i < 8; i++) {
      const t = (i * (lch.length - 1)) / 7, k = Math.min(lch.length - 2, Math.floor(t)), f = t - k;
      const [L1, C1, H1] = lch[k], [L2, C2, H2] = lch[k + 1];
      const dh = ((H2 - H1 + 540) % 360) - 180;
      out.push(f === 0 ? cols[k] : f === 1 ? cols[k + 1] : lchToRgb(L1 + (L2 - L1) * f, C1 + (C2 - C1) * f, (H1 + dh * f + 360) % 360));
    }
    cols = out;
  }
  return cols;
}

// ---------- storage ----------
export function loadCustom() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
    return Array.isArray(list) ? list.filter((p) => p && p.id && Array.isArray(p.colors) && p.colors.length === 8).slice(0, MAX_CUSTOM) : [];
  } catch { return []; }
}
export function saveCustom(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, MAX_CUSTOM))); return true; } catch { return false; }
}

// ---------- the dialog ----------
// openMaker({ existing, count, swatch, onSave(p), onDelete(p) }) shows the maker. swatch(colors)
// returns a data URL of the palette icon in those colours (or null), for the preview.
export function openMaker({ existing = null, count = 0, swatch = null, isProtected = null, onSave, onDelete }) {
  const draft = existing
    ? { ...existing }
    : { name: "", base: "#8a5a3c", contrast: 40, saturation: 1, hueShift: 0 };
  // imported palettes keep their exact colours; the generator sliders don't apply to them
  let imported = !!draft.imported;
  const dlg = document.createElement("dialog");
  dlg.className = "maker frame";
  dlg.setAttribute("aria-label", "Palette maker");
  dlg.innerHTML = `
    <form method="dialog" class="maker-body">
      <h2>${existing ? "Edit palette" : "New palette"}</h2>
      <p class="hint">Pick one colour; the maker builds eight shades around it.
        ${existing ? "" : `<span class="maker-count">${count} / ${MAX_CUSTOM} saved</span>`}</p>
      <label class="maker-row"><span>Name</span>
        <input type="text" name="name" maxlength="24" placeholder="My palette" autocomplete="off"></label>
      <div class="maker-gen">
        <label class="maker-row"><span>Colour</span><input type="color" name="base"></label>
        <label class="maker-row maker-canon"><span></span><span class="maker-tick"><input type="checkbox" name="canon"> Excalibur curve</span></label>
        <label class="maker-row maker-contrast"><span>Contrast</span><input type="range" name="contrast" min="10" max="70" step="1"><output></output></label>
        <label class="maker-row"><span>Saturation</span><input type="range" name="saturation" min="0" max="1.6" step="0.05"><output></output></label>
        <label class="maker-row"><span>Hue shift</span><input type="range" name="hueShift" min="-60" max="60" step="1"><output></output></label>
      </div>
      <p class="hint maker-imported" hidden></p>
      <label class="maker-row"><span>Brightness</span><input type="range" name="brightness" min="-30" max="30" step="1"><output></output></label>
      <div class="maker-preview"><div class="maker-strip"></div><img class="maker-icon" alt="" hidden></div>
      <div class="maker-files">
        <label class="maker-file">Import image<input type="file" accept="image/*" hidden></label>
        <button type="button" class="maker-export">Save as image</button>
      </div>
      <p class="hint maker-note" hidden></p>
      <div class="maker-actions">
        ${existing ? '<button type="button" class="maker-delete">Delete</button>' : ""}
        <span class="maker-spacer"></span>
        <button type="button" class="maker-cancel">Cancel</button>
        <button type="submit" class="maker-save">${existing ? "Save" : "Save &amp; use"}</button>
      </div>
    </form>`;
  document.body.append(dlg);
  const f = dlg.querySelector("form");
  const out = (name, text) => { f.elements[name].nextElementSibling.textContent = text; };
  f.elements.name.value = draft.name;
  f.elements.base.value = draft.base;
  f.elements.contrast.value = draft.contrast;
  f.elements.saturation.value = draft.saturation;
  f.elements.hueShift.value = draft.hueShift;
  f.elements.canon.checked = !!draft.canon;
  f.elements.brightness.value = draft.brightness || 0;
  // imported colours are kept as they came in, so Brightness can always be undone
  if (draft.imported && !draft.sourceColors) draft.sourceColors = draft.colors;

  const strip = dlg.querySelector(".maker-strip"), icon = dlg.querySelector(".maker-icon");
  const noteEl = dlg.querySelector(".maker-note");
  const note = (t) => { noteEl.textContent = t; noteEl.hidden = !t; };
  dlg.querySelector(".maker-file input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const cols = paletteFromImage(await readImage(file));
      if (!cols) { note("That image has no visible colours to use."); return; }
      imported = true;
      draft.imported = true; draft.colors = cols; draft.sourceColors = cols; draft.source = file.name;
      if (!f.elements.name.value.trim()) f.elements.name.value = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 24);
      refresh();
    } catch (err) { console.warn(err); note("Couldn't read that image. Try a PNG."); }
  });
  dlg.querySelector(".maker-export").addEventListener("click", () => { refresh(); exportPalette(f.elements.name.value.trim() || "palette", draft.colors); });
  async function refresh() {
    draft.name = f.elements.name.value.trim();
    draft.base = f.elements.base.value;
    draft.contrast = Number(f.elements.contrast.value);
    draft.saturation = Number(f.elements.saturation.value);
    draft.hueShift = Number(f.elements.hueShift.value);
    draft.canon = f.elements.canon.checked;
    draft.brightness = Number(f.elements.brightness.value);
    out("brightness", draft.brightness === 0 ? "As made" : draft.brightness > 0 ? `Lighter ${draft.brightness}` : `Darker ${-draft.brightness}`);
    dlg.querySelector(".maker-contrast").hidden = draft.canon;   // the curve sets the lightness
    out("contrast", draft.contrast < 28 ? "Soft" : draft.contrast > 52 ? "Strong" : "Medium");
    out("saturation", `${Math.round(draft.saturation * 100)}%`);
    out("hueShift", draft.hueShift === 0 ? "None" : `${draft.hueShift > 0 ? "+" : ""}${draft.hueShift}°`);
    dlg.querySelector(".maker-gen").hidden = imported;
    const impNote = dlg.querySelector(".maker-imported");
    impNote.hidden = !imported;
    if (imported) {
      impNote.replaceChildren(`Imported colours${draft.source ? ` from ${draft.source}` : ""}. `);
      const back = document.createElement("button");
      back.type = "button"; back.className = "maker-link"; back.textContent = "Build from a colour instead";
      back.addEventListener("click", () => { imported = false; draft.imported = false; refresh(); });
      impNote.append(back);
    } else draft.colors = makeRamp(draft);
    draft.colors = shiftLightness(imported ? draft.sourceColors : draft.colors, draft.brightness);
    const safe = nudgeProtected(draft.colors, isProtected);
    draft.colors = safe.colors;
    note(safe.nudged ? `${safe.nudged} colour${safe.nudged > 1 ? "s were" : " was"} a reserved colour, so it was shifted by 1 (you won't see the difference).` : "");
    strip.replaceChildren(...draft.colors.map((c) => {
      const s = document.createElement("span"); s.style.background = rgbToHex(c); s.title = rgbToHex(c); return s;
    }));
    if (swatch) { const url = await swatch(draft.colors); if (url) { icon.src = url; icon.hidden = false; } }
  }
  f.addEventListener("input", (e) => { if (e.target.type !== "file") refresh(); });
  refresh();

  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector(".maker-cancel").addEventListener("click", close);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.querySelector(".maker-delete")?.addEventListener("click", () => {
    if (confirmDelete(dlg)) { onDelete?.(existing); close(); }
  });
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    refresh();
    const p = {
      id: existing?.id || `c${Date.now().toString(36)}`,
      name: draft.name || `Custom ${count + 1}`,
      base: draft.base, contrast: draft.contrast, saturation: draft.saturation, hueShift: draft.hueShift, canon: draft.canon || undefined,
      colors: draft.colors, imported: imported || undefined, source: imported ? draft.source : undefined,
      sourceColors: imported ? draft.sourceColors : undefined, brightness: draft.brightness || undefined,
    };
    onSave?.(p);
    close();
  });
  dlg.showModal();
  f.elements.name.focus();
  return dlg;
}

// Two-tap delete inside the dialog (no browser confirm(), which blocks the page).
function confirmDelete(dlg) {
  const btn = dlg.querySelector(".maker-delete");
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1";
  btn.textContent = "Tap again to delete";
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = "Delete"; } }, 3000);
  return false;
}
