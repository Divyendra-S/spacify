import * as THREE from 'three'
import type { Box, Disc } from '../base/cistern'

// The lie of the Isles (AGENTS.md "The Isles"): rocks of grass-topped stone afloat over a sea of cloud. The main isle
// is a village (round houses dug into its hills, a shrine in the square, a pond that spills off the edge); the others
// are its far scenery, and you can land on any of them. Everything is a function of a place (metres; x east, y up,
// z south): the ground you walk on, the meshes that show it, and the map the grass and flowers read (baked below).

export const rng = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (x: number, y: number) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v)
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1)
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv
}
export function fbm(x: number, y: number, oct = 4) {
  let t = 0, a = 0.5, n = 0
  for (let o = 0; o < oct; o++, a *= 0.5) (t += a * noise(x, y)), (n += a), (x = x * 2.03 + 17.1), (y = y * 2.03 + 5.7)
  return t / n
}
export const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

// ---- an isle: its outline (a radius by angle, tabled), its top, and how far its rock hangs down
export type Isle = { x: number; y: number; z: number; r: number; depth: number; seed: number; rim: Float32Array; main?: boolean; ruin?: 'arch' | 'temple'; falls?: number }
const RIM_N = 1024
function makeIsle(x: number, y: number, z: number, r: number, depth: number, seed: number, stretch = 0.12, extra: Partial<Isle> = {}): Isle {
  const rim = new Float32Array(RIM_N)
  for (let i = 0; i < RIM_N; i++) {
    const a = (i / RIM_N) * Math.PI * 2
    rim[i] = r * (1 + stretch * Math.cos(2 * (a - seed))) * (0.84 + 0.3 * fbm(seed * 13 + 2 + 1.9 * Math.cos(a), seed * 7 + 5 + 1.9 * Math.sin(a), 3))
  }
  return { x, y, z, r, depth, seed, rim, ...extra }
}
export function rimAt(isle: Isle, a: number) {
  const f = (((a / (Math.PI * 2)) % 1) + 1) % 1 * RIM_N, i = Math.floor(f), t = f - i
  return isle.rim[i % RIM_N] * (1 - t) + isle.rim[(i + 1) % RIM_N] * t
}

// ---- the main isle's village
export type House = { x: number; z: number; r: number; face: number; wall: number; y: number; seed: number; to: [number, number] }
const H = (x: number, z: number, r: number, wall: number, tx: number, tz: number, seed: number): House => ({ x, z, r, face: Math.atan2(tz - z, tx - x), wall, y: 0, seed, to: [tx, tz] })
export const HOUSES: House[] = [
  H(-21, -3, 3.3, 2.5, 0, 1, 1), // west, on the square
  H(-31, -25, 3.0, 2.4, -14, -11, 2), // north-west, up its hill
  H(1, -32, 3.6, 2.8, 1, -20, 3), // north, the biggest, on the terrace
  H(20, -32, 3.1, 2.5, 1, -20, 4), // north-east, by the tree
  H(24, -1, 3.2, 2.5, 6, 1, 5), // east, on the square
  H(6, 28, 2.9, 2.3, 2, 10, 6), // south
  H(-38, 14, 2.8, 2.3, -20, 22, 7), // south-west, by the way in
]
export const PLAZA = { x: 0, z: 2, r: 7.5 }
export const SHRINE = { x: 0, z: 2 }
export const POND = { x: 33, z: 22, r: 7.5, y: 0 } // (y: its water's level, set below)
export const TREE = { x: 33, z: -43, r: 1.1 } // the old tree, behind the north-east house
export const SPAWN = { x: -30, z: 46, yaw: Math.atan2(-6, 15) } // (yaw: 0 faces -z; looking up the way in)
const HILLS = [
  { x: 16, z: -32, r: 34, h: 7.5 },
  { x: -36, z: -18, r: 25, h: 4.5 },
  { x: 44, z: 0, r: 16, h: 2.0 },
  { x: -46, z: 22, r: 16, h: 1.5 },
]
// the ways (polylines; the last point of a house's way is its door, added below)
export const PATHS: [number, number][][] = [
  [[-31, 50], [-28, 40], [-24, 31], [-17, 22], [-8, 12], [0, 4]],
  [[0, -4], [0, -12], [1, -20]],
  [[-5, -3], [-14, -11]],
  [[6, 6], [14, 11], [22, 16], [26, 19]],
]
for (const h of HOUSES) {
  const dx = Math.cos(h.face), dz = Math.sin(h.face)
  PATHS.push([[h.to[0], h.to[1]], [h.x + dx * (h.r + 0.9), h.z + dz * (h.r + 0.9)]])
}

// (stretched along the way from the edge you start at, up through the village to the old tree)
export const MAIN = makeIsle(0, 0, 0, 64, 72, 2.2, 0.12, { main: true })

