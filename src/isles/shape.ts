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
export type Hill = { x: number; z: number; r: number; h: number }
export type Isle = { x: number; y: number; z: number; r: number; depth: number; seed: number; rim: Float32Array; main?: boolean; ruin?: 'arch' | 'temple'; falls?: number; town?: 'market' | 'mill' | 'lookout' | 'grove' | 'stars'; hills?: Hill[] }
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

// ---- the isles. The main one is the village; three more nearby are hamlets of their own, joined to it by rope
// bridges (the market to the east, the mill up to the north-west, the lookout down to the south); the rest are far
// scenery you can fly to.
// (the main one stretched along the way from the edge you start at, up through the village to the old tree)
export const MAIN = makeIsle(0, 0, 0, 64, 72, 2.2, 0.12, { main: true })
export const MARKET = makeIsle(112, 3, -26, 30, 80, 21.3, 0.14, { town: 'market', falls: 1, hills: [{ x: -15, z: 5, r: 12, h: 4.5 }, { x: 14, z: -17, r: 11, h: 3.5 }] })
export const MILL = makeIsle(-96, 9, -56, 28, 75, 22.7, 0.16, { town: 'mill', hills: [{ x: -7, z: -9, r: 15, h: 6 }] })
export const LOOKOUT = makeIsle(-30, -3, 112, 22, 62, 23.9, 0.2, { town: 'lookout', falls: 1, hills: [{ x: -5, z: 6, r: 12, h: 4.5 }] })
export const TOWNS = [MARKET, MILL, LOOKOUT]
// two more, out on their own, to fly to: the Grove (north-east, a great tree in a ring of standing stones) and the
// Observatory (south-west, high: a domed telescope and an armillary sphere, for the night)
export const GROVE = makeIsle(172, 24, -142, 30, 85, 31.7, 0.12, { town: 'grove', falls: 1, hills: [{ x: 0, z: 0, r: 18, h: 4 }, { x: -14, z: 10, r: 9, h: 2.5 }] })
export const STARS = makeIsle(-176, 40, 150, 26, 80, 33.9, 0.14, { town: 'stars', hills: [{ x: 4, z: -3, r: 16, h: 5.5 }] })
export const WILDS = [GROVE, STARS]
// [x, y, z, radius, depth, seed, extras]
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
  makeIsle(-150, 20, 10, 7, 16, 10.3, 0.25),
  makeIsle(-60, 34, -115, 5, 12, 11.1, 0.25),
  makeIsle(105, 8, 55, 8, 18, 12.7, 0.25),
  makeIsle(85, 32, -85, 6, 14, 13.2, 0.25),
  makeIsle(30, 40, 115, 9, 20, 14.9, 0.25),
  makeIsle(-95, 2, 88, 6, 14, 15.4, 0.25),
]
export const ISLES = [MAIN, ...TOWNS, ...WILDS, ...FAR]
/** The isles with a map (grass, flowers, paths: bakeMap()): the village's, the hamlets' and the two out on their own. */
export const MAPPED = [MAIN, ...TOWNS, ...WILDS]
export const inIsle = (s: Isle, x: number, z: number, margin = 0) => {
  const lx = x - s.x, lz = z - s.z
  if (Math.abs(lx) > s.r * 1.5 || Math.abs(lz) > s.r * 1.5) return false
  return Math.hypot(lx, lz) < rimAt(s, Math.atan2(lz, lx)) - margin
}

