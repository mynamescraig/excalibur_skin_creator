// Falling leaves and spore blossom spores for the background world, as Minecraft makes them
// (schem2web.py exports where they come from: <scene>.particles.json + .particles.png).
//
// Minecraft runs a block's "animateTick" for random blocks near the player, 20 times a second;
// the exporter works out how often that is for each leaf block and spore blossom from where the
// camera stands, so the amounts match the game. On a call:
//  - leaves (1 in 100, only with no full block top below) drop a leaf, tinted like the block,
//    that falls slowly, swirling and spinning, and disappears when it lands,
//  - a spore blossom drops a green spore from under itself, and tries 14 times to set a
//    floating spore in an open block within 10 blocks around and below it.
// Particles are simulated in Minecraft ticks (in blocks), drawn as camera-facing sprites,
// tested against the world's depth so blocks hide them.

const TICK = 1 / 20;
const MAX = 1500;
const SPORE = [0.32, 0.5, 0.22];   // Minecraft's spore colour

const VERT = `#version 300 es
layout(location = 0) in vec2 aCorner;     // -1..1
layout(location = 1) in vec4 aPosSize;    // build px, half size (px)
layout(location = 2) in vec4 aRect;       // sprite in the sheet (px): x, y, w, h
layout(location = 3) in vec4 aColRoll;    // rgb, roll (radians)
uniform mat4 uMvp, uMv;
uniform vec3 uRight, uUp;
uniform vec2 uSheet;
out vec2 vUv;
out vec3 vCol;
out float vDist;
void main() {
  float c = cos(aColRoll.w), s = sin(aColRoll.w);
  vec2 k = vec2(c * aCorner.x - s * aCorner.y, s * aCorner.x + c * aCorner.y);
  vec3 p = aPosSize.xyz + (uRight * k.x + uUp * k.y) * aPosSize.w;
  vUv = (aRect.xy + (aCorner * vec2(0.5, -0.5) + 0.5) * aRect.zw) / uSheet;
  vCol = aColRoll.rgb;
  vDist = length((uMv * vec4(p, 1.0)).xyz);
  gl_Position = uMvp * vec4(p, 1.0);
}`;