// the main isle's ground before its flats are cut: rolling, with its hills
function raw(x: number, z: number) {
  let h = 2 + (fbm(x / 26 + 3, z / 26 + 7, 3) - 0.5) * 2.6
  for (const b of HILLS) {
    const d2 = ((x - b.x) ** 2 + (z - b.z) ** 2) / (b.r * b.r)
    if (d2 < 1) h += b.h * (1 - d2) ** 2
  }
  return h
}
// the flats: the square, and each house's yard at the level of its middle
type Flat = { x: number; z: number; r: number; edge: number; y: number }
const FLATS: Flat[] = [{ x: PLAZA.x, z: PLAZA.z, r: PLAZA.r + 1, edge: 5, y: raw(PLAZA.x, PLAZA.z) }]
for (const h of HOUSES) {
  h.y = raw(h.x, h.z)
  // (the yard runs out in front of the door; behind, the house is dug into whatever's there)
  FLATS.push({ x: h.x + Math.cos(h.face) * 1.5, z: h.z + Math.sin(h.face) * 1.5, r: h.r + 2.2, edge: 3.5, y: h.y })
}
POND.y = raw(POND.x, POND.z) - 0.25
// the stream: out of the pond to the edge, where it falls
const SD = { x: 0.78, z: 0.62 }
export const STREAM = { x0: POND.x, z0: POND.z, x1: 0, z1: 0, half: 1.7 }
{
  let t = 0
  while (t < 80 && Math.hypot(POND.x + SD.x * t, POND.z + SD.z * t) < rimAt(MAIN, Math.atan2(POND.z + SD.z * t, POND.x + SD.x * t)) - 0.4) t += 0.1
  STREAM.x1 = POND.x + SD.x * t
  STREAM.z1 = POND.z + SD.z * t
}
const segDist = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
  const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)))
  return Math.hypot(x - ax - vx * t, z - az - vz * t)
}
export function pathDist(x: number, z: number) {
  let d = Infinity
  for (const p of PATHS) for (let i = 1; i < p.length; i++) d = Math.min(d, segDist(x, z, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]))
  return d
}

/** The main isle's top at (x, z) (world; only meaningful inside its rim). */
export function mainTop(x: number, z: number) {
  let h = raw(x, z)
  for (const f of FLATS) {
    const w = 1 - smooth(f.r, f.r + f.edge, Math.hypot(x - f.x, z - f.z))
    h += (f.y - h) * w
  }
  // the pond's bowl and the stream's bed: the land comes down to the water's level at the shore
  const W = POND.y, dp = Math.hypot(x - POND.x, z - POND.z)
  h = Math.min(h, dp < POND.r ? W - 1.1 * (1 - (dp / POND.r) ** 2) : W + (dp - POND.r) * 0.45)
  const ds = segDist(x, z, STREAM.x0, STREAM.z0, STREAM.x1, STREAM.z1)
  h = Math.min(h, ds < STREAM.half ? W - 0.45 * (1 - (ds / STREAM.half) ** 2) : W + (ds - STREAM.half) * 0.55)
  // and it rounds over at the edge (but not in the stream's notch: it runs level to the lip)
  const e = rimAt(MAIN, Math.atan2(z, x)) - Math.hypot(x, z)
  h -= 3.2 * (1 - smooth(0, 7, e)) ** 2 * smooth(STREAM.half, STREAM.half + 2.5, ds)
  return h
}

// ---- the far isles (scenery you can fly to): [x, y, z, radius, depth, seed, extras]
export const FAR: Isle[] = [
  makeIsle(380, 150, -560, 70, 150, 2.1, 0.1, { ruin: 'temple', falls: 2 }),
  makeIsle(-300, 70, -430, 42, 95, 3.3, 0.14, { ruin: 'arch', falls: 1 }),
  makeIsle(560, 25, -110, 30, 70, 4.7, 0.2, { falls: 1 }),
  makeIsle(-560, 95, -60, 55, 115, 5.9, 0.12, { falls: 1 }),
  makeIsle(-200, 5, 400, 26, 55, 6.4, 0.2),
  makeIsle(320, 35, 360, 36, 75, 7.8, 0.15, { falls: 1 }),
  makeIsle(60, 230, -980, 95, 190, 8.2, 0.1, { falls: 2 }),
  makeIsle(-760, 160, -620, 70, 140, 9.1, 0.14),
  // stepping stones in the air, near the village
  makeIsle(-95, 14, -40, 7, 16, 10.3, 0.25),
  makeIsle(-80, 26, -75, 5, 12, 11.1, 0.25),
  makeIsle(105, 8, 55, 8, 18, 12.7, 0.25),
  makeIsle(92, 30, -60, 6, 14, 13.2, 0.25),
  makeIsle(30, 40, 115, 9, 20, 14.9, 0.25),
  makeIsle(-60, 6, 100, 6, 14, 15.4, 0.25),
]
export const ISLES = [MAIN, ...FAR]