// ---- who lives where: round houses dug into the hillsides, each facing a place (`to`, its way's other end)
export type House = { x: number; z: number; r: number; face: number; wall: number; y: number; seed: number; to: [number, number] }
const H = (x: number, z: number, r: number, wall: number, tx: number, tz: number, seed: number): House => ({ x, z, r, face: Math.atan2(tz - z, tx - x), wall, y: 0, seed, to: [tx, tz] })
const at = (s: Isle, x: number, z: number): [number, number] => [s.x + x, s.z + z]
export const HOUSES: House[] = [
  H(-21, -3, 3.3, 2.5, 0, 1, 1), // west, on the square
  H(-31, -25, 3.0, 2.4, -14, -11, 2), // north-west, up its hill
  H(1, -32, 3.6, 2.8, 1, -20, 3), // north, the biggest, on the terrace
  H(20, -32, 3.1, 2.5, 1, -20, 4), // north-east, by the tree
  H(24, -1, 3.2, 2.5, 6, 1, 5), // east, on the square
  H(6, 28, 2.9, 2.3, 2, 10, 6), // south
  H(-38, 14, 2.8, 2.3, -20, 22, 7), // south-west, by the way in
  // the market's
  H(...at(MARKET, 11, -15), 3.0, 2.4, ...at(MARKET, 2, -2), 8),
  H(...at(MARKET, 17, 5), 3.2, 2.5, ...at(MARKET, 3, 1), 9),
  H(...at(MARKET, -3, 16), 2.8, 2.3, ...at(MARKET, 1, 3), 10),
  // the mill's: the miller's, the barn (the biggest), and one by the field
  H(...at(MILL, 9, -12), 3.0, 2.4, ...at(MILL, -2, -4), 11),
  H(...at(MILL, -13, 7), 3.8, 3.0, ...at(MILL, -4, -2), 12),
  H(...at(MILL, 3, 13), 2.7, 2.3, ...at(MILL, -1, 2), 13),
  // the lighthouse keeper's
  H(...at(LOOKOUT, 8, -3), 2.7, 2.3, ...at(LOOKOUT, -1, -2), 14),
]
export const PLAZA = { x: 0, z: 2, r: 7.5 }
export const SHRINE = { x: 0, z: 2 }
export const POND = { x: 30, z: 26, r: 12, y: 0 } // the lake (y: its water's level, set below)
// the jetty: from the shore out into the lake, toward its middle (x, z: where it starts on the land)
export const JETTY = { x: 20.6, z: 16.6, dx: Math.SQRT1_2, dz: Math.SQRT1_2, len: 7.5, half: 0.8 }
export const TREE = { x: 33, z: -43, r: 1.1 } // the old tree, behind the north-east house
export const SPAWN = { x: -30, z: 46, yaw: Math.atan2(-6, 15) } // (yaw: 0 faces -z; looking up the way in)
// the hamlets' own places
export const MARKET_SQ = { x: MARKET.x + 2, z: MARKET.z, r: 6.5 } // the market square, a well in its middle
export const TENT = { x: MARKET.x - 7, z: MARKET.z - 12, ry: 0.5 } // where the band plays, under an awning
export const WINDMILL = { x: MILL.x - 6, z: MILL.z - 8, r: 2.7, h: 9.5 }
export const FIELD = { x0: MILL.x + 6, x1: MILL.x + 18, z0: MILL.z - 3, z1: MILL.z + 9 } // lavender, in rows along x
export const LIGHTHOUSE = { x: LOOKOUT.x - 5, z: LOOKOUT.z + 6, r: 2.3, h: 13 }
// the Grove's and the Observatory's own places
export const BIGTREE = { x: GROVE.x + 1, z: GROVE.z - 1, r: 2.3 }
export const SCOPE = { x: STARS.x + 4, z: STARS.z - 3, r: 4.2 } // the observatory's drum
export const ORRERY = { x: STARS.x - 8, z: STARS.z + 8 } // the armillary sphere, on its plinth
// the fire, between the square and the lake: logs round it to sit on; at night the village comes down to it
export const FIRE = { x: 13, z: 22, r: 3.6 }
const HILLS = [
  { x: 16, z: -32, r: 34, h: 11 },
  { x: -36, z: -18, r: 26, h: 7 },
  { x: 44, z: 0, r: 16, h: 3.0 },
  { x: -46, z: 22, r: 16, h: 3.5 },
  { x: -6, z: 42, r: 14, h: 3.0 },
]

// the main isle's ground before its flats are cut: rolling, with its hills
function raw(x: number, z: number) {
  let h = 2 + (fbm(x / 26 + 3, z / 26 + 7, 3) - 0.5) * 2.6
  for (const b of HILLS) {
    const d2 = ((x - b.x) ** 2 + (z - b.z) ** 2) / (b.r * b.r)
    if (d2 < 1) h += b.h * (1 - d2) ** 2
  }
  return h
}
/** A far isle's (or a hamlet's) top over its middle's level, at local (x, z). */
export function farTop(isle: Isle, x: number, z: number) {
  const d = Math.hypot(x, z), e = rimAt(isle, Math.atan2(z, x)) - d
  let h = 1.2 * isle.r * 0.04 * (1 - (d / isle.r) ** 2) + (fbm(x / 9 + isle.seed * 5, z / 9, 3) - 0.5) * Math.min(3, isle.r * 0.06) - 2.2 * (1 - smooth(0, Math.min(6, isle.r * 0.3), e)) ** 2
  if (isle.hills)
    for (const b of isle.hills) {
      const d2 = ((x - b.x) ** 2 + (z - b.z) ** 2) / (b.r * b.r)
      if (d2 < 1) h += b.h * (1 - d2) ** 2 * smooth(0, 5, e)
    }
  return h
}
const townOf = (x: number, z: number) => TOWNS.find(s => inIsle(s, x, z, -2)) ?? WILDS.find(s => inIsle(s, x, z, -2)) ?? null
// whichever isle's ground before its flats are cut
const rawAt = (x: number, z: number) => {
  const t = townOf(x, z)
  return t ? t.y + farTop(t, x - t.x, z - t.z) : raw(x, z)
}

