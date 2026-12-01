import { craters, fbm, smoothstep } from './noise'
import { domeRelief } from '../city/relief'

// Vesk's ground, as one function of direction (unit vector, Vesk's own frame) → distance from its centre in metres.
//
// The first five layers are the ones the GPU bakes into Vesk's colour and normal cube (MOON_HEIGHT in bodies.ts), so
// the ground you land on is the ground you saw from orbit. Below 1.7 km the bake stops and the CPU carries on: craters
// down to a few metres across, and gentle undulation. Crater sizes and depths follow the Moon's: big ones shallow
// (complex craters, depth ~5-10% of width), small ones subdued by billions of years of micrometeorite gardening.
// Then the stamps: ground the base levelled, the berm round the pad, the skylight pit.

export function veskBake(x: number, y: number, z: number) {
  let h = fbm(x * 2.2, y * 2.2, z * 2.2, 6) * 0.22
  h += craters(x * 3.5, y * 3.5, z * 3.5, 0.55) * 0.12
  h += craters(x * 9 + 3, y * 9 + 3, z * 9 + 3, 0.5) * 0.05
  h += craters(x * 24 + 7, y * 24 + 7, z * 24 + 7, 0.45) * 0.02
  h += craters(x * 64 + 1, y * 64 + 1, z * 64 + 1, 0.4) * 0.007
  return h
}

export function veskDetail(x: number, y: number, z: number) {
  let h = craters(x * 170 + 11, y * 170 + 11, z * 170 + 11, 0.42, 1) * 0.0027
  h += craters(x * 450 + 5, y * 450 + 5, z * 450 + 5, 0.4, 2) * 0.00105
  h += craters(x * 1200 + 2, y * 1200 + 2, z * 1200 + 2, 0.38, 3) * 0.0004
  h += craters(x * 3200 + 9, y * 3200 + 9, z * 3200 + 9, 0.36, 4) * 0.00016
  h += craters(x * 8500 + 4, y * 8500 + 4, z * 8500 + 4, 0.35, 5) * 0.00006
  h += fbm(x * 160 + 31, y * 160 + 31, z * 160 + 31, 9) * 0.0016
  return h
}

// Changes the base makes to the ground, in the base's own frame: x east, z south, metres from its origin.
export type Stamp =
  | { kind: 'flat'; x: number; z: number; r0: number; r1: number; h?: number } // level to the site height (+h), fully inside r0
  | { kind: 'ring'; x: number; z: number; r: number; w: number; h: number; gap: number; gapHalf: number } // a berm
  | { kind: 'pit'; x: number; z: number; r: number; depth: number } // a skylight: steep walls down to a floor
  // the hills under the old town's dome (city/relief.ts), in the town's own frame: upright at (x, z), raised h (as its
  // 'flat' is), which world.ts builds the town in
  | { kind: 'dome'; x: number; z: number; h: number }

export type Site = {
  origin: number[] // base origin in Vesk's frame (on the levelled ground)
  east: number[]
  up: number[]
  south: number[]
  stamps: Stamp[]
}

export type Shape = { radius: number; relief: number; site?: Site }

// Returns radius(x, y, z) for a unit direction. Allocation-free.
export function veskShape(shape: Shape) {
  const R = shape.radius, A = shape.relief * shape.radius
  const site = shape.site
  if (!site) return (x: number, y: number, z: number) => R + A * (veskBake(x, y, z) + veskDetail(x, y, z))
  const [ox, oy, oz] = site.origin
  const [ex, ey, ez] = site.east
  const [ux, uy, uz] = site.up
  const [sx, sy, sz] = site.south
  const rSite = Math.hypot(ox, oy, oz)
  const reach = Math.cos(4500 / R)
  const stamps = site.stamps
  // a dome's frame in Vesk's: its middle, and its x and z (the site's east and south, turned to stand upright there)
  const frames = stamps.map(s => {
    if (s.kind !== 'dome') return null
    const d = [ox + ex * s.x + sx * s.z, oy + ey * s.x + sy * s.z, oz + ez * s.x + sz * s.z]
    const l = Math.hypot(d[0], d[1], d[2])
    for (let i = 0; i < 3; i++) d[i] /= l
    // the least turn from the site's up to there (Rodrigues): v' = v c + k × v + k (k · v) / (1 + c), k = up × d
    const k = [uy * d[2] - uz * d[1], uz * d[0] - ux * d[2], ux * d[1] - uy * d[0]], c = ux * d[0] + uy * d[1] + uz * d[2]
    const turn = (v: number[]) => {
      const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2]
      return [0, 1, 2].map(i => v[i] * c + (k[(i + 1) % 3] * v[(i + 2) % 3] - k[(i + 2) % 3] * v[(i + 1) % 3]) + (k[i] * kv) / (1 + c))
    }
    const rr = rSite + s.h
    return { r: rr, o: d.map(v => v * rr), X: turn([ex, ey, ez]), Z: turn([sx, sy, sz]) }
  })
  return (x: number, y: number, z: number) => {
    let r = R + A * (veskBake(x, y, z) + veskDetail(x, y, z))
    if (x * ux + y * uy + z * uz < reach) return r
    // where this direction meets the site's level, in the site's frame
    const px = x * rSite - ox, py = y * rSite - oy, pz = z * rSite - oz
    const E = px * ex + py * ey + pz * ez, S = px * sx + py * sy + pz * sz
    for (let i = 0; i < stamps.length; i++) {
      const s = stamps[i]
      if (s.kind === 'dome') {
        const f = frames[i]!
        const qx = x * f.r - f.o[0], qy = y * f.r - f.o[1], qz = z * f.r - f.o[2]
        const lx = qx * f.X[0] + qy * f.X[1] + qz * f.X[2], lz = qx * f.Z[0] + qy * f.Z[1] + qz * f.Z[2]
        if (lx * lx + lz * lz < 52000) r += domeRelief(lx, lz)
        continue
      }
      const dx = E - s.x, dz = S - s.z
      const d = Math.sqrt(dx * dx + dz * dz)
      if (s.kind === 'flat') {
        if (d > s.r1) continue
        const w = smoothstep(s.r1, s.r0, d)
        // graded regolith: flat, with a few centimetres of lumps left in it
        const lumps = fbm(x * 30000, y * 30000, z * 30000, 3) * 0.06
        r += (rSite + (s.h ?? 0) + lumps - r) * w
      } else if (s.kind === 'ring') {
        const t = (d - s.r) / s.w
        if (t * t >= 1) continue
        let a = Math.atan2(dz, dx) - s.gap
        a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))
        const open = smoothstep(s.gapHalf, s.gapHalf + 0.12, a)
        const b = 1 - t * t
        r += s.h * b * Math.sqrt(b) * open
      } else {
        if (d > s.r + 14) continue
        const lip = d - s.r - 5
        r += 1.4 * Math.exp(-(lip * lip) / 18) - s.depth * smoothstep(s.r + 1.5, s.r - 7, d)
      }
    }
    return r
  }
}
