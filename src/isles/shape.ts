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
export type Isle = { x: number; y: number; z: number; r: number; depth: number; seed: number; rim: Float32Array; main?: boolean; ruin?: 'arch' | 'temple'; falls?: number; town?: 'market' | 'mill' | 'lookout' | 'grove' | 'stars' | 'frost' | 'haven' | 'farm' | 'keep' | 'orchard' | 'camp' | 'lake'; hills?: Hill[]; peak?: Hill; snow?: boolean; sky?: boolean }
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
  makeIsle(560, 25, -110, 30, 70, 4.7, 0.2, { falls: 1, town: 'farm' }),
  makeIsle(-560, 95, -60, 55, 115, 5.9, 0.12, { falls: 1, town: 'keep' }),
  makeIsle(-200, 5, 400, 26, 55, 6.4, 0.2, { town: 'orchard' }),
  makeIsle(320, 35, 360, 36, 75, 7.8, 0.15, { falls: 1, town: 'camp' }),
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
// the outer isles that are lived on (no maps: their ground is plain meadow): a sheep farm, a keep, an orchard, a camp
export const [FARMI, KEEPI, ORCHI, CAMPI] = [FAR[2], FAR[3], FAR[4], FAR[5]]
export const OUTER = [FARMI, KEEPI, ORCHI, CAMPI]
// ---- two more regions, out where you can see them (half a kilometre off), each a cluster of isles with people of its own:
// Frostpeak (north-west: a mountain in snow, a lodge village at its foot, a hot spring, a frozen pond) and Haven (south-
// east: a harbour town round a plaza and a fountain, a clock tower, the docks where the airships tie up)
export const FROST = makeIsle(-450, 40, -295, 88, 125, 41.3, 0.1, { town: 'frost', snow: true, hills: [{ x: 34, z: 26, r: 30, h: 2.5 }], peak: { x: -26, z: -30, r: 58, h: 64 } })
export const FROST2 = makeIsle(FROST.x + 122, 33, FROST.z + 62, 24, 60, 42.7, 0.16, { town: 'frost', snow: true, hills: [{ x: -3, z: -4, r: 12, h: 3 }] })
export const FROST3 = makeIsle(FROST.x - 85, 118, FROST.z - 150, 13, 40, 43.9, 0.2, { town: 'frost', snow: true })
export const FROSTS = [FROST, FROST2, FROST3]
export const HAVEN = makeIsle(470, 8, 250, 92, 130, 51.7, 0.08, { town: 'haven', falls: 1, hills: [{ x: -48, z: -38, r: 26, h: 5 }, { x: 46, z: 48, r: 22, h: 3.5 }, { x: -50, z: 45, r: 20, h: 4 }] })
export const HAVEN2 = makeIsle(HAVEN.x + 132, 4, HAVEN.z - 24, 27, 70, 52.9, 0.15, { town: 'haven' })
export const HAVENS = [HAVEN, HAVEN2]
// and Mirrormere (south-west): the crater of something old and enormous, a lake in it. Its ground is black glass and
// basalt in hexagons, veined with light; columns of it stand round the shore and out of the water; the lake's floor is
// a drowned engine whose seams pulse. Islets in it, the biggest (the hub) in its middle, joined to the shore by
// boardwalks with the boat folk's salvaged houseboats moored along them; it spills over its south-west lip in a great
// fall; three small isles float over it, each pouring a fall into it (water.ts), a ring of metal (the Halo) hangs over
// the west islet pouring a round fall that walls it in, and a spout in it throws you up onto the lowest isle (isles.ts)
export const LAKE = makeIsle(-470, 6, 370, 100, 150, 61.3, 0.08, { town: 'lake' })
export const LAKE_W = LAKE.y + 1.2 // the water's level
export const HUB = { x: LAKE.x, z: LAKE.z - 6, r: 16, h: 1.6 } // the islet in the middle (r: its shore; flat inside 10 m)
export const ISLETS = [HUB, { x: LAKE.x - 40, z: LAKE.z + 42, r: 6, h: 1.0 }, { x: LAKE.x + 60, z: LAKE.z - 26, r: 5, h: 0.8 }]
export const OUTFLOW = { a: 2.45, half: 7, x: 0, z: 0 } // the notch it spills by (x, z: the lip, set below)
export const HALO = { x: ISLETS[1].x, z: ISLETS[1].z, y: LAKE_W + 46, R: 17 } // the ring over the west islet (R: where its water falls)
// (sky: what's under one is still the lake; the walker and the ground only count its top from above it)
export const SKIES = [
  makeIsle(LAKE.x - 54, LAKE_W + 52, LAKE.z - 46, 13, 28, 62.7, 0.2, { sky: true }),
  makeIsle(LAKE.x + 44, LAKE_W + 78, LAKE.z - 56, 16, 36, 63.1, 0.18, { sky: true }),
  makeIsle(LAKE.x + 54, LAKE_W + 36, LAKE.z + 46, 10, 20, 64.9, 0.22, { sky: true }),
]
FAR.push(...SKIES)
export const SPOUT = { x: LAKE.x + 58, z: LAKE.z + 24, to: SKIES[2] } // the spout, and the isle it throws you onto
/** Where a sky isle's fall leaves it: on its rim toward the lake's middle (water.ts pours it, regions.ts builds its pool). */
export const skyLip = (s: Isle) => {
  const a = Math.atan2(LAKE.z - s.z, LAKE.x - s.x), R = rimAt(s, a) - 0.3
  const x = s.x + Math.cos(a) * R, z = s.z + Math.sin(a) * R
  return { x, z, y: s.y + farTop(s, x - s.x, z - s.z) - 0.2, a }
}
const SHORE = 13 // m of land in from the rim, round the lake
/** Mirrormere's top: a ridge down to a beach and on down under the water; the islets; the notch. */
function lakeTop(x: number, z: number) {
  const lx = x - LAKE.x, lz = z - LAKE.z, W = LAKE_W
  const e = rimAt(LAKE, Math.atan2(lz, lx)) - Math.hypot(lx, lz), n = fbm(x / 23 + 5, z / 23 + 1, 3)
  let h = W + 0.35 + (2.4 + 1.6 * n) * smooth(SHORE - 1, 4, e) - (5.2 + 3 * n) * smooth(SHORE - 2, SHORE + 30, e)
  for (const i of ISLETS) {
    const t = Math.hypot(x - i.x, z - i.z) - i.r // (past its shore)
    if (t < 14) h = Math.max(h, W - 0.1 * t - 6 * smooth(2, 14, t) + i.h * smooth(-1, -6, t))
  }
  // the notch: level with the water, out to the lip, and not rounded over there
  const ca = Math.cos(OUTFLOW.a), sa = Math.sin(OUTFLOW.a), across = Math.abs(lx * sa - lz * ca), half = OUTFLOW.half
  let notch = 1
  if (lx * ca + lz * sa > 20 && across < half + 4) {
    h = Math.min(h, across < half ? W - 0.6 * (1 - (across / half) ** 2) : W + (across - half) * 0.7)
    notch = smooth(half, half + 3, across)
  }
  return h - 2.5 * (1 - smooth(0, 5, e)) ** 2 * notch
}