// the flats: the squares, each house's yard at the level of its middle, the mill's and the lighthouse's feet
type Flat = { x: number; z: number; r: number; edge: number; y: number }
const FLATS: Flat[] = []
const flat = (x: number, z: number, r: number, edge: number, y = rawAt(x, z)) => FLATS.push({ x, z, r, edge, y })
flat(PLAZA.x, PLAZA.z, PLAZA.r + 1, 5)
flat(MARKET_SQ.x, MARKET_SQ.z, MARKET_SQ.r + 2, 4)
flat(TENT.x, TENT.z, 4, 3)
flat(WINDMILL.x, WINDMILL.z, WINDMILL.r + 2.5, 3)
flat(LIGHTHOUSE.x, LIGHTHOUSE.z, LIGHTHOUSE.r + 3, 3)
flat(BIGTREE.x, BIGTREE.z, 6, 4)
flat(SCOPE.x, SCOPE.z, SCOPE.r + 3, 3)
flat(ORRERY.x, ORRERY.z, 4.5, 3)
flat(FIRE.x, FIRE.z, FIRE.r + 1.5, 2.5)
for (const h of HOUSES) {
  h.y = rawAt(h.x, h.z)
  // (the yard runs out in front of the door; behind, the house is dug into whatever's there, but its floor is level)
  flat(h.x + Math.cos(h.face) * 1.5, h.z + Math.sin(h.face) * 1.5, h.r + 2.2, 3.5, h.y)
  flat(h.x, h.z, h.r + 0.3, 1.5, h.y)
}
const flatten = (h: number, x: number, z: number) => {
  for (const f of FLATS) {
    const dx = x - f.x, dz = z - f.z, R = f.r + f.edge
    if (dx * dx + dz * dz > R * R) continue
    h += (f.y - h) * (1 - smooth(f.r, R, Math.hypot(dx, dz)))
  }
  return h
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

/** The main isle's top at (x, z) (world; only meaningful inside its rim). */
export function mainTop(x: number, z: number) {
  let h = flatten(raw(x, z), x, z)
  // the pond's bowl and the stream's bed: the land comes down to the water's level at the shore
  const W = POND.y, dp = Math.hypot(x - POND.x, z - POND.z)
  h = Math.min(h, dp < POND.r ? W - 0.15 - 1.25 * (1 - (dp / POND.r) ** 2) : W - 0.15 + (dp - POND.r) * 0.4)
  const ds = segDist(x, z, STREAM.x0, STREAM.z0, STREAM.x1, STREAM.z1)
  h = Math.min(h, ds < STREAM.half ? W - 0.45 * (1 - (ds / STREAM.half) ** 2) : W + (ds - STREAM.half) * 0.55)
  // and it rounds over at the edge (but not in the stream's notch: it runs level to the lip)
  const e = rimAt(MAIN, Math.atan2(z, x)) - Math.hypot(x, z)
  h -= 3.2 * (1 - smooth(0, 7, e)) ** 2 * smooth(STREAM.half, STREAM.half + 2.5, ds)
  return h
}
/** A hamlet's top at (x, z) (world). */
export function townTop(s: Isle, x: number, z: number) {
  const lx = x - s.x, lz = z - s.z, e = rimAt(s, Math.atan2(lz, lx)) - Math.hypot(lx, lz)
  // (flattened for what's built there, but never above its own rounded edge)
  return flatten(s.y + farTop(s, lx, lz), x, z) - 2.2 * (1 - smooth(0, Math.min(6, s.r * 0.3), e)) ** 2 * 0.5
}
/** Any isle's top at world (x, z) (it must be on it). */
export const topOf = (s: Isle, x: number, z: number) => (s.main ? mainTop(x, z) : s.town ? townTop(s, x, z) : s.y + farTop(s, x - s.x, z - s.z))

// ---- the rope bridges: from the village's edge to each hamlet's, their decks sagging between
export type Bridge = { ax: number; ay: number; az: number; bx: number; by: number; bz: number; sag: number; half: number }
export const BRIDGES: Bridge[] = TOWNS.map(t => {
  // (each end a few metres in from its isle's rim, on the line between their middles)
  const a = Math.atan2(t.z, t.x), b = a + Math.PI
  const ra = rimAt(MAIN, a) - 4, rb = rimAt(t, b) - 3
  const ax = Math.cos(a) * ra, az = Math.sin(a) * ra, bx = t.x + Math.cos(b) * rb, bz = t.z + Math.sin(b) * rb
  return { ax, ay: 0, az, bx, by: 0, bz, sag: 0.05 * Math.hypot(bx - ax, bz - az), half: 0.85 }
})
/** The deck's walking height at (x, z), or -Infinity off it. */
export function deckAt(b: Bridge, x: number, z: number) {
  const vx = b.bx - b.ax, vz = b.bz - b.az, L2 = vx * vx + vz * vz, t = ((x - b.ax) * vx + (z - b.az) * vz) / L2
  if (t < 0 || t > 1) return -Infinity
  if (Math.abs((x - b.ax) * vz - (z - b.az) * vx) / Math.sqrt(L2) > b.half) return -Infinity
  return b.ay + (b.by - b.ay) * t - b.sag * 4 * t * (1 - t) + 0.1
}

// the ways (polylines; the last point of a house's way is its door, added below)
export const PATHS: [number, number][][] = [
  [[-31, 50], [-28, 40], [-24, 31], [-17, 22], [-8, 12], [0, 4]],
  [[0, -4], [0, -12], [1, -20]],
  [[-5, -3], [-14, -11]],
  [[6, 6], [13, 11], [JETTY.x - JETTY.dx * 0.6, JETTY.z - JETTY.dz * 0.6]],
  [[13, 11], [FIRE.x, FIRE.z - FIRE.r - 0.8]],
  // to the bridges: east to the market, north-west to the mill, south to the lookout
  [[BRIDGES[0].ax, BRIDGES[0].az], [42, -10], [32, -7], [22, -6], [12, -3], [7, 0]],
  [[BRIDGES[1].ax, BRIDGES[1].az], [-34, -17], [-24, -12], [-14, -11]],
  [[BRIDGES[2].ax, BRIDGES[2].az], [-24, 56], [-31, 50]],
  // and on from them, to each hamlet's middle
  [[BRIDGES[0].bx, BRIDGES[0].bz], [MARKET_SQ.x - MARKET_SQ.r, MARKET_SQ.z]],
  [[BRIDGES[1].bx, BRIDGES[1].bz], at(MILL, 2, -2), at(MILL, -2, -5), [WINDMILL.x + 2.6, WINDMILL.z + 2]],
  [at(MILL, 2, -2), at(MILL, 3, 4), at(MILL, 6, 6)],
  [[BRIDGES[2].bx, BRIDGES[2].bz], at(LOOKOUT, 1, -3), [LIGHTHOUSE.x + 2, LIGHTHOUSE.z - 2.5]],
  // the Grove: in from its south-west edge to the ring of stones; the Observatory: to the sphere, and on to the door
  [at(GROVE, -21, 15), at(GROVE, -13, 9), [BIGTREE.x - 8.5, BIGTREE.z + 5]],
  [at(STARS, 15, 14), at(STARS, 7, 11), [ORRERY.x + 3.2, ORRERY.z + 0.5]],
  [[ORRERY.x + 2.5, ORRERY.z - 2.5], [SCOPE.x - 3.4, SCOPE.z + 3.4]],
]
for (const h of HOUSES) {
  const dx = Math.cos(h.face), dz = Math.sin(h.face)
  PATHS.push([[h.to[0], h.to[1]], [h.x + dx * (h.r + 0.9), h.z + dz * (h.r + 0.9)]])
}
// (each way's box, so the map's bake can skip the ways nowhere near)
const PATH_BOX = PATHS.map(p => {
  const xs = p.map(q => q[0]), zs = p.map(q => q[1])
  return [Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...zs) - 3, Math.max(...zs) + 3]
})
export function pathDist(x: number, z: number) {
  let d = Infinity
  PATHS.forEach((p, k) => {
    const b = PATH_BOX[k]
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) return
    for (let i = 1; i < p.length; i++) d = Math.min(d, segDist(x, z, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]))
  })
  return d
}

