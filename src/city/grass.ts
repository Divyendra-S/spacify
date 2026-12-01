import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { baseLight } from '../render/lit'
import { SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import { AIR_GLSL, DOME, airUniforms } from './air'
import { VESK } from '../space/units'
import { domeRelief, outsideTown } from './relief'

// Grass under the dome, and the flowers in it. Ported from Small Magic v2.2.1 (src/grass.js): MIT, Copyright (c) 2026
// Patch, see LICENSES/small-magic.txt.
//
// A blade is a thin strip of a few pieces, wide at its foot and coming to a point. There are some hundreds of thousands
// of them, and they aren't planted anywhere: each has a place in a square tile, and the tile is laid again and again
// round the eye, so wherever you stand the grass is thick underfoot and thins with distance into the painted ground,
// which is the colour the grass was. What a blade is (how tall, what green, which way it leans) it works out for itself,
// each frame, from where it has ended up: from the garden's map, the wind, and you walking through it. Everything is in
// the town's frame (the group's), so the GPU only sees numbers of a few hundred metres.

const PLACE = /* glsl */ `
  vec2 gCell = seed.xy * uTile.x;
  vec2 gW = gCell + floor((uEye.xz - gCell) / uTile.x + 0.5) * uTile.x;
  float gDist = distance(gW, uEye.xz);
  // (out of sight, or outside the dome: nothing to do. A blade is under a metre: so much margin round the view.)
  float gY = domeGround(gW);
  vec3 gV = (modelViewMatrix * vec4(gW.x, gY + 0.3, gW.y, 1.0)).xyz;
  if (gV.z > 0.9 || abs(gV.x) > -gV.z / projectionMatrix[0][0] + 0.9 || abs(gV.y) > -gV.z / projectionMatrix[1][1] + 0.9 || length(gW) > ${(DOME.r - 1.5).toFixed(1)}
      || gDist > uFade.y + 0.5 * uFade.z || gDist < uFade.w - 3.5) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    return;
  }
  vec4 gKind = gardenAt(gW);
  // (it thins out toward the edge of its tile, each blade at its own distance, so there's no line where grass stops)
  float gKeep = 1.0 - smoothstep(uFade.x, uFade.y, gDist + (seed.z - 0.5) * uFade.z);
  gKeep *= smoothstep(uFade.w - 2.0, uFade.w + 2.0, gDist + (seed.w - 0.5) * 3.0);
`
const LEAN = /* glsl */ `
  float gAng = seed.z * 18.85;
  vec2 gFace = vec2(cos(gAng), sin(gAng)), gOwn = vec2(-gFace.y, gFace.x);
  // the wind comes over the meadow in gusts
  float gGust = aNoise(gW * 0.055 - uWind.xy * uNow * 0.85); gGust *= gGust;
  float gFlutter = sin(uNow * (2.3 + seed.w * 1.7) + seed.z * 40.0 + gW.x * 0.7);
  vec2 gLean = gFace * (0.16 + 0.26 * seed.w) + uWind.xy * uWind.z * (0.22 + 0.95 * gGust) + gOwn * gFlutter * 0.06 * uWind.z;
  // and it bends away from whoever's in it
  { vec2 dv = gW - uPush.xy; float dl = length(dv); gLean += (dv / max(dl, 0.05)) * (1.0 - smoothstep(0.0, uPush.z, dl)) * uPush.w; }
  float gLL = length(gLean); if (gLL > 1.5) { gLean *= 1.5 / gLL; gLL = 1.5; }
`
const COMMON = /* glsl */ `
  ${LOGDEPTH_VERT_PARS}
  ${AIR_GLSL}
  attribute vec4 seed;
  uniform vec2 uTile;
  uniform vec4 uFade;
`

// Each blade's seed: its place in the tile (x, y) and two numbers of its own. They're sorted along a Z-order curve, so
// blades drawn one after another stand side by side: the GPU runs vertices in groups, and a group that's all out of
// sight (or all past the fade) then skips its work together instead of every blade waiting for the slowest.
function seeds(count: number, seed: number) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const spread = (v: number) => {
    v &= 0x3ff
    v = (v | (v << 8)) & 0x00ff00ff
    v = (v | (v << 4)) & 0x0f0f0f0f
    v = (v | (v << 2)) & 0x33333333
    return (v | (v << 1)) & 0x55555555
  }
  const all = Array.from({ length: count }, () => {
    const x = rnd(), y = rnd()
    return { k: spread(Math.floor(x * 1024)) | (spread(Math.floor(y * 1024)) << 1), v: [x, y, rnd(), rnd()] }
  })
  all.sort((a, b) => a.k - b.k)
  const data = new Float32Array(count * 4), keys = new Uint32Array(count)
  all.forEach((b, i) => (data.set(b.v, i * 4), (keys[i] = b.k)))
  return { data, keys }
}

