import * as THREE from 'three'
import { DOME, GATES, airUniforms } from './air'
import { ARM, ARM_W, POND, domeRelief } from './relief'

// The garden's map: what's where on the ground under the dome, painted once at load into a 512² picture over it (0.9 m
// a texel), read by the ground (terrain.ts), the grass and the flowers (grass.ts). r: bare earth (the lanes, the paths),
// g: paving (the avenues, the square), b: how thick flowers grow, a: how well grass grows.

export type GardenPlan = {
  houses: { x0: number; z0: number; x1: number; z1: number; door: number[] }[]
  parks: number[][]
  lines: number[]
  pitch?: number[] | null
}

const N = 512
export const GARDEN_SPAN = 2 * (DOME.r + 10)

export function gardenMap(plan: GardenPlan) {
  const R = new Float32Array(N * N), G = new Float32Array(N * N), B = new Float32Array(N * N), Gr = new Float32Array(N * N)
  const cell = GARDEN_SPAN / N
  const X = (i: number) => (i + 0.5) * cell - GARDEN_SPAN / 2
  const I = (x: number) => Math.floor((x + GARDEN_SPAN / 2) / cell)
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
  const ss = (e0: number, e1: number, x: number) => THREE.MathUtils.smoothstep(x, e0, e1)
  // every texel inside the shape's box (plus `pad`): f(index, x, z)
  const each = (x0: number, z0: number, x1: number, z1: number, pad: number, f: (k: number, x: number, z: number) => void) => {
    for (let j = Math.max(0, I(z0 - pad)); j <= Math.min(N - 1, I(z1 + pad)); j++)
      for (let i = Math.max(0, I(x0 - pad)); i <= Math.min(N - 1, I(x1 + pad)); i++) f(j * N + i, X(i), X(j))
  }
  // meadow everywhere inside the wall; flowers in drifts
  each(-GARDEN_SPAN / 2, -GARDEN_SPAN / 2, GARDEN_SPAN / 2, GARDEN_SPAN / 2, 0, (k, x, z) => {
    const d = Math.hypot(x, z)
    Gr[k] = 1 - ss(DOME.r - 3.5, DOME.r - 2, d)
    // (a few anywhere; in drifts, more)
    B[k] = 0.06 + ss(0.64, 0.86, noise(x * 0.045 + 70, z * 0.045)) * 0.32 + ss(0.8, 0.93, noise(x * 0.11 + 9, z * 0.11)) * 0.16
    // a border of flowers along the foot of the wall
    const border = ss(DOME.r - 5.5, DOME.r - 4, d) * (1 - ss(DOME.r - 2.5, DOME.r - 1.5, d))
    B[k] = Math.max(B[k], border)
    R[k] = Math.max(R[k], (1 - Gr[k]) * (1 - ss(DOME.r - 0.5, DOME.r, d)))
    // the pond (relief.ts): nothing grows under its water, and its edge is a margin of wet earth
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 4) {
      const h = domeRelief(x, z), wet = 1 - ss(0.1, 0.32, h + 0.12 * (noise(x * 0.7, z * 0.7) - 0.5))
      Gr[k] *= 1 - wet
      B[k] *= 1 - wet
      R[k] = Math.max(R[k], wet)
    }
  })
  // the lanes: earth, wandering a little; the two avenues each way are paved. They run as far as the town's blocks
  // (relief.ts), past which the land rises; an avenue with a gate at its end goes on through its cutting to the gate.
  for (const v of plan.lines) {
    if (Math.abs(v) > DOME.r) continue
    const e = Math.sqrt(DOME.r * DOME.r - v * v)
    const paved = Math.abs(v) < 40
    for (const ns of [true, false]) {
      const reach = (Math.abs(v) <= ARM_W ? ARM : ARM_W) + 1
      const g = GATES.find(g => (ns ? Math.abs(g.x - v) < 0.5 && Math.abs(g.z) > Math.abs(g.x) : Math.abs(g.z - v) < 0.5 && Math.abs(g.x) > Math.abs(g.z)))
      const toward = g ? Math.sign(ns ? g.z : g.x) : 0
      const lo = toward < 0 ? -e : -reach, hi = toward > 0 ? e : reach
      each(ns ? v - 6 : lo - 2, ns ? lo - 2 : v - 6, ns ? v + 6 : hi + 2, ns ? hi + 2 : v + 6, 0, (k, x, z) => {
        const a = ns ? z : x, l = (ns ? x : z) - v
        // (its ends, where it isn't a gate: it gives out into the grass)
        const end = (toward < 0 ? 1 : ss(lo - 2, lo + 2, a + 1.5 * noise(x * 0.4, z * 0.4))) * (toward > 0 ? 1 : 1 - ss(hi - 2, hi + 2, a + 1.5 * noise(x * 0.4, z * 0.4)))
        if (paved) {
          const c = (1 - ss(3.3, 3.7, Math.abs(l))) * end
          G[k] = Math.max(G[k], c)
          Gr[k] *= 1 - c
          B[k] *= 1 - c
          R[k] *= 1 - c
        } else {
          const w = 1.7 + 0.5 * noise(a * 0.08, v), c = (1 - ss(w - 0.5, w + 0.4, Math.abs(l - 0.6 * Math.sin(a * 0.05 + v)))) * end
          R[k] = Math.max(R[k], c)
          Gr[k] *= 1 - c * 0.95
          B[k] *= 1 - c
        }
      })
    }
  }
  // the square: a paved round in its middle, an earth path round it, and paths out to the avenues' crossings
  each(-40, -40, 40, 40, 0, (k, x, z) => {
    const d = Math.hypot(x, z)
    const plaza = 1 - ss(8.5, 9.2, d)
    const ring = 1 - ss(0.9, 1.4, Math.abs(d - 21))
    const diag = (1 - ss(0.8, 1.3, Math.min(Math.abs(x - z), Math.abs(x + z)) / Math.SQRT2)) * ss(8, 9, d)
    G[k] = Math.max(G[k], plaza)
    R[k] = Math.max(R[k], Math.max(ring, diag) * (1 - plaza))
    const bare = Math.max(plaza, ring, diag)
    Gr[k] *= 1 - bare
    B[k] *= 1 - bare
  })
  // the pitch (play.ts): mown, no flowers
  if (plan.pitch) {
    const [x0, z0, x1, z1] = plan.pitch
    each(x0, z0, x1, z1, 3, (k, x, z) => {
      const d = Math.max(x0 - x, x - x1, z0 - z, z - z1)
      const c = 1 - ss(0.5, 2.5, d)
      B[k] *= 1 - c
      Gr[k] *= 1 - 0.52 * c
    })
  }
  // houses: nothing grows under them, a bed of flowers along each front, and a path of flags from the door to the lane
  for (const h of plan.houses) {
    each(h.x0, h.z0, h.x1, h.z1, 2.2, (k, x, z) => {
      const dx = Math.max(h.x0 - x, x - h.x1, 0), dz = Math.max(h.z0 - z, z - h.z1, 0), d = Math.hypot(dx, dz)
      const under = 1 - ss(0.3, 0.7, d)
      const bed = (1 - ss(1.4, 2.0, d)) * (1 - under)
      Gr[k] *= 1 - under
      R[k] = Math.max(R[k], under * 0.6)
      B[k] = Math.max(B[k] * (1 - under), bed * 0.5)
    })
    // the door's path: straight out to the block's edge (the lane's side)
    const [dx, dz] = h.door
    const cx = (h.x0 + h.x1) / 2, cz = (h.z0 + h.z1) / 2
    const ux = Math.abs(dx - cx) > Math.abs(dz - cz) ? Math.sign(dx - cx) : 0, uz = ux ? 0 : Math.sign(dz - cz)
    each(Math.min(dx, dx + ux * 6), Math.min(dz, dz + uz * 6), Math.max(dx, dx + ux * 6), Math.max(dz, dz + uz * 6), 1.2, (k, x, z) => {
      const along = (x - dx) * ux + (z - dz) * uz, across = Math.abs((x - dx) * uz - (z - dz) * ux)
      const c = (1 - ss(0.55, 0.85, across)) * ss(-1.5, -1.0, along) * (1 - ss(5.5, 6.2, along))
      G[k] = Math.max(G[k], c)
      Gr[k] *= 1 - c
      B[k] *= 1 - c
    })
  }
  const data = new Uint8Array(N * N * 4)
  for (let k = 0; k < N * N; k++) {
    data[k * 4] = Math.round(THREE.MathUtils.clamp(R[k], 0, 1) * 255)
    data[k * 4 + 1] = Math.round(THREE.MathUtils.clamp(G[k], 0, 1) * 255)
    data[k * 4 + 2] = Math.round(THREE.MathUtils.clamp(B[k], 0, 1) * 255)
    data[k * 4 + 3] = Math.round(THREE.MathUtils.clamp(Gr[k], 0, 1) * 255)
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}

