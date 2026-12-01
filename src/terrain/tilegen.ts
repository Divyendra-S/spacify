// One terrain tile: a 33×33 grid of points on one cube face, pushed out onto the body's surface. Shared by the tile
// workers and by the main thread (which builds the six root tiles at load).
//
// Each tile is stored relative to its own centre (float64 in, small float32 numbers out), so the GPU never adds two
// big numbers to get a small one: that's what keeps the ground from shimmering under your boots.
//
// Per vertex, two RGBA32F texels: the fine position (xyz) with its packed normal (w), and the "coarse" position and
// normal: where the vertex sits on the next-coarser grid. The vertex shader slides between them with distance (CDLOD
// geomorphing), so detail fades in instead of popping, and a tile meets a coarser neighbour exactly.

export const GRID = 33
export const TEXELS = GRID * GRID

// Cube faces: outward normal n, then t (grid i) and b (grid j), with t × b = n so triangles wind outward.
export const FACES = [
  [1, 0, 0, 0, 0, -1, 0, 1, 0],
  [-1, 0, 0, 0, 0, 1, 0, 1, 0],
  [0, 1, 0, 1, 0, 0, 0, 0, -1],
  [0, -1, 0, 1, 0, 0, 0, 0, 1],
  [0, 0, 1, 1, 0, 0, 0, 1, 0],
  [0, 0, -1, -1, 0, 0, 0, 1, 0],
]

// Equal-angle cube mapping: tiles come out close to square all over the sphere.
export function faceDir(face: number, u: number, v: number, out: Float64Array | number[], o = 0) {
  const F = FACES[face]
  const a = Math.tan(u * Math.PI * 0.25), b = Math.tan(v * Math.PI * 0.25)
  const x = F[0] + a * F[3] + b * F[6], y = F[1] + a * F[4] + b * F[7], z = F[2] + a * F[5] + b * F[8]
  const l = 1 / Math.sqrt(x * x + y * y + z * z)
  out[o] = x * l
  out[o + 1] = y * l
  out[o + 2] = z * l
}

// Octahedral normal packed into one float32 (12 bits a side, exact below 2^24); unpacked in terrain.ts.
export function packNormal(x: number, y: number, z: number) {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1
  let u = x / l, v = y / l
  if (z < 0) {
    const ou = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1)
    v = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)
    u = ou
  }
  const iu = Math.round((u * 0.5 + 0.5) * 4095), iv = Math.round((v * 0.5 + 0.5) * 4095)
  return iu * 4096 + iv
}

export type TileInfo = { cx: number; cy: number; cz: number; radius: number; rMin: number; rMax: number }

const B = GRID + 2
const P = new Float64Array(B * B * 3) // positions with a one-vertex border (for normals)
const Nf = new Float64Array(TEXELS * 3)
const D = new Float64Array(3)

export function genTile(shape: (x: number, y: number, z: number) => number, face: number, level: number, tx: number, ty: number, fine: Float32Array, coarse: Float32Array): TileInfo {
  const n = 1 << level
  const size = 2 / n
  const u0 = -1 + tx * size, v0 = -1 + ty * size
  const step = size / (GRID - 1)
  for (let j = -1; j <= GRID; j++)
    for (let i = -1; i <= GRID; i++) {
      faceDir(face, u0 + i * step, v0 + j * step, D)
      const r = shape(D[0], D[1], D[2])
      const k = ((j + 1) * B + (i + 1)) * 3
      P[k] = D[0] * r
      P[k + 1] = D[1] * r
      P[k + 2] = D[2] * r
    }
  faceDir(face, u0 + size * 0.5, v0 + size * 0.5, D)
  const rc = shape(D[0], D[1], D[2])
  const cx = D[0] * rc, cy = D[1] * rc, cz = D[2] * rc

  let radius = 0, rMin = Infinity, rMax = 0
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++) {
      const k = ((j + 1) * B + (i + 1)) * 3
      const kl = k - 3, kr = k + 3, kd = k - B * 3, ku = k + B * 3
      const ax = P[kr] - P[kl], ay = P[kr + 1] - P[kl + 1], az = P[kr + 2] - P[kl + 2]
      const bx = P[ku] - P[kd], by = P[ku + 1] - P[kd + 1], bz = P[ku + 2] - P[kd + 2]
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx
      const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
      nx *= l
      ny *= l
      nz *= l
      const o = j * GRID + i
      Nf[o * 3] = nx
      Nf[o * 3 + 1] = ny
      Nf[o * 3 + 2] = nz
      const x = P[k] - cx, y = P[k + 1] - cy, z = P[k + 2] - cz
      fine[o * 4] = x
      fine[o * 4 + 1] = y
      fine[o * 4 + 2] = z
      fine[o * 4 + 3] = packNormal(nx, ny, nz)
      radius = Math.max(radius, Math.sqrt(x * x + y * y + z * z))
      const rr = Math.sqrt(P[k] * P[k] + P[k + 1] * P[k + 1] + P[k + 2] * P[k + 2])
      rMin = Math.min(rMin, rr)
      rMax = Math.max(rMax, rr)
    }

  // Where each vertex sits on the coarser grid: even vertices stay; odd ones sit halfway between their even
  // neighbours, along the same diagonal the triangles use (i,j)→(i+1,j+1).
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++) {
      const o = j * GRID + i
      const oi = i & 1, oj = j & 1
      let a = o, b = o
      if (oi && oj) (a = o - GRID - 1), (b = o + GRID + 1)
      else if (oi) (a = o - 1), (b = o + 1)
      else if (oj) (a = o - GRID), (b = o + GRID)
      for (let c = 0; c < 3; c++) coarse[o * 4 + c] = (fine[a * 4 + c] + fine[b * 4 + c]) * 0.5
      let nx = Nf[a * 3] + Nf[b * 3], ny = Nf[a * 3 + 1] + Nf[b * 3 + 1], nz = Nf[a * 3 + 2] + Nf[b * 3 + 2]
      const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
      nx *= l
      ny *= l
      nz *= l
      coarse[o * 4 + 3] = packNormal(nx, ny, nz)
    }
  return { cx, cy, cz, radius, rMin, rMax }
}
