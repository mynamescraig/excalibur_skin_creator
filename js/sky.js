// The sky behind the background world: a resource pack's OptiFine custom sky (layers in
// scene/sky/sky1.properties, sky2.properties ...), drawn the way OptiFine does it:
//   - each layer is a 3x2 cube texture (bottom, top, south / west, north, east),
//   - fades in and out at its own times of day (startFadeIn, endFadeIn, startFadeOut, endFadeOut),
//   - blends onto what's below ("screen", "add", ...),
//   - turns with the sun (rotate, speed, axis).
// Under them: Minecraft's sky and horizon colours for the time of day with the sunrise/sunset
// glow; over them the pack's sun and moon. Plus a drifting cloud layer from clouds.png.

const FULLSCREEN = `#version 300 es
out vec2 vNdc;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vNdc = p;
  gl_Position = vec4(p, 0.999, 1.0);
}`;

// shared: turn a screen position into a Minecraft direction (x east, y up, z south)
const DIR = `
uniform mat3 uToWorld;     // eye -> build (Minecraft) directions
uniform vec4 uLens;        // f/aspect, f, ox, oy (as the world's projection)
in vec2 vNdc;
vec3 viewDir() {
  vec3 e = vec3((vNdc.x - uLens.z) / uLens.x, (vNdc.y - uLens.w) / uLens.y, -1.0);
  return normalize(uToWorld * e);
}`;

const BASE_FRAG = `#version 300 es
precision highp float;
${DIR}
uniform vec3 uZenith, uHorizon, uGlow, uSunDir;
uniform float uGlowA;
out vec4 outColor;
void main() {
  vec3 d = viewDir();
  float up = clamp(d.y, -1.0, 1.0);
  // sky colour high up, fog colour towards the horizon (and below it)
  vec3 c = mix(uHorizon, uZenith, smoothstep(0.0, 0.45, up));
  // sunrise / sunset glow: low in the sky on the sun's side
  vec2 sh = normalize(uSunDir.xz + 1e-5);
  float side = max(dot(normalize(d.xz + 1e-5), sh), 0.0);
  float band = (1.0 - smoothstep(-0.05, 0.35, abs(up - 0.05))) * pow(side, 2.0);
  c = mix(c, uGlow, uGlowA * band);
  outColor = vec4(c, 1.0);
}`;

const LAYER_FRAG = `#version 300 es
precision highp float;
${DIR}
uniform sampler2D uTex;
uniform mat3 uRot;        // the layer's turn with the sun
uniform float uWeight;    // fade (0..1)
uniform float uAdd;       // 1 = use the texture's alpha (add), 0 = colour only (screen...)
out vec4 outColor;
// OptiFine cube layout: 3 columns x 2 rows
//   [bottom][top][south]
//   [west][north][east]
vec2 cubeUv(vec3 d, out bool ok) {
  vec3 a = abs(d);
  vec2 cell, uv;
  ok = true;
  if (a.y >= a.x && a.y >= a.z) {
    if (d.y > 0.0) { cell = vec2(1.0, 0.0); uv = vec2(0.5 + 0.5 * d.x / a.y, 0.5 - 0.5 * d.z / a.y); }
    else { ok = false; cell = vec2(0.0); uv = vec2(0.5); }
  } else if (a.z >= a.x) {
    if (d.z < 0.0) { cell = vec2(1.0, 1.0); uv = vec2(0.5 + 0.5 * d.x / a.z, 0.5 - 0.5 * d.y / a.z); }   // north
    else { cell = vec2(2.0, 0.0); uv = vec2(0.5 - 0.5 * d.x / a.z, 0.5 - 0.5 * d.y / a.z); }            // south
  } else {
    if (d.x > 0.0) { cell = vec2(2.0, 1.0); uv = vec2(0.5 + 0.5 * d.z / a.x, 0.5 - 0.5 * d.y / a.x); }  // east
    else { cell = vec2(0.0, 1.0); uv = vec2(0.5 - 0.5 * d.z / a.x, 0.5 - 0.5 * d.y / a.x); }            // west
  }
  uv = clamp(uv, 0.002, 0.998);   // stay inside the cell (no bleeding from its neighbours)
  return (cell + uv) / vec2(3.0, 2.0);
}
void main() {
  bool ok;
  vec2 uv = cubeUv(uRot * viewDir(), ok);
  if (!ok) discard;
  vec4 t = texture(uTex, uv);
  float a = uAdd > 0.5 ? t.a : 1.0;
  outColor = vec4(t.rgb * uWeight * a, 1.0);
}`;