// How far the ground's raised under the dome (relief.ts), for the grass and whatever else is drawn on it in a shader:
// 0.9 m a texel, in half floats.
export function reliefMap() {
  const data = new Uint16Array(N * N), cell = GARDEN_SPAN / N
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) data[j * N + i] = THREE.DataUtils.toHalfFloat(domeRelief((i + 0.5) * cell - GARDEN_SPAN / 2, (j + 0.5) * cell - GARDEN_SPAN / 2))
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType)
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}

// The meadow's colours: fresh and yellow greens in broad swathes, dry patches, lush ones; and in alpha how tall it grows.
// After Small Magic's meadow (v2.2.1, MIT: LICENSES/small-magic.txt). Painted here, not worked out per blade per frame.
export function meadowMap() {
  const M = 256, cell = GARDEN_SPAN / M
  const hash = (x: number, y: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
    return h - Math.floor(h)
  }
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y)
    let u = x - i, v = y - j
    u = u * u * (3 - 2 * u)
    v = v * v * (3 - 2 * v)
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
  const ss = (e0: number, e1: number, x: number) => THREE.MathUtils.smoothstep(x, e0, e1)
  const u = airUniforms, g1 = u.uG1.value, g2 = u.uG2.value, g3 = u.uG3.value, g4 = u.uG4.value
  const tip = new THREE.Color()
  const data = new Uint16Array(M * M * 4)
  for (let j = 0; j < M; j++)
    for (let i = 0; i < M; i++) {
      const x = (i + 0.5) * cell - GARDEN_SPAN / 2, z = (j + 0.5) * cell - GARDEN_SPAN / 2
      const a = noise(x * 0.03 + 3, z * 0.03 + 3) * 0.65 + noise(x * 0.09 + 31, z * 0.09 + 31) * 0.35
      const lush = noise(x * 0.07 + 17, z * 0.07 + 17), dry = noise(x * 0.016 + 40, z * 0.016 + 40)
      tip.copy(g1).lerp(g2, ss(0.25, 0.75, a))
      tip.lerp(g3, ss(0.55, 0.85, dry) * 0.6)
      tip.lerp(g4, ss(0.55, 0.88, lush) * 0.75)
      const k = (j * M + i) * 4
      data[k] = THREE.DataUtils.toHalfFloat(tip.r)
      data[k + 1] = THREE.DataUtils.toHalfFloat(tip.g)
      data[k + 2] = THREE.DataUtils.toHalfFloat(tip.b)
      data[k + 3] = THREE.DataUtils.toHalfFloat(noise(x * 0.06 + 9, z * 0.06 + 9))
    }
  const tex = new THREE.DataTexture(data, M, M, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}