export const ISLES = [MAIN, ...TOWNS, ...WILDS, ...FAR, ...FROSTS, ...HAVENS, LAKE]
/** The isles with a map (grass, flowers, paths: bakeMap()): the village's, the hamlets', the two out on their own, and
 * the far regions'. */
export const MAPPED = [MAIN, ...TOWNS, ...WILDS, ...FROSTS, ...HAVENS, LAKE]
/** The isles built on (their tops flattened for what stands there): all but the main one and the far scenery. */
export const SETTLED = [...TOWNS, ...WILDS, ...FROSTS, ...HAVENS, ...OUTER, LAKE]
export const inIsle = (s: Isle, x: number, z: number, margin = 0) => {
  const lx = x - s.x, lz = z - s.z
  if (Math.abs(lx) > s.r * 1.5 || Math.abs(lz) > s.r * 1.5) return false
  return Math.hypot(lx, lz) < rimAt(s, Math.atan2(lz, lx)) - margin
}
// (the lip: where the notch meets the rim)
{
  let t = 0
  while (inIsle(LAKE, LAKE.x + Math.cos(OUTFLOW.a) * (t + 0.1), LAKE.z + Math.sin(OUTFLOW.a) * (t + 0.1), 0.4)) t += 0.1
  OUTFLOW.x = LAKE.x + Math.cos(OUTFLOW.a) * t
  OUTFLOW.z = LAKE.z + Math.sin(OUTFLOW.a) * t
}

