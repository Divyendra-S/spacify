import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import { LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import type { Disc } from '../base/cistern'
import { ROCK_FRAG, type Scatter } from './scatter'

// Boulders: the rocks big enough to walk round (0.8 to 3.8 m across), round wherever you are near the
// Cistern. The rocks in ./scatter.ts are worked out on the GPU and have no colliders; these need them, so they're
// placed on the CPU. The ground in the base's frame is cut into 10 m cells; a hash of each cell says whether it holds
// a boulder (thicker in some stretches than others, none on cleared ground), where, how big and which way turned, and
// it's set on the terrain's own height. Cells are worked out once, the first time they come within reach. Three
// shapes, instanced (a draw each, and one more each in the near cascade); drawn out to 160 m, shrinking away past 120.

const CELL = 10
const REACH = 160
const SHAPES = 3
const POOL = 160 // per shape
const CELLS = Math.ceil(REACH / CELL)

type Cell = { n: number; x: number; y: number; z: number; r: number; h: number; shape: number; yaw: number; sx: number; sy: number; sz: number; tone: number; up: THREE.Vector3 }

const hash = (i: number, j: number, k: number) => {
  let h = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
// regional density: smooth noise over ~300 m
const region = (x: number, z: number) => {
  const fx = x / 300, fz = z / 300, i = Math.floor(fx), j = Math.floor(fz)
  let u = fx - i, v = fz - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  const a = hash(i, j, 9), b = hash(i + 1, j, 9), c = hash(i, j + 1, 9), d = hash(i + 1, j + 1, 9)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function shape(seed: number) {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < 30; i++) {
    const y = 1 - (2 * (i + 0.5)) / 30, r = Math.sqrt(1 - y * y), a = i * 2.39996 + hash(seed, i, 1) * 0.8
    const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
    v.x += (hash(seed, i, 2) - 0.5) * 0.3
    v.z += (hash(seed, i, 3) - 0.5) * 0.3
    pts.push(v.setLength(0.72 + 0.4 * hash(seed, i, 4)))
  }
  // broken, not grown: a few fracture planes slice it, each flattening whatever lies beyond it onto a face
  const nrm = new THREE.Vector3()
  for (let k = 0; k < 5; k++) {
    nrm.set(hash(seed, k, 20) - 0.5, (hash(seed, k, 21) - 0.5) * 0.6, hash(seed, k, 22) - 0.5).normalize()
    const cut = 0.45 + 0.3 * hash(seed, k, 23)
    for (const p of pts) {
      const d = p.dot(nrm) - cut
      if (d > 0) p.addScaledVector(nrm, -d)
    }
  }
  const g = new ConvexGeometry(pts)
  g.deleteAttribute('normal')
  if (g.getAttribute('uv')) g.deleteAttribute('uv')
  return mergeVertices(g)
}

export class Boulders {
  readonly group = new THREE.Group() // lives in the base's frame
  readonly discs: Disc[] = [] // colliders for the walker: the first `count`
  count = 0
  private readonly meshes: THREE.InstancedMesh[] = []
  private readonly tones: THREE.InstancedBufferAttribute[] = []
  private readonly cells = new Map<number, Cell>()
  private ci = Infinity
  private cj = Infinity
  private readonly clears: number[][] // x, z, radius: cleared ground (the Cistern's apron, the town)
  private readonly _o = new THREE.Object3D()
  private readonly _q = new THREE.Quaternion()
  private readonly _y = new THREE.Vector3(0, 1, 0)
  private readonly used = [0, 0, 0]

  // `centre`: the moon's centre in the base's frame (for each boulder's own up)
  constructor(scatter: Scatter, clears: number[][], private readonly centre: THREE.Vector3) {
    this.clears = clears
    const material = new THREE.ShaderMaterial({
      uniforms: scatter.shared,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        attribute float aTone;
        varying vec3 vPos, vUp, vRound;
        varying float vTone;
        void main() {
          mat4 m = modelMatrix * instanceMatrix;
          vec3 c = m[3].xyz, w = (m * vec4(position, 1.0)).xyz;
          float f = 1.0 - smoothstep(${(REACH - 40).toFixed(1)}, ${REACH.toFixed(1)}, length(c)); // shrink away at the edge of reach
          vec3 p = c + (w - c) * f;
          vPos = p;
          vRound = w - c;
          vUp = normalize(m[1].xyz);
          vTone = aTone;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: ROCK_FRAG,
    })
    for (let s = 0; s < SHAPES; s++) {
      const g = shape(s + 1)
      const tone = new THREE.InstancedBufferAttribute(new Float32Array(POOL), 1)
      g.setAttribute('aTone', tone)
      const m = new THREE.InstancedMesh(g, material, POOL)
      m.count = 0
      m.frustumCulled = false
      this.meshes.push(m)
      this.tones.push(tone)
      this.group.add(m)
    }
    for (let i = 0; i < SHAPES * POOL; i++) this.discs.push({ x: 0, z: 0, r: 0, y0: 0, y1: 0 })
  }

  private budget = 0 // new cells left to work out this frame (each may want the ground's height: ~20 µs)
  private done = false

  private cell(i: number, j: number, groundY: (x: number, y: number, z: number) => number) {
    const key = (i + 32768) * 65536 + (j + 32768)
    let c = this.cells.get(key)
    if (c) return c
    if (this.budget-- <= 0) return undefined
    c = { n: 0, x: 0, y: 0, z: 0, r: 0, h: 0, shape: 0, yaw: 0, sx: 1, sy: 1, sz: 1, tone: 0, up: new THREE.Vector3() }
    const x = (i + 0.15 + 0.7 * hash(i, j, 1)) * CELL, z = (j + 0.15 + 0.7 * hash(i, j, 2)) * CELL
    let p = 0.06 + 0.5 * THREE.MathUtils.smoothstep(region(x, z), 0.25, 0.8)
    for (const [cx, cz, cr] of this.clears) {
      const d = Math.hypot(x - cx, z - cz)
      p *= THREE.MathUtils.smoothstep(d, cr, cr + 60)
    }
    if (hash(i, j, 3) < p) {
      const u = hash(i, j, 4)
      c.n = 1
      c.r = 0.4 + 1.5 * Math.pow(u, 2.5) // mostly the smaller ones
      c.x = x
      c.z = z
      c.shape = Math.floor(hash(i, j, 5) * SHAPES)
      c.yaw = hash(i, j, 6) * Math.PI * 2
      c.sx = c.r * (0.85 + 0.3 * hash(i, j, 7))
      c.sz = c.r * (0.85 + 0.3 * hash(i, j, 8))
      c.sy = c.r * (0.5 + 0.35 * hash(i, j, 10))
      c.tone = hash(i, j, 11)
      c.up.set(x, 0, z).sub(this.centre).normalize()
      c.y = groundY(x, 0, z) - c.sy * (0.15 + 0.2 * hash(i, j, 12)) // settled into the dust
      c.h = c.y + c.sy * 1.05
    }
    if (this.cells.size > 20000) this.cells.clear()
    this.cells.set(key, c)
    return c
  }

  // Each frame, on foot or flying low near the base. `at`: the camera in the base's frame.
  update(at: THREE.Vector3, show: boolean, groundY: (x: number, y: number, z: number) => number) {
    this.group.visible = show
    if (!show) {
      this.count = 0
      this.ci = Infinity
      return
    }
    const i0 = Math.floor(at.x / CELL), j0 = Math.floor(at.z / CELL)
    if (i0 === this.ci && j0 === this.cj && this.done) return
    this.ci = i0
    this.cj = j0
    this.budget = 120 // (a first fill takes a few frames, not one long one)
    this.done = true
    const used = this.used
    used.fill(0)
    let k = 0
    for (let j = j0 - CELLS; j <= j0 + CELLS; j++)
      for (let i = i0 - CELLS; i <= i0 + CELLS; i++) {
        const c = this.cell(i, j, groundY)
        if (!c) {
          this.done = false
          continue
        }
        if (!c.n || Math.hypot(c.x - at.x, c.z - at.z) > REACH + 10 || used[c.shape] >= POOL) continue
        const o = this._o
        o.position.set(c.x, c.y, c.z)
        o.quaternion.setFromUnitVectors(this._y, c.up).multiply(this._q.setFromAxisAngle(this._y, c.yaw))
        o.scale.set(c.sx, c.sy, c.sz)
        o.updateMatrix()
        const n = used[c.shape]++
        this.meshes[c.shape].setMatrixAt(n, o.matrix)
        this.tones[c.shape].setX(n, c.tone)
        const d = this.discs[k++]
        d.x = c.x
        d.z = c.z
        d.r = Math.min(c.sx, c.sz) * 0.8
        d.y0 = c.y - 1
        d.y1 = c.h
      }
    this.count = k
    for (let s = 0; s < SHAPES; s++) {
      this.meshes[s].count = used[s]
      this.meshes[s].instanceMatrix.needsUpdate = true
      this.tones[s].needsUpdate = true
    }
  }
}
