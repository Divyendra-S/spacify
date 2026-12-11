import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { K } from '../city/air'
import { LIT_GLSL, SKY_GLSL, SUN, litUniforms } from './look'
import { FAR, MAPPED, POND, STREAM, rng } from './shape'
import { NIGHT_GLSL, atNight, moods } from './night'

// The Isles' sky (AGENTS.md "The Isles"): painted per pixel, behind everything (drawn after the solid things, so only
// where nothing is); a sea of cloud far below, its billows lit by the low sun from one function of noise; cumulus as
// soft sprites (a sphere's light on each, a silver edge when the sun's behind it), sorted back to front now and then;
// and a beam of light standing up from the temple on the highest isle.

const lin = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k)
export const SEA_Y = -95

// The banks of cumulus round the horizon, baked once: billows heaped on billows, each a ball seen from inside the sky's
// sphere, so how far it bulges toward the eye is a height over (azimuth, elevation). BANK_W × BANK_H texels from E0 to
// E1 radians up, r: the near row, g: the far; the dome shader lights them from that height's slope.
const BANK_W = 4096, BANK_H = 192, E0 = -0.04, E1 = 0.56
function bakeBanks() {
  const h = new Float32Array(BANK_W * BANK_H * 2), r = rng(57), TAU = Math.PI * 2
  const sunAz = Math.atan2(SUN.z, SUN.x)
  const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI
  for (let row = 0; row < 2; row++) {
    const bumps: { c: number; b: number; r: number; z: number }[] = []
    const topAt = (phi: number) => {
      let best = -1
      for (const B of bumps) {
        const d = wrap(phi - B.c)
        if (Math.abs(d) < B.r) best = Math.max(best, B.b + B.r * Math.sqrt(1 - (d / B.r) ** 2))
      }
      return best
    }
    // (lower toward the sun, so it stays in the open, low over the banks)
    const towers = (c: number) => 0.45 + 0.55 * Math.min(1, Math.abs(wrap(c - sunAz)) / 0.9)
    for (let i = 0; i < (row ? 30 : 40); i++) {
      const c = r() * TAU, rad = (row ? 0.12 + r() * 0.2 : 0.07 + r() * 0.14) * towers(c)
      bumps.push({ c, b: -rad * (0.25 + r() * 0.45), r: rad, z: 0 })
    }
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < (row ? 80 : 130); i++) {
        const c = r() * TAU, t = topAt(c)
        if (t < 0.012) continue
        const rad = (row ? 0.035 + r() * 0.07 : 0.02 + r() * 0.05) * (pass ? 0.6 : 1) * towers(c)
        bumps.push({ c, b: t - rad * (0.75 + r() * 0.45), r: rad, z: rad * (0.2 + 0.5 * r()) })
      }
    // each ball into the height field, over its own square
    for (const B of bumps) {
      const i0 = Math.floor(((B.c - B.r + Math.PI) / TAU) * BANK_W), i1 = Math.ceil(((B.c + B.r + Math.PI) / TAU) * BANK_W)
      const j0 = Math.max(0, Math.floor(((B.b - B.r - E0) / (E1 - E0)) * BANK_H)), j1 = Math.min(BANK_H - 1, Math.ceil(((B.b + B.r - E0) / (E1 - E0)) * BANK_H))
      for (let j = j0; j <= j1; j++) {
        const de = E0 + ((j + 0.5) / BANK_H) * (E1 - E0) - B.b
        for (let i = i0; i <= i1; i++) {
          const ii = ((i % BANK_W) + BANK_W) % BANK_W, dp = wrap(((ii + 0.5) / BANK_W) * TAU - Math.PI - B.c), q = B.r * B.r - dp * dp - de * de
          if (q <= 0) continue
          const k = (j * BANK_W + ii) * 2 + row
          h[k] = Math.max(h[k], Math.sqrt(q) + B.z)
        }
      }
    }
  }
  const data = new Uint16Array(h.length)
  for (let i = 0; i < h.length; i++) data[i] = THREE.DataUtils.toHalfFloat(h[i])
  const tex = new THREE.DataTexture(data, BANK_W, BANK_H, THREE.RGFormat, THREE.HalfFloatType)
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.wrapS = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