// ---- who lives where: round houses dug into the hillsides, each facing a place (`to`, its way's other end)
// (style: the roof, turf by default; snow at Frostpeak, a cone of tiles at Haven; tall: two storeys, its room under a
// flat ceiling)
export type House = { x: number; z: number; r: number; face: number; wall: number; y: number; seed: number; to: [number, number]; style?: 'snow' | 'tile'; tall?: boolean }
const H = (x: number, z: number, r: number, wall: number, tx: number, tz: number, seed: number, style?: 'snow' | 'tile', tall = false): House => ({ x, z, r, face: Math.atan2(tz - z, tx - x), wall, y: 0, seed, to: [tx, tz], style, tall })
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
// Frostpeak's lodge village: round its square (its fire in the middle), the way up the mountain going off north-west;
// the woodcutter's on the isle over the bridge
export const FROST_SQ = { x: FROST.x + 26, z: FROST.z + 22, r: 7 }
export const SPRING = { x: FROST.x + 1, z: FROST.z + 46, r: 4.6, y: 0 } // the hot spring (y: its water's level, below)
export const ICE = { x: FROST.x + 52, z: FROST.z - 12, r: 9.5, y: 0 } // the frozen pond
export const CAIRN = { x: FROST.x - 26, z: FROST.z - 30 } // the summit
export const LEDGE = { x: FROST.x - 6, z: FROST.z - 12, r: 3.5 } // a lookout part way up, a bench on it
export const BELL = { x: FROST3.x, z: FROST3.z } // a bell in a little tower, on the high isle: fly there
{
  const around = (c: { x: number; z: number }, d: number, a: number) => [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d] as [number, number]
  for (const [i, [d, a, r]] of ([[13, 0.95, 3.1], [13, 1.7, 2.9], [13.5, 3.05, 3.3], [13, 4.6, 3.0], [13, 5.95, 2.8], [25, 1.3, 3.4], [24, 3.45, 3.0]] as const).entries())
    HOUSES.push(H(...around(FROST_SQ, d, a), r, 2.4, ...around(FROST_SQ, FROST_SQ.r + 1, a), 30 + i, 'snow'))
  HOUSES.push(H(...at(FROST2, 6, -6), 3.0, 2.4, ...at(FROST2, -2, 2), 37, 'snow'))
}
// Haven: a plaza (a fountain in it) with a clock tower on its north side, a ring road round it at 30 m, houses either
// side (two storeys on the inside), streets out on the diagonals and east to the bridge to the docks; the tavern, the
// big one, on the plaza's east
export const HAVEN_SQ = { x: HAVEN.x, z: HAVEN.z, r: 12 }
export const FOUNTAIN = { x: HAVEN.x, z: HAVEN.z, r: 3.3 }
export const CLOCK = { x: HAVEN.x, z: HAVEN.z - 16.5, w: 4.4, h: 19 }
export const RING = 30 // Haven's ring road's radius
export const DOCK = { x: HAVEN2.x + 18, z: HAVEN2.z } // where the piers go out east from the docks isle
{
  const around = (d: number, a: number) => [HAVEN.x + Math.cos(a) * d, HAVEN.z + Math.sin(a) * d] as [number, number]
  HOUSES.push(H(...around(21, 0), 4.6, 4.8, ...around(13, 0), 40, 'tile', true)) // the tavern, facing the plaza
  for (const [i, a] of [1.2, 1.95, 2.75, 3.55, 4.33, 5.1].entries()) HOUSES.push(H(...around(21.5, a), 3.3, 4.6, ...around(RING, a), 41 + i, 'tile', true))
  for (const [i, a] of [0.4, 1.2, 1.95, 2.75, 3.55, 4.33, 5.1, 5.75].entries()) HOUSES.push(H(...around(40, a), 3.1 + (i % 3) * 0.25, 2.5, ...around(RING, a), 50 + i, 'tile'))
  HOUSES.push(H(...at(HAVEN2, -4, -9), 3.0, 2.5, ...at(HAVEN2, -2, 0), 60, 'tile')) // the harbour master's
}
// the outer isles': the farm's house and barn by its paddock, the keep's tower and hall, the orchard's cottage
export const PADDOCK = { x: FARMI.x + 7, z: FARMI.z + 4, r: 8 }
export const KEEP = { x: KEEPI.x - 4, z: KEEPI.z - 8, r: 4.4, h: 16 } // the tower
export const CAMP = { x: CAMPI.x, z: CAMPI.z, r: 6 } // round its fire
HOUSES.push(
  H(...at(FARMI, -9, -7), 3.2, 2.5, ...at(FARMI, 0, -1), 70),
  H(...at(FARMI, -11, 8), 3.8, 3.2, ...at(FARMI, -1, 2), 71, 'tile'),
  H(...at(KEEPI, 17.5, 10), 3.6, 4.4, ...at(KEEPI, 6, 16), 72, 'tile', true),
  H(...at(KEEPI, -19, 10), 3.0, 2.4, ...at(KEEPI, -6, 16), 73),
  H(...at(ORCHI, -8, -8), 2.9, 2.3, ...at(ORCHI, 0, 0), 74),
)
export const PLAZA = { x: 0, z: 2, r: 7.5 }
export const SHRINE = { x: 0, z: 2 }
/** Where Haven's purses lie (its stalls' counters, its houses' tables): filled as they're built. */
export const PURSES: THREE.Vector3[] = []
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
  if (isle.peak) {
    // a mountain: steepening to its top, ridged (spurs and gullies down its sides), its foot eased into the meadow
    const b = isle.peak, k = 1 - Math.hypot(x - b.x, z - b.z) / b.r
    if (k > 0) {
      const ridge = 1 - Math.abs(2 * fbm(x / 16 + 3.3, z / 16 + 8.1, 4) - 1)
      h += b.h * Math.pow(smooth(0, 1, k), 1.35) * (0.78 + 0.36 * ridge) * smooth(0, 4, e)
    }
  }
  return h
}
const townOf = (x: number, z: number) => SETTLED.find(s => inIsle(s, x, z, -2)) ?? null
// whichever isle's ground before its flats are cut
const rawAt = (x: number, z: number) => {
  const t = townOf(x, z)
  return t === LAKE ? lakeTop(x, z) : t ? t.y + farTop(t, x - t.x, z - t.z) : raw(x, z)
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
flat(FROST_SQ.x, FROST_SQ.z, FROST_SQ.r + 1.5, 4)
flat(SPRING.x, SPRING.z, SPRING.r + 2.5, 3)
flat(ICE.x, ICE.z, ICE.r + 2, 3)
flat(LEDGE.x, LEDGE.z, LEDGE.r, 2.5)
flat(BELL.x, BELL.z, 3.5, 2)
flat(HAVEN_SQ.x, HAVEN_SQ.z, HAVEN_SQ.r + 3, 6)
flat(CLOCK.x, CLOCK.z, 4.5, 3)
flat(DOCK.x - 8, DOCK.z, 8, 4)
flat(FARMI.x, FARMI.z, 7, 4)
flat(PADDOCK.x, PADDOCK.z, PADDOCK.r + 1, 4)
flat(KEEP.x, KEEP.z, KEEP.r + 3, 3)
flat(KEEPI.x, KEEPI.z + 3, 9, 5)
flat(CAMP.x, CAMP.z, CAMP.r + 2, 4)
flat(HUB.x, HUB.z, 9, 4)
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
SPRING.y = rawAt(SPRING.x, SPRING.z) - 0.12
ICE.y = rawAt(ICE.x, ICE.z)
export const SQUARES = [PLAZA, MARKET_SQ, FROST_SQ, HAVEN_SQ]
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
  if (s === LAKE) return flatten(lakeTop(x, z), x, z)
  const lx = x - s.x, lz = z - s.z, e = rimAt(s, Math.atan2(lz, lx)) - Math.hypot(lx, lz)
  // (flattened for what's built there, but never above its own rounded edge)
  const h = flatten(s.y + farTop(s, lx, lz), x, z) - 2.2 * (1 - smooth(0, Math.min(6, s.r * 0.3), e)) ** 2 * 0.5
  // the hot spring's pool: a metre deep, its lip just under the water
  const dp = Math.hypot(x - SPRING.x, z - SPRING.z)
  if (s === FROST && dp < SPRING.r + 2) return Math.min(h, dp < SPRING.r ? SPRING.y - 0.08 - 0.95 * (1 - smooth(SPRING.r - 1.4, SPRING.r, dp)) : SPRING.y - 0.08 + (dp - SPRING.r) * 0.5)
  return h
}
/** Any isle's top at world (x, z) (it must be on it). */
export const topOf = (s: Isle, x: number, z: number) => (s.main ? mainTop(x, z) : s.town ? townTop(s, x, z) : s.y + farTop(s, x - s.x, z - s.z))