const BODY_FRAG = `#version 300 es
precision highp float;
${DIR}
uniform sampler2D uTex;
uniform vec3 uDir;        // where the sun / moon is
uniform float uSize;      // half size (tangent of the angle)
uniform float uWeight;
out vec4 outColor;
void main() {
  vec3 d = viewDir();
  float k = dot(d, uDir);
  if (k <= 0.0) discard;
  // a flat square facing the viewer, like Minecraft's: local axes across it
  vec3 ax = normalize(cross(uDir, abs(uDir.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  vec3 ay = cross(ax, uDir);
  vec3 p = d / k - uDir;
  vec2 uv = vec2(dot(p, ax), dot(p, ay)) / (2.0 * uSize) + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
  vec4 t = texture(uTex, uv);
  outColor = vec4(t.rgb * t.a * uWeight, 1.0);
}`;

function compile(gl, vsrc, fsrc) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vsrc], [gl.FRAGMENT_SHADER, fsrc]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const cache = {};
  return { prog, u: (n) => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(prog, n))) };
}

// Minecraft draws the sky textures pixel-sharp (no smoothing), as it does all textures
async function loadTexture(gl, url, { smooth = false, repeat = false } = {}) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return tex;
}

// "hh:mm" -> hours
const hours = (s) => {
  const [h, m] = String(s).replace("\\", "").split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
};
function parseProps(text) {
  const p = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#")) p[m[1]] = m[2].replace(/\\:/g, ":");
  }
  return p;
}

// How visible a layer is at time t (hours), OptiFine style. Times wrap around midnight.
function fade(L, t) {
  if (L.fadeIn == null) return 1;
  const since = (a) => (t - a + 24) % 24;      // hours since a
  const span = (a, b) => (b - a + 24) % 24;    // hours from a to b
  const inLen = span(L.fadeIn, L.fullIn), holdLen = span(L.fullIn, L.fadeOut), outLen = span(L.fadeOut, L.goneOut);
  const x = since(L.fadeIn);
  if (x <= inLen) return inLen ? x / inLen : 1;
  if (x <= inLen + holdLen) return 1;
  if (x <= inLen + holdLen + outLen) return outLen ? 1 - (x - inLen - holdLen) / outLen : 0;
  return 0;
}

// Minecraft's sun angle (0 = noon, 0.25 = sunset, 0.5 = midnight, 0.75 = sunrise)
export function celestialAngle(h) {
  const ticks = (((h - 6) % 24) + 24) % 24 * 1000;
  let f = ticks / 24000 - 0.25;
  f -= Math.floor(f);
  const g = 1 - (Math.cos(f * Math.PI) + 1) / 2;
  return f + (g - f) / 3;
}

// Colours of the sky at time h: zenith, horizon (also the world's fog), sunrise/sunset glow,
// how bright the world is lit, and its tint.
export function skyColours(h, base = [87, 130, 204]) {
  const a = celestialAngle(h);
  const c = Math.cos(a * Math.PI * 2);
  const b = Math.min(1, Math.max(0, c * 2 + 0.5));
  const sky = base.map((v) => (v / 255) * b);
  const fogBase = base.map((v) => Math.min(1, (v / 255) * 0.55 + 0.42));
  const night = [0.02, 0.025, 0.05];
  const horizon = fogBase.map((v, i) => night[i] + (v - night[i]) * (b * 0.94 + 0.06));
  const zenith = sky.map((v, i) => Math.max(v, night[i] * 0.6));
  // Minecraft's sunrise colour (when the sun is near the horizon)
  let glow = [0, 0, 0], glowA = 0;
  if (c > -0.4 && c < 0.4) {
    const k = c / 0.4 * 0.5 + 0.5;
    glowA = (1 - (1 - Math.sin(k * Math.PI)) * 0.99) ** 2;
    glow = [k * 0.3 + 0.7, k * k * 0.7 + 0.2, 0.2];
  }
  const light = 0.22 + 0.78 * b;
  const warm = glowA * 0.45;
  const tint = [light * (1 + warm * 0.15), light * (1 - warm * 0.05), light * (1 - warm * 0.3)].map((v, i) => i === 2 ? v + (1 - b) * 0.08 : v);
  const t = (a * Math.PI * 2);
  return { a, b, zenith, horizon, glow, glowA, tint, sunDir: [-Math.sin(t), Math.cos(t), 0] };
}