export function buildSky(beacon: THREE.Vector3) {
  const uniforms = litUniforms()

  // ---- the sky: a ball round the eye
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 48, 24),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uBanks: { value: bakeBanks() }, uCLit: { value: lin('#ffe0d0', 1.08 * K) }, uCShade: { value: lin('#a294dc', 0.62 * K) } },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        ${NIGHT_GLSL}
        uniform sampler2D uBanks;
        uniform vec3 uCLit, uCShade;
        varying vec3 vDir;
        // a bank of cumulus (row: which channel, near or far) over the sky's colour c, looking along d
        float bankH(vec2 q, vec2 row) { return dot(texture2D(uBanks, q).rg, row); }
        vec3 bank(vec3 c, vec3 d, vec2 row, float far) {
          float u = atan(d.z, d.x) / 6.2831853 + 0.5, e = asin(clamp(d.y, -1.0, 1.0));
          vec2 q = vec2(u, (e - ${E0.toFixed(3)}) / ${(E1 - E0).toFixed(3)});
          float h = bankH(q, row);
          // (ragged at the edge)
          float rough = (nz(vec2(u * 37.0 + far, e * 5.0)) - 0.5) * 0.02 + (nz2(vec2(u * 110.0, e * 14.0 + far)) - 0.5) * 0.008;
          float a = smoothstep(0.0, 0.005 + far * 0.006, h + rough * smoothstep(0.0, 0.012, h));
          if (h <= 0.0) return c;
          if (a <= 0.0) return c;
          // its slope across and up: the ball's normal (across, up, toward the eye)
          vec2 du = vec2(${(1 / BANK_W).toFixed(6)}, 0.0), dv = vec2(0.0, ${(1 / BANK_H).toFixed(6)});
          float gx = (bankH(q + du * 1.5, row) - bankH(q - du * 1.5, row)) / ${((3 / BANK_W) * Math.PI * 2).toFixed(6)};
          float gy = (bankH(q + dv, row) - bankH(q - dv, row)) / ${((2 / BANK_H) * (E1 - E0)).toFixed(6)};
          vec3 nl = normalize(vec3(-gx, -gy, 1.0) + vec3((nz(vec2(u * 90.0, e * 26.0)) - 0.5) * 0.5, (nz2(vec2(u * 70.0, e * 20.0)) - 0.5) * 0.5, 0.0));
          vec3 right = normalize(vec3(-d.z, 0.0, d.x) + 1e-5);
          vec3 n = normalize(right * nl.x + vec3(0.0, 1.0, 0.0) * nl.y - d * nl.z);
          float l = smoothstep(-0.55, 1.0, dot(n, uSun));
          vec3 cc = mix(uCShade, uCLit, l);
          cc *= mix(0.82, 1.0, smoothstep(-0.01, 0.12, e)) * mix(0.9, 1.0, smoothstep(0.0, 0.05, h)); // (its foot and its folds in shade)
          // a silver edge where the sun's behind it, and thin cloud lit through
          float sd = max(dot(d, uSun), 0.0);
          cc += uGlow * (pow(1.0 - nl.z, 1.5) * 0.25 + (1.0 - smoothstep(0.0, 0.03, h)) * 0.5) * (pow(sd, 5.0) * 3.0 + 0.1);
          // the far row, and every foot, in the haze
          cc = mix(cc, c, far * 0.3 + (1.0 - smoothstep(-0.01, 0.05, e)) * 0.45);
          return mix(c, cc, a);
        }
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = nightSky(d, skyAt(d));
          float sd = dot(d, uSun);
          // the sun, and its glare (by night the light is the moon's, and night.ts draws it)
          col += uSunTint * (smoothstep(0.99955, 0.9998, sd) * 70.0 + pow(max(sd, 0.0), 900.0) * 6.0) * uSunDisc * (1.0 - uRain);
          // high cloud: streaks drifting, pink where the sun's behind them
          if (d.y > 0.0) {
            vec2 p = d.xz / (d.y + 0.12) * 1.4 + uNow * vec2(0.004, 0.002);
            float n = nz(p * vec2(0.05, 0.12)) * 0.6 + nz2(p * 0.21) * 0.4;
            float cl = smoothstep(0.5, 0.78, n) * smoothstep(0.0, 0.12, d.y) * (1.0 - smoothstep(0.5, 0.9, d.y));
            vec3 cc = mix(uHorizon * 1.05, uHorizonSun * 1.4, pow(max(sd, 0.0) * 0.5 + 0.5, 4.0));
            col = mix(col, cc, cl * 0.65);
            // the first stars, high up
            vec3 g = floor(d * 380.0);
            float h = fract(sin(dot(g, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            col += vec3(1.0, 0.95, 1.1) * step(0.9985, h) * smoothstep(0.45, 0.95, d.y) * 1.2 * (1.0 - uNight);
          }
          // the banks of cumulus, in front of all that
          if (d.y > -0.04 && d.y < 0.53) {
            col = bank(col, d, vec2(0.0, 1.0), 1.0);
            col = bank(col, d, vec2(1.0, 0.0), 0.0);
          }
          gl_FragColor = vec4(weather(col, d), 1.0);
        }`,
    }),
  )
  const du = (dome.material as THREE.ShaderMaterial).uniforms
  atNight(du.uCLit, '#a4b2e4', 0.42 * K)
  atNight(du.uCShade, '#262c5e', 0.3 * K)
  moods(du.uCLit, ['#f4f8ff', 1.1 * K], ['#fffaf0', 1.12 * K], ['#ffffff', 1.15 * K])
  moods(du.uCShade, ['#9cb0d8', 0.62 * K], ['#a8b8d8', 0.66 * K], ['#8cb0dc', 0.66 * K])
  dome.renderOrder = 3 // (after the solid things: only where nothing's been drawn)
  dome.frustumCulled = false

  // ---- the sea of cloud below
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(8000, 96).rotateX(-Math.PI / 2).translate(0, SEA_Y, 0),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLit: { value: lin('#ffd2c4', 1.05 * K) }, uShade: { value: lin('#8a7ccc', 0.5 * K) }, uDeep: { value: lin('#7a6cb8', 0.42 * K) } },
      vertexShader: /* glsl */ `
        varying vec3 vPos, vW;
        void main() {
          vW = position;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vPos = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        uniform vec3 uLit, uShade, uDeep;
        varying vec3 vPos, vW;
        float billows(vec2 p) {
          vec2 w = uNow * vec2(0.6, 0.25);
          return nz((p + w) * 0.0011) * 0.55 + nz2((p - w * 0.7) * 0.0042) * 0.3 + nz((p + w * 1.3) * 0.013) * 0.15;
        }
        void main() {
          vec2 p = vW.xz;
          float dist = length(vPos);
          float e = 8.0 + dist * 0.01;
          float h = billows(p), hx = billows(p + vec2(e, 0.0)), hz = billows(p + vec2(0.0, e));
          vec3 n = normalize(vec3(-(hx - h) / e * 160.0, 1.0, -(hz - h) / e * 160.0));
          float l = smoothstep(-0.35, 0.9, dot(n, uSun));
          vec3 col = mix(uShade, uLit, l);
          // (gaps between the billows go deep and violet)
          col = mix(uDeep, col, smoothstep(0.18, 0.6, h));
          // the sun's own glow off them, looking toward it
          vec3 V = vPos / max(dist, 1.0);
          col += uGlow * pow(max(dot(V, uSun), 0.0), 8.0) * 0.5 * l;
          // far off, they're the horizon
          vec3 hor = skyAt(normalize(vec3(V.x, 0.0, V.z)));
          col = mix(col, hor, smoothstep(600.0, 7000.0, dist));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  )
  const su = (sea.material as THREE.ShaderMaterial).uniforms
  atNight(su.uLit, '#8494d0', 0.34 * K)
  atNight(su.uShade, '#1c2454', 0.24 * K)
  atNight(su.uDeep, '#10163c', 0.18 * K)
  moods(su.uLit, ['#eef4ff', 1.05 * K], ['#fff6ea', 1.05 * K], ['#f4fbff', 1.08 * K])
  moods(su.uShade, ['#8ea4cc', 0.5 * K], ['#98aed0', 0.52 * K], ['#7ea6d4', 0.52 * K])
  moods(su.uDeep, ['#7a8ebc', 0.42 * K], ['#8298c4', 0.42 * K], ['#6890c8', 0.42 * K])
  sea.matrixAutoUpdate = false

  // ---- cumulus: soft sprites, each lit as a ball of cloud
  const r = rng(31)
  type Puff = { x: number; y: number; z: number; s: number; seed: number; mist: number }
  const puffs: Puff[] = []
  const add = (x: number, y: number, z: number, s: number, mist = 0) => puffs.push({ x, y, z, s, seed: r(), mist })
  // round the main isle's rock, under its lip
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, d = 45 + r() * 70
    add(Math.cos(a) * d, -28 - r() * 45, Math.sin(a) * d, 14 + r() * 22)
  }
  // heaped on the sea, out to the horizon
  for (let i = 0; i < 170; i++) {
    const a = r() * Math.PI * 2, d = 250 + Math.pow(r(), 0.7) * 5200, s = 50 + r() * 140 * (0.5 + d / 5200)
    add(Math.cos(a) * d, SEA_Y + s * 0.25, Math.sin(a) * d, s)
  }
  // round the far isles
  for (const s of [...MAPPED.slice(1), ...FAR])
    for (let i = 0; i < (s.r > 20 ? 4 : 1); i++) {
      const a = r() * Math.PI * 2, d = s.r * (1.1 + r() * 0.8)
      add(s.x + Math.cos(a) * d, s.y - s.depth * (0.3 + r() * 0.5), s.z + Math.sin(a) * d, s.r * (0.4 + r() * 0.4))
    }
  // and the main fall's mist, where it goes into the cloud
  const fx = STREAM.x1 - STREAM.x0, fz = STREAM.z1 - STREAM.z0, fl = Math.hypot(fx, fz)
  for (let i = 0; i < 7; i++) add(STREAM.x1 + (fx / fl) * (6 + r() * 4) + (r() - 0.5) * 8, POND.y - 38 - r() * 22, STREAM.z1 + (fz / fl) * (6 + r() * 4) + (r() - 0.5) * 8, 7 + r() * 7, 1)
  const N = puffs.length
  const pc = new Float32Array(N * 4), pk = new Float32Array(N * 2)
  const quad = new THREE.PlaneGeometry(2, 2)
  const pg = new THREE.InstancedBufferGeometry()
  pg.setAttribute('position', quad.getAttribute('position'))
  pg.setIndex(quad.getIndex())
  const aC = new THREE.InstancedBufferAttribute(pc, 4), aK = new THREE.InstancedBufferAttribute(pk, 2)
  aC.setUsage(THREE.DynamicDrawUsage)
  aK.setUsage(THREE.DynamicDrawUsage)
  pg.setAttribute('iC', aC)
  pg.setAttribute('iK', aK)
  pg.instanceCount = N
  const cloud = new THREE.Mesh(
    pg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLit: { value: lin('#ffd6c8', 1.0 * K) }, uShade: { value: lin('#8f80d0', 0.55 * K) } },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 iC;
        attribute vec2 iK;
        uniform float uNow;
        uniform vec3 uEye;
        varying vec2 vUv;
        varying vec3 vC, vRight, vUp, vBack;
        varying float vFade, vSeed, vMist, vSea;
        void main() {
          vec3 c = iC.xyz + vec3(sin(uNow * 0.02 + iK.x * 9.0), 0.0, cos(uNow * 0.017 + iK.x * 7.0)) * iC.w * 0.1;
          vec4 v = modelViewMatrix * vec4(c, 1.0);
          float s = iC.w;
          vC = (modelMatrix * vec4(c, 1.0)).xyz;
          float d = length(v.xyz);
          vFade = smoothstep(s * 0.6, s * 1.6, d);
          vSeed = iK.x;
          vMist = iK.y;
          vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vBack = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          vUv = position.xy;
          v.xy += position.xy * s;
          // (how far above the sea this corner is, in its own size: where the sea cuts it, it fades)
          vSea = ((modelMatrix * vec4(c, 1.0)).y + uEye.y + dot(vRight * position.x + vUp * position.y, vec3(0.0, s, 0.0)) - ${SEA_Y.toFixed(1)}) / s;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        uniform vec3 uLit, uShade;
        varying vec2 vUv;
        varying vec3 vC, vRight, vUp, vBack;
        varying float vFade, vSeed, vMist, vSea;
        void main() {
          vec2 u = vUv;
          // a heap of four billows, flat underneath: here, the one that bulges most
          float sd = vSeed * 6.2831;
          vec3 lobes[4];
          lobes[0] = vec3(0.0, -0.08, 0.6);
          lobes[1] = vec3(-0.46 + 0.1 * sin(sd), -0.22, 0.4);
          lobes[2] = vec3(0.44 + 0.1 * cos(sd * 1.7), -0.24, 0.38);
          lobes[3] = vec3(0.16 * sin(sd * 2.3), 0.28 + 0.06 * cos(sd), 0.36);
          float best = -1.0;
          vec2 bn = vec2(0.0);
          for (int i = 0; i < 4; i++) {
            vec2 q = (u - lobes[i].xy) / lobes[i].z;
            float hh = (1.0 - dot(q, q)) * lobes[i].z;
            if (hh > best) (best = hh), (bn = q);
          }
          float b = nz(u * 0.32 + vSeed * 7.0) * 0.65 + nz2(u * 0.7 + vSeed * 3.0) * 0.35;
          float dens = min(best + (b - 0.5) * 0.22, (u.y + 0.44) * 1.3);
          float a = smoothstep(0.0, 0.2, dens) * (1.0 - smoothstep(0.85, 1.0, length(u))) * smoothstep(0.0, 0.45, vSea) * vFade;
          if (a < 0.004) discard;
          vec3 nv = vec3(clamp(bn, -1.0, 1.0) * 0.85 + (b - 0.5) * 0.5, 0.0);
          nv.z = sqrt(max(1.0 - dot(nv.xy, nv.xy), 0.05));
          vec3 n = normalize(vRight * nv.x + vUp * nv.y + vBack * nv.z);
          float l = smoothstep(-0.45, 1.0, dot(n, uSun));
          vec3 col = mix(uShade, uLit, l) * mix(0.8, 1.0, n.y * 0.5 + 0.5);
          // a silver edge with the sun behind
          vec3 V = normalize(vC);
          col += uGlow * pow(1.0 - nv.z, 2.0) * pow(max(dot(V, uSun), 0.0), 5.0) * 1.4;
          col = mix(col, uSkyCol * 1.6 + uSunTint * 1.2, vMist * 0.6);
          col = mix(col, skyAt(normalize(vec3(V.x, min(V.y, 0.02), V.z))), smoothstep(500.0, 6500.0, length(vC)) * 0.85);
          col = air(col, vC, uSun);
          a *= mix(0.92, 0.55, vMist);
          gl_FragColor = vec4(col * a, a);
        }`,
    }),
  )
  const cu = (cloud.material as THREE.ShaderMaterial).uniforms
  atNight(cu.uLit, '#a4b4e8', 0.44 * K)
  atNight(cu.uShade, '#3c4888', 0.34 * K)
  moods(cu.uLit, ['#f2f6ff', 1.0 * K], ['#fff8ee', 1.02 * K], ['#ffffff', 1.05 * K])
  moods(cu.uShade, ['#98acd4', 0.55 * K], ['#a0b4d6', 0.58 * K], ['#86acd8', 0.58 * K])
  cloud.renderOrder = 4
  cloud.frustumCulled = false
  const order = puffs.map((_, i) => i), d2 = new Float32Array(N)
  let frame = 0
  /** Back to front, every few frames (eye: world). */
  const sort = (eye: THREE.Vector3) => {
    if (frame++ % 12) return
    for (let i = 0; i < N; i++) d2[i] = (puffs[i].x - eye.x) ** 2 + (puffs[i].y - eye.y) ** 2 + (puffs[i].z - eye.z) ** 2
    order.sort((a, b) => d2[b] - d2[a])
    for (let k = 0; k < N; k++) {
      const p = puffs[order[k]]
      pc.set([p.x, p.y, p.z, p.s], k * 4)
      pk.set([p.seed, p.mist], k * 2)
    }
    aC.needsUpdate = aK.needsUpdate = true
  }

  // ---- the temple's beam
  const beams = new THREE.Group()
  for (const s of FAR) {
    if (s.ruin !== 'temple') continue
    const h = 900
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(6, 1.6, h, 24, 1, true).translate(s.x, s.y + 20.5 + h / 2, s.z), // (up from over the gate, which stays open)
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying float vUp, vEdge;
          void main() {
            vUp = uv.y;
            vec4 w = modelMatrix * vec4(position, 1.0);
            vec3 n = normalize(mat3(modelMatrix) * normal);
            vEdge = abs(dot(n, normalize(-w.xyz)));
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uNow;
          uniform vec3 uSunTint;
          varying float vUp, vEdge;
          void main() {
            float k = pow(1.0 - vUp, 1.6) * pow(vEdge, 2.0) * (0.85 + 0.15 * sin(uNow * 1.3 + vUp * 40.0));
            gl_FragColor = vec4(vec3(1.0, 0.85, 0.6) * k * 3.0, 1.0);
          }`,
      }),
    )
    beam.renderOrder = 5
    beams.add(beam)
  }

  // ---- the lighthouse's lamp, two beams going round (isles.ts turns them)
  const cone = (flip: number) => new THREE.CylinderGeometry(0.4, 6.5, 70, 20, 1, true).translate(0, -35, 0).rotateZ(Math.PI / 2 - 0.05).rotateY(flip)
  const sweep = new THREE.Mesh(
    mergeGeometries([cone(0), cone(Math.PI)])!,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying float vAlong, vEdge;
        void main() {
          vAlong = length(position) / 70.0;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec3 n = normalize(mat3(modelMatrix) * normal);
          vEdge = abs(dot(n, normalize(-w.xyz)));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlong, vEdge;
        void main() {
          float k = pow(1.0 - clamp(vAlong, 0.0, 1.0), 2.0) * pow(vEdge, 2.5) * smoothstep(0.0, 0.04, vAlong);
          gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * k * 1.1, 1.0);
        }`,
    }),
  )
  sweep.position.copy(beacon)
  sweep.renderOrder = 5
  sweep.frustumCulled = false

  return { dome, sea, cloud, beams, sweep, sort }
}