// ---- the rope bridges: from the village's edge to each hamlet's, their decks sagging between
export type Bridge = { ax: number; ay: number; az: number; bx: number; by: number; bz: number; sag: number; half: number }
const span = (s: Isle, t: Isle): Bridge => {
  // (each end a few metres in from its isle's rim, on the line between their middles)
  const a = Math.atan2(t.z - s.z, t.x - s.x), b = a + Math.PI
  const ra = rimAt(s, a) - 4, rb = rimAt(t, b) - 3
  const ax = s.x + Math.cos(a) * ra, az = s.z + Math.sin(a) * ra, bx = t.x + Math.cos(b) * rb, bz = t.z + Math.sin(b) * rb
  return { ax, ay: 0, az, bx, by: 0, bz, sag: 0.05 * Math.hypot(bx - ax, bz - az), half: 0.85 }
}
// (the hamlets' first, in TOWNS' order: the ways below count on it; then Frostpeak's and Haven's)
export const BRIDGES: Bridge[] = [...TOWNS.map(t => span(MAIN, t)), span(FROST, FROST2), span(HAVEN, HAVEN2)]
const [, , , FB, HB] = BRIDGES
/** The deck's walking height at (x, z), or -Infinity off it. */
export function deckAt(b: Bridge, x: number, z: number) {
  const vx = b.bx - b.ax, vz = b.bz - b.az, L2 = vx * vx + vz * vz, t = ((x - b.ax) * vx + (z - b.az) * vz) / L2
  if (t < 0 || t > 1) return -Infinity
  if (Math.abs((x - b.ax) * vz - (z - b.az) * vx) / Math.sqrt(L2) > b.half) return -Infinity
  return b.ay + (b.by - b.ay) * t - b.sag * 4 * t * (1 - t) + 0.1
}