// A layer is cut into C×C chunks of its tile (C = 2^bits), each its own draw with its own bounds: the bounds follow the
// chunk to wherever it's laid this frame (the copy nearest the eye), so three's own culling leaves out what's behind you
// and what's past the fade, and the GPU never sees those blades. (Z-order makes each chunk one run of the seeds.) A tile
// must be at least twice the fade's reach: then a chunk split between two copies only ever splits out of sight.
type Layer = { tile: number; reach: number; inner: number; half: number; chunks: { x: number; z: number; meshes: THREE.Mesh[] }[] }
const layers: Layer[] = []

function chunked(geos: THREE.BufferGeometry[], mats: THREE.Material[], sd: { data: Float32Array; keys: Uint32Array }, tile: number, bits: number, fade: number[]) {
  const C = 1 << bits, shift = 2 * (10 - bits), group = new THREE.Group()
  const compact = (v: number) => {
    let r = 0
    for (let i = 0; i < bits; i++) r |= ((v >> (2 * i)) & 1) << i
    return r
  }
  const layer: Layer = { tile, reach: fade[1] + fade[2] / 2, inner: fade[3] - 3.5, half: (tile / C) * Math.SQRT1_2, chunks: [] }
  if (2 * layer.reach > tile + 1e-6) throw new Error(`grass tile ${tile} is under twice its reach ${layer.reach}`)
  let start = 0
  for (let m = 0; m < C * C; m++) {
    let end = start
    while (end < sd.keys.length && sd.keys[end] >>> shift === m) end++
    if (end === start) continue
    const chunk = { x: ((compact(m) + 0.5) / C) * tile, z: ((compact(m >> 1) + 0.5) / C) * tile, meshes: [] as THREE.Mesh[] }
    const seed = new THREE.InstancedBufferAttribute(sd.data.slice(start * 4, end * 4), 4)
    geos.forEach((base, i) => {
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', base.getAttribute('position'))
      g.setIndex(base.getIndex())
      g.setAttribute('seed', seed)
      g.instanceCount = end - start
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), layer.half + 1.2)
      const mesh = new THREE.Mesh(g, mats[i])
      mesh.userData.noShadow = true
      mesh.matrixAutoUpdate = false
      chunk.meshes.push(mesh)
      group.add(mesh)
    })
    layer.chunks.push(chunk)
    start = end
  }
  layers.push(layer)
  return group
}

/** Each frame, with the eye in the town's frame: lay each chunk's bounds where its blades are. */
export function updateMeadow(eye: THREE.Vector3) {
  for (const l of layers)
    for (const c of l.chunks) {
      const x = c.x + Math.round((eye.x - c.x) / l.tile) * l.tile, z = c.z + Math.round((eye.z - c.z) / l.tile) * l.tile
      const d = Math.hypot(x - eye.x, z - eye.z)
      const on = d - l.half < l.reach && d + l.half > l.inner && Math.hypot(x, z) - l.half < DOME.r
      for (const m of c.meshes) {
        m.visible = on
        if (on) {
          // (on the hills, the ground under a chunk isn't level: so much more room)
          const b = m.geometry.boundingSphere!
          b.center.set(x, -(x * x + z * z) / (2 * VESK.radius) + domeRelief(x, z) + 0.3, z)
          b.radius = l.half + (outsideTown(x, z) > -l.half ? 3.5 : 1.2)
        }
      }
    }
}

const uniformsOf = (tile: number, fade: number[], more: Record<string, THREE.IUniform> = {}) => ({
  ...airUniforms,
  ...shadowUniforms,
  uSun: baseLight.uSun,
  uSunI: baseLight.uSunI,
  uTile: { value: new THREE.Vector2(tile, 0) },
  uFade: { value: new THREE.Vector4(...fade) },
  ...more,
})