/** The ground under (x, z): the top of whichever isle is there, a bridge's deck, or the clouds' tops far below (you
 * never reach them: isles.ts catches you as you fall, and the walker only looks for ground over -20 m). */
export function groundY(x: number, y: number, z: number) {
  let g = -100
  for (const s of ISLES)
    if (inIsle(s, x, z)) {
      g = topOf(s, x, z)
      break
    }
  // (a deck counts from above it, not from under it)
  for (const b of BRIDGES) {
    const d = deckAt(b, x, z)
    if (d > g && d < y + 1.2) g = d
  }
  return g
}
for (const b of BRIDGES) (b.ay = groundY(b.ax, 99, b.az)), (b.by = groundY(b.bx, 99, b.bz))

// ---- the stepping stones along the ways (or a step, where a way climbs): placed here, so the map knows where grass
// can't grow; village.ts builds them
export type Stone = { x: number; z: number; rx: number; rz: number; ry: number; step: boolean }
export const STONES: Stone[] = []
{
  const r = rng(4242)
  for (const path of PATHS)
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len
      for (let s = 0.4; s < len; s += 0.95 + r() * 0.15) {
        const x = ax + dx * s, z = az + dz * s
        if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 0.5 || Math.hypot(x - MARKET_SQ.x, z - MARKET_SQ.z) < MARKET_SQ.r + 0.5) continue
        if (Math.hypot(x - POND.x, z - POND.z) < POND.r - 0.5) continue
        if (Math.hypot(x - WINDMILL.x, z - WINDMILL.z) < WINDMILL.r + 0.4 || Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < LIGHTHOUSE.r + 0.6) continue
        const slope = groundY(x + dx * 0.5, 0, z + dz * 0.5) - groundY(x - dx * 0.5, 0, z - dz * 0.5)
        if (Math.abs(slope) > 0.22) {
          STONES.push({ x, z, rx: 1.0, rz: 0.3, ry: -Math.atan2(dx, dz), step: true })
          continue
        }
        const two = r() < 0.55
        for (let k = 0; k < (two ? 2 : 1); k++) {
          const off = two ? (k ? 0.42 : -0.42) + (r() - 0.5) * 0.15 : (r() - 0.5) * 0.3
          const rx = (two ? 0.36 : 0.52) + r() * 0.12
          STONES.push({ x: x - dz * off, z: z + dx * off, rx, rz: rx * (0.75 + r() * 0.3), ry: r() * 6.28, step: false })
        }
      }
    }
}