// ---- Mirrormere's ways over the water: boardwalks on floats out from the hub (north to the market barge, south to the
// shore, east and west), and houseboats moored along them. Each is decks, rectangles you stand on at their height
// (groundY); the boats' cabins are solid (regions.ts builds it all)
export type Deck = { x0: number; x1: number; z0: number; z1: number; y: number }
export const DECKS: Deck[] = []
// (ax: its length along x, else z; dir: which way along it the bow is (toward the hub); side: which side of its
// boardwalk it's on; bow: the bow deck's middle, where its owner stands)
export type Houseboat = { x: number; z: number; ax: boolean; dir: number; side: number; len: number; beam: number; seed: number; bow: [number, number] }
export const HOUSEBOATS: Houseboat[] = []
export const WALK_Y = LAKE_W + 0.45, BOAT_Y = LAKE_W + 0.62, WALK_HALF = 1.1
export const BARGE = { x0: HUB.x - 9, x1: HUB.x + 9, z0: HUB.z - 31, z1: HUB.z - 19 }
const deck = (x0: number, x1: number, z0: number, z1: number, y: number) => DECKS.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y })
/** The boardwalks, each from its end at the hub (a, along x or z) out to b. */
export const BOARDWALKS: { ax: number; az: number; bx: number; bz: number }[] = []
const LAKE_PATHS: [number, number][][] = []
export const HIGH_BOARD = { x: 0, z: 0, y: 0 } // (its root, at the isle's rim; it runs 4 m north from there)
export const LAKE_SPAWN = { x: 0, z: 0, yaw: 0 } // (where you come in: the south boardwalk's foot, set below)
{
  // (the south one runs to the beach: where the ground comes up out of the water)
  let zs = HUB.z + 20
  while (lakeTop(HUB.x, zs) < LAKE_W + 0.4) zs += 0.5
  const ways = [[HUB.x, HUB.z + HUB.r - 1.5, HUB.x, zs + 1], [HUB.x + HUB.r - 1.5, HUB.z, HUB.x + 60, HUB.z], [HUB.x - HUB.r + 1.5, HUB.z, HUB.x - 60, HUB.z], [HUB.x, HUB.z - HUB.r + 1.5, HUB.x, BARGE.z1 + 0.5]]
  for (const [ax, az, bx, bz] of ways) {
    BOARDWALKS.push({ ax, az, bx, bz })
    deck(ax - (ax === bx ? WALK_HALF : 0), bx + (ax === bx ? WALK_HALF : 0), az - (az === bz ? WALK_HALF : 0), bz + (az === bz ? WALK_HALF : 0), WALK_Y)
  }
  deck(BARGE.x0, BARGE.x1, BARGE.z0, BARGE.z1, LAKE_W + 0.55)
  // the houseboats: alongside, their decks out to the boardwalk's edge (a step up from it)
  let seed = 0
  // (x, z: on the boardwalk's line, beside the boat's middle; the way gets a point beside its bow, to go aboard by)
  const moor = (way: [number, number][], x: number, z: number, ax: boolean, side: number, len: number, beam: number) => {
    const off = WALK_HALF + 0.2 + beam / 2, cx = ax ? x : x + side * off, cz = ax ? z + side * off : z
    const dir = -Math.sign(ax ? cx - HUB.x : cz - HUB.z), b = len * 0.3 * dir
    HOUSEBOATS.push({ x: cx, z: cz, ax, dir, side, len, beam, seed: seed++, bow: ax ? [cx + b, cz] : [cx, cz + b] })
    way.push(ax ? [x + b, z] : [x, z + b])
    const l = len / 2 - 0.9, w = beam / 2 - 0.3, edge = WALK_HALF - 0.05
    if (ax) deck(cx - l, cx + l, side > 0 ? z + edge : cz - w, side > 0 ? cz + w : z - edge, BOAT_Y)
    else deck(side > 0 ? x + edge : cx - w, side > 0 ? cx + w : x - edge, cz - l, cz + l, BOAT_Y)
  }
  const sWay: [number, number][] = [[HUB.x, HUB.z + HUB.r - 1.5]], eWay: [number, number][] = [[HUB.x + HUB.r - 1.5, HUB.z]], wWay: [number, number][] = [[HUB.x - HUB.r + 1.5, HUB.z]]
  for (const [i, d] of [24, 38, 52, 66, 80].entries()) {
    moor(sWay, HUB.x, HUB.z + d, false, 1, 10 + (i % 2), 4.4)
    moor(sWay, HUB.x, HUB.z + d + 3, false, -1, 9.5 + (i % 2) * 1.5, 4.2)
  }
  sWay.push([HUB.x, zs + 1])
  for (const [i, d] of [26, 42].entries())
    for (const sd of [1, -1]) {
      const way = sd > 0 ? eWay : wWay
      moor(way, HUB.x + sd * d, HUB.z, true, i ? -1 : 1, 10 + i, 4.4)
      moor(way, HUB.x + sd * (d + 2), HUB.z, true, i ? 1 : -1, 9.5, 4.2)
    }
  eWay.push([HUB.x + 60, HUB.z])
  wWay.push([HUB.x - 60, HUB.z])
  // (the boardwalks' far ends: a platform to fish from; off the west one, a diving board)
  deck(HUB.x + 59, HUB.x + 65, HUB.z - 3, HUB.z + 3, WALK_Y)
  deck(HUB.x - 65, HUB.x - 59, HUB.z - 3, HUB.z + 3, WALK_Y)
  deck(HUB.x - 69.5, HUB.x - 65, HUB.z - 0.35, HUB.z + 0.35, WALK_Y + 1.2)
  // and a high board off the north edge of the isle the spout throws you onto, to dive back in from
  const sc = SPOUT.to, top = sc.y + farTop(sc, 0, -rimAt(sc, -Math.PI / 2) + 1.5)
  HIGH_BOARD.x = sc.x
  HIGH_BOARD.z = sc.z - rimAt(sc, -Math.PI / 2)
  HIGH_BOARD.y = top + 0.25
  deck(sc.x - 0.4, sc.x + 0.4, HIGH_BOARD.z - 4, HIGH_BOARD.z + 2, HIGH_BOARD.y)
  // the ways folk walk: the boardwalks (and onto the barge), round the hub, and round the lake on its ridge
  const ring = (r: number, n: number, e = false) => Array.from({ length: n + 1 }, (_, k) => {
    const a = (k / n) * Math.PI * 2
    const d = e ? rimAt(LAKE, a) - r : r, c = e ? LAKE : HUB
    return [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d] as [number, number]
  })
  LAKE_PATHS.push(sWay, eWay, wWay, [[HUB.x, HUB.z - HUB.r + 1.5], [HUB.x, BARGE.z1 + 0.5], [HUB.x, (BARGE.z0 + BARGE.z1) / 2]])
  LAKE_PATHS.push(ring(9.5, 16), ...[0, 1, 2, 3].map(k => [[HUB.x + Math.cos((k * Math.PI) / 2) * 9.5, HUB.z + Math.sin((k * Math.PI) / 2) * 9.5], [HUB.x + Math.cos((k * Math.PI) / 2) * (HUB.r - 1.5), HUB.z + Math.sin((k * Math.PI) / 2) * (HUB.r - 1.5)]] as [number, number][]))
  const shore = ring(7, 40, true), south = shore[10]
  LAKE_PATHS.push(shore, [[HUB.x, zs + 1], [HUB.x, south[1]]])
  Object.assign(LAKE_SPAWN, { x: HUB.x + 2.5, z: zs + 2.5 })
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
  // Frostpeak: from the square to the bridge, the spring, the pond, and up the mountain by the ledge to the top
  [[FROST_SQ.x + 7.5, FROST_SQ.z + 2], at(FROST, 52, 30), [FB.ax, FB.az]],
  [[FROST_SQ.x - 5.5, FROST_SQ.z + 5], at(FROST, 12, 36), [SPRING.x + 4, SPRING.z - 4.5]],
  [[FROST_SQ.x + 4.5, FROST_SQ.z - 5.5], at(FROST, 40, 2), [ICE.x - 7, ICE.z + 6]],
  [[FROST_SQ.x - 5, FROST_SQ.z - 5], at(FROST, 14, 6), at(FROST, 15, -4), at(FROST, 4, -6), [LEDGE.x + 2, LEDGE.z + 1.5]],
  [[LEDGE.x - 2, LEDGE.z - 2], at(FROST, -12, -18), at(FROST, -18, -27), [CAIRN.x + 1.5, CAIRN.z + 1.5]],
  [[FB.bx, FB.bz], at(FROST2, -2, 2)],
  // Haven: the ring road, the streets out on the diagonals, the way east over the bridge to the docks and out the piers
  Array.from({ length: 33 }, (_, i) => [HAVEN.x + Math.cos((i / 32) * Math.PI * 2) * RING, HAVEN.z + Math.sin((i / 32) * Math.PI * 2) * RING] as [number, number]),
  ...[0.785, 2.356, 3.927, 5.498].map(a => [12.5, RING, 52].map(d => [HAVEN.x + Math.cos(a) * d, HAVEN.z + Math.sin(a) * d] as [number, number])),
  [[HAVEN.x + RING * Math.cos(-0.2), HAVEN.z + RING * Math.sin(-0.2)], at(HAVEN, 60, -14), [HB.ax, HB.az]],
  [[HB.bx, HB.bz], at(HAVEN2, -2, 0), [DOCK.x - 8, DOCK.z]],
  [[CLOCK.x, HAVEN_SQ.z - HAVEN_SQ.r + 0.5], [CLOCK.x, CLOCK.z + CLOCK.w / 2 + 0.8]],
]
for (const h of HOUSES) {
  const dx = Math.cos(h.face), dz = Math.sin(h.face)
  PATHS.push([[h.to[0], h.to[1]], [h.x + dx * (h.r + 0.9), h.z + dz * (h.r + 0.9)]])
}
PATHS.push(...LAKE_PATHS)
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
      const t = topOf(s, x, z)
      if (s.sky && y < t - 1.5) continue // (under an isle afloat over Mirrormere: the lake below it)
      g = s === LAKE ? Math.max(t, LAKE_W - 1.15) : t // (out of your depth there, you swim: in it to the chest)
      break
    }
  // (a deck counts from above it, not from under it)
  for (const b of BRIDGES) {
    const d = deckAt(b, x, z)
    if (d > g && d < y + 1.2) g = d
  }
  if (Math.abs(x - LAKE.x) < 140 && Math.abs(z - LAKE.z) < 140)
    for (const d of DECKS) if (x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1 && d.y > g && d.y < y + 1.2) g = d.y
  return g
}
// (each end on its isle's ground: no deck counts while they're found, or one with its ends still at 0 is the ground
// over an isle lower than that, as the Lookout is)
for (const b of BRIDGES) b.ay = b.by = -1e9
for (const [b, ay, by] of BRIDGES.map(b => [b, groundY(b.ax, 99, b.az), groundY(b.bx, 99, b.bz)] as const)) (b.ay = ay), (b.by = by)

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
        if (SQUARES.some(q => Math.hypot(x - q.x, z - q.z) < q.r + 0.5)) continue
        if (Math.hypot(x - CLOCK.x, z - CLOCK.z) < CLOCK.w * 0.75 || Math.hypot(x - DOCK.x + 8, z - DOCK.z) < 8) continue
        if (Math.hypot(x - POND.x, z - POND.z) < POND.r - 0.5) continue
        if (inIsle(LAKE, x, z)) continue // (Mirrormere's ground is glass, its rocks columns: regions.ts)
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

