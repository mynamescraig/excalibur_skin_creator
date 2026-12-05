// Background scene: a Minecraft build (made with tools/schem2web.py) drawn behind the whole
// page and seen through the skin viewer's own camera, so turning the character turns the
// world around them, at true Minecraft scale (1 skin pixel = 1/16 block).
//
// Plain WebGL2 on its own canvas: no depth shared with the skin viewer, so the character
// always shows in front. Draws only when the camera or the layout changes.

import { decodePNG } from "./png.js";

const VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in float aTile;
layout(location = 3) in float aShade;
uniform mat4 uProj, uView, uModel;
uniform float uPosScale, uPosOffset, uUvScale;
out vec2 vUv;
flat out float vTile;
out float vShade, vDist;
void main() {
  vec4 world = uModel * vec4(aPos * uPosScale + uPosOffset, 1.0);
  vec4 eye = uView * world;
  vDist = length(eye.xyz);
  vUv = aUv * uUvScale;
  vTile = aTile;
  vShade = aShade / 255.0;
  gl_Position = uProj * eye;
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTex;
uniform vec3 uFog;
uniform float uFogDensity, uDim, uCutout;
uniform vec3 uVignette;   // stage centre (px), radius (px)
uniform float uClip;      // nothing drawn this close to the camera (keeps the view of the character clear)
in vec2 vUv;
flat in float vTile;
in float vShade, vDist;
out vec4 outColor;
void main() {
  if (vDist < uClip) discard;
  vec4 c = texture(uTex, vec3(vUv, vTile));
  if (c.a < uCutout) discard;
  vec3 rgb = c.rgb * vShade * uDim;
  float fog = 1.0 - exp(-pow(vDist * uFogDensity, 2.0));
  rgb = mix(rgb, uFog, clamp(fog, 0.0, 1.0));
  // darker towards the edges, so the panels stay easy to read
  float d = length(gl_FragCoord.xy - uVignette.xy) / uVignette.z;
  rgb = mix(rgb, uFog * 0.6, smoothstep(0.35, 1.25, d) * 0.85);
  outColor = vec4(rgb, uCutout > 0.4 ? 1.0 : c.a);
}`;

// Read a .bin (optionally .bin.gz) mesh made by schem2web.py.
async function loadMesh(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  let buf = await res.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) {   // still gzipped (most hosts serve .gz as-is)
    if (!("DecompressionStream" in window)) throw new Error("no DecompressionStream");
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }
  const hlen = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hlen)));
  return { header, vertices: new Uint8Array(buf, 4 + hlen, header.quads * 4 * 16) };
}

// column-major 4x4 multiply (a * b)
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

// Is any part of this box (build px) inside the view? (clip-space test of its 8 corners)
function boxVisible(m, b, off) {
  let left = 0, right = 0, below = 0, above = 0, behind = 0, beyond = 0;
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? b[5] : b[2]) + off, y = (i & 2 ? b[6] : b[3]) + off, z = (i & 4 ? b[7] : b[4]) + off;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cx < -cw) left++; if (cx > cw) right++;
    if (cy < -cw) below++; if (cy > cw) above++;
    if (cz < -cw) behind++; if (cz > cw) beyond++;
  }
  return left < 8 && right < 8 && below < 8 && above < 8 && behind < 8 && beyond < 8;
}

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function hexRgb(hex) {
  const n = parseInt(String(hex || "#000").replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// opts: { file, stand: [x, y, z] (blocks, from the build's corner; y = the floor the feet
// rest on), facing (degrees, turns the build around the standing spot), fog, fogDistance
// (blocks), dim (0..1) }, viewer (skinview3d), stage (element the viewer fills).
export async function startScene(opts, viewer, stage) {
  const canvas = document.createElement("canvas");
  canvas.className = "scene-bg";
  canvas.setAttribute("aria-hidden", "true");
  // No anti-aliasing and at most 1 pixel per screen pixel: it's a fogged, vignetted
  // backdrop, and the skin viewer on top keeps its full sharpness.
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: true, powerPreference: "high-performance" });
  if (!gl) return null;

  const base = new URL(opts.file, location.href);
  const { header, vertices } = await loadMesh(base.href);
  const atlasRes = await fetch(new URL(header.atlas + base.search, base).href);
  const atlas = await decodePNG(await atlasRes.arrayBuffer());

  // program
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U = (n) => gl.getUniformLocation(prog, n);

  // geometry: 16 bytes per vertex (pos u16x3, uv u16x2, tile u16, shade u8, spare u8)
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, false, 16, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, false, 16, 6);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.UNSIGNED_SHORT, false, 16, 10);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, false, 16, 12);
  const idx = new Uint32Array(header.quads * 6);
  for (let q = 0, v = 0, i = 0; q < header.quads; q++, v += 4) {
    idx[i++] = v; idx[i++] = v + 1; idx[i++] = v + 2;
    idx[i++] = v; idx[i++] = v + 2; idx[i++] = v + 3;
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

  // textures: one layer per tile, so each repeats on its own and gets proper mipmaps
  const S = header.tileSize, layers = new Uint8Array(S * S * 4 * header.tiles);
  for (let t = 0; t < header.tiles; t++) {
    const ox = (t % header.cols) * S, oy = Math.floor(t / header.cols) * S;
    for (let y = 0; y < S; y++) {
      const from = ((oy + y) * atlas.w + ox) * 4;
      layers.set(atlas.data.subarray(from, from + S * 4), (t * S + y) * S * 4);
    }
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, S, S, header.tiles, 0, gl.RGBA, gl.UNSIGNED_BYTE, layers);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  // place the build so the standing spot is under the character's feet
  const FEET_Y = -16;   // skinview3d's player stands on y = -16 (its units are skin pixels)
  const [sx, sy, sz] = opts.stand || [header.sizeBlocks[0] / 2, 0, header.sizeBlocks[2] / 2];
  const a = ((opts.facing || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const tx = -sx * 16, ty = -sy * 16, tz = -sz * 16;
  // model = rotateY(facing) * translate(-stand) then lifted to the feet
  const model = new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    c * tx + s * tz, ty + FEET_Y, -s * tx + c * tz, 1,
  ]);

  const chunks = header.chunks?.length ? header.chunks : [
    [0, header.solidQuads, -1e6, -1e6, -1e6, 1e6, 1e6, 1e6],
    ...(header.quads > header.solidQuads ? [[header.solidQuads, header.quads - header.solidQuads, -1e6, -1e6, -1e6, 1e6, 1e6, 1e6]] : []),
  ];
  const fog = hexRgb(opts.fog || "#1d1610");
  gl.uniform1i(U("uTex"), 0);
  gl.uniformMatrix4fv(U("uModel"), false, model);
  gl.uniform1f(U("uPosScale"), header.posScale);
  gl.uniform1f(U("uPosOffset"), header.posOffset);
  gl.uniform1f(U("uUvScale"), header.uvScale);
  gl.uniform3fv(U("uFog"), fog);
  gl.uniform1f(U("uFogDensity"), 1 / ((opts.fogDistance || 90) * 16));
  gl.uniform1f(U("uDim"), opts.dim ?? 0.8);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(fog[0], fog[1], fog[2], 1);

  // With a world around the character, the camera stays above the floor (it can still look
  // a little up from below the middle).
  viewer.controls.maxPolarAngle = Math.PI / 2 + ((opts.minPitch ?? -15) * -Math.PI) / 180;

  // inside the page backdrop, over its drawn hall and under everything else
  (document.querySelector(".backdrop") || document.body).append(canvas);
  let last = "";
  const proj = new Float32Array(16);

  function frame() {
    requestAnimationFrame(frame);
    const dpr = Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio ?? 1);
    const W = window.innerWidth, H = window.innerHeight;
    const r = stage.getBoundingClientRect();
    const cam = viewer.camera;
    cam.updateMatrixWorld();
    const key = `${W}x${H}@${dpr}|${r.left},${r.top},${r.width},${r.height}|${cam.fov}|${cam.matrixWorldInverse.elements.join(",")}`;
    if (key === last) return;   // nothing moved: keep the last picture
    last = key;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    // Same scale as the skin viewer (which fills the stage), centred on the stage.
    const f = (1 / Math.tan((cam.fov * Math.PI) / 360)) * (r.height / H);
    const ox = ((r.left + r.width / 2) - W / 2) / (W / 2), oy = -((r.top + r.height / 2) - H / 2) / (H / 2);
    const near = 4, far = 16 * 600;
    proj.fill(0);
    proj[0] = f / (W / H); proj[5] = f;
    proj[8] = -ox; proj[9] = -oy;
    proj[10] = -(far + near) / (far - near); proj[11] = -1;
    proj[14] = (-2 * far * near) / (far - near);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform3f(U("uVignette"), (r.left + r.width / 2) * dpr, (H - (r.top + r.height / 2)) * dpr, Math.max(W, H) * 0.6 * dpr);
    gl.uniformMatrix4fv(U("uProj"), false, proj);
    gl.uniformMatrix4fv(U("uView"), false, new Float32Array(cam.matrixWorldInverse.elements));
    // A bubble around the camera, most of the way to the character: walls and trees that
    // would stand between them are left out, as a game camera would.
    gl.uniform1f(U("uClip"), cam.position.distanceTo(viewer.controls.target) * (opts.clearView ?? 0.75));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // only the chunks in view, neighbouring ones joined into one draw
    const mvp = mul(proj, mul(new Float32Array(cam.matrixWorldInverse.elements), model));
    const runs = [];
    for (const ch of chunks) {
      if (!boxVisible(mvp, ch, 0)) continue;
      const last = runs[runs.length - 1];
      if (last && last[0] + last[1] === ch[0] && (last[0] < header.solidQuads) === (ch[0] < header.solidQuads)) last[1] += ch[1];
      else runs.push([ch[0], ch[1]]);
    }
    // solid and cut-out (leaves, plants) first, then see-through (water, glass) blended
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.uniform1f(U("uCutout"), 0.5);
    for (const [first, n] of runs) if (first < header.solidQuads) gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_INT, first * 24);
    if (runs.some(([first]) => first >= header.solidQuads)) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniform1f(U("uCutout"), 0.02);
      for (const [first, n] of runs) if (first >= header.solidQuads) gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_INT, first * 24);
    }
    canvas.classList.add("ready");
  }
  // if the graphics context is dropped (phones do this), the page just falls back to its
  // plain background
  canvas.addEventListener("webglcontextlost", () => canvas.remove());
  requestAnimationFrame(frame);
  return canvas;
}
