import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { Builder, LOOK, baseLight } from '../render/lit'
import { SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import type { Disc } from '../base/cistern'
import { AIR_GLSL, airUniforms } from './air'

// The dome's trees. Ported from Small Magic v2.2.1 (src/paint.js, src/meadow/world.js, src/shape.js): MIT, Copyright
// (c) 2026 Patch, see LICENSES/small-magic.txt.
//
// A crown is painted, not modelled: a few thousand touches of a brush ("dabs"), each a small square that faces the eye
// with a handful of leaves drawn in it, laid over a dome of boughs. Each touch knows which way out of the crown it
// faces, and is lit by that, not by its own flat face, so the tree is shaded as the round thing it is. The trunk and
// boughs are tubes of bark in the town's one mesh. In the town's frame throughout: y up, the ground at -drop.
//
// For the frame: the dabs are cut into cells of the town, each its own draw, so the cells out of sight are left out;
// a dab's sunlight (its shadow) is looked up once at its middle, in the vertex shader; and the sun's shadow pass draws
// a stand-in of the crowns (their masses and one leaf in three, larger), not every leaf.

const TAU = Math.PI * 2
const C = (hex: string) => new THREE.Color(hex)
const GREEN = ['#0f4a3a', '#1f7a3c', '#4fa83a', '#9fd040', '#e2e85a'].map(C)
const WARM = ['#1f5236', '#3c8a3a', '#84b838', '#cfd844', '#f6ec6a'].map(C)
const FAR = ['#134a3c', '#256e40', '#4f983e', '#93c446', '#d8e060'].map(C)
const PINE = ['#062a30', '#0d4038', '#1b5c40', '#3c8448', '#86b050'].map(C)
const GOLD = C('#f4d84a')
const BARK = '#7d5038'
/** What grows at a spot: a round tree, a pine, a bush, or a round tree of the woods (fewer, larger touches). */
export const TREE = { round: 0, pine: 1, bush: 2, woods: 3 }
const CELL = 96 // the side of a cell, m
// (the leaves' tones are set for a sun about here: high, from the south-west)
const SUN = new THREE.Vector3(-0.45, 0.8, 0.4).normalize()

/** A tube along a smooth curve through `points`. radius(t), t 0 to 1 along it. (Open at its ends: a trunk's foot is in
 *  the ground and its top in the crown, a bough starts in the trunk and ends in its leaves.) */
function roll(points: THREE.Vector3[], radius: (t: number) => number, around = 7, every = 0.8) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal'), len = curve.getLength()
  const n = Math.max(2, Math.round(len / every)), stops: number[] = []
  for (let i = 0; i <= n; i++) stops.push(i / n)
  const pos: number[] = [], index: number[] = [], p = new THREE.Vector3(), t = new THREE.Vector3(), nrm = new THREE.Vector3(0, 1, 0), b = new THREE.Vector3()
  curve.getTangentAt(0, t)
  if (Math.abs(t.y) > 0.9) nrm.set(1, 0, 0)
  for (const u of stops) {
    curve.getPointAt(u, p)
    curve.getTangentAt(u, t)
    nrm.addScaledVector(t, -nrm.dot(t)).normalize()
    b.crossVectors(t, nrm)
    const r = radius(u)
    for (let k = 0; k < around; k++) {
      const a = (k / around) * TAU, c = Math.cos(a) * r, d = Math.sin(a) * r
      pos.push(p.x + nrm.x * c + b.x * d, p.y + nrm.y * c + b.y * d, p.z + nrm.z * c + b.z * d)
    }
  }
  for (let i = 0; i < stops.length - 1; i++)
    for (let k = 0; k < around; k++) {
      const k1 = (k + 1) % around, a = i * around + k, a1 = i * around + k1, c = (i + 1) * around + k, c1 = (i + 1) * around + k1
      index.push(a, a1, c, a1, c1, c)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

// what one touch of the brush carries
const COLS = { offset: 3, crown: 3, dabC: 4, dabS: 2, dabB: 4 } as const
type Key = keyof typeof COLS
class Dabs {
  data: Record<Key, number[]> = { offset: [], crown: [], dabC: [], dabS: [], dabB: [] }
  n = 0
  /** At (x, y, z); w, h: half its width and height; kind 0 leaves, 1 a spray of needles, 2 a soft mass; normal: which way out of its crown
   *  it faces; inner: 0 deep in the crown to 1 at its surface; sway: how much the wind moves it. */
  add(x: number, y: number, z: number, o: { w: number; h?: number; turn: number; seed: number; kind: number; colour: THREE.Color; normal: THREE.Vector3; inner: number; sway: number }) {
    const d = this.data
    d.offset.push(x, y, z)
    d.crown.push(o.normal.x, o.normal.y, o.normal.z)
    d.dabC.push(o.colour.r, o.colour.g, o.colour.b, o.inner)
    d.dabS.push(o.w, o.h ?? o.w)
    d.dabB.push(o.turn, Math.min(o.seed, 0.999), o.kind, o.sway)
    this.n++
  }
  geometry(scale = 1) {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    for (const k of Object.keys(COLS) as Key[]) {
      const a = new Float32Array(this.data[k])
      if (k === 'dabS' && scale !== 1) for (let i = 0; i < a.length; i++) a[i] *= scale
      g.setAttribute(k, new THREE.InstancedBufferAttribute(a, COLS[k]))
    }
    g.instanceCount = this.n
    // (bounds in the town's frame, for culling)
    const o = this.data.offset, box = new THREE.Box3()
    for (let i = 0; i < o.length; i += 3) box.expandByPoint(new THREE.Vector3(o[i], o[i + 1], o[i + 2]))
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    g.boundingSphere.radius += 2
    return g
  }
}

const DAB_PARS = /* glsl */ `
  attribute vec3 offset, crown;
  attribute vec4 dabC, dabB;
  attribute vec2 dabS;
  varying vec2 vC;
  flat varying vec4 vDab;
`
// where the touch is this moment: its bough moves in the wind, and it stirs on the bough
const DAB_VERTEX = /* glsl */ `
  vec3 transformed = offset;
  float dSeed = fract(dabB.y);
  float dGust = aNoise(offset.xz * 0.05 - uWind.xy * uNow * 0.85);
  transformed.xz += uWind.xy * uWind.z * dabB.w * (0.05 + 0.28 * dGust * dGust) * (0.6 + 0.4 * sin(uNow * 1.3 + offset.y * 0.7 + dSeed * 6.0));
  transformed.y += dabB.w * 0.03 * sin(uNow * 2.1 + dSeed * 40.0) * uWind.z;
`
// laid out square to the eye (whichever eye: the sun's too, for its shadow), turned by its own turn
const DAB_PROJECT = /* glsl */ `
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  {
    float a = dabB.x + dabB.w * 0.16 * sin(uNow * 1.7 + dSeed * 30.0) * uWind.z;
    // (upright in the town, not on the screen)
    vec2 dUp = (viewMatrix * vec4(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0), 0.0)).xy;
    if (dot(dUp, dUp) > 1e-4) a += atan(-dUp.x, dUp.y);
    vec2 o = position.xy * dabS;
    mvPosition.xy += vec2(cos(a) * o.x - sin(a) * o.y, sin(a) * o.x + cos(a) * o.y);
    vC = position.xy;
    vDab = dabB;
  }
  gl_Position = projectionMatrix * mvPosition;
`
// The shape of a touch. r: 0 at the middle of the nearest leaf in it, 1 at that leaf's edge. tone: how much paint was
// on the brush for that leaf, -1 to 1.
const DAB_SHAPE = /* glsl */ `
  vec2 dP = vC; float dSeed = fract(vDab.y), dK = vDab.z, dR = 2.0, dTone = 0.0;
  // (a touch only a few pixels across: its leaves or needles are finer than a pixel, so it's a ragged blot, and costs
  // a tenth as much: most of the woods are this far off)
  float dPx = max(fwidth(vC.x), fwidth(vC.y));
  if (dK < 1.5 && dPx > uDabLod) {
    float ang = atan(dP.y, dP.x);
    dR = length(dP) * (1.25 + 0.22 * sin(ang * 5.0 + dSeed * 40.0) + 0.12 * sin(ang * 3.0 + dSeed * 91.0));
    dTone = dSeed * 2.0 - 1.0;
  } else if (dK < 0.5) {
    // leaves: four or five, each pointed at both ends and a little bent
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      if (fi > 3.5 + dSeed * 1.5) break;
      vec3 h = fract(sin(vec3(fi * 12.9898 + dSeed * 91.7, fi * 78.233 + dSeed * 47.3, fi * 37.719 + dSeed * 13.1)) * 43758.5453);
      vec2 q = dP - (h.xy - 0.5) * 1.05;
      float a = (h.z - 0.5) * 1.9, ca = cos(a), sa = sin(a);
      q = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);
      float s = 0.3 + 0.16 * h.x, y = q.y / s;
      float r = abs(y) < 1.0 ? abs(q.x + 0.1 * s * sin(y * 2.5 + h.y * 9.0)) / (s * 0.5 * pow(max(1.0 - y * y, 0.0), 0.7) + 0.004) : 2.0;
      if (r < dR) { dR = r; dTone = h.z * 2.0 - 1.0; }
    }
  } else if (dK < 1.5) {
    // a spray of needles: they fan from the twig, which runs up the middle
    for (int i = 0; i < 9; i++) {
      float fi = float(i), side = mod(fi, 2.0) * 2.0 - 1.0, at = -0.85 + fi * 0.2;
      vec2 h = fract(sin(vec2(fi * 12.9898 + dSeed * 91.7, fi * 78.233 + dSeed * 47.3)) * 43758.5453);
      vec2 dir = normalize(vec2(side * (0.75 + 0.3 * h.x), -0.55 - 0.3 * h.y));
      vec2 q = dP - vec2(0.0, at);
      float al = dot(q, dir), len = 0.62 + 0.25 * h.x;
      float r = (al > 0.0 && al < len) ? abs(dot(q, vec2(-dir.y, dir.x))) / (0.085 * (1.0 - al / len) + 0.02) : 2.0;
      if (r < dR) { dR = r; dTone = h.y * 2.0 - 1.0; }
    }
    dR = min(dR, abs(dP.x) / 0.05 + step(0.9, abs(dP.y)) * 2.0);
  } else {
    // a soft ragged mass
    float ang = atan(dP.y, dP.x);
    dR = length(dP) * (1.0 + 0.14 * sin(ang * 3.0 + dSeed * 40.0) + 0.08 * sin(ang * 5.0 + dSeed * 91.0));
  }
`

// (past this many of a touch's widths a pixel, it's drawn as a blot: see DAB_SHAPE)
export const dabLod = { value: 0.16 }
const uniforms = () => ({ ...airUniforms, ...shadowUniforms, uSun: baseLight.uSun, uSunI: baseLight.uSunI, uDabLod: dabLod })

const leafMaterial = () =>
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      ${AIR_GLSL}
      ${SHADOW_GLSL}
      uniform vec3 uSun;
      uniform float uSunI;
      ${DAB_PARS}
      flat varying vec3 vN;
      flat varying vec4 vCol;
      flat varying float vSh;
      flat varying vec3 vUp;
      varying vec3 vPos;
      void main() {
        ${DAB_VERTEX}
        vec3 w = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vN = normalize(mat3(modelMatrix) * crown);
        vCol = dabC;
        // its sunlight, at its middle: a bough in another's shadow is darker (never black: light comes through)
        vec3 up = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
        vUp = up;
        float s = uSunI * smoothstep(-0.03, 0.08, dot(up, uSun));
        vSh = s > 0.0 ? s * mix(0.45, 1.0, sunShadow(w, uSun)) * cloudShade(offset.xz) : 0.0;
        ${DAB_PROJECT}
        vPos = transpose(mat3(viewMatrix)) * mvPosition.xyz; // (the camera is at the origin: the view is a turn)
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      ${AIR_GLSL}
      uniform vec3 uSun;
      uniform float uDabLod;
      varying vec2 vC;
      flat varying vec4 vDab;
      flat varying vec3 vN;
      flat varying vec4 vCol;
      flat varying float vSh;
      flat varying vec3 vUp;
      varying vec3 vPos;
      void main() {
        ${DAB_SHAPE}
        float dAA = fwidth(dR) + 1e-4, dA = 1.0 - smoothstep(1.0 - dAA, 1.0 + dAA, dR);
        if (dA < 0.5) discard;
        vec3 dV = normalize(-vPos);
        // lit as the round crown it's part of; deep inside it's darker still
        float dL = smoothstep(-0.45, 0.7, dot(vN, uSun)) * vSh * (0.35 + 0.65 * vCol.a);
        vec3 dAlb = vCol.rgb * (1.0 + 0.2 * dTone);
        vec3 dC = domeLit(dAlb, dL, (0.3 + 0.7 * (dot(vN, vUp) * 0.5 + 0.5)) * vCol.a);
        // against the sun, the leaves at a crown's edge are lit through
        dC += dAlb * uSunTint * 3.4 * vec3(1.0, 0.92, 0.3) * pow(max(dot(-dV, uSun), 0.0), 3.0) * vCol.a * vCol.a * 0.9 * vSh;
        gl_FragColor = vec4(air(dC, vPos, uSun), 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })

// what the sun's shadow pass draws for the crowns
const castMaterial = () =>
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    colorWrite: false,
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      ${AIR_GLSL}
      ${DAB_PARS}
      void main() {
        ${DAB_VERTEX}
        ${DAB_PROJECT}
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      varying vec2 vC;
      flat varying vec4 vDab;
      void main() {
        // (in the shadow every touch is a soft ragged blot: the leaves in it are finer than the shadow map's texels)
        float ang = atan(vC.y, vC.x), dSeed = fract(vDab.y);
        if (length(vC) * (1.0 + 0.14 * sin(ang * 3.0 + dSeed * 40.0)) > 0.9) discard;
        ${LOGDEPTH_FRAG}
      }`,
  })

/** The trees at `spots` ([x, z, size, kind?] in the town's frame; kind a TREE, round if left out): crowns into `parent`, trunks and boughs into `hull`, their
 *  trunks' discs into `discs`. Returns the shadow stand-in (for shadows.addGround) and how to place it. */
export function buildTrees(parent: THREE.Object3D, hull: Builder, spots: number[][], discs: Disc[], ground: (x: number, z: number) => number) {
  let seed = 7
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  // each cell's crowns three times: every leaf, for near; its masses with one leaf in two, larger, for further off; and
  // its masses with one leaf in four, larger still, for the sun's shadow pass
  const cells = new Map<string, { near: Dabs; far: Dabs; cast: Dabs }>()
  const tmp = new THREE.Color(), nrm = new THREE.Vector3(), d = new THREE.Vector3()
  let dabs!: { near: Dabs; far: Dabs; cast: Dabs }
  const ramp = (pal: THREE.Color[], t: number) => {
    t = Math.min(0.999, Math.max(0, t)) * 4
    const i = Math.floor(t)
    return tmp.copy(pal[i]).lerp(pal[i + 1], t - i)
  }
  let leaves = 0
  const both = (x: number, y: number, z: number, o: Parameters<Dabs['add']>[3]) => {
    dabs.near.add(x, y, z, o)
    const mass = o.kind === 2, k = leaves++
    if (mass || k % 2 === 0) dabs.far.add(x, y, z, { ...o, w: o.w * (mass ? 1 : 1.38), h: (o.h ?? o.w) * (mass ? 1 : 1.38) })
    if (mass || k % 4 === 0) dabs.cast.add(x, y, z, { ...o, w: o.w * (mass ? 0.95 : 1.7), h: (o.h ?? o.w) * (mass ? 0.95 : 1.7) })
  }
  // a bough of leaves: a dark mass, and touches of leaves all over it and loosely round its edge
  // (`shell`: only the touches near its surface, for trees seen from off: those deep in it are hidden by those over them)
  const clump = (c: THREE.Vector3, r: number, pal: THREE.Color[], mid: THREE.Vector3, leaf = 0.34, dens = 38, squash = 0.8, sway = 0.6, shell = false) => {
    nrm.copy(c).sub(mid).normalize()
    // (the mass stays inside its leaves, and only a shade darker than the leaves deep in the crown: seen close it was
    // a black hole in the tree)
    both(c.x, c.y - r * 0.08, c.z, { w: r * 0.74, h: r * 0.68 * squash, turn: R() * TAU, seed: R(), kind: 2, colour: ramp(pal, 0.2 + 0.1 * R()).clone(), normal: nrm.clone(), inner: 0.55, sway })
    const n = Math.round(dens * r * r)
    for (let i = 0; i < n * 1.3; i++) {
      const edge = i >= n, u = R() * 2 - 1, a = R() * TAU, s = Math.sqrt(1 - u * u), k = edge ? 0.95 + 0.32 * R() : 0.4 + 0.6 * Math.cbrt(R())
      if (shell && k < 0.75) continue
      const px = c.x + Math.cos(a) * s * r * k, py = c.y + u * r * squash * k, pz = c.z + Math.sin(a) * s * r * k
      // (which way out of the crown it faces: half from the bough it's on, half from the whole tree)
      nrm.set(Math.cos(a) * s, u, Math.sin(a) * s).multiplyScalar(0.55).add(d.set(px - mid.x, py - mid.y, pz - mid.z).normalize().multiplyScalar(0.75)).normalize()
      // (its own green: lighter the more it faces the sky and the sun, with a little chance in it)
      const tone = 0.2 + 0.5 * (nrm.dot(SUN) * 0.5 + 0.5) + 0.22 * (nrm.y * 0.5 + 0.5) + 0.2 * (R() - 0.5) + (edge ? 0.05 : 0)
      ramp(pal, tone)
      if (tone > 0.7 && R() < 0.12) tmp.lerp(GOLD, 0.5)
      tmp.offsetHSL((R() - 0.5) * 0.025, 0, (R() - 0.5) * 0.04)
      const w = leaf * (0.75 + 0.6 * R()) * (edge ? 0.8 : 1)
      both(px, py, pz, { w, turn: R() * TAU, seed: R(), kind: 0, colour: tmp.clone(), normal: nrm.clone(), inner: edge ? 1 : 0.45 + 0.55 * Math.min(1, k), sway })
    }
  }
  const m = new THREE.Matrix4()
  // bark: a tube in the town's one mesh (its own coordinates about its foot, so the bark's pattern stays on it)
  const bark = (g: THREE.BufferGeometry, at: THREE.Vector3) => hull.piece(LOOK.bark, BARK, g.translate(-at.x, -at.y, -at.z), m.makeTranslation(at.x, at.y, at.z))
  // a round tree: a trunk that forks, boughs out to its crown, and the crown a dome of boughs of leaves. (Of the woods:
  // fewer boughs, in fewer and larger touches.)
  const tree = (x: number, z: number, size: number, woods: boolean) => {
    // (a tree of the woods is lower-crowned, and broader for its height: crowded, it reaches out rather than up)
    const h = woods ? 5 + 4.4 * size : 5.5 + 4.2 * size, spread = woods ? 2.8 + 2.6 * size : 2.2 + 2.3 * size, lean = (R() - 0.5) * 0.8
    const pal = woods ? (R() < 0.6 ? FAR : R() < 0.5 ? GREEN : WARM) : R() < 0.5 ? GREEN : WARM
    const y0 = ground(x, z) - 0.25, r0 = 0.1 + h * 0.034, f0 = woods ? 0.34 : 0.42, f1 = woods ? 0.56 : 0.66
    const fork = V(x + lean * 0.4 + (R() - 0.5) * 0.4, y0 + h * f0, z + (R() - 0.5) * 0.4), top = V(x + lean, y0 + h * f1, z + (R() - 0.5) * 0.5), mid = V(x + lean, y0 + h * f1, z)
    const foot = V(x, y0, z)
    bark(roll([foot.clone(), V(x + lean * 0.1 + (R() - 0.5) * 0.3, y0 + h * 0.2, z + (R() - 0.5) * 0.3), fork, top], t => r0 * (1.3 - 0.95 * t) * (1 + (0.9 * Math.max(0, 0.1 - t)) / 0.1), woods ? 6 : 8, woods ? 1.2 : 0.7), foot)
    discs.push({ x, z, r: r0 + 0.25, y0: y0 - 1, y1: y0 + h })
    const leaf = woods ? 0.62 : 0.34, dens = woods ? 11 : 38
    clump(top.clone().add(V(0, spread * 0.55, 0)), spread * 0.52, pal, mid, leaf, dens, 0.8, 0.6, woods)
    for (let i = 0; i < (woods ? 1 : 3); i++) clump(top.clone().add(V((R() - 0.5) * spread * 0.9, spread * (0.5 + 0.3 * R()), (R() - 0.5) * spread * 0.9)), spread * 0.36, pal, mid, leaf, dens, 0.8, 0.6, woods)
    const boughs = woods ? 5 : 7
    for (let i = 0; i < boughs; i++) {
      const a = (i / boughs) * TAU + R() * 0.6, out = spread * (0.62 + 0.22 * R())
      const end = V(mid.x + Math.cos(a) * out, mid.y + (R() - 0.25) * spread * 0.4, mid.z + Math.sin(a) * out)
      const from = fork.clone().lerp(top, R() * 0.7)
      if (!woods) bark(roll([from, from.clone().lerp(end, 0.55).add(V(0, 0.2 * out, 0)), end], t => r0 * (0.42 - 0.34 * t), 5, 1.2), from.clone())
      clump(end, spread * (woods ? 0.46 : 0.4 + 0.12 * R()), pal, mid, leaf, dens, 0.8, 0.6, woods)
    }
  }
  // a pine: a tall dark stem, tiers of boughs that droop and lift at their ends
  const pine = (x: number, z: number, h: number) => {
    const y0 = ground(x, z) - 0.25, r0 = 0.16 + h * 0.016, foot = V(x, y0, z)
    bark(roll([foot.clone(), V(x + (R() - 0.5) * 0.3, y0 + h * 0.5, z + (R() - 0.5) * 0.3), V(x, y0 + h * 0.98, z)], t => r0 * (1.25 - 1.1 * t) * (1 + (0.7 * Math.max(0, 0.08 - t)) / 0.08), 6, 1.2), foot)
    discs.push({ x, z, r: r0 + 0.25, y0: y0 - 1, y1: y0 + h })
    const tiers = Math.round(h * 0.8), from = 0.2
    for (let k = 0; k < tiers; k++) {
      const t = k / (tiers - 1), y = y0 + h * (from + (1 - from) * t), reach = (1 - t) ** 0.85 * h * 0.3 + 0.5, arms = 6 + Math.floor(R() * 2)
      for (let j = 0; j < arms; j++) {
        const a = (j / arms) * TAU + k * 0.9 + R() * 0.5, dx = Math.cos(a), dz = Math.sin(a), len = reach * (0.75 + 0.4 * R()), steps = Math.max(3, Math.round(len / 0.5))
        for (let st = 1; st <= steps; st++) {
          const u = st / steps, out = len * u, droop = -len * 0.34 * Math.sin(u * 2.4) + len * 0.1 * u * u
          nrm.set(dx * 0.6, 0.75, dz * 0.6).normalize()
          const n = nrm.clone(), w = 0.66 * (1.05 - 0.4 * u) * (0.85 + 0.3 * R())
          // (the bough itself, under its needles: a dark flat mass, so a pine is a solid thing and not a haze of lines)
          if (st % 2 === 1) both(x + dx * out * 0.96, y + droop - 0.1, z + dz * out * 0.96, { w: w * 1.15, h: w * 0.42, turn: (R() - 0.5) * 0.3, seed: R(), kind: 2, colour: PINE[0].clone().lerp(PINE[1], 0.3 + 0.5 * u), normal: n, inner: 0.4 + 0.5 * u, sway: 0.3 + 0.5 * u })
          ramp(PINE, (0.25 + 0.55 * u + 0.25 * (R() - 0.5)) * (0.7 + 0.3 * (n.dot(SUN) * 0.5 + 0.5)))
          both(x + dx * out + (R() - 0.5) * 0.15, y + droop + (R() - 0.5) * 0.1, z + dz * out + (R() - 0.5) * 0.15, { w, h: w * 1.05, turn: (R() - 0.5) * 0.7, seed: R(), kind: 1, colour: tmp.clone(), normal: n, inner: 0.45 + 0.55 * u, sway: 0.3 + 0.5 * u })
        }
      }
    }
  }
  // a bush: a low heap of leaves
  const bush = (x: number, z: number, r: number) => {
    const y = ground(x, z), mid = V(x, y + r * 0.3, z), pal = R() < 0.4 ? WARM : GREEN
    clump(V(x, y + r * 0.5, z), r, pal, mid, 0.2, 90, 0.7)
    for (let i = 0; i < 2; i++) clump(V(x + (R() - 0.5) * r * 1.5, y + r * 0.34, z + (R() - 0.5) * r * 1.5), r * 0.62, pal, mid, 0.2, 90, 0.7)
  }
  for (const [x, z, size, kind = TREE.round] of spots) {
    // (the woods in cells of their own: they're mostly seen from further off than the town's trees)
    const key = `${kind === TREE.round ? 't' : 'w'}${Math.floor(x / CELL)},${Math.floor(z / CELL)}`
    if (!cells.has(key)) cells.set(key, { near: new Dabs(), far: new Dabs(), cast: new Dabs() })
    dabs = cells.get(key)!
    if (kind === TREE.pine) pine(x, z, size)
    else if (kind === TREE.bush) bush(x, z, size)
    else tree(x, z, size, kind === TREE.woods)
  }
  const group = new THREE.Group()
  const leaf = leafMaterial()
  const lods: { near: THREE.Mesh; far: THREE.Mesh; at: THREE.Vector3; r: number }[] = []
  for (const [key, c] of cells) {
    const [near, far] = [c.near, c.far].map(d => {
      const mesh = new THREE.Mesh(d.geometry(), leaf)
      mesh.userData.noShadow = true
      mesh.matrixAutoUpdate = false
      mesh.renderOrder = 1 // (after the other solid things: Apple's GPUs want what discards drawn last)
      mesh.userData.woods = key[0] === 'w'
      group.add(mesh)
      return mesh
    })
    const b = near.geometry.boundingSphere!
    lods.push({ near, far, at: b.center, r: b.radius })
  }
  parent.add(group)
  // the shadow stand-in: its own cells (each cascade draws only those it covers), in a group that's put where the town
  // is before each cascade
  const shadow = new THREE.Group(), castMat = castMaterial()
  shadow.matrixAutoUpdate = false
  for (const c of cells.values()) shadow.add(new THREE.Mesh(c.cast.geometry(), castMat))
  return {
    group,
    shadow,
    dabs: [...cells.values()].reduce((a, c) => a + c.near.n, 0) as number,
    /** Each frame, the eye in the town's frame: a cell's every leaf within 50 m of it, its lighter set beyond. */
    update(eye: THREE.Vector3) {
      for (const l of lods) {
        const near = l.at.distanceTo(eye) - l.r < 50
        l.near.visible = near
        l.far.visible = !near
      }
    },
    /** Before each shadow cascade: the stand-in goes where the town is. */
    castFor: () => {
      const e = parent.matrixWorld.elements
      shadow.visible = parent.visible && Math.hypot(e[12], e[13], e[14]) < 1200
      shadow.matrix.copy(parent.matrixWorld)
      shadow.updateMatrixWorld(true)
    },
  }
}