// ---- the maps the grass and flowers read, and the ground's own shader: one per region, a square round its isles
// (the village's: 1440² over 448 m). r: the ground's height; g: worn (0..1: short grass along the ways, bare earth under
// the stones); b: flowers (0..1); a: grass (0..1). The shaders read the eye's region's (`mapU`, `MAP_GLSL`: isles.ts
// swaps it as you go from one to another; they're far enough apart that nobody sees it happen).
export type Region = { id: string; name: string; x: number; z: number; half: number; n: number; spawn: { x: number; z: number; yaw: number }; tex?: THREE.DataTexture; cpu?: Float32Array }
export const REGIONS: Region[] = [
  { id: 'home', name: 'The Village', x: 0, z: 0, half: 224, n: 1440, spawn: SPAWN },
  { id: 'frost', name: 'Frostpeak', x: FROST.x + 20, z: FROST.z - 5, half: 196, n: 1024, spawn: { x: FROST_SQ.x + 6, z: FROST_SQ.z, yaw: Math.atan2(58, 52) } },
  { id: 'haven', name: 'Haven', x: HAVEN.x + 55, z: HAVEN.z - 10, half: 196, n: 1024, spawn: { x: HAVEN.x, z: HAVEN.z + 25, yaw: 0 } },
  { id: 'lake', name: 'Mirrormere', x: LAKE.x, z: LAKE.z, half: 140, n: 1024, spawn: LAKE_SPAWN },
]
/** The region a place is in (the nearest's middle). */
/** Is a place (camera-relative xz: the eye's added back) in another region than the eye's (uHere, its index)? Each
 * region is a world apart (AGENTS.md "The Isles"): another's isn't drawn, the draws they share (the isles' material,
 * the falls) told so here, per vertex. */