function axisRotation(axis, angle) {
  let [x, y, z] = axis;
  const l = Math.hypot(x, y, z) || 1;
  x /= l; y /= l; z /= l;
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  // column-major 3x3
  return new Float32Array([
    t * x * x + c, t * x * y + s * z, t * x * z - s * y,
    t * x * y - s * z, t * y * y + c, t * y * z + s * x,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c,
  ]);
}

export async function createSky(gl, folder, opts = {}) {
  // the folder may carry a version (?v=...): keep it on every file inside
  const [dir, query = ""] = folder.split("?");
  const base = new URL(dir.replace(/\/?$/, "/"), location.href);
  const v = query ? `?${query}` : "";
  const inSky = (name) => new URL(name + v, base);
  // layers: sky1.properties, sky2.properties ... until one is missing
  const layers = [];
  for (let i = 1; i < 64; i++) {
    const res = await fetch(inSky(`sky${i}.properties`));
    if (!res.ok) break;
    const p = parseProps(await res.text());
    const src = (p.source || `sky${i}.png`).replace(/^\.\//, "");
    const tex = await loadTexture(gl, inSky(src));
    if (!tex) continue;
    const fadeIn = p.startFadeIn != null ? hours(p.startFadeIn) : null;
    const fullIn = p.endFadeIn != null ? hours(p.endFadeIn) : fadeIn;
    const goneOut = p.endFadeOut != null ? hours(p.endFadeOut) : null;
    // if startFadeOut is missing, OptiFine makes the fade out as long as the fade in, ending at endFadeOut
    const fadeOut = p.startFadeOut != null ? hours(p.startFadeOut)
      : goneOut != null ? (goneOut - ((fullIn - fadeIn + 24) % 24) + 24) % 24 : null;
    layers.push({
      tex, blend: (p.blend || "add").toLowerCase(), rotate: p.rotate !== "false",
      speed: p.speed != null ? Number(p.speed) : 1,
      axis: (p.axis || "0 0 1").trim().split(/\s+/).map(Number),
      fadeIn, fullIn, fadeOut, goneOut: goneOut ?? fullIn,
    });
  }
  const sun = await loadTexture(gl, inSky("sun.png"));
  const moon = await loadTexture(gl, inSky("full_moon.png"));
  const clouds = opts.clouds !== false ? await loadTexture(gl, inSky("clouds.png"), { smooth: false, repeat: true }) : null;

  const baseProg = compile(gl, FULLSCREEN, BASE_FRAG);
  const layerProg = compile(gl, FULLSCREEN, LAYER_FRAG);
  const bodyProg = compile(gl, FULLSCREEN, BODY_FRAG);
  const emptyVao = gl.createVertexArray();

  function setLens(P, toWorld, lens) {
    gl.uniformMatrix3fv(P.u("uToWorld"), false, toWorld);
    gl.uniform4fv(P.u("uLens"), lens);
  }

  // toWorld: eye -> Minecraft direction (3x3, column-major); lens: [f/aspect, f, ox, oy]
  function draw(toWorld, lens, col) {
    gl.bindVertexArray(emptyVao);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.useProgram(baseProg.prog);
    setLens(baseProg, toWorld, lens);
    gl.uniform3fv(baseProg.u("uZenith"), col.zenith);
    gl.uniform3fv(baseProg.u("uHorizon"), col.horizon);
    gl.uniform3fv(baseProg.u("uGlow"), col.glow);
    gl.uniform1f(baseProg.u("uGlowA"), col.glowA);
    gl.uniform3fv(baseProg.u("uSunDir"), col.sunDir);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.useProgram(layerProg.prog);
    setLens(layerProg, toWorld, lens);
    gl.activeTexture(gl.TEXTURE1);
    gl.uniform1i(layerProg.u("uTex"), 1);
    for (const L of layers) {
      const w = fade(L, col.time);
      if (w <= 0.003) continue;
      const angle = L.rotate ? col.a * Math.PI * 2 * L.speed : 0;
      gl.uniformMatrix3fv(layerProg.u("uRot"), false, axisRotation(L.axis, angle));
      gl.uniform1f(layerProg.u("uWeight"), w);
      gl.bindTexture(gl.TEXTURE_2D, L.tex);
      if (L.blend === "screen") { gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE); gl.uniform1f(layerProg.u("uAdd"), 0); }
      else if (L.blend === "multiply") { gl.blendFunc(gl.DST_COLOR, gl.ZERO); gl.uniform1f(layerProg.u("uAdd"), 0); }
      else { gl.blendFunc(gl.ONE, gl.ONE); gl.uniform1f(layerProg.u("uAdd"), 1); }   // add (and anything else)
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // sun and moon, added on top (Minecraft's sizes: 30 and 20 at a distance of 100)
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(bodyProg.prog);
    setLens(bodyProg, toWorld, lens);
    gl.uniform1i(bodyProg.u("uTex"), 1);
    const s = col.sunDir;
    for (const [tex, dir, size, weight] of [[sun, s, 0.3, 1], [moon, [-s[0], -s[1], -s[2]], 0.2, 1]]) {
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform3fv(bodyProg.u("uDir"), dir);
      gl.uniform1f(bodyProg.u("uSize"), size);
      gl.uniform1f(bodyProg.u("uWeight"), weight);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  return { draw, clouds, layerCount: layers.length };
}

// ---- Minecraft-style cloud layer: clouds.png laid flat high above the build, 12 blocks per
// pixel, drifting west slowly; fades into the horizon with distance.
const CLOUD_VERT = `#version 300 es
layout(location = 0) in vec2 aXZ;          // -1..1
uniform mat4 uProj, uView, uModel;
uniform vec3 uCentre;                       // build px: camera x, cloud height, camera z
uniform float uRadius;                      // px
out vec2 vXZ;
out float vDist;
void main() {
  vec3 p = vec3(uCentre.x + aXZ.x * uRadius, uCentre.y, uCentre.z + aXZ.y * uRadius);
  vXZ = p.xz;
  vec4 eye = uView * (uModel * vec4(p, 1.0));
  vDist = length(eye.xyz);
  gl_Position = uProj * eye;
}`;
const CLOUD_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec3 uColour, uFog;
uniform float uDrift, uFar;
in vec2 vXZ;
in float vDist;
out vec4 outColor;
void main() {
  vec2 uv = (vXZ / 16.0 + vec2(uDrift, 0.0)) / 12.0 / 256.0;   // px -> blocks -> cloud pixels
  vec4 t = texture(uTex, uv);
  if (t.a < 0.1) discard;
  float fade = smoothstep(uFar, uFar * 0.25, vDist);
  outColor = vec4(mix(uFog, uColour, fade), 0.8 * fade);
}`;

export function createClouds(gl, tex) {
  if (!tex) return null;
  const P = compile(gl, CLOUD_VERT, CLOUD_FRAG);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return function draw({ proj, view, model, camBuild, heightPx, col, drift }) {
    gl.bindVertexArray(vao);
    gl.useProgram(P.prog);
    gl.uniformMatrix4fv(P.u("uProj"), false, proj);
    gl.uniformMatrix4fv(P.u("uView"), false, view);
    gl.uniformMatrix4fv(P.u("uModel"), false, model);
    const radius = 16 * 900;
    gl.uniform3f(P.u("uCentre"), camBuild[0], heightPx, camBuild[2]);
    gl.uniform1f(P.u("uRadius"), radius);
    gl.uniform1f(P.u("uFar"), radius * 0.9);
    gl.uniform1f(P.u("uDrift"), drift);
    const bright = 0.15 + 0.85 * col.b;
    gl.uniform3f(P.u("uColour"), bright * (1 + col.glowA * 0.1), bright * (1 - col.glowA * 0.1), bright * (1 - col.glowA * 0.25));
    gl.uniform3fv(P.u("uFog"), col.horizon);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(P.u("uTex"), 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
  };
}

// ---- darker towards the edges of the page, so the panels stay easy to read
const VIG_FRAG = `#version 300 es
precision mediump float;
uniform vec3 uCentre;   // px (x, y), radius px
uniform vec3 uColour;
out vec4 outColor;
void main() {
  float d = length(gl_FragCoord.xy - uCentre.xy) / uCentre.z;
  outColor = vec4(uColour, smoothstep(0.35, 1.25, d) * 0.85);
}`;
export function createVignette(gl) {
  const P = compile(gl, FULLSCREEN, VIG_FRAG);
  const vao = gl.createVertexArray();
  return function draw(centre, colour) {
    gl.bindVertexArray(vao);
    gl.useProgram(P.prog);
    gl.uniform3fv(P.u("uCentre"), centre);
    gl.uniform3fv(P.u("uColour"), colour);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  };
}
