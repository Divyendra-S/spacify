import * as THREE from 'three'
import { receiveShadow } from '../render/shadows'
import { fbm, snoise } from '../terrain/noise'
import { Builder, baseLight, litMaterial } from '../render/lit'
import { Lamps } from '../render/lamps'
import { CAVE, HAB, LIFT, PAD, PIT } from './layout'

// The Cistern: Vesk's base. A landing pad behind a berm; a small surface hab under bagged regolith, with an airlock at
// one end and a lift at the other; and sixty metres down, the real base, in a lava tube.
//
// Why underground (PLAN.md §6.1): Vesk's surface takes ~1.4 mSv a day of cosmic rays. A metre of regolith barely helps
// (secondary particles), tens of metres of basalt stop nearly all of it, and a lava tube's air-less interior keeps a
// steady temperature through the four-day nights.
//
// Everything is in the base's own frame (x east, y up, z south). Colliders are simple: boxes, discs and floors.

export type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; on?: () => boolean }
export type Disc = { x: number; z: number; r: number; y0: number; y1: number }
export type Floor = { x0: number; x1: number; z0: number; z1: number; y: () => number }
export type Rect = { x0: number; x1: number; z0: number; z1: number }

class Door {
  open = 0
  target = 0
  constructor(
    readonly mesh: THREE.Object3D,
    readonly closedY: number,
    readonly travel: number,
  ) {}
  update(dt: number) {
    this.open += THREE.MathUtils.clamp(this.target - this.open, -dt / 1.4, dt / 1.4)
    this.mesh.position.y = this.closedY + this.travel * THREE.MathUtils.smootherstep(this.open, 0, 1)
  }
  get shut() {
    return this.open < 0.75
  }
}

const C = {
  regolith: 0x4a463f,
  bags: 0x6b6253,
  sinter: 0x585249,
  hull: 0xc9ccd0,
  white: 0xd8dade,
  dark: 0x23262b,
  steel: 0x6d7378,
  orange: 0xd8641c,
  basalt: 0x2b2826,
  path: 0x6e665a,
  floor: 0x5a5d62,
}

const UP = new THREE.Vector3(0, 1, 0)
const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) })

export class Cistern {
  readonly group = new THREE.Group() // the base frame (set by the caller)
  readonly exterior = new THREE.Group()
  readonly interior = new THREE.Group()
  readonly lamps = new Lamps()
  readonly walls: Box[] = []
  readonly discs: Disc[] = []
  readonly floors: Floor[] = []
  readonly holes: Rect[] = [] // where the terrain isn't the ground (inside the hab, down the shaft)
  readonly outer: Door
  readonly inner: Door
  pressure = 0 // airlock chamber, kPa
  private want: 'outer' | 'inner' | undefined
  carY = HAB.floor
  private carTarget = HAB.floor
  private carV = 0
  private readonly car = new THREE.Group()
  private readonly gates: THREE.Mesh[] = []
  private panels: THREE.Object3D[] = []
  private blinkers: { mesh: THREE.Object3D; period: number; phase: number }[] = []
  private time = 0