const FRAG_TOP = /* glsl */ `
  ${LOGDEPTH_FRAG_PARS}
  ${AIR_GLSL}
  ${SHADOW_GLSL}
  uniform vec3 uSun;
  uniform float uSunI;
  // how much sun reaches a camera-relative point (shadow, and the sun being up at all)
  float sunAt(vec3 p, vec3 up) {
    float s = uSunI * smoothstep(-0.03, 0.08, dot(up, uSun));
    return s > 0.0 ? s * sunShadow(p, up) : 0.0;
  }
`

/** One layer of grass. tile: the side of the square it's laid in. fade: [from, to, raggedness, inner edge].
 *  size: [half width, height, how much wider with distance]. */
export function createGrass({ count, tile, segs, fade, size, seed, bits }: { count: number; tile: number; segs: number; fade: number[]; size: number[]; seed: number; bits: number }) {
  const pos: number[] = [], index: number[] = []
  for (let j = 0; j < segs; j++) pos.push(-1, j / segs, 0, 1, j / segs, 0)
  pos.push(0, 1, 0)
  for (let j = 0; j < segs - 1; j++) {
    const a = j * 2
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  const a = (segs - 1) * 2
  index.push(a, a + 1, a + 2)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: uniformsOf(tile, fade, { uSize: { value: new THREE.Vector3(size[0], size[1], size[2]) } }),
    vertexShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uSize;
      varying float vT;
      varying vec3 vTip, vRoot, vPos, vUp;
      varying float vGust, vCloud, vSun;
      ${SHADOW_GLSL}
      uniform vec3 uSun;
      uniform float uSunI;
      float sunAt(vec3 p, vec3 up) {
        float s = uSunI * smoothstep(-0.03, 0.08, dot(up, uSun));
        return s > 0.0 ? s * sunShadow(p, up) : 0.0;
      }
      void main() {
        ${PLACE}
        vCloud = cloudShade(gW);
        ${LEAN}
        float gGrow = smoothstep(0.35, 0.6, gKind.a) * (1.0 - gKind.r) * (1.0 - gKind.g);
        float gH = uSize.y * (0.5 + 0.8 * seed.w * seed.w + 0.25 * seed.z) * gGrow * gKeep * (0.75 + 0.6 * meadowAt(gW).a);
        float gWd = uSize.x * (0.7 + 0.6 * seed.z) * (1.0 + gDist * uSize.z) * step(0.001, gH);
        float gT = position.y;
        // (its width is turned mostly square to the eye: a blade is never seen edge-on)
        vec2 gToEye = normalize(uEye.xz - gW + 1e-4), gSq = vec2(-gToEye.y, gToEye.x);
        vec2 gAcross = normalize(mix(gOwn * sign(dot(gOwn, gSq) + 1e-4), gSq, 0.6));
        vec3 transformed = vec3(gW.x, gY - 0.03, gW.y);
        transformed.xz += gLean * gT * gT * gH + gAcross * position.x * gWd * pow(1.0 - gT, 0.7);
        transformed.y += gH * gT * (1.0 - 0.3 * gLL * gLL * gT);
        vec3 gRoot, gTip;
        meadow(gW, gRoot, gTip);
        gTip *= 0.8 + 0.4 * seed.w;
        gTip = mix(gTip, uG3 * 1.05, step(0.94, seed.z) * 0.7);
        vT = gT;
        vTip = gTip;
        vRoot = gRoot;
        vGust = gGust;
        vec4 w = modelMatrix * vec4(transformed, 1.0);
        vPos = w.xyz;
        vUp = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
        // its sunlight, at each of its few corners (a blade's a few pixels wide: the shadow's edge across it is lost)
        vSun = sunAt(vPos, vUp) * vCloud;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${FRAG_TOP}
      varying float vT;
      varying vec3 vTip, vRoot, vPos, vUp;
      varying float vGust, vCloud, vSun;
      void main() {
        float gSh = vSun;
        vec3 gAlb = mix(vRoot, vTip, smoothstep(0.0, 0.85, vT));
        vec3 gV = normalize(-vPos);
        // against the sun a blade is lit through
        float gBack = pow(max(dot(-gV, uSun), 0.0), 2.0);
        vec3 gC = domeLit(gAlb, gSh * (0.5 + 0.5 * vT), 0.3 + 0.7 * vT);
        gC += gAlb * uSunTint * 3.4 * vec3(0.85, 1.0, 0.3) * gBack * gSh * vT * 0.3;
        gC += uSunTint * 3.4 * 0.07 * gSh * vGust * vT * vT;
        gl_FragColor = vec4(air(gC, vPos, uSun), 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
  return chunked([g], [m], seeds(count, seed), tile, bits, fade)
}

// How a flower's head is shaped, by how many petals it has. r: 0 at its middle, 1 at its edge. eye: 1 in its heart.
const HEAD = /* glsl */ `
  float fN = vKind.x, fRad = length(vC), fAng = atan(vC.y, vC.x), fR, fEye = 0.0, fTone = 0.0;
  if (fN < 1.5) {
    // a tuft: several small florets
    fR = 2.0;
    for (int i = 0; i < 6; i++) { float fi = float(i); vec2 h = fract(sin(vec2(fi * 12.9898 + vKind.y * 91.7, fi * 78.233 + vKind.y * 47.3)) * 43758.5453); float r = length(vC - (h - 0.5) * 1.1) / 0.42; if (r < fR) { fR = r; fTone = h.x * 2.0 - 1.0; } }
  } else {
    float turn = fAng / 6.2832 * fN + vKind.y, k = abs(fract(turn) - 0.5) * 2.0;
    float L = fN > 9.5 ? 0.78 + 0.2 * fract(sin(floor(turn) * 91.3 + vKind.y * 7.0) * 437.5) : 0.72 + 0.26 * sqrt(1.0 - k * k);
    float wide = fN > 9.5 ? 0.7 * sin(3.1416 * clamp(fRad / L, 0.0, 1.0)) + 0.1 : 2.0;
    fR = max(fRad / L, k / wide);
    fTone = k * 2.0 - 1.0;
    fEye = step(fRad, fN > 9.5 ? 0.3 : 0.2);
    if (fEye > 0.5) fR = fRad;
  }
`
const FLOWER = /* glsl */ `
  // which flower grows here, and whether one does: kinds keep to their own drifts
  float fZone = aNoise(gW * 0.045 + 70.0), fPick = fract(seed.z * 7.13 + seed.w * 3.7);
  float fKind = fZone < 0.34 ? (fPick < 0.7 ? 0.0 : 3.0) : fZone < 0.52 ? (fPick < 0.75 ? 1.0 : 2.0) : fZone < 0.7 ? (fPick < 0.65 ? 2.0 : 4.0) : (fPick < 0.6 ? 3.0 : 1.0);
  float fThere = step(seed.w, min(1.0, gKind.b * 1.15)) * smoothstep(0.2, 0.5, gKind.a + gKind.b * 0.5) * (1.0 - gKind.r) * (1.0 - gKind.g) * gKeep;
  float fTall = (fKind < 0.5 ? 0.46 : fKind < 1.5 ? 0.42 : fKind < 2.5 ? 0.34 : fKind < 3.5 ? 0.3 : 0.38) * (0.75 + 0.5 * seed.z) * fThere;
  vec3 fTop = vec3(gW.x, gY, gW.y);
  fTop.xz += gLean * 0.42 * fTall;
  fTop.y += fTall * (1.0 - 0.12 * gLL * gLL);
`

/** Flowers: stems and heads, in the same tiling as the grass. */
export function createFlowers({ count, tile, fade, seed, bits }: { count: number; tile: number; fade: number[]; seed: number; bits: number }) {
  const sg = new THREE.BufferGeometry()
  sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0.5, 0, 1, 0.5, 0, 0, 1, 0], 3))
  sg.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
  const stemM = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: uniformsOf(tile, fade),
    vertexShader: /* glsl */ `
      ${COMMON}
      varying vec3 vPos, vUp;
      varying float vT;
      void main() {
        ${PLACE}
        ${LEAN}
        ${FLOWER}
        vec2 fToEye = normalize(uEye.xz - gW + 1e-4), fSq = vec2(-fToEye.y, fToEye.x);
        float fT = position.y;
        vec3 transformed = vec3(gW.x, gY - 0.02, gW.y);
        transformed.xz += gLean * 0.42 * fTall * fT * fT + fSq * position.x * 0.007 * step(0.001, fTall);
        transformed.y += fTall * (1.0 - 0.12 * gLL * gLL) * fT;
        vT = fT;
        vec4 w = modelMatrix * vec4(transformed, 1.0);
        vPos = w.xyz;
        vUp = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${FRAG_TOP}
      varying vec3 vPos, vUp;
      varying float vT;
      void main() {
        gl_FragColor = vec4(air(domeLit(uG4 * (0.55 + 0.5 * vT), sunAt(vPos, vUp) * (0.5 + 0.5 * vT), 0.4 + 0.6 * vT), vPos, uSun), 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
  const hg = new THREE.BufferGeometry()
  hg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  hg.setIndex([0, 1, 2, 0, 2, 3])
  const headM = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: uniformsOf(tile, fade, { uPetal: { value: ['#e8452f', '#3f6fe6', '#fff6e4', '#f7cf2a', '#f09ac8'].map(c => new THREE.Color(c)) } }),
    vertexShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uPetal[5];
      varying vec2 vC;
      flat varying vec3 vKind;
      varying vec3 vCol, vPos, vUp;
      varying float vCloud;
      void main() {
        ${PLACE}
        vCloud = cloudShade(gW);
        ${LEAN}
        ${FLOWER}
        float fSize = (fKind < 0.5 ? 0.085 : fKind < 1.5 ? 0.06 : fKind < 2.5 ? 0.055 : fKind < 3.5 ? 0.04 : 0.07) * (0.8 + 0.4 * seed.w) * step(0.001, fTall);
        vC = position.xy;
        vKind = vec3(fKind < 0.5 ? 4.0 : fKind < 1.5 ? 8.0 : fKind < 2.5 ? 13.0 : fKind < 3.5 ? 5.0 : 1.0, seed.z, fSize);
        vCol = uPetal[int(fKind)] * (0.82 + 0.36 * seed.w);
        vec4 w = modelMatrix * vec4(fTop, 1.0);
        vPos = w.xyz;
        vUp = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
        // (a head is a square laid out toward the eye, once its stem has put it where it stands)
        vec4 mv = viewMatrix * w;
        mv.xy += position.xy * fSize;
        gl_Position = projectionMatrix * mv;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${FRAG_TOP}
      varying vec2 vC;
      flat varying vec3 vKind;
      varying vec3 vCol, vPos, vUp;
      varying float vCloud;
      void main() {
        ${HEAD}
        float fAA = fwidth(fR) + 1e-4, fA = 1.0 - smoothstep(1.0 - fAA, 1.0 + fAA, fR);
        if (fA < 0.5) discard;
        vec3 fAlb = vCol * (1.0 + 0.16 * fTone);
        fAlb = mix(fAlb, fN > 9.5 ? vec3(0.9, 0.5, 0.03) : fN > 6.5 ? vec3(0.03, 0.03, 0.2) : fN > 4.5 ? vec3(0.75, 0.38, 0.02) : vec3(0.02, 0.015, 0.03), fEye);
        vec3 fV = normalize(-vPos);
        float sh = sunAt(vPos, vUp) * vCloud;
        vec3 fC = domeLit(fAlb, sh, 1.0) + fAlb * uSunTint * 3.4 * 0.5 * pow(max(dot(-fV, uSun), 0.0), 2.0) * sh;
        gl_FragColor = vec4(air(fC, vPos, uSun), 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
  return chunked([sg, hg], [stemM, headM], seeds(count, seed), tile, bits, fade)
}

// The lot: grass in two rings (thick and fine near, coarser out to 50 m), and the flowers. Small Magic's near grass's
// density and its fades; its tiles a little wider (see chunked); the far grass and the flowers thinner, for the frame.
export function buildMeadow(parent: THREE.Object3D) {
  const group = new THREE.Group()
  group.add(
    createGrass({ count: 300000, tile: 30, segs: 3, fade: [8.5, 12.5, 4, -100], size: [0.016, 0.42, 0.012], seed: 11, bits: 2 }),
    createGrass({ count: 320000, tile: 118, segs: 2, fade: [34, 52, 14, 8], size: [0.04, 0.46, 0.028], seed: 23, bits: 3 }),
    createFlowers({ count: 72000, tile: 92, fade: [32, 42, 8, -100], seed: 37, bits: 2 }),
  )
  parent.add(group)
  return group
}
