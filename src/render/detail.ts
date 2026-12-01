import * as THREE from 'three'

// A small tileable texture of ground detail, made once at load: rg = surface slope (a normal's tilt), b = brightness
// variation, a = height. The terrain reads it at two scales so regolith has grain right up to your boots.
export function detailTexture(size = 256, seed = 7) {
  let s = seed
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
  const H = new Float32Array(size * size), A = new Float32Array(size * size)
  const octave = (period: number, amp: number, into: Float32Array) => {
    const g = new Float32Array(period * period).map(() => rnd() * 2 - 1)
    const cell = size / period
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = x / cell, fy = y / cell
        const ix = Math.floor(fx), iy = Math.floor(fy)
        let tx = fx - ix, ty = fy - iy
        tx = tx * tx * (3 - 2 * tx)
        ty = ty * ty * (3 - 2 * ty)
        const at = (i: number, j: number) => g[((j + period) % period) * period + ((i + period) % period)]
        const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx
        const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx
        into[y * size + x] += (a + (b - a) * ty) * amp
      }
  }
  for (const [p, a] of [[4, 1], [8, 0.55], [16, 0.32], [32, 0.2], [64, 0.12], [128, 0.07]]) octave(p, a, H)
  for (const [p, a] of [[8, 1], [32, 0.5], [128, 0.3]]) octave(p, a, A)
  // pebbles and clods: little round bumps
  for (let k = 0; k < 900; k++) {
    const cx = rnd() * size, cy = rnd() * size, r = 0.8 + rnd() * rnd() * 4, h = 0.25 + rnd() * 0.6
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++)
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const d = Math.hypot(x - cx, y - cy) / r
        if (d >= 1) continue
        const i = ((y + size) % size) * size + ((x + size) % size)
        H[i] += h * Math.sqrt(1 - d * d) * 0.6
        A[i] += 0.25 * h
      }
  }
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => H[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.5, dy = (at(x, y + 1) - at(x, y - 1)) * 2.5
      data[i * 4] = Math.max(0, Math.min(255, 128 + dx * 127))
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + dy * 127))
      data[i * 4 + 2] = Math.max(0, Math.min(255, 128 + A[i] * 70))
      data[i * 4 + 3] = Math.max(0, Math.min(255, 128 + H[i] * 60))
    }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}