/** A far isle's top over its middle's level, at local (x, z). */
export function farTop(isle: Isle, x: number, z: number) {
  const d = Math.hypot(x, z), e = rimAt(isle, Math.atan2(z, x)) - d
  return 1.2 * isle.r * 0.04 * (1 - (d / isle.r) ** 2) + (fbm(x / 9 + isle.seed * 5, z / 9, 3) - 0.5) * Math.min(3, isle.r * 0.06) - 2.2 * (1 - smooth(0, Math.min(6, isle.r * 0.3), e)) ** 2
}

/** The ground under (x, z): the top of whichever isle is there, or the clouds' tops far below (you never reach them:
 * isles.ts catches you as you fall, and the walker only looks for ground over -20 m). */
export function groundY(x: number, _y: number, z: number) {
  for (const s of ISLES) {
    const lx = x - s.x, lz = z - s.z
    if (Math.abs(lx) > s.r * 1.5 || Math.abs(lz) > s.r * 1.5) continue
    if (Math.hypot(lx, lz) < rimAt(s, Math.atan2(lz, lx))) return s.main ? mainTop(x, z) : s.y + farTop(s, lx, lz)
  }
  return -100
}

// ---- what you bump into: the houses (discs, their roofs over them), and the things placed by village.ts
export const discs: Disc[] = HOUSES.map(h => ({ x: h.x, z: h.z, r: h.r + 0.15, y0: h.y - 2, y1: h.y + h.wall + 2.2 }))
export const boxes: Box[] = []
discs.push({ x: TREE.x, z: TREE.z, r: TREE.r + 0.2, y0: -50, y1: 50 })

// ---- the map the grass and flowers read, and the ground's own shader: 512² over the main isle's 160 m.
// r: the ground's height; g: path (0..1); b: flowers (0..1); a: grass (0..1).
export const MAP = { half: 80, n: 512 }
let cpu: Float32Array | null = null // (the same, for placing flowers)
/** The map at (x, z) (bakeMap() first): [height, path, flowers, grass]. */
export function mapAt(x: number, z: number, out: number[] = [0, 0, 0, 0]) {
  const { half, n } = MAP, i = Math.min(n - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * n))), j = Math.min(n - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * n)))
  for (let c = 0; c < 4; c++) out[c] = cpu ? cpu[(j * n + i) * 4 + c] : 0
  return out
}
export function bakeMap() {
  const { half, n } = MAP, data = new Uint16Array(n * n * 4), toH = THREE.DataUtils.toHalfFloat
  cpu = new Float32Array(n * n * 4)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * 2 * half - half, z = ((j + 0.5) / n) * 2 * half - half
      const d = Math.hypot(x, z), e = rimAt(MAIN, Math.atan2(z, x)) - d
      const k = (j * n + i) * 4
      if (e < -1) {
        data[k] = toH(-20)
        cpu[k] = -20
        continue
      }
      const y = mainTop(x, z)
      const pd = Math.min(pathDist(x, z), Math.hypot(x - PLAZA.x, z - PLAZA.z) - PLAZA.r + 1.1)
      const path = 1 - smooth(1.0, 1.7, pd)
      let house = 0
      let flower = smooth(0.6, 0.85, fbm(x / 11 + 40, z / 11, 3)) * 0.7
      for (const h of HOUSES) {
        const dh = Math.hypot(x - h.x, z - h.z)
        house = Math.max(house, 1 - smooth(h.r + 0.1, h.r + 0.5, dh))
        // a bed of flowers round each house's wall
        flower = Math.max(flower, (1 - smooth(0.4, 1.2, Math.abs(dh - h.r - 1.0))) * (0.6 + 0.4 * noise(x * 0.7, z * 0.7)))
      }
      flower = Math.max(flower, (1 - smooth(0.3, 1.4, Math.abs(pd - 2.2))) * smooth(0.35, 0.6, noise(x * 0.35 + 9, z * 0.35)))
      flower = Math.max(flower, (1 - smooth(0.6, 1.6, Math.abs(Math.hypot(x - POND.x, z - POND.z) - POND.r - 1.6))) * 0.8)
      const wet = y < POND.y + 0.05 ? 1 : 0
      const edge = smooth(0.4, 1.6, e)
      flower *= (1 - path) * (1 - house) * (1 - wet) * edge
      const grass = (1 - path * 0.92) * (1 - house) * (1 - wet) * edge
      cpu.set([y, path, flower, grass], k)
      data[k] = toH(y)
      data[k + 1] = toH(path)
      data[k + 2] = toH(flower)
      data[k + 3] = toH(grass)
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.needsUpdate = true
  return t
}