export const AWAY_GLSL = /* glsl */ `
  uniform float uHere;
  uniform vec3 uEye;
  bool away(vec2 p) {
    vec2 xz = p + uEye.xz;
    vec4 d = vec4(${REGIONS.map(r => `distance(xz, vec2(${r.x.toFixed(1)}, ${r.z.toFixed(1)}))`).join(', ')});
    return dot(d, vec4(equal(vec4(0.0, 1.0, 2.0, 3.0), vec4(uHere)))) > min(min(d.x, d.y), min(d.z, d.w)) + 0.5;
  }
`
export function regionOf(x: number, z: number) {
  let best = REGIONS[0], bd = Infinity
  for (const r of REGIONS) {
    const d = (x - r.x) ** 2 + (z - r.z) ** 2
    if (d < bd) (bd = d), (best = r)
  }
  return best
}
/** The isles a region's map covers. */
export const islesOf = (r: Region) => MAPPED.filter(s => Math.abs(s.x - r.x) < r.half && Math.abs(s.z - r.z) < r.half)
/** What the shaders read the map by (shared: every material that reads the map has these same two). */
export const mapU = { uMap: { value: null as THREE.Texture | null }, uMapAt: { value: new THREE.Vector3(0, 0, 224) } }
export const useRegion = (r: Region) => ((mapU.uMap.value = r.tex!), mapU.uMapAt.value.set(r.x, r.z, r.half))
export const MAP_GLSL = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uMapAt; // the region's middle (x, z) and half its width
  bool inMap(vec2 xz) { return abs(xz.x - uMapAt.x) < uMapAt.z && abs(xz.y - uMapAt.y) < uMapAt.z; }
  vec4 mapAt(vec2 xz) { return texture2D(uMap, (xz - uMapAt.xy) / (2.0 * uMapAt.z) + 0.5); }
`
/** Whether a place is in Frostpeak's snow, 0..1 (as the shaders have it: SNOW_GLSL). */
export const SNOW_GLSL = /* glsl */ `
  float snowAt(vec2 xz) { return 1.0 - smoothstep(175.0, 195.0, distance(xz, vec2(${REGIONS[1].x.toFixed(1)}, ${REGIONS[1].z.toFixed(1)}))); }