const FRAG = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform highp sampler2D uDepth;   // the world's depth, same size as the screen
uniform vec3 uLight, uFog;
uniform float uFogDensity;
in vec2 vUv;
in vec3 vCol;
in float vDist;
out vec4 outColor;
void main() {
  if (gl_FragCoord.z > texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r) discard;
  vec4 t = texture(uTex, vUv);
  if (t.a < 0.1) discard;
  vec3 rgb = t.rgb * vCol * uLight;
  float fog = 1.0 - exp(-pow(vDist * uFogDensity, 2.0));
  outColor = vec4(mix(rgb, uFog, clamp(fog, 0.0, 1.0)), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

// data: the exported json; sheet: decoded png {w, h, data}; blocked([x, y, z]) in blocks.
// rate: multiplies how often particles appear (1 = as in Minecraft).
export function createParticles(gl, data, sheet, blocked, rate = 1) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const u = {};
  for (const n of ["uMvp", "uMv", "uRight", "uUp", "uSheet", "uTex", "uDepth", "uLight", "uFog", "uFogDensity"]) u[n] = gl.getUniformLocation(prog, n);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sheet.w, sheet.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, sheet.data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const inst = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, inst);
  const STRIDE = 12;
  const buf = new Float32Array(MAX * STRIDE);
  gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
  for (const [loc, off] of [[1, 0], [2, 4], [3, 8]]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE * 4, off * 4);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  const sprites = data.sprites || {};
  const leafSprites = Object.keys(sprites).filter((k) => k.startsWith("leaf_")).map((k) => sprites[k]);
  const drip = sprites.drip_fall;
  const leaves = (leafSprites.length ? data.leaves || [] : []).map(([x, y, z, hex, r]) => {
    const n = parseInt(hex, 16);
    return { x, y, z, col: [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255], r: r * rate };
  });
  const blossoms = (drip ? data.sporeBlossoms || [] : []).map(([x, y, z, r]) => ({ x, y, z, r: r * rate }));
  const tries = data.sporeAirTries ?? 14;

  const parts = [];
  const solid = (x, y, z) => blocked([x, y, z]);

  // ---- spawning
  const spawnLeaf = (l) => {
    const big = Math.random() < 0.5;
    parts.push({
      kind: 0, x: l.x + Math.random(), y: l.y - 0.05, z: l.z + Math.random(),
      vy: -0.021, age: 0, life: 300, size: big ? 0.15 : 0.1,
      sprite: leafSprites[Math.floor(Math.random() * leafSprites.length)], col: l.col,
      roll: Math.random() * Math.PI * 2, spin: (Math.random() < 0.5 ? -1 : 1) * (Math.PI / 6),
      spinAcc: (Math.random() < 0.5 ? -1 : 1) * (Math.PI / 36),
      swirl: 3 + Math.random() * 3, phase: Math.random() * Math.PI * 2, radius: 0.4 + Math.random() * 0.6,
      ox: 0, oz: 0,
    });
  };
  const spawnSpore = (b) => {
    parts.push({ kind: 1, x: b.x + Math.random(), y: b.y + 0.7, z: b.z + Math.random(), vx: 0, vy: 0, vz: 0,
      age: 0, life: Math.floor(64 / (Math.random() * 0.8 + 0.2)), size: 0.06 * (Math.random() * 0.5 + 0.5) + 0.03,
      sprite: drip, col: SPORE, roll: 0 });
  };
  const spawnAir = (b) => {
    const x = b.x + Math.floor(Math.random() * 21) - 10, y = b.y - Math.floor(Math.random() * 10), z = b.z + Math.floor(Math.random() * 21) - 10;
    if (solid(x + 0.5, y + 0.5, z + 0.5)) return;
    parts.push({ kind: 2, x: x + Math.random(), y: y + Math.random() - 0.125, z: z + Math.random(),
      vx: (Math.random() - 0.5) * 0.004, vy: -0.004 - Math.random() * 0.004, vz: (Math.random() - 0.5) * 0.004,
      age: 0, life: 500 + Math.floor(Math.random() * 501), size: 0.05 * (Math.random() * 0.6 + 0.6),
      sprite: drip, col: SPORE, roll: 0 });
  };
  // each tick, each emitter fires with the chance it has per tick
  function spawnTick() {
    for (const l of leaves) if (Math.random() < l.r * TICK && parts.length < MAX) spawnLeaf(l);
    for (const b of blossoms) {
      if (Math.random() >= b.r * TICK) continue;
      if (parts.length < MAX) spawnSpore(b);
      for (let t = 0; t < tries && parts.length < MAX; t++) spawnAir(b);
    }
  }

  // ---- one Minecraft tick of movement
  function stepTick() {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.px = p.x; p.py = p.y; p.pz = p.z; p.pRoll = p.roll;
      if (++p.age >= p.life) { parts.splice(i, 1); continue; }
      if (p.kind === 0) {
        // slow fall, speeding up a little, on a lazy swirl, spinning
        p.vy -= 0.00021;
        const t = p.age / p.life, a = p.phase + t * p.swirl * Math.PI;
        const ox = Math.cos(a) * p.radius * t, oz = Math.sin(a) * p.radius * t;
        p.x += ox - p.ox; p.z += oz - p.oz; p.ox = ox; p.oz = oz;
        p.y += p.vy;
        p.spin += p.spinAcc / 20; p.roll += p.spin / 20;
      } else if (p.kind === 1) {
        p.vy -= 0.005; p.vy *= 0.98;
        p.y += p.vy;
      } else {
        p.x += p.vx; p.y += p.vy; p.z += p.vz;
      }
      if (solid(p.x, p.y, p.z)) parts.splice(i, 1);   // landed (Minecraft removes them)
    }
  }

  let acc = 0, warm = false;
  return {
    get count() { return parts.length; },
    // seconds since the last call (big gaps, e.g. a hidden tab, are skipped)
    update(dt) {
      if (!warm) {   // start as if they'd been falling for a while
        warm = true;
        for (let t = 0; t < 600; t++) { spawnTick(); stepTick(); }
      }
      acc += Math.min(dt, 0.25);
      while (acc >= TICK) { acc -= TICK; spawnTick(); stepTick(); }
    },
    // mvp / mv: build px -> clip / eye; depth: the world's depth texture; light: rgb 0..1
    draw({ mvp, mv, depth, light, fog, fogDensity }) {
      if (!parts.length) return 0;
      const f = acc / TICK, n = Math.min(parts.length, MAX);
      for (let i = 0; i < n; i++) {
        const p = parts[i], o = i * STRIDE;
        const lx = p.px ?? p.x, ly = p.py ?? p.y, lz = p.pz ?? p.z;
        buf[o] = (lx + (p.x - lx) * f) * 16; buf[o + 1] = (ly + (p.y - ly) * f) * 16; buf[o + 2] = (lz + (p.z - lz) * f) * 16;
        buf[o + 3] = p.size * 16;
        buf[o + 4] = p.sprite[0]; buf[o + 5] = p.sprite[1]; buf[o + 6] = p.sprite[2]; buf[o + 7] = p.sprite[3];
        buf[o + 8] = p.col[0]; buf[o + 9] = p.col[1]; buf[o + 10] = p.col[2];
        buf[o + 11] = (p.pRoll ?? p.roll) + (p.roll - (p.pRoll ?? p.roll)) * f;
      }
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, n * STRIDE);
      gl.uniformMatrix4fv(u.uMvp, false, mvp);
      gl.uniformMatrix4fv(u.uMv, false, mv);
      // camera right / up in build coords: the rows of the model-view rotation
      gl.uniform3f(u.uRight, mv[0], mv[4], mv[8]);
      gl.uniform3f(u.uUp, mv[1], mv[5], mv[9]);
      gl.uniform2f(u.uSheet, sheet.w, sheet.h);
      gl.uniform3fv(u.uLight, light);
      gl.uniform3fv(u.uFog, fog);
      gl.uniform1f(u.uFogDensity, fogDensity);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, depth); gl.uniform1i(u.uDepth, 1);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.uTex, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      gl.enable(gl.DEPTH_TEST);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(null);
      return n;
    },
  };
}
