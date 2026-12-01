// The lie of the land under the dome (AGENTS.md "The dome"). The town's cross of blocks stays level; round it, out to
// the ring wall, the meadow rolls up into wooded hills that bury the wall's foot (so from inside the horizon is trees
// and the painted ranges, not masonry), with one higher hill in the south-west to stand on above the roofs, and the
// avenues to the gates through cuttings. After Small Magic's meadow (v2.2.1, src/meadow/world.js: MIT, Copyright (c)
// 2026 Patch, LICENSES/small-magic.txt), which lies in a bowl of hills.
//
// One function of a place in the town's frame (metres), used by the terrain's workers (so it's what you walk on), the
// town (what stands on it) and, baked into a texture (garden.ts), the grass. No imports: the workers load it.

export const DOME = { r: 220, h: 85, wall: 6.5 } // radius of its footprint, its glass's height over the wall, the wall's
// Its gates: airlocks through the wall where four streets meet it (angle in the town's plan, from +x toward +z).
const E = Math.sqrt(DOME.r * DOME.r - 35 * 35)
export const GATES = [[-E, 35], [E, -35], [35, -E], [-35, E]].map(([x, z]) => ({ x, z, a: Math.atan2(z, x) })) // W, E, N, S
export const GATE = { half: 3.2, len: 9, h: 5.5 } // the passage: half its width, its length through the wall, its height
// the town's blocks under the dome make a cross (town.ts): its arms, out to the lanes round them, are this long and wide
export const ARM = 178, ARM_W = 108
// the hill: where, how far its foot is, how high
export const HILL = { x: -132, z: 132, r: 34, h: 8.5 }
// the pond, in the hollow across from it: where, and how far its banks are (its water is at the town's level, relief 0,
// about 12 m out from its middle)
export const POND = { x: 128, z: -126, r: 15 }

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}
const hash = (i: number, j: number) => {
  const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
  return h - Math.floor(h)
}
const noise = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z)
  let u = x - i, v = z - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
// (the side of a cutting: from its floor up to the hillside)
const cut = (dist: number) => smooth(5.5, 21, dist)
const box = (x: number, z: number, hx: number, hz: number) => {
  const dx = Math.abs(x) - hx, dz = Math.abs(z) - hz
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0)
}

/** How far outside the town's cross of blocks a place is (m; below 0 inside it). */
export const outsideTown = (x: number, z: number) => Math.min(box(x, z, ARM, ARM_W), box(x, z, ARM_W, ARM))

/** How far the ground is raised at (x, z) in the town's frame, over the level the town is built at (m). */
export function domeRelief(x: number, z: number) {
  const d = Math.hypot(x, z)
  if (d > DOME.r + 0.7) return 0
  const s = outsideTown(x, z)
  if (s <= 0) return 0
  // up from the town toward the wall, in long rolls
  const rise = smooth(2, 42, s)
  let h = rise * (3.6 + 3.2 * (noise(x * 0.016 + 4, z * 0.016) - 0.5)) + rise * 1.8 * (noise(x * 0.05 + 11, z * 0.05) - 0.5)
  // and steeper toward the wall, to bury its foot
  h += 3.2 * smooth(DOME.r - 45, DOME.r - 5, d) * smooth(0, 10, s)
  h += HILL.h * smooth(HILL.r, 4, Math.hypot(x - HILL.x, z - HILL.z) + 5 * (noise(x * 0.06 + 3, z * 0.06 + 9) - 0.5))
  // the pond: the land comes down to it, level, and its bed goes down under the water
  const pd = Math.hypot(x - POND.x, z - POND.z) + 2.4 * (noise(x * 0.09 + 21, z * 0.09) - 0.5)
  if (pd < POND.r + 16) {
    const toward = smooth(POND.r + 16, POND.r + 2, pd)
    h = h * (1 - toward) + (0.35 - 1.5 * smooth(POND.r + 0.5, POND.r * 0.3, pd)) * toward
  }
  // no higher than a parapet's height under the wall's top at the wall (the dome's glass starts there)
  const near = smooth(DOME.r - 22, DOME.r - 2, d), top = DOME.wall - 1.4
  if (h > top) h = h * (1 - near) + top * near
  // the avenues to the gates go through cuttings
  if (x < 0) h *= cut(Math.abs(z - 35))
  if (x > 0) h *= cut(Math.abs(z + 35))
  if (z < 0) h *= cut(Math.abs(x - 35))
  if (z > 0) h *= cut(Math.abs(x + 35))
  // and under the wall it comes down to the level outside
  return h * smooth(DOME.r + 0.7, DOME.r - 0.4, d) * smooth(0, 4, s)
}
