// The GLSL noise from src/glsl.ts, ported to TypeScript so the CPU (terrain tiles, collision) builds the same ground the
// GPU bakes paint. The simplex lattice hashing is integer arithmetic that float32 and float64 both do exactly; the crater
// hash rounds every step to float32 (Math.fround) the way the GPU does, so craters land in the same places. No
// allocations: these run millions of times per second in the tile workers.

const f32 = Math.fround

function mod289(x: number) {
  return x - Math.floor(x * (1 / 289)) * 289
}
function permute(x: number) {
  return mod289((x * 34 + 1) * x)
}

const N_ = 0.142857142857
const NSX = N_ * 2, NSY = N_ * 0.5 - 1, NSZ = N_

function corner(p: number, x: number, y: number, z: number) {
  let m = 0.6 - (x * x + y * y + z * z)
  if (m <= 0) return 0
  const j = p - 49 * Math.floor(p * NSZ * NSZ)
  const xq = Math.floor(j * NSZ)
  const yq = Math.floor(j - 7 * xq)
  const gx = xq * NSX + NSY, gy = yq * NSX + NSY
  const h = 1 - Math.abs(gx) - Math.abs(gy)
  const sh = h <= 0 ? -1 : 0
  const ax = gx + (Math.floor(gx) * 2 + 1) * sh
  const ay = gy + (Math.floor(gy) * 2 + 1) * sh
  const norm = 1.79284291400159 - 0.85373472095314 * (ax * ax + ay * ay + h * h)
  m *= m
  return m * m * norm * (ax * x + ay * y + h * z)
}

// 3D simplex noise (Ian McEwan, Stefan Gustavson; MIT), as in glsl.ts. Roughly -1..1.
export function snoise(vx: number, vy: number, vz: number) {
  const s = (vx + vy + vz) * (1 / 3)
  const i0 = Math.floor(vx + s), j0 = Math.floor(vy + s), k0 = Math.floor(vz + s)
  const t = (i0 + j0 + k0) * (1 / 6)
  const x0 = vx - i0 + t, y0 = vy - j0 + t, z0 = vz - k0 + t
  const gx = x0 >= y0 ? 1 : 0, gy = y0 >= z0 ? 1 : 0, gz = z0 >= x0 ? 1 : 0
  const lx = 1 - gx, ly = 1 - gy, lz = 1 - gz
  const i1 = Math.min(gx, lz), j1 = Math.min(gy, lx), k1 = Math.min(gz, ly)
  const i2 = Math.max(gx, lz), j2 = Math.max(gy, lx), k2 = Math.max(gz, ly)
  const ii = mod289(i0), jj = mod289(j0), kk = mod289(k0)
  const p0 = permute(permute(permute(kk) + jj) + ii)
  const p1 = permute(permute(permute(kk + k1) + jj + j1) + ii + i1)
  const p2 = permute(permute(permute(kk + k2) + jj + j2) + ii + i2)
  const p3 = permute(permute(permute(kk + 1) + jj + 1) + ii + 1)
  return (
    42 *
    (corner(p0, x0, y0, z0) +
      corner(p1, x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6) +
      corner(p2, x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3) +
      corner(p3, x0 - 0.5, y0 - 0.5, z0 - 0.5))
  )
}

// Fractal sum, as fbm() in glsl.ts.
export function fbm(x: number, y: number, z: number, octaves: number) {
  let a = 0.5, s = 0, n = 0
  for (let i = 0; i < octaves; i++) {
    s += a * snoise(x, y, z)
    n += a
    x = x * 2.03 + 1.7
    y = y * 2.03 + 9.2
    z = z * 2.03 + 3.1
    a *= 0.5
  }
  return s / n
}

// hash33 from glsl.ts, rounded to float32 at every step as the GPU computes it. Writes HX, HY, HZ.
let HX = 0, HY = 0, HZ = 0
const K1 = f32(0.1031), K2 = f32(0.103), K3 = f32(0.0973), K33 = f32(33.33)
const fract32 = (v: number) => f32(v - Math.floor(v))
function hash33gpu(px: number, py: number, pz: number) {
  let x = fract32(f32(px * K1)), y = fract32(f32(py * K2)), z = fract32(f32(pz * K3))
  const d = f32(f32(f32(x * f32(y + K33)) + f32(y * f32(x + K33))) + f32(z * f32(z + K33)))
  x = f32(x + d)
  y = f32(y + d)
  z = f32(z + d)
  HX = fract32(f32(f32(x + y) * z))
  HY = fract32(f32(f32(x + x) * y))
  HZ = fract32(f32(f32(y + x) * x))
}

// A fast integer hash for the detail layers only the CPU computes (nothing on the GPU has to agree with them).
function hash33int(ix: number, iy: number, iz: number, seed: number) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(iz | 0, 1274126177) + Math.imul(seed, 2246822519)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  HX = (h >>> 0) / 4294967296
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h ^= h >>> 13
  HY = (h >>> 0) / 4294967296
  h = Math.imul(h ^ (h >>> 16), 3266489917)
  h ^= h >>> 16
  HZ = (h >>> 0) / 4294967296
}

// Impact craters on a lattice, as craters() in glsl.ts: a bowl, a raised rim, ~-1..0.4. `seed` < 0 uses the GPU hash
// (layers the bake also paints); otherwise the integer hash with that seed.
export function craters(px: number, py: number, pz: number, chance: number, seed = -1) {
  const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz)
  const fx = px - ix, fy = py - iy, fz = pz - iz
  let h = 0
  for (let z = -1; z <= 1; z++)
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        if (seed < 0) hash33gpu(ix + x, iy + y, iz + z)
        else hash33int(ix + x, iy + y, iz + z, seed)
        if (HZ > chance) continue
        const rad = 0.18 + 0.3 * HX * HX
        const dx = x + HX - fx, dy = y + HY - fy, dz = z + HZ - fz
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / rad
        if (d > 2.2) continue
        const bowl = d < 1 ? d * d - 1 : 0
        const r = (d - 1) * 3.5
        h += bowl * 0.8 + Math.exp(-r * r) * 0.3
      }
  return h
}

export function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}