`
/** Mirrormere's ground (land.ts, water.ts): crater(), 1 on its isle; hexCell(), a grid of hexagons a unit across their
 * flats: (how far in from the cell's edge, 0 at it; the cell's id). */
export const CRATER_GLSL = /* glsl */ `
  float crater(vec2 xz) { return 1.0 - smoothstep(145.0, 152.0, distance(xz, vec2(${LAKE.x.toFixed(1)}, ${LAKE.z.toFixed(1)}))); }
  vec3 hexCell(vec2 p) {
    const vec2 s = vec2(1.0, 1.7320508);
    vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
    vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
    vec4 q = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hc.xy) : vec4(h.zw, hc.zw + 0.5);
    vec2 a = abs(q.xy);
    return vec3(0.5 - max(dot(a, s * 0.5), a.x), q.zw);
  }
`
/** The map at (x, z) (bakeMap() first): [height, worn, flowers, grass]; off every map, [-20, 0, 0, 0]. */
export function mapAt(x: number, z: number, out: number[] = [0, 0, 0, 0]) {
  const r = regionOf(x, z), { half, n, cpu } = r
  const u = (x - r.x + half) / (2 * half), v = (z - r.z + half) / (2 * half)
  if (!cpu || u < 0 || u >= 1 || v < 0 || v >= 1) return ((out[0] = -20), (out[1] = out[2] = out[3] = 0), out)
  const k = (Math.floor(v * n) * n + Math.floor(u * n)) * 4
  for (let c = 0; c < 4; c++) out[c] = cpu[k + c]
  return out
}
export function bakeMap(region: Region) {
  const { half, n } = region, data = new Uint16Array(n * n * 4), toH = THREE.DataUtils.toHalfFloat
  const cpu = (region.cpu = new Float32Array(n * n * 4))
  const isles = islesOf(region), houses = HOUSES.filter(h => Math.abs(h.x - region.x) < half && Math.abs(h.z - region.z) < half)
  const inField = (x: number, z: number) => x > FIELD.x0 && x < FIELD.x1 && z > FIELD.z0 && z < FIELD.z1
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = region.x + ((i + 0.5) / n) * 2 * half - half, z = region.z + ((j + 0.5) / n) * 2 * half - half, k = (j * n + i) * 4
      let isle: Isle | null = null, e = 0
      for (const s of isles) {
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
      let pd = pathDist(x, z)
      for (const q of SQUARES) pd = Math.min(pd, Math.hypot(x - q.x, z - q.z) - q.r + 1.1)
      // (worn along the ways, the grass short and thin there; bare only under the stones: below)
      let path = (1 - smooth(0.6, 1.6, pd)) * 0.45 * (0.7 + 0.6 * noise(x * 0.8, z * 0.8))
      let house = 0
      let flower = smooth(0.6, 0.85, fbm(x / 11 + 40, z / 11, 3)) * 0.7
      for (const h of houses) {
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
      // (Mirrormere: nothing grows on its glass)
      if (isle === LAKE) {
        if (y < LAKE_W + 0.05) wet = 1
        house = 1 // (bare, as under a house)
      }
      // (under snow: no flowers, and grass only where the hot spring keeps it clear; its pool, and the ice, wet)
      let snow = isle.snow ? 1 : 0
      if (snow) {
        const ds = Math.hypot(x - SPRING.x, z - SPRING.z)
        snow = smooth(SPRING.r + 3, SPRING.r + 7.5 + 2 * noise(x * 0.3, z * 0.3), ds)
        if (ds < SPRING.r + 0.3 || Math.hypot(x - ICE.x, z - ICE.z) < ICE.r + 0.3) wet = 1
        flower *= 1 - snow
      }
      const edge = smooth(0.4, 1.6, e)
      flower *= (1 - path) * (1 - house) * (1 - wet) * edge * (1 - snow)
      const grass = (1 - path * 0.6) * (1 - house) * (1 - wet) * edge * (1 - snow)
      cpu.set([y, path, flower, grass], k)
    }
  // bare earth under each stone and step, a hand's width past its edge
  for (const st of STONES) {
    if (Math.abs(st.x - region.x) > half || Math.abs(st.z - region.z) > half) continue
    const c = Math.cos(st.ry), sn = Math.sin(st.ry), R = Math.max(st.rx, st.rz) + 0.3
    const i0 = Math.floor(((st.x - region.x - R + half) / (2 * half)) * n), i1 = Math.ceil(((st.x - region.x + R + half) / (2 * half)) * n)
    const j0 = Math.floor(((st.z - region.z - R + half) / (2 * half)) * n), j1 = Math.ceil(((st.z - region.z + R + half) / (2 * half)) * n)
    for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
        const x = region.x + ((i + 0.5) / n) * 2 * half - half - st.x, z = region.z + ((j + 0.5) / n) * 2 * half - half - st.z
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
  return (region.tex = t)
}