// ---- what you bump into: the things placed by village.ts (the houses' walls are rings: you go in at their doors)
export const discs: Disc[] = []
export const boxes: Box[] = []
discs.push({ x: TREE.x, z: TREE.z, r: TREE.r + 0.2, y0: -50, y1: 50 })

// ---- the map the grass and flowers read, and the ground's own shader: 1440² over the 448 m round the village (the
// hamlets and the two isles out on their own too). r: the ground's height; g: worn (0..1: short grass along the ways, bare earth under the stones);
// b: flowers (0..1); a: grass (0..1).
export const MAP = { half: 224, n: 1440 }
let cpu: Float32Array | null = null // (the same, for placing flowers)
/** The map at (x, z) (bakeMap() first): [height, worn, flowers, grass]. */
export function mapAt(x: number, z: number, out: number[] = [0, 0, 0, 0]) {
  const { half, n } = MAP, i = Math.min(n - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * n))), j = Math.min(n - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * n)))
  for (let c = 0; c < 4; c++) out[c] = cpu ? cpu[(j * n + i) * 4 + c] : 0
  return out
}
export function bakeMap() {
  const { half, n } = MAP, data = new Uint16Array(n * n * 4), toH = THREE.DataUtils.toHalfFloat
  cpu = new Float32Array(n * n * 4)
  const inField = (x: number, z: number) => x > FIELD.x0 && x < FIELD.x1 && z > FIELD.z0 && z < FIELD.z1
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * 2 * half - half, z = ((j + 0.5) / n) * 2 * half - half, k = (j * n + i) * 4
      let isle: Isle | null = null, e = 0
      for (const s of MAPPED) {
        const lx = x - s.x, lz = z - s.z
        if (Math.abs(lx) > s.r * 1.5 || Math.abs(lz) > s.r * 1.5) continue
        e = rimAt(s, Math.atan2(lz, lx)) - Math.hypot(lx, lz)
        if (e > -1) {
          isle = s
          break
        }
      }
      if (!isle) {
        cpu[k] = -20
        continue
      }
      const y = topOf(isle, x, z)
      const pd = Math.min(pathDist(x, z), Math.hypot(x - PLAZA.x, z - PLAZA.z) - PLAZA.r + 1.1, Math.hypot(x - MARKET_SQ.x, z - MARKET_SQ.z) - MARKET_SQ.r + 1.1)
      // (worn along the ways, the grass short and thin there; bare only under the stones: below)
      let path = (1 - smooth(0.6, 1.6, pd)) * 0.45 * (0.7 + 0.6 * noise(x * 0.8, z * 0.8))
      let house = 0
      let flower = smooth(0.6, 0.85, fbm(x / 11 + 40, z / 11, 3)) * 0.7
      for (const h of HOUSES) {
        const dh = Math.hypot(x - h.x, z - h.z)
        if (dh > h.r + 3) continue
        house = Math.max(house, 1 - smooth(h.r + 0.1, h.r + 0.5, dh))
        // a bed of flowers round each house's wall
        flower = Math.max(flower, (1 - smooth(0.4, 1.2, Math.abs(dh - h.r - 1.0))) * (0.6 + 0.4 * noise(x * 0.7, z * 0.7)))
      }
      // the mill's and the lighthouse's feet, bare; the field, earth between its rows (its lavender is flora.ts's)
      house = Math.max(house, 1 - smooth(WINDMILL.r + 0.2, WINDMILL.r + 0.6, Math.hypot(x - WINDMILL.x, z - WINDMILL.z)), 1 - smooth(LIGHTHOUSE.r + 0.2, LIGHTHOUSE.r + 0.6, Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z)), 1 - smooth(SCOPE.r + 0.1, SCOPE.r + 0.5, Math.hypot(x - SCOPE.x, z - SCOPE.z)))
      if (inField(x, z)) (path = Math.max(path, 0.55)), (flower = 0)
      // (round the fire: trodden, and bare earth in its pit)
      const df = Math.hypot(x - FIRE.x, z - FIRE.z)
      if (df < FIRE.r + 2) (path = Math.max(path, (1 - smooth(FIRE.r - 0.5, FIRE.r + 1.6, df)) * 0.75)), (house = Math.max(house, 1 - smooth(1.3, 1.7, df)))
      flower = Math.max(flower, (1 - smooth(0.3, 1.4, Math.abs(pd - 2.2))) * smooth(0.35, 0.6, noise(x * 0.35 + 9, z * 0.35)))
      let wet = 0
      if (isle.main) {
        flower = Math.max(flower, (1 - smooth(0.6, 1.6, Math.abs(Math.hypot(x - POND.x, z - POND.z) - POND.r - 1.6))) * 0.8)
        const inPond = Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.5 || segDist(x, z, STREAM.x0, STREAM.z0, STREAM.x1, STREAM.z1) < STREAM.half + 1.5
        wet = inPond && y < POND.y + 0.05 ? 1 : 0
      }
      const edge = smooth(0.4, 1.6, e)
      flower *= (1 - path) * (1 - house) * (1 - wet) * edge
      const grass = (1 - path * 0.6) * (1 - house) * (1 - wet) * edge
      cpu.set([y, path, flower, grass], k)
    }
  // bare earth under each stone and step, a hand's width past its edge
  for (const st of STONES) {
    const c = Math.cos(st.ry), sn = Math.sin(st.ry), R = Math.max(st.rx, st.rz) + 0.3
    const i0 = Math.floor(((st.x - R + half) / (2 * half)) * n), i1 = Math.ceil(((st.x + R + half) / (2 * half)) * n)
    const j0 = Math.floor(((st.z - R + half) / (2 * half)) * n), j1 = Math.ceil(((st.z + R + half) / (2 * half)) * n)
    for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
        const x = ((i + 0.5) / n) * 2 * half - half - st.x, z = ((j + 0.5) / n) * 2 * half - half - st.z
        // (in the stone's own frame: its ry turns it about y, as Matrix4's rotation does)
        const u = (x * c - z * sn) / (st.rx + 0.12), v = (x * sn + z * c) / (st.rz + 0.12)
        const bare = 1 - smooth(0.85, 1.35, Math.hypot(u, v)), k = (j * n + i) * 4
        cpu[k + 1] = Math.max(cpu[k + 1], bare)
        cpu[k + 2] *= 1 - bare
        cpu[k + 3] *= 1 - bare
      }
  }
  for (let i = 0; i < cpu.length; i++) data[i] = toH(cpu[i])
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.needsUpdate = true
  return t
}