  constructor(detail: THREE.Texture) {
    this.group.add(this.exterior, this.interior)
    const out = litMaterial(detail, true, new THREE.Color(0.004, 0.004, 0.005))
    const ins = litMaterial(detail, false, new THREE.Color(0.018, 0.016, 0.014))

    // ---------------------------------------------------------------- outside
    const b = new Builder()
    // the pad: sintered regolith, painted
    {
      const rings = 52, segs = 128, R = PAD.r
      const pos: number[] = [], col: number[] = [], nrm: number[] = []
      const paint = (r: number, a: number) => {
        const x = r * Math.cos(a), z = r * Math.sin(a)
        if (r > 9.6 && r < 10.3) return [0.75, 0.4, 0.08]
        if (r > R - 0.5) return [0.4, 0.38, 0.35]
        if ((Math.abs(x) < 0.45 && Math.abs(z) < 4.5) || (Math.abs(z) < 0.45 && Math.abs(x) < 4.5)) return [0.62, 0.62, 0.6]
        const n = 0.92 + 0.12 * snoise(x * 0.7, z * 0.7, 3.1)
        return [0.36 * n, 0.34 * n, 0.31 * n]
      }
      const at = (i: number, j: number) => [(R * i) / rings, (j / segs) * Math.PI * 2]
      for (let i = 0; i < rings; i++)
        for (let j = 0; j < segs; j++) {
          const quad = [at(i, j), at(i + 1, j + 1), at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1)] // facing up
          for (const [r, a] of quad) {
            pos.push(r * Math.cos(a), 0.22, r * Math.sin(a))
            nrm.push(0, 1, 0)
            col.push(...paint(r, a))
          }
        }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      b.addRaw(g)
      b.add(new THREE.CylinderGeometry(PAD.r, PAD.r + 0.3, 0.6, 96, 1, true), C.sinter, [0, -0.08, 0])
    }
    // floodlight masts, NE and SW of the pad
    for (const [x, z] of [[-17, -15], [15, 17]]) {
      b.add(new THREE.CylinderGeometry(0.12, 0.18, 9, 8), C.steel, [x, 4.5, z])
      b.add(new THREE.BoxGeometry(1.4, 0.5, 0.5), C.dark, [x, 9, z], [0, Math.atan2(x, z), 0.5])
      this.discs.push({ x, z, r: 0.5, y0: -2, y1: 10 })
    }
    // the hab, under its mound of regolith bags; a vestibule at the west end
    {
      const len = HAB.x1 - HAB.x0 + 0.8, cx = (HAB.x0 + HAB.x1) / 2
      // round the top and down the sides to the ground (the shell's lower half is buried)
      const mound = new THREE.CylinderGeometry(HAB.r + HAB.mound, HAB.r + HAB.mound, len, 48, 24, false, -0.62, Math.PI + 1.24)
      mound.rotateZ(Math.PI / 2)
      const p = mound.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < p.count; i++) {
        // bags: a lumpy brick pattern
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
        const a = Math.atan2(y, z), r = Math.hypot(y, z)
        const row = Math.floor(a * 9), col = Math.floor(x * 1.6 + row * 0.5)
        const lump = 0.12 * Math.sin((a * 9 - row) * Math.PI) * Math.sin((x * 1.6 + row * 0.5 - col) * Math.PI) + 0.05 * snoise(x, y, z)
        const k = (r + lump) / r
        p.setY(i, y * k)
        p.setZ(i, z * k)
      }
      mound.computeVertexNormals()
      b.add(mound, C.bags, [cx, HAB.cy - 0.05, 0])
      for (const [x, s] of [[HAB.x1 + 0.4, 1], [HAB.x0 - 0.4, -1]]) {
        const cap = new THREE.SphereGeometry(HAB.r + HAB.mound, 24, 12, 0, Math.PI, 0, Math.PI / 2 + 0.62) // top, +z quarter, and down
        cap.rotateY((s * Math.PI) / 2) // turned to face east (or west)
        b.add(cap, C.bags, [x, HAB.cy - 0.05, 0], [0, 0, 0], [0.55, 1, 1])
      }
      // vestibule: a short porch with the outer door (seen from outside)
      b.box(C.hull, 31.6, 0, -1.25, 34, 3.1, -0.85)
      b.box(C.hull, 31.6, 0, 0.85, 34, 3.1, 1.25)
      b.box(C.hull, 31.6, 2.75, -1.25, 34, 3.15, 1.25)
      b.box(C.orange, 31.55, 2.8, -1.3, 31.7, 3.05, 1.3)
      b.box(C.sinter, 31.6, 0, -0.85, 34, 0.3, 0.85)
      // the lift's headframe on the east end
      for (const [x, z] of [[47.4, -1.3], [47.4, 1.3], [49.8, -1.3], [49.8, 1.3]]) b.add(new THREE.CylinderGeometry(0.1, 0.1, 6.5, 6), C.steel, [x, 6.2, z])
      b.box(C.orange, 47.2, 9.3, -1.5, 50, 9.6, 1.5)
      b.add(new THREE.TorusGeometry(0.9, 0.09, 6, 20), C.dark, [48.6, 9.9, 0])
    }
    // solar trackers north of the pad, their panels turned to the sun each frame
    const panelMat = receiveShadow(new THREE.MeshStandardMaterial({ color: 0x0d1830, metalness: 0.6, roughness: 0.28, envMapIntensity: 1.2 }))
    const frameMat = receiveShadow(new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.7, roughness: 0.5 }))
    for (const x of [-12, 2, 16]) {
      const z = -58
      b.add(new THREE.CylinderGeometry(0.15, 0.22, 3.4, 8), C.steel, [x, 1.7, z])
      const head = new THREE.Group()
      head.position.set(x, 3.6, z)
      const panel = new THREE.Mesh(new THREE.BoxGeometry(7, 0.08, 3.4), panelMat)
      const frame = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.05, 3.6), frameMat)
      frame.position.y = -0.06
      head.add(panel, frame)
      this.exterior.add(head)
      this.panels.push(head)
      this.discs.push({ x, z, r: 0.4, y0: -2, y1: 6 })
    }
    // radiators, edge-on to the sun: every watt the base uses comes back as heat, and vacuum takes it only as light
    for (const z of [-26, -18]) {
      b.box(0xe9ecef, 66, 0.3, z - 0.06, 74, 3.8, z + 0.06)
      b.box(C.steel, 65.8, 0, z - 0.15, 66.2, 4, z + 0.15)
      b.box(C.steel, 73.8, 0, z - 0.15, 74.2, 4, z + 0.15)
      this.walls.push({ x0: 65.6, x1: 74.4, y0: -2, y1: 4, z0: z - 0.4, z1: z + 0.4 })
    }
    // the comms mast
    b.add(new THREE.CylinderGeometry(0.12, 0.3, 15, 6), C.steel, [62, 7.5, 14])
    b.add(new THREE.SphereGeometry(1.3, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), 0xdadde0, [62, 12.8, 14], [-1.1, 0.4, 0])
    this.discs.push({ x: 62, z: 14, r: 0.5, y0: -2, y1: 16 })
    // a rover, parked
    {
      const rx = 24, rz = 16
      b.box(C.white, rx - 1.6, 0.9, rz - 1.1, rx + 1.6, 1.8, rz + 1.1)
      b.box(C.orange, rx - 1.65, 1.5, rz - 1.12, rx + 1.65, 1.6, rz + 1.12)
      b.box(C.dark, rx + 0.6, 1.8, rz - 0.9, rx + 1.5, 2.4, rz + 0.9)
      for (const wx of [-1.2, 0, 1.2])
        for (const wz of [-1.25, 1.25]) {
          const w = new THREE.CylinderGeometry(0.45, 0.45, 0.32, 16)
          w.rotateX(Math.PI / 2)
          b.add(w, C.dark, [rx + wx, 0.45, rz + wz])
        }
      this.walls.push({ x0: rx - 1.8, x1: rx + 1.8, y0: -2, y1: 2.5, z0: rz - 1.6, z1: rz + 1.6 })
    }
    // supply crates by the pad
    for (const [x, z, s] of [[18, -12, 1.2], [19.6, -11.5, 1], [18.6, -10.1, 0.9], [-6, 24, 1.3]]) {
      b.box(s > 1.1 ? C.orange : C.white, x - s, 0, z - s, x + s, s * 1.6, z + s)
      this.walls.push({ x0: x - s - 0.2, x1: x + s + 0.2, y0: -2, y1: s * 1.6, z0: z - s - 0.2, z1: z + s + 0.2 })
    }
    // marker poles round the skylight (and a rail you can't climb: it's a 36 m drop)
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2
      b.add(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), 0xdddd44, [PIT.x + Math.cos(a) * (PIT.r + 6), 0.7, PIT.z + Math.sin(a) * (PIT.r + 6)])
    }
    this.discs.push({ x: PIT.x, z: PIT.z, r: PIT.r + 5.5, y0: -40, y1: 4 })
    // path lights from the berm's gap to the vestibule
    this.exterior.add(b.mesh(out))

    // glowing bits outside: pad edge lights, path lights, floodlight lenses, the mast beacon
    const amber = glow(4, 1.6, 0.3), blue = glow(0.6, 1.4, 4), white = glow(9, 8.5, 7.5), red = glow(8, 0.4, 0.2)
    const edge = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.12, 0.25), amber, 24)
    const m = new THREE.Matrix4()
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2
      edge.setMatrixAt(k, m.makeTranslation(Math.cos(a) * (PAD.r - 0.25), 0.3, Math.sin(a) * (PAD.r - 0.25)))
    }
    const path = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 6), blue, 14)
    for (let k = 0; k < 7; k++)
      for (const s of [-1, 1]) path.setMatrixAt(k * 2 + (s > 0 ? 1 : 0), m.makeTranslation(18 + k * 2.2, 0.25, s * 1.6))
    this.exterior.add(edge, path)
    for (const [x, z] of [[-17, -15], [15, 17]]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 0.1), white)
      lens.position.set(x, 8.85, z)
      lens.lookAt(0, -40, 0)
      lens.rotateX(Math.PI / 2)
      this.exterior.add(lens)
      this.lamps.add(this.group, new THREE.Vector3(x * 0.85, 8, z * 0.85), new THREE.Color(1, 0.95, 0.85), 34, 45, () => 1 - 0.85 * baseLight.uSunI.value)
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), red)
    beacon.position.set(62, 15.1, 14)
    this.exterior.add(beacon)
    this.blinkers.push({ mesh: beacon, period: 1.6, phase: 0 })
    this.lamps.add(this.group, new THREE.Vector3(29, 1.2, 0), new THREE.Color(0.4, 0.7, 1), 4, 9)
    this.lamps.add(this.group, new THREE.Vector3(32.2, 2.6, 0), new THREE.Color(1, 0.8, 0.55), 4, 8)

    // ---------------------------------------------------------------- inside: the surface hab
    const w = new Builder()
    {
      const cx = (HAB.x0 + HAB.x1) / 2, len = HAB.x1 - HAB.x0
      const shell = new THREE.CylinderGeometry(HAB.r, HAB.r, len, 36, 1, true)
      shell.rotateZ(Math.PI / 2)
      w.add(shell, 0xb7bcc2, [cx, HAB.cy, 0])
      w.box(C.floor, HAB.x0, HAB.floor - 0.25, -HAB.half - 0.4, HAB.liftX, HAB.floor, HAB.half + 0.4)
      // bulkheads with door holes, at the outer door, the inner door, and the far end
      for (const x of [HAB.x0, HAB.lock, HAB.x1]) {
        const s = new THREE.Shape()
        s.absarc(0, HAB.cy, HAB.r + 0.02, 0, Math.PI * 2, false)
        const hole = new THREE.Path()
        const hw = x === HAB.x1 ? 0 : 0.75
        if (hw) {
          hole.moveTo(-hw, HAB.floor)
          hole.lineTo(hw, HAB.floor)
          hole.lineTo(hw, HAB.floor + 2.2)
          hole.lineTo(-hw, HAB.floor + 2.2)
          hole.lineTo(-hw, HAB.floor)
          s.holes.push(hole)
        }
        const g = new THREE.ShapeGeometry(s, 24)
        g.rotateY(Math.PI / 2)
        w.add(g, x === HAB.lock ? 0x8f969d : 0xa4aab0, [x, 0, 0])
        if (hw) w.box(C.orange, x - 0.12, HAB.floor + 2.2, -0.9, x + 0.12, HAB.floor + 2.4, 0.9)
      }
      // lockers with spare suits, a bench in the airlock
      w.box(0x8b9096, 34.3, HAB.floor, -1.5, 36.9, HAB.floor + 2.2, -1.05)
      w.box(C.dark, 34.5, HAB.floor + 0.45, 1.05, 36.8, HAB.floor + 0.55, 1.5)
      // the corridor: consoles along the north side, racks to the south
      for (let x = 38.2; x < 46; x += 2.6) {
        w.box(0x7d8389, x, HAB.floor, -1.55, x + 2.2, HAB.floor + 0.95, -0.95)
        w.box(C.dark, x + 0.1, HAB.floor + 0.95, -1.55, x + 2.1, HAB.floor + 1.75, -1.4)
        w.box(0x6c7278, x, HAB.floor, 0.95, x + 2.2, HAB.floor + 2.4, 1.55)
      }
      // the lift lobby's frame
      w.box(C.orange, HAB.liftX - 0.15, HAB.floor, -1.55, HAB.liftX + 0.05, HAB.floor + 3, -1.4)
      w.box(C.orange, HAB.liftX - 0.15, HAB.floor, 1.4, HAB.liftX + 0.05, HAB.floor + 3, 1.55)
    }
    // the shaft down: rock, bolted mesh, a lamp every dozen metres
    {
      const top = HAB.floor, bot = CAVE.floor + CAVE.height - 1
      for (const [x0, x1, z0, z1] of [
        [LIFT.x0 - 0.2, LIFT.x1 + 0.2, LIFT.z0 - 0.3, LIFT.z0 - 0.1],
        [LIFT.x0 - 0.2, LIFT.x1 + 0.2, LIFT.z1 + 0.1, LIFT.z1 + 0.3],
        [LIFT.x1 + 0.1, LIFT.x1 + 0.3, LIFT.z0 - 0.3, LIFT.z1 + 0.3],
        [LIFT.x0 - 0.3, LIFT.x0 - 0.1, LIFT.z0 - 0.3, LIFT.z1 + 0.3],
      ])
        w.box(0x3a3632, x0, bot, z0, x1, top - 0.1, z1)
      for (let y = top - 8; y > bot; y -= 12) this.lamps.add(this.group, new THREE.Vector3(LIFT.x1 - 0.2, y, 0), new THREE.Color(1, 0.85, 0.6), 3, 9)
    }

    // ---------------------------------------------------------------- inside: the Cistern
    const cave = this.caveGeometry()
    const rock = new THREE.Mesh(cave, ins)
    this.interior.add(rock)
    {
      const F = CAVE.floor
      // the lift tower from the roof to the floor
      for (const [x, z] of [[LIFT.x0 - 0.2, LIFT.z0 - 0.2], [LIFT.x0 - 0.2, LIFT.z1 + 0.2], [LIFT.x1 + 0.2, LIFT.z0 - 0.2], [LIFT.x1 + 0.2, LIFT.z1 + 0.2]])
        w.box(C.orange, x - 0.12, F, z - 0.12, x + 0.12, F + CAVE.height, z + 0.12)
      for (let y = F + 3; y < F + CAVE.height; y += 3.5) {
        w.box(C.steel, LIFT.x0 - 0.3, y, LIFT.z0 - 0.3, LIFT.x1 + 0.3, y + 0.12, LIFT.z0 - 0.15)
        w.box(C.steel, LIFT.x0 - 0.3, y, LIFT.z1 + 0.15, LIFT.x1 + 0.3, y + 0.12, LIFT.z1 + 0.3)
        w.box(C.steel, LIFT.x1 + 0.15, y, LIFT.z0 - 0.3, LIFT.x1 + 0.3, y + 0.12, LIFT.z1 + 0.3)
      }
      // a graded path down the tube
      w.box(C.path, 38, F, CAVE.z0 + 6, 44, F + 0.06, CAVE.z1 - 12)
      w.box(C.path, 44, F, -2, LIFT.x0, F + 0.06, 2)
      // quarters and the greenhouse: inflatable cylinders on the east side
      for (const [z0, z1, tint] of [[-48, -28, 0xe6e2da], [-22, -2, 0xe9e9ee]] as const) {
        const hab = new THREE.CylinderGeometry(3.6, 3.6, z1 - z0, 32, 1, false)
        hab.rotateX(Math.PI / 2)
        w.add(hab, tint, [59.5, F + 3.1, (z0 + z1) / 2])
        for (let z = z0 + 1.5; z < z1; z += 4) w.box(C.dark, 55.6, F + 2.2, z, 56.0, F + 3.4, z + 1.6)
        this.walls.push({ x0: 55.6, x1: 63.4, y0: F - 1, y1: F + 7, z0, z1 })
      }
      // the commons: a dome
      w.add(new THREE.SphereGeometry(7, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0xdedad2, [33, F, 24])
      this.discs.push({ x: 33, z: 24, r: 7.3, y0: F - 1, y1: F + 7 })
      // workshop, tanks, crates
      w.box(0x8a8278, 56, F, 12, 64, F + 4.5, 26)
      this.walls.push({ x0: 55.8, x1: 64.2, y0: F - 1, y1: F + 5, z0: 11.8, z1: 26.2 })
      for (const z of [34, 39, 44]) {
        w.add(new THREE.CylinderGeometry(1.8, 1.8, 5, 20), 0x9aa3ab, [61, F + 2.5, z])
        this.discs.push({ x: 61, z, r: 2, y0: F - 1, y1: F + 5 })
      }
      for (const [x, z] of [[44.5, 8], [45.8, 9.2], [44.3, 10.6], [31, -10], [32.2, -11.4]]) {
        w.box(C.orange, x - 0.6, F, z - 0.6, x + 0.6, F + 1.1, z + 0.6)
        this.walls.push({ x0: x - 0.8, x1: x + 0.8, y0: F - 1, y1: F + 1.2, z0: z - 0.8, z1: z + 0.8 })
      }
      // WREN's core: the base's mind, by the lift
      w.add(new THREE.CylinderGeometry(0.45, 0.6, 2.4, 16), C.dark, [43.5, F + 1.2, 4.5])
      this.discs.push({ x: 43.5, z: 4.5, r: 0.8, y0: F - 1, y1: F + 3 })
      // rubble under the skylight at the south end
      for (let k = 0; k < 26; k++) {
        const x = CAVE.x + (Math.sin(k * 12.9) * 0.5) * CAVE.half * 1.5, z = CAVE.z1 - 8 - (k % 7) * 4.5
        const s = 1.2 + (k % 5) * 0.9
        const g = new THREE.IcosahedronGeometry(s, 1)
        w.add(g, C.basalt, [x, F + s * 0.4, z], [k, k * 2, 0], [1.3, 0.7, 1.1])
      }
    }
    this.interior.add(w.mesh(ins))

    // glowing bits inside: light strips, screens, the greenhouse, WREN's eye, string lights along the tube
    const warm = glow(5, 3.9, 2.6), screen = glow(0.25, 1.1, 1.6), grow = glow(4.5, 0.9, 3.6), cyan = glow(0.3, 3.5, 4.5)
    const strip = new THREE.Mesh(new THREE.BoxGeometry(HAB.x1 - HAB.x0 - 0.6, 0.06, 0.25), warm)
    strip.position.set((HAB.x0 + HAB.x1) / 2, HAB.cy + HAB.r - 0.12, 0)
    this.interior.add(strip)
    for (let x = 38.2; x < 46; x += 2.6) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.6), screen)
      s.position.set(x + 1.1, HAB.floor + 1.38, -1.38)
      this.interior.add(s)
    }
    for (const x of [35.6, 39, 42.4, 45.8]) this.lamps.add(this.group, new THREE.Vector3(x, HAB.cy + 1.7, 0), new THREE.Color(1, 0.88, 0.72), 3, 7)
    // airlock status: red in vacuum, green at pressure
    this.lamps.add(this.group, new THREE.Vector3(35.6, HAB.cy + 1.5, 0.8), new THREE.Color(1, 0.12, 0.06), 4, 5, () => 1 - this.pressure / 101)
    this.lamps.add(this.group, new THREE.Vector3(35.6, HAB.cy + 1.5, -0.8), new THREE.Color(0.1, 1, 0.3), 3.5, 5, () => this.pressure / 101)
    {
      const F = CAVE.floor
      for (let z = -46.5; z < -28; z += 4) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), warm)
        win.position.set(55.55, F + 2.8, z + 0.8)
        win.rotation.y = -Math.PI / 2
        this.interior.add(win)
      }
      for (let z = -20.5; z < -2; z += 4) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), grow)
        win.position.set(55.55, F + 2.8, z + 0.8)
        win.rotation.y = -Math.PI / 2
        this.interior.add(win)
      }
      const eye = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 32), cyan)
      eye.position.set(43.5, F + 2.15, 4.5)
      eye.rotation.x = Math.PI / 2
      this.interior.add(eye)
      this.lamps.add(this.group, new THREE.Vector3(43.5, F + 2.6, 4.5), new THREE.Color(0.2, 0.8, 1), 3, 8)
      this.lamps.add(this.group, new THREE.Vector3(54, F + 3, -12), new THREE.Color(1, 0.3, 0.85), 6, 14)
      this.lamps.add(this.group, new THREE.Vector3(36, F + 8, 24), new THREE.Color(1, 0.8, 0.6), 8, 16)
      // string lights: bulbs along both walls, and a lamp every 20 m
      const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 6, 4), warm, 100)
      let k = 0
      for (let z = CAVE.z0 + 6; z < CAVE.z1 - 6 && k < 100; z += 5.4)
        for (const s of [-1, 1]) {
          const y = F + 7.5 + Math.sin(z * 0.6) * 0.3
          bulbs.setMatrixAt(k++, m.makeTranslation(CAVE.x + s * (CAVE.half - 2.2), y, z))
        }
      bulbs.count = k
      this.interior.add(bulbs)
      for (let z = CAVE.z0 + 10, s = 1; z < CAVE.z1 - 8; z += 20, s = -s)
        this.lamps.add(this.group, new THREE.Vector3(CAVE.x + s * (CAVE.half - 3), F + 7, z), new THREE.Color(1, 0.82, 0.6), 10, 24)
      // daylight from the skylight, at the south end: the sky's blue glow and what sun gets down the pit
      this.lamps.add(this.group, new THREE.Vector3(CAVE.x, F + 20, CAVE.z1 - 14), new THREE.Color(0.75, 0.85, 1), 14, 36)
      const sky = new THREE.Mesh(new THREE.CircleGeometry(9, 32), glow(1.6, 1.9, 2.4))
      sky.position.set(CAVE.x, F + CAVE.height - 0.6, CAVE.z1 - 14)
      sky.rotation.x = Math.PI / 2
      this.interior.add(sky)
    }

    // doors: slide up into the bulkhead
    const doorMesh = (x: number) => {
      const d = new Builder()
      d.box(0x9aa1a8, x - 0.07, 0, -0.78, x + 0.07, 2.25, 0.78)
      d.box(C.orange, x - 0.09, 1.0, -0.6, x + 0.09, 1.15, 0.6)
      const mesh = d.mesh(ins)
      mesh.position.y = HAB.floor
      this.interior.add(mesh)
      return mesh
    }
    this.outer = new Door(doorMesh(HAB.x0), HAB.floor, 2.05)
    this.inner = new Door(doorMesh(HAB.lock), HAB.floor, 2.05)
    // the outer door shows from outside even when the interior is hidden
    this.interior.remove(this.outer.mesh)
    this.exterior.add(this.outer.mesh)

    // the lift car
    {
      const c = new Builder()
      c.box(0x5c6268, LIFT.x0, -0.15, LIFT.z0, LIFT.x1, 0, LIFT.z1)
      for (const [x, z] of [[LIFT.x0 + 0.1, LIFT.z0 + 0.1], [LIFT.x0 + 0.1, LIFT.z1 - 0.1], [LIFT.x1 - 0.1, LIFT.z0 + 0.1], [LIFT.x1 - 0.1, LIFT.z1 - 0.1]])
        c.box(C.orange, x - 0.06, 0, z - 0.06, x + 0.06, 2.6, z + 0.06)
      c.box(C.orange, LIFT.x0, 2.6, LIFT.z0, LIFT.x1, 2.7, LIFT.z1)
      c.box(C.steel, LIFT.x1 - 0.1, 0, LIFT.z0, LIFT.x1, 1.1, LIFT.z1)
      this.car.add(c.mesh(ins))
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.3), warm)
      bulb.position.set((LIFT.x0 + LIFT.x1) / 2, 2.58, 0)
      this.car.add(bulb)
      this.car.position.y = this.carY
      this.interior.add(this.car)
      this.lamps.add(this.car, new THREE.Vector3((LIFT.x0 + LIFT.x1) / 2, 2.2, 0), new THREE.Color(1, 0.9, 0.75), 3, 6)
      for (const y of [LIFT.top, LIFT.bottom]) {
        const gate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, LIFT.z1 - LIFT.z0), glow(0.9, 0.5, 0.1))
        gate.position.set(LIFT.x0 - 0.05, y + 1.1, 0)
        this.interior.add(gate)
        this.gates.push(gate)
      }
    }

    // ---------------------------------------------------------------- colliders
    const H = HAB, top = (y: number) => () => y
    const wall = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, on?: () => boolean) => this.walls.push({ x0, x1, y0, y1, z0, z1, on })
    // the mound, round the hab's inside
    wall(31.5, H.x1 + 1.8, -2, 4.6, -H.r - H.mound, -H.half)
    wall(31.5, H.x1 + 1.8, -2, 4.6, H.half, H.r + H.mound)
    wall(H.x1, H.x1 + 1.8, -2, 4.6, -H.half, H.half)
    // vestibule sides, bulkheads beside the doors, the doors themselves
    wall(31.5, H.x0 + 0.2, -2, 4, -H.half, -0.8)
    wall(31.5, H.x0 + 0.2, -2, 4, 0.8, H.half)
    wall(H.x0 - 0.2, H.x0 + 0.2, -2, 4, -0.8, 0.8, () => this.outer.shut)
    wall(H.lock - 0.2, H.lock + 0.2, -2, 4, -H.half, -0.75)
    wall(H.lock - 0.2, H.lock + 0.2, -2, 4, 0.75, H.half)
    wall(H.lock - 0.2, H.lock + 0.2, -2, 4, -0.75, 0.75, () => this.inner.shut)
    // the lift: gates top and bottom, and the shaft's walls
    wall(LIFT.x0 - 0.25, LIFT.x0, LIFT.top - 1, LIFT.top + 3, LIFT.z0, LIFT.z1, () => Math.abs(this.carY - LIFT.top) > 0.05)
    wall(LIFT.x0 - 0.25, LIFT.x0, LIFT.bottom - 1, LIFT.bottom + 3, LIFT.z0, LIFT.z1, () => Math.abs(this.carY - LIFT.bottom) > 0.05)
    wall(LIFT.x0 - 0.3, LIFT.x0, LIFT.bottom + 3, LIFT.top - 1.2, LIFT.z0 - 0.3, LIFT.z1 + 0.3)
    wall(LIFT.x0, LIFT.x1, LIFT.bottom - 1, LIFT.top + 4, LIFT.z0 - 0.4, LIFT.z0)
    wall(LIFT.x0, LIFT.x1, LIFT.bottom - 1, LIFT.top + 4, LIFT.z1, LIFT.z1 + 0.4)
    wall(LIFT.x1, LIFT.x1 + 0.4, LIFT.bottom - 1, LIFT.top + 4, LIFT.z0, LIFT.z1)
    // the tube's walls and ends
    const F = CAVE.floor
    wall(CAVE.x - CAVE.half - 20, CAVE.x - CAVE.half + 1.5, F - 5, F + CAVE.height, CAVE.z0 - 10, CAVE.z1 + 10)
    wall(CAVE.x + CAVE.half - 1.5, CAVE.x + CAVE.half + 20, F - 5, F + CAVE.height, CAVE.z0 - 10, CAVE.z1 + 10)
    wall(CAVE.x - CAVE.half, CAVE.x + CAVE.half, F - 5, F + CAVE.height, CAVE.z0 - 10, CAVE.z0 + 3)
    wall(CAVE.x - CAVE.half, CAVE.x + CAVE.half, F - 5, F + CAVE.height, CAVE.z1 - 12, CAVE.z1 + 10)
    // floors
    this.floors.push({ x0: 31.5, x1: H.x0, z0: -0.85, z1: 0.85, y: top(0.3) })
    this.floors.push({ x0: H.x0, x1: LIFT.x0, z0: -H.half, z1: H.half, y: top(H.floor) })
    this.floors.push({ x0: LIFT.x0, x1: LIFT.x1, z0: LIFT.z0, z1: LIFT.z1, y: () => this.carY })
    this.holes.push({ x0: 31.5, x1: H.x1, z0: -H.half, z1: H.half }, { x0: LIFT.x0, x1: LIFT.x1, z0: LIFT.z0, z1: LIFT.z1 })
    this.floors.push({ x0: CAVE.x - CAVE.half, x1: CAVE.x + CAVE.half, z0: CAVE.z0, z1: CAVE.z1, y: top(F) })
  }

  // The lava tube: a long, rough arch of basalt with a bench where the lava once stood, and a flat floor. The roof
  // has a hole for the lift shaft.
  private caveGeometry() {
    const { x: cx, floor: F, z0, z1, half, height } = CAVE
    const around = 44, step = 2.5
    const rings = Math.ceil((z1 - z0) / step) + 1
    const pos: number[] = [], col: number[] = []
    const P = (j: number, i: number) => {
      const z = z0 + j * step
      const t = -0.04 + (i / around) * (Math.PI + 0.08)
      const nx = Math.cos(t), ny = Math.sin(t)
      let d = 1.4 * fbm(nx * 2 + 3, ny * 2, z * 0.04, 4) + 0.5 * fbm(nx * 6, ny * 6 + 7, z * 0.15, 3)
      d += ny > 0.25 && ny < 0.38 ? -0.9 : 0 // the bench
      const x = cx + nx * (half + d), y = F + Math.max(ny, -0.03) * (height + d * 0.8)
      return [x, y, z]
    }
    const color = (x: number, y: number, z: number) => {
      const n = snoise(x * 0.3, y * 0.3, z * 0.3) * 0.5 + 0.5
      const band = Math.sin(y * 2.1 + snoise(x * 0.1, z * 0.05, 1) * 2) * 0.5 + 0.5
      const k = 0.1 + n * 0.05 + band * 0.03
      return [k * 1.05, k * 0.96, k * 0.88]
    }
    const lift = (x: number, y: number, z: number) => y > F + 10 && x > LIFT.x0 - 0.6 && x < LIFT.x1 + 0.6 && z > LIFT.z0 - 0.6 && z < LIFT.z1 + 0.6
    const tri = (a: number[], b: number[], c: number[]) => {
      if (lift((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3)) return
      for (const v of [a, b, c]) {
        pos.push(v[0], v[1], v[2])
        col.push(...color(v[0], v[1], v[2]))
      }
    }
    for (let j = 0; j < rings - 1; j++)
      for (let i = 0; i < around; i++) {
        const a = P(j, i), b = P(j, i + 1), c = P(j + 1, i + 1), d = P(j + 1, i)
        tri(a, c, b)
        tri(a, d, c)
      }
    // the floor: lumpy, mostly flat
    const fx = 24, fz = rings
    const Fp = (i: number, j: number) => {
      const x = cx - half - 1 + (i / fx) * (half * 2 + 2), z = z0 + j * step
      return [x, F - 0.05 + 0.25 * fbm(x * 0.2, z * 0.2, 5, 3) - (Math.abs(x - cx) > half - 4 ? 0 : 0.1), z]
    }
    for (let j = 0; j < fz - 1; j++)
      for (let i = 0; i < fx; i++) {
        const a = Fp(i, j), b = Fp(i + 1, j), c = Fp(i + 1, j + 1), d = Fp(i, j + 1)
        tri(a, b, c)
        tri(a, c, d)
      }
    // rubble walls closing the ends
    for (const [z, s] of [[z0 + 1, 1], [z1 - 1, -1]] as const) {
      const n = 20
      const E = (i: number, k: number) => {
        const t = (i / n) * Math.PI, r = k / 6
        const x = cx + Math.cos(t) * half * r, y = F + Math.sin(t) * height * r
        return [x, y, z + s * (1.5 * fbm(x * 0.2, y * 0.2, z, 3) - 2 * (1 - r))]
      }
      for (let k = 0; k < 6; k++)
        for (let i = 0; i < n; i++) {
          const a = E(i, k), b = E(i + 1, k), c = E(i + 1, k + 1), d = E(i, k + 1)
          tri(a, b, c)
          tri(a, c, d)
        }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }

  // ---- what you can do here

  // Ask for a door: the airlock closes the other one and pumps to match first.
  request(door: 'outer' | 'inner') {
    this.want = door
  }

  callLift() {
    this.carTarget = Math.abs(this.carY - LIFT.top) < 1 ? LIFT.bottom : LIFT.top
  }

  get liftMoving() {
    return Math.abs(this.carTarget - this.carY) > 0.01
  }

  where(p: THREE.Vector3): 'outside' | 'lock' | 'hab' | 'lift' | 'cave' {
    if (p.y < CAVE.floor + CAVE.height && p.x > CAVE.x - CAVE.half - 2 && p.x < CAVE.x + CAVE.half + 2 && p.z > CAVE.z0 && p.z < CAVE.z1) {
      if (p.x > LIFT.x0 && p.x < LIFT.x1 && Math.abs(p.z) < LIFT.z1) return 'lift'
      return 'cave'
    }
    if (p.x > LIFT.x0 && p.x < LIFT.x1 && Math.abs(p.z) < LIFT.z1 && p.y > CAVE.floor - 1 && p.y < HAB.cy + HAB.r) return 'lift'
    if (p.x > HAB.x0 && p.x < HAB.x1 && Math.abs(p.z) < HAB.r && p.y > -1 && p.y < HAB.cy + HAB.r) return p.x < HAB.lock ? 'lock' : 'hab'
    return 'outside'
  }

  // Real time; `sun`: the sun's direction in the base's frame.
  update(dt: number, sun: THREE.Vector3) {
    this.time += dt
    // the airlock: close the other door, pump, open the one asked for
    if (this.want) {
      const outer = this.want === 'outer'
      const door = outer ? this.outer : this.inner, other = outer ? this.inner : this.outer, kPa = outer ? 0 : 101
      if (other.open > 0) other.target = 0
      else if (Math.abs(this.pressure - kPa) > 0.01) this.pressure += THREE.MathUtils.clamp(kPa - this.pressure, (-101 / 7) * dt, (101 / 7) * dt)
      else {
        door.target = 1
        this.want = undefined
      }
    }
    this.outer.update(dt)
    this.inner.update(dt)
    // the lift: up to 8 m/s, gently in and out
    const gap = this.carTarget - this.carY
    const vMax = Math.min(8, Math.sqrt(2 * 1.5 * Math.abs(gap)) + 0.05)
    this.carV += THREE.MathUtils.clamp(Math.sign(gap) * vMax - this.carV, -1.5 * dt, 1.5 * dt)
    if (Math.abs(gap) < 0.02) (this.carY = this.carTarget), (this.carV = 0)
    else this.carY += THREE.MathUtils.clamp(this.carV * dt, -Math.abs(gap), Math.abs(gap))
    this.car.position.y = this.carY
    this.gates[0].visible = Math.abs(this.carY - LIFT.top) > 0.05
    this.gates[1].visible = Math.abs(this.carY - LIFT.bottom) > 0.05
    // panels follow the sun (and lie flat when it's down)
    for (const p of this.panels) p.quaternion.setFromUnitVectors(UP, sun.y > 0 ? sun : UP)
    for (const b of this.blinkers) b.mesh.visible = ((this.time + b.phase) % b.period) / b.period < 0.12
  }
}
