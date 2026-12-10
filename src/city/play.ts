import * as THREE from 'three'
import { Builder } from '../render/lit'
import type { Box, Disc } from '../base/cistern'
import type { Level } from '../people/walker'
import { VESK } from '../space/units'
import { S, type Homes, type Spawn } from './homes'

// Things in the old town you can pick up, throw and kick (AGENTS.md "The houses"): chairs, pillows, cushions and potted
// plants in the houses (homes.ts puts them there when it furnishes a room), crates and barrels by the doors, beach balls
// on the greens, and a football on the pitch. In Vesk's sixth of a g a chair thrown at a run goes sixty metres.
// There are trampolines on the greens (a good bounce puts you over the roofs) and goals at each end of the pitch, and
// a cart of fireworks in the square (fireworks.ts).
//
// A small rigid-body sim of its own, in the town's frame: boxes (their eight corners against the ground, floors, the
// town's walls and the trees) and spheres, impulses with friction, and sleep when they're still, so the hundred-odd
// things lying about cost nothing. Each kind is one instanced draw.
//
// Your magic (fx/magic.ts) works on them too: a blast throws everything near it away, and telekinesis lifts one thing
// from afar and holds it on a spring where you point, to fling.

const G = VESK.gravity
type Kind = { name: string; h: [number, number, number]; ball?: number; mass: number; e: number; mu: number; cap: number; build: (b: Builder) => void }
const cyl = (rt: number, rb: number, h: number, seg = 14) => new THREE.CylinderGeometry(rt, rb, h, seg)
const sph = (seg = 14) => new THREE.SphereGeometry(1, seg, Math.max(6, seg >> 1))
const _mm = new THREE.Matrix4(), _qq = new THREE.Quaternion(), _vv = new THREE.Vector3(), _ss = new THREE.Vector3()
const put = (b: Builder, s: number, c: THREE.ColorRepresentation, g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
  b.piece(s, c, g, _mm.compose(_vv.set(x, y, z), _qq.setFromEuler(new THREE.Euler(rx, 0, rz)), _ss.set(sx, sy, sz)))
const box = (b: Builder, s: number, c: THREE.ColorRepresentation, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  b.block(s, c, x1 - x0, y1 - y0, z1 - z0, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2])

const KINDS: Kind[] = [
  {
    name: 'chair', h: [0.22, 0.45, 0.22], mass: 4, e: 0.25, mu: 0.6, cap: 28,
    build: b => {
      const w = '#7a5232'
      for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) box(b, S.wood, w, x - 0.022, -0.45, z - 0.022, x + 0.022, -0.02, z + 0.022)
      box(b, S.wood, w, -0.22, -0.045, -0.22, 0.22, 0.0, 0.22)
      box(b, S.fabric, '#b85c4a', -0.19, 0.0, -0.17, 0.19, 0.035, 0.19)
      for (const x of [-0.18, 0.18]) box(b, S.wood, w, x - 0.022, 0.0, -0.22, x + 0.022, 0.45, -0.18)
      for (const y of [0.2, 0.32, 0.43]) box(b, S.wood, w, -0.18, y - 0.025, -0.215, 0.18, y + 0.025, -0.185)
    },
  },
  {
    name: 'pillow', h: [0.3, 0.075, 0.2], mass: 0.5, e: 0.1, mu: 0.8, cap: 24,
    build: b => put(b, S.fabric, '#f2efe8', sph(16), 0, 0, 0, 0.3, 0.075, 0.2),
  },
  {
    name: 'cushion', h: [0.21, 0.08, 0.21], mass: 0.4, e: 0.15, mu: 0.8, cap: 14,
    build: b => put(b, S.fabric, '#c79a4a', sph(16), 0, 0, 0, 0.22, 0.08, 0.22),
  },
  {
    name: 'plant', h: [0.2, 0.37, 0.2], mass: 3, e: 0.15, mu: 0.7, cap: 24,
    build: b => {
      put(b, S.glaze, '#b4643c', cyl(0.17, 0.13, 0.3, 16), 0, -0.22, 0)
      put(b, S.glaze, '#9a5230', cyl(0.18, 0.18, 0.03, 16), 0, -0.07, 0)
      put(b, S.wood, '#3a2a1e', cyl(0.15, 0.15, 0.02, 12), 0, -0.065, 0)
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, r = 0.06 + (i % 3) * 0.05
        put(b, S.leaf, i % 2 ? '#4f8a3a' : '#3f7a34', sph(10), Math.cos(a) * r, 0.08 + (i % 4) * 0.07, Math.sin(a) * r, 0.11, 0.13, 0.11)
      }
    },
  },
  {
    name: 'crate', h: [0.33, 0.33, 0.33], mass: 9, e: 0.2, mu: 0.6, cap: 30,
    build: b => {
      box(b, S.wood, '#a57a48', -0.31, -0.31, -0.31, 0.31, 0.31, 0.31)
      for (const s of [-1, 1]) {
        box(b, S.wood, '#7a5232', -0.33, -0.33, s * 0.33 - 0.02, 0.33, -0.25, s * 0.33 + 0.02)
        box(b, S.wood, '#7a5232', -0.33, 0.25, s * 0.33 - 0.02, 0.33, 0.33, s * 0.33 + 0.02)
        box(b, S.wood, '#7a5232', s * 0.33 - 0.02, -0.33, -0.33, s * 0.33 + 0.02, -0.25, 0.33)
        box(b, S.wood, '#7a5232', s * 0.33 - 0.02, 0.25, -0.33, s * 0.33 + 0.02, 0.33, 0.33)
      }
    },
  },
  {
    name: 'barrel', h: [0.29, 0.42, 0.29], mass: 14, e: 0.2, mu: 0.6, cap: 20,
    build: b => {
      put(b, S.wood, '#8a5a34', cyl(0.27, 0.27, 0.84, 18), 0, 0, 0)
      put(b, S.wood, '#8a5a34', cyl(0.29, 0.27, 0.3, 18), 0, -0.1, 0)
      put(b, S.wood, '#8a5a34', cyl(0.27, 0.29, 0.3, 18), 0, 0.1, 0)
      for (const y of [-0.33, 0.0, 0.33]) put(b, S.metal, '#5a5c60', cyl(0.295, 0.295, 0.04, 18), 0, y, 0)
      put(b, S.wood, '#6b4528', cyl(0.25, 0.25, 0.01, 18), 0, 0.42, 0)
    },
  },
  {
    name: 'ball', h: [0.3, 0.3, 0.3], ball: 0.3, mass: 0.45, e: 0.72, mu: 0.4, cap: 12,
    build: b => put(b, S.ball, '#ffffff', new THREE.SphereGeometry(0.3, 24, 16), 0, 0, 0),
  },
]
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k.name, i])) as Record<string, number>

export class Body {
  slot = 0
  house = -1
  readonly p = new THREE.Vector3()
  readonly v = new THREE.Vector3()
  readonly q = new THREE.Quaternion()
  readonly w = new THREE.Vector3()
  awake = true
  still = 0
  held = false
  hits = 0
  constructor(readonly kind: number) {}
}

const _r = new THREE.Vector3(), _vc = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _t3 = new THREE.Vector3()
const _vt = new THREE.Vector3(), _J = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _qi = new THREE.Quaternion()
const _o = new THREE.Object3D(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _dq = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0)
const CORNERS = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z])))
type Contact = { n: THREE.Vector3; d: number; e: number; mu: number }
const CONTACTS: Contact[] = Array.from({ length: 6 }, () => ({ n: new THREE.Vector3(), d: 0, e: 0, mu: 0 }))

export type Pitch = { x0: number; z0: number; x1: number; z1: number }
export type Target = { label: string; body: number; d: number }

export class Play {
  readonly group = new THREE.Group()
  readonly meshes: THREE.InstancedMesh[]
  readonly fixtures: THREE.Mesh
  private readonly lists: Body[][] = KINDS.map(() => [])
  private readonly all: Body[] = []
  // the town's colliders by 10 m cells
  private readonly cells = new Map<number, { boxes: Box[]; discs: Disc[] }>()
  private readonly tramp: { x: number; z: number; r: number; y: number }[] = []
  private readonly fixBoxes: Box[] = [] // goalposts and nets (town frame)
  readonly walkLevels: Level[] = [] // the trampolines, for the walker (the Cistern's frame)
  readonly walkDiscs: Disc[] = []
  readonly launcher = new THREE.Vector3() // the fireworks' cart (town frame)
  readonly goals: { x: number; z: number; dir: number }[] = []
  readonly kickoff = new THREE.Vector3()
  private football: Body | null = null
  private goalWait = 0
  held: Body | null = null
  /** what you hold by telekinesis, and where it's pulled to (town frame) */
  lifted: Body | null = null
  readonly liftAt = new THREE.Vector3()
  onHit: (speed: number) => void = () => {}
  onGoal: (x: number, z: number) => void = () => {}
  private readonly target: Target = { label: '', body: -1, d: 0 }
  /** every loose thing (jobs.ts reads them) */
  get bodies(): readonly Body[] {
    return this.all
  }
  /** the pitch's football */
  get ball() {
    return this.football
  }
  /** what kind of thing it is: 'crate', 'barrel', 'ball', 'chair'… */
  kindOf(b: Body) {
    return KINDS[b.kind].name
  }

  constructor(
    town: THREE.Object3D,
    material: THREE.Material,
    private readonly ground: (x: number, z: number) => number,
    boxes: Box[],
    discs: Disc[],
    private readonly homes: Homes,
    toBase: (p: THREE.Vector3) => THREE.Vector3,
    up: THREE.Vector3,
    garden: { houses: { info: { cx: number; cz: number; w: number; d: number; yaw: number; doorAt: number; g: number } }[]; parks: number[][]; trees: number[][] },
    pitch: Pitch,
  ) {
    town.add(this.group)
    this.meshes = KINDS.map(k => {
      const b = new Builder()
      k.build(b)
      const m = new THREE.InstancedMesh(b.mesh(material).geometry, material, k.cap)
      m.count = 0
      m.frustumCulled = false
      this.group.add(m)
      return m
    })
    // the town's colliders, by cell
    const key = (i: number, j: number) => (i + 500) * 1000 + (j + 500)
    const cell = (i: number, j: number) => {
      const k = key(i, j)
      let c = this.cells.get(k)
      if (!c) this.cells.set(k, (c = { boxes: [], discs: [] }))
      return c
    }
    for (const b of boxes) for (let i = Math.floor(b.x0 / 10); i <= Math.floor(b.x1 / 10); i++) for (let j = Math.floor(b.z0 / 10); j <= Math.floor(b.z1 / 10); j++) cell(i, j).boxes.push(b)
    for (const d of discs) for (let i = Math.floor((d.x - d.r) / 10); i <= Math.floor((d.x + d.r) / 10); i++) for (let j = Math.floor((d.z - d.r) / 10); j <= Math.floor((d.z + d.r) / 10); j++) cell(i, j).discs.push(d)

    // ---- the fixtures: trampolines, the goals, the fireworks' cart (one draw)
    const fb = new Builder()
    const clear = (x: number, z: number, r: number) => {
      for (const t of garden.trees) if (Math.hypot(t[0] - x, t[1] - z) < r + 2 * (t[2] ?? 1)) return false
      for (const h of garden.houses) if (Math.hypot(h.info.cx - x, h.info.cz - z) < r + Math.max(h.info.w, h.info.d) * 0.75) return false
      return true
    }
    const tramp = (x: number, z: number) => {
      const g = ground(x, z), top = g + 0.85, R = 1.75
      put(fb, S.fabric, '#22262c', cyl(R - 0.12, R - 0.12, 0.03, 32), x, top - 0.02, z)
      put(fb, S.fabric, '#2f6fd0', new THREE.TorusGeometry(R, 0.12, 8, 40), x, top, z, 1, 1, 1, Math.PI / 2)
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2
        box(fb, S.metal, '#9aa0a8', x + Math.cos(a) * (R - 0.05) - 0.03, g, z + Math.sin(a) * (R - 0.05) - 0.03, x + Math.cos(a) * (R - 0.05) + 0.03, top - 0.05, z + Math.sin(a) * (R - 0.05) + 0.03)
      }
      this.tramp.push({ x, z, r: R - 0.15, y: top })
      _a.set(x, top, z)
      toBase(_a)
      this.walkLevels.push({ x0: _a.x - R, x1: _a.x + R, z0: _a.z - R, z1: _a.z + R, cx: _a.x, cz: _a.z, y: _a.y, gx: -up.x / up.y, gz: -up.z / up.y, bounce: 0.95, r: R - 0.1 })
      this.walkDiscs.push({ x: _a.x, z: _a.z, r: R + 0.05, y0: _a.y - 1.2, y1: _a.y - 0.08 })
    }
    // on the square's lawns, and a few in the greens and the courtyards
    let n = 0
    for (const [x, z] of [[11, 0], [-11, 0], [0, 11], [0, -11]]) if (clear(x, z, 1.9) && n < 2) tramp(x, z), n++
    for (const [x0, z0, x1, z1] of garden.parks) {
      if (Math.abs((x0 + x1) / 2) < 40 && Math.abs((z0 + z1) / 2) < 40) continue
      if (x0 === pitch.x0 && z0 === pitch.z0) continue
      let k = 0
      for (let t = 0; t < 40 && k < 2; t++) {
        const x = x0 + 6 + ((t * 0.618) % 1) * (x1 - x0 - 12), z = z0 + 6 + ((t * 0.382 + 0.5) % 1) * (z1 - z0 - 12)
        if (clear(x, z, 2.2) && this.tramp.every(q => Math.hypot(q.x - x, q.z - z) > 6)) tramp(x, z), k++
      }
    }
    // the pitch: goals at its ends, a ball on the spot
    const along = pitch.x1 - pitch.x0 >= pitch.z1 - pitch.z0
    const pcx = (pitch.x0 + pitch.x1) / 2, pcz = (pitch.z0 + pitch.z1) / 2, half = (along ? pitch.x1 - pitch.x0 : pitch.z1 - pitch.z0) / 2 - 5
    for (const dir of [-1, 1]) {
      const gx = along ? pcx + dir * half : pcx, gz = along ? pcz : pcz + dir * half
      const gy = ground(gx, gz), W = 2.2, H = 2.0, D = 1.3
      // posts and bar (white), the net behind (pale, as boxes for the ball)
      const at = (u: number, v: number): [number, number] => (along ? [gx + v * dir, gz + u] : [gx + u, gz + v * dir])
      for (const u of [-W, W]) {
        const [x, z] = at(u, 0)
        box(fb, S.glaze, '#f4f2ec', x - 0.06, gy, z - 0.06, x + 0.06, gy + H, z + 0.06)
        this.fixBoxes.push({ x0: x - 0.07, x1: x + 0.07, z0: z - 0.07, z1: z + 0.07, y0: gy - 1, y1: gy + H })
        _a.set(x, gy, z)
        toBase(_a)
        this.walkDiscs.push({ x: _a.x, z: _a.z, r: 0.08, y0: _a.y - 1, y1: _a.y + H })
      }
      {
        const [x0, z0] = at(-W, 0), [x1, z1] = at(W, 0)
        box(fb, S.glaze, '#f4f2ec', Math.min(x0, x1) - 0.06, gy + H - 0.12, Math.min(z0, z1) - 0.06, Math.max(x0, x1) + 0.06, gy + H, Math.max(z0, z1) + 0.06)
      }
      // the net: back and sides, a lattice of cord (and a box behind it for the ball)
      const net = (u0: number, v0: number, u1: number, v1: number, y0: number, y1: number) => {
        const [ax, az] = at(u0, v0), [bx, bz] = at(u1, v1)
        const x0 = Math.min(ax, bx) - 0.012, x1 = Math.max(ax, bx) + 0.012, z0 = Math.min(az, bz) - 0.012, z1 = Math.max(az, bz) + 0.012
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 0.22)), m = Math.max(1, Math.round((y1 - y0) / 0.22))
        for (let i = 0; i <= n; i++) {
          const f = i / n, x = ax + (bx - ax) * f, z = az + (bz - az) * f
          box(fb, S.paint, '#eceee8', x - 0.012, gy + y0, z - 0.012, x + 0.012, gy + y1, z + 0.012)
        }
        for (let j = 0; j <= m; j++) {
          const y = gy + y0 + ((y1 - y0) * j) / m
          box(fb, S.paint, '#eceee8', x0, y - 0.01, z0, x1, y + 0.01, z1)
        }
        this.fixBoxes.push({ x0: x0 - 0.05, x1: x1 + 0.05, z0: z0 - 0.05, z1: z1 + 0.05, y0: gy + y0 - 0.3, y1: gy + y1 })
      }
      net(-W, D, W, D, 0, H * 0.72)
      net(-W, 0.06, -W, D, 0, H * 0.86)
      net(W, 0.06, W, D, 0, H * 0.86)
      // (the frame at the back that holds it up)
      for (const u of [-W, W]) {
        const [x, z] = at(u, D)
        box(fb, S.metal, '#c9ccd0', x - 0.025, gy, z - 0.025, x + 0.025, gy + H * 0.72, z + 0.025)
      }
      this.goals.push({ x: gx, z: gz, dir })
    }
    this.kickoff.set(pcx, ground(pcx, pcz) + 0.32, pcz)
    // the pitch's lines: a halfway line and a centre circle, chalk on the grass
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2
      const x = pcx + Math.cos(a) * 4.5, z = pcz + Math.sin(a) * 4.5
      box(fb, S.paint, '#f4f2ec', x - 0.4, ground(x, z) + 0.005, z - 0.06, x + 0.4, ground(x, z) + 0.02, z + 0.06)
    }
    // the fireworks' cart, on the square's paving: a box of mortar tubes on two wheels
    {
      const x = 0, z = 3.5, g = ground(x, z)
      this.launcher.set(x, g + 1, z)
      box(fb, S.wood, '#7a2f28', x - 0.8, g + 0.45, z - 0.55, x + 0.8, g + 1.05, z + 0.55)
      box(fb, S.wood, '#5a1f1a', x - 0.85, g + 1.0, z - 0.6, x + 0.85, g + 1.08, z + 0.6)
      for (const s of [-1, 1]) put(fb, S.wood, '#3a2a1e', cyl(0.4, 0.4, 0.08, 16), x + s * 0.88, g + 0.4, z, 1, 1, 1, 0, Math.PI / 2)
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) put(fb, S.paint, ['#e8503a', '#f0c040', '#3a70d0', '#40b060'][(i + j) % 4], cyl(0.09, 0.09, 0.45, 12), x - 0.55 + i * 0.37, g + 1.3, z - 0.32 + j * 0.32)
      put(fb, S.wood, '#6b4528', cyl(0.03, 0.03, 1.3, 8), x - 1.2, g + 0.5, z, 1, 1, 1, 0, Math.PI / 2 - 0.4)
      _a.set(x, g, z)
      toBase(_a)
      this.walkDiscs.push({ x: _a.x, z: _a.z, r: 0.95, y0: _a.y - 1, y1: _a.y + 1.3 })
      this.fixBoxes.push({ x0: x - 0.85, x1: x + 0.85, z0: z - 0.6, z1: z + 0.6, y0: g - 1, y1: g + 1.5 })
    }
    this.fixtures = fb.mesh(material)
    this.fixtures.frustumCulled = false
    this.group.add(this.fixtures)

    // ---- the loose things: crates and barrels by some of the doors, balls on the greens, the football
    let sd = 4242
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647)
    for (const h of garden.houses) {
      if (rnd() > 0.32) continue
      const f = h.info, c = Math.cos(f.yaw), s = Math.sin(f.yaw)
      const u = f.doorAt + (f.doorAt < 0 ? 1.5 : -1.5), v = -f.d / 2 - 0.55
      const x = f.cx + u * c + v * s, z = f.cz - u * s + v * c
      const kind = rnd() < 0.55 ? 'crate' : 'barrel', k = KINDS[KIND[kind]]
      this.spawn({ kind, x, y: ground(x, z) + k.h[1] + 0.01, z, yaw: f.yaw + rnd() }, -1)
      if (kind === 'crate' && rnd() < 0.4) this.spawn({ kind, x, y: ground(x, z) + 3 * k.h[1] + 0.03, z, yaw: f.yaw + rnd() }, -1)
    }
    for (const [x0, z0, x1, z1] of garden.parks) {
      const x = x0 + 8 + rnd() * (x1 - x0 - 16), z = z0 + 8 + rnd() * (z1 - z0 - 16)
      if (clear(x, z, 0.5)) this.spawn({ kind: 'ball', x, y: ground(x, z) + 0.31, z, yaw: 0 }, -1)
    }
    this.football = this.spawn({ kind: 'ball', x: this.kickoff.x, y: this.kickoff.y, z: this.kickoff.z, yaw: 0 }, -2)
  }

  // ---- bodies in and out

  spawn(s: Spawn, house: number) {
    const k = KIND[s.kind]
    if (k === undefined) return null
    const list = this.lists[k]
    if (list.length >= KINDS[k].cap) {
      // full: the one furthest from anything that matters goes (not the one you hold, not one in a room)
      let worst = -1
      for (let i = 0; i < list.length; i++) if (list[i].house === -1 && !list[i].held && list[i] !== this.football) worst = i
      if (worst < 0) return null
      this.remove(list[worst])
    }
    const b = new Body(k)
    b.p.set(s.x, s.y, s.z)
    b.q.setFromAxisAngle(_up, s.yaw)
    b.house = house
    b.awake = true
    b.slot = list.length
    list.push(b)
    this.all.push(b)
    this.meshes[k].count = list.length
    this.write(b)
    return b
  }
  private remove(b: Body) {
    const list = this.lists[b.kind], last = list[list.length - 1]
    list[b.slot] = last
    last.slot = b.slot
    list.pop()
    this.meshes[b.kind].count = list.length
    if (last !== b) this.write(last)
    this.all.splice(this.all.indexOf(b), 1)
    if (this.held === b) this.held = null
    if (this.lifted === b) this.lifted = null
  }
  /** A house's room is put away: its things still in it go with it; the ones you've taken out stay. */
  clearHouse(house: number) {
    for (let i = this.all.length - 1; i >= 0; i--) {
      const b = this.all[i]
      if (b.house !== house) continue
      if (this.homes.contains(house, b.p, -0.3) && !b.held) this.remove(b)
      else b.house = -1
    }
  }
  private write(b: Body) {
    _o.position.copy(b.p)
    _o.quaternion.copy(b.q)
    _o.updateMatrix()
    this.meshes[b.kind].setMatrixAt(b.slot, _o.matrix)
    this.meshes[b.kind].instanceMatrix.needsUpdate = true
  }

  // ---- what you're looking at, holding, throwing

  /** The nearest thing you could pick up or kick (town frame: your feet, your eye, where you look). */
  aim(feet: THREE.Vector3, eye: THREE.Vector3, fwd: THREE.Vector3): Target | null {
    if (this.held) return null
    let best: Body | null = null, bs = Infinity
    for (const b of this.all) {
      const dx = b.p.x - feet.x, dz = b.p.z - feet.z, dh = Math.hypot(dx, dz)
      if (dh > 2.4 || b.p.y < feet.y - 0.6 || b.p.y > feet.y + 2.2) continue
      _a.copy(b.p).sub(eye)
      const d = _a.length(), along = _a.dot(fwd) / Math.max(d, 1e-3)
      const flat = dh < 1e-3 ? 1 : (dx * fwd.x + dz * fwd.z) / (dh * Math.max(Math.hypot(fwd.x, fwd.z), 1e-3))
      if (flat < 0.35 && along < 0.85) continue
      const s = dh * (2 - flat) + (1 - along) * 2
      if (s < bs) (bs = s), (best = b)
    }
    if (!best) return null
    const k = KINDS[best.kind].name
    this.target.label = k === 'ball' ? 'pick up the ball  ·  click: kick it' : `pick up the ${k}`
    this.target.body = this.all.indexOf(best)
    this.target.d = bs
    return this.target
  }
  grab(t: Target) {
    const b = this.all[t.body]
    if (!b) return
    this.held = b
    b.held = true
    b.awake = true
    b.house = -1
  }
  drop() {
    if (!this.held) return
    this.held.held = false
    this.held.awake = true
    this.held = null
  }
  /** Is there a ball at your feet (town frame) to kick? */
  kickable(feet: THREE.Vector3) {
    for (const c of this.all) if (KINDS[c.kind].ball && Math.hypot(c.p.x - feet.x, c.p.z - feet.z) < 1.6 && Math.abs(c.p.y - feet.y - 0.3) < 0.8) return true
    return false
  }
  /** Throw what you hold (or kick the ball at your feet): along `dir` (town frame), from a body moving at `carry`. */
  throw(dir: THREE.Vector3, carry: THREE.Vector3, feet: THREE.Vector3) {
    let b = this.held
    let speed = 12
    if (!b) {
      // a kick: the nearest ball at your feet
      for (const c of this.all) if (KINDS[c.kind].ball && Math.hypot(c.p.x - feet.x, c.p.z - feet.z) < 1.6 && Math.abs(c.p.y - feet.y - 0.3) < 0.8) b = c
      if (!b) return false
      speed = 10
    }
    b.held = false
    b.awake = true
    b.still = 0
    b.v.copy(dir).multiplyScalar(speed).add(carry)
    b.v.y += this.held ? 2.2 : 3.2
    b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(KINDS[b.kind].ball ? 8 : 5)
    this.held = null
    return true
  }

  // ---- magic (fx/magic.ts)

  /** The thing nearest the line from `eye` along `dir` (town frame, unit), out to `max` m, or null. */
  pick(eye: THREE.Vector3, dir: THREE.Vector3, max: number) {
    let best: Body | null = null, bs = Infinity
    for (const b of this.all) {
      if (b.held) continue
      _a.copy(b.p).sub(eye)
      const along = _a.dot(dir)
      if (along < 1 || along > max) continue
      const off = Math.sqrt(Math.max(0, _a.lengthSq() - along * along))
      if (off > 1.0 + along * 0.06) continue
      const sc = off / (1.0 + along * 0.06) + along * 0.01
      if (sc < bs) (bs = sc), (best = b)
    }
    return best
  }
  /** Lift it (telekinesis): from now it's pulled to `liftAt` each step. */
  lift(b: Body) {
    if (this.held === b) this.drop()
    this.lifted = b
    b.awake = true
    b.still = 0
    b.house = -1
    b.v.y += 3
  }
  /** Let it go: thrown along `dir` at `speed` (0: it just falls). */
  release(dir?: THREE.Vector3, speed = 0) {
    const b = this.lifted
    if (!b) return
    this.lifted = null
    b.awake = true
    b.still = 0
    if (dir && speed > 0) {
      b.v.copy(dir).multiplyScalar(speed)
      b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(9)
    }
  }
  /** Is anything within `r` of `p` (town frame)? (a bolt's hit) */
  hitAt(p: THREE.Vector3, r: number) {
    for (const b of this.all) {
      if (b.held) continue
      const k = KINDS[b.kind], R = (k.ball ?? Math.max(k.h[0], k.h[1], k.h[2])) + r
      if (b.p.distanceToSquared(p) < R * R) return true
    }
    return false
  }
  /** A blast at `c` (town frame): everything within `r` is thrown away from it, harder the nearer (`power`: m/s at the
   * middle). Returns how many. */
  blast(c: THREE.Vector3, r: number, power: number) {
    let n = 0
    for (const b of this.all) {
      if (b.held) continue
      _a.copy(b.p).sub(c)
      const d = _a.length()
      if (d > r) continue
      const f = power * (1 - d / r) ** 0.7 * (b === this.lifted ? 0.3 : 1)
      if (d > 1e-3) _a.divideScalar(d)
      else _a.set(0, 1, 0)
      _a.y = Math.max(_a.y, 0) + 0.55
      b.v.addScaledVector(_a.normalize(), f / Math.sqrt(Math.max(KINDS[b.kind].mass, 0.4) / 2))
      b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(4 + f * 0.6)
      b.awake = true
      b.still = 0
      b.house = -1
      n++
    }
    return n
  }

  // ---- the sim

  /** Each frame. `feet`, `vel`: you (town frame); `hold`: where what you hold is held (town frame). */
  update(dt: number, feet: THREE.Vector3, vel: THREE.Vector3, hold: THREE.Vector3, yaw: number) {
    if (dt <= 0) return
    const h = Math.min(dt, 1 / 30) / 2
    for (let step = 0; step < 2; step++) {
      for (const b of this.all) {
        if (b.held) {
          // carried: pulled to the hold point, turned to face the way you do
          _a.copy(hold).sub(b.p).multiplyScalar(14)
          if (_a.length() > 25) _a.setLength(25)
          b.v.copy(_a)
          b.w.multiplyScalar(0.6)
          _dq.setFromAxisAngle(_up, yaw)
          b.q.slerp(_dq, 1 - Math.exp(-h * 10))
          b.p.addScaledVector(b.v, h)
          this.collide(b, h)
          continue
        }
        if (b === this.lifted) {
          // held by telekinesis: a damped spring to where you point, turning over slowly
          _a.copy(this.liftAt).sub(b.p).multiplyScalar(45).addScaledVector(b.v, -11)
          b.v.addScaledVector(_a, h)
          if (b.v.length() > 45) b.v.setLength(45)
          b.w.lerp(_t3.set(0.7, 1.2, 0.4), 1 - Math.exp(-h * 2))
          b.p.addScaledVector(b.v, h)
          const wl = b.w.length()
          if (wl > 1e-6) b.q.premultiply(_dq.setFromAxisAngle(_t1.copy(b.w).divideScalar(wl), wl * h)).normalize()
          this.collide(b, h)
          continue
        }
        if (!b.awake) continue
        b.v.y -= G * h
        b.v.multiplyScalar(1 - 0.03 * h)
        b.w.multiplyScalar(1 - (KINDS[b.kind].ball ? 0.15 : 0.6) * h)
        b.p.addScaledVector(b.v, h)
        // turn by w
        const wl = b.w.length()
        if (wl > 1e-6) {
          _dq.setFromAxisAngle(_t1.copy(b.w).divideScalar(wl), wl * h)
          b.q.premultiply(_dq).normalize()
        }
        this.collide(b, h)
      }
      this.pairs()
    }
    // you shove what you walk into; a ball you run at is kicked
    for (const b of this.all) {
      if (b.held || b === this.lifted) continue
      const k = KINDS[b.kind], rr = 0.36 + Math.max(k.h[0], k.h[2]) * 0.85
      const dx = b.p.x - feet.x, dz = b.p.z - feet.z
      if (Math.abs(dx) > rr || Math.abs(dz) > rr || b.p.y + k.h[1] < feet.y + 0.05 || b.p.y - k.h[1] > feet.y + 1.8) continue
      const d = Math.hypot(dx, dz)
      if (d >= rr || d < 1e-4) continue
      const nx = dx / d, nz = dz / d, push = rr - d
      b.p.x += nx * push
      b.p.z += nz * push
      const va = vel.x * nx + vel.z * nz
      if (va > 0.2) {
        const kick = k.ball ? 1.45 : 1.05
        b.v.x += nx * va * kick - b.v.x * 0.2
        b.v.z += nz * va * kick - b.v.z * 0.2
        b.v.y += k.ball ? va * 0.45 + 0.4 : 0.25
        b.w.x += nz * va * 3
        b.w.z -= nx * va * 3
      }
      b.awake = true
      b.still = 0
    }
    // sleep when still; write the moved ones
    for (const b of this.all) {
      if (!b.awake && !b.held) continue
      if (!b.held && b !== this.lifted && b.v.lengthSq() < 0.012 && b.w.lengthSq() < 0.05) {
        b.still += dt
        if (b.still > 0.6) (b.awake = false), b.v.set(0, 0, 0), b.w.set(0, 0, 0)
      } else b.still = 0
      // (fallen through something: back on top)
      const g = this.ground(b.p.x, b.p.z)
      if (b.p.y < g - 3) b.p.y = g + 1, b.v.set(0, 0, 0)
      this.write(b)
    }
    // goals
    const fbb = this.football
    if (fbb) {
      if (this.goalWait > 0) {
        this.goalWait -= dt
        if (this.goalWait <= 0) {
          if (this.held === fbb) this.drop()
          fbb.p.copy(this.kickoff).y += 1
          fbb.v.set(0, 0, 0)
          fbb.w.set(0, 0, 0)
          fbb.awake = true
        }
      } else
        for (const g of this.goals) {
          const along = Math.abs(g.x - this.kickoff.x) > Math.abs(g.z - this.kickoff.z)
          const into = along ? (fbb.p.x - g.x) * g.dir : (fbb.p.z - g.z) * g.dir, side = along ? fbb.p.z - g.z : fbb.p.x - g.x
          if (into > 0.35 && into < 1.4 && Math.abs(side) < 2.1 && fbb.p.y < this.ground(g.x, g.z) + 1.95) {
            this.goalWait = 3
            this.onGoal(g.x, g.z)
          }
        }
    }
  }

  // everything a body touches: the ground and floors, the town's walls, the trees, the house you're at
  private collide(b: Body, h: number) {
    const k = KINDS[b.kind]
    if (k.ball) {
      const r = k.ball
      let n = 0
      n = this.probeSphere(b.p, r, n)
      for (let i = 0; i < n; i++) {
        const c = CONTACTS[i]
        _c.copy(b.p).addScaledVector(c.n, -r)
        this.impulse(b, _c, c.n, c.d, c.e, c.mu, k)
      }
      return
    }
    for (const [sx, sy, sz] of CORNERS) {
      _c.set(sx * k.h[0], sy * k.h[1], sz * k.h[2]).applyQuaternion(b.q).add(b.p)
      const n = this.probePoint(_c, 0)
      for (let i = 0; i < n; i++) {
        const c = CONTACTS[i]
        this.impulse(b, _c, c.n, c.d, c.e, c.mu, k)
      }
    }
    void h
  }
  private add(n: number, nx: number, ny: number, nz: number, d: number, e: number, mu: number) {
    if (n >= CONTACTS.length) return n
    const c = CONTACTS[n]
    c.n.set(nx, ny, nz)
    c.d = d
    c.e = e
    c.mu = mu
    return n + 1
  }
  // the floor under a point: the ground, or a room's floor or a top in it, or a trampoline (and how bouncy)
  private floorAt(x: number, y: number, z: number) {
    let g = this.ground(x, z), e = -1
    for (const t of this.tramp) if ((x - t.x) ** 2 + (z - t.z) ** 2 < t.r * t.r && y > t.y - 0.4 && t.y > g) (g = t.y), (e = 0.9)
    const lv = this.homes.townLevels
    for (const l of lv) if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1 && y > l.y - 0.4 && l.y > g) (g = l.y), (e = -1)
    _floorE = e
    return g
  }
  private probePoint(c: THREE.Vector3, n: number) {
    const g = this.floorAt(c.x, c.y, c.z)
    if (c.y < g) n = this.add(n, 0, 1, 0, g - c.y, _floorE, 0.6)
    const ceil = this.homes.townCeil
    if (ceil && c.x > ceil.x0 && c.x < ceil.x1 && c.z > ceil.z0 && c.z < ceil.z1 && c.y > ceil.y && c.y < ceil.y + 0.4) n = this.add(n, 0, -1, 0, c.y - ceil.y, 0.1, 0.4)
    n = this.boxesAt(c, 0, n)
    return n
  }
  private probeSphere(p: THREE.Vector3, r: number, n: number) {
    const g = this.floorAt(p.x, p.y - r, p.z)
    if (p.y - r < g) n = this.add(n, 0, 1, 0, g - (p.y - r), _floorE, 0.5)
    const ceil = this.homes.townCeil
    if (ceil && p.x > ceil.x0 && p.x < ceil.x1 && p.z > ceil.z0 && p.z < ceil.z1 && p.y + r > ceil.y && p.y < ceil.y + 0.4) n = this.add(n, 0, -1, 0, p.y + r - ceil.y, 0.4, 0.3)
    return this.boxesAt(p, r, n)
  }
  // boxes and discs near a point, for a point (r 0) or a sphere
  private boxesAt(p: THREE.Vector3, r: number, n: number) {
    const cell = this.cells.get((Math.floor(p.x / 10) + 500) * 1000 + (Math.floor(p.z / 10) + 500))
    if (cell) {
      for (const b of cell.boxes) if (!b.on || b.on()) n = this.boxContact(b, p, r, n)
      for (const d of cell.discs) {
        if (p.y + r < d.y0 || p.y - r > d.y1) continue
        const dx = p.x - d.x, dz = p.z - d.z, dd = Math.hypot(dx, dz)
        if (dd < d.r + r && dd > 1e-4) n = this.add(n, dx / dd, 0, dz / dd, d.r + r - dd, 0.3, 0.5)
      }
    }
    for (const b of this.homes.townSolids) if (!b.on || b.on()) n = this.boxContact(b, p, r, n)
    for (const b of this.fixBoxes) n = this.boxContact(b, p, r, n)
    return n
  }
  private boxContact(b: Box, p: THREE.Vector3, r: number, n: number) {
    if (p.x < b.x0 - r || p.x > b.x1 + r || p.z < b.z0 - r || p.z > b.z1 + r || p.y < b.y0 - r || p.y > b.y1 + r) return n
    const cx = THREE.MathUtils.clamp(p.x, b.x0, b.x1), cy = THREE.MathUtils.clamp(p.y, b.y0, b.y1), cz = THREE.MathUtils.clamp(p.z, b.z0, b.z1)
    const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz, d2 = dx * dx + dy * dy + dz * dz
    if (d2 > 1e-10) {
      if (r <= 0 || d2 >= r * r) return n
      const d = Math.sqrt(d2)
      return this.add(n, dx / d, dy / d, dz / d, r - d, 0.3, 0.5)
    }
    // inside: out the nearest face
    let d = p.x - b.x0, nx = -1, ny = 0, nz = 0
    if (b.x1 - p.x < d) (d = b.x1 - p.x), (nx = 1)
    if (p.y - b.y0 < d) (d = p.y - b.y0), (nx = 0), (ny = -1)
    if (b.y1 - p.y < d) (d = b.y1 - p.y), (nx = 0), (ny = 1)
    if (p.z - b.z0 < d) (d = p.z - b.z0), (nx = ny = 0), (nz = -1)
    if (b.z1 - p.z < d) (d = b.z1 - p.z), (nx = ny = 0), (nz = 1)
    return this.add(n, nx, ny, nz, d + r, 0.3, 0.5)
  }
  // an impulse at point c (normal n, depth d) on body b, with friction; and the body pushed out of what it's in
  private impulse(b: Body, c: THREE.Vector3, n: THREE.Vector3, d: number, e0: number, mu: number, k: Kind) {
    b.p.addScaledVector(n, Math.max(0, d - 0.003) * 0.45)
    _r.subVectors(c, b.p)
    _vc.crossVectors(b.w, _r).add(b.v)
    const vn = _vc.dot(n)
    if (vn >= 0) return
    const im = 1 / k.mass
    const e = e0 >= 0 ? Math.max(e0, k.e) : k.e
    _t1.crossVectors(_r, n)
    this.inv(b, k, _t1, _t2)
    _t3.crossVectors(_t2, _r)
    const kn = im + n.dot(_t3)
    const jn = (-(1 + (vn < -0.5 ? e : 0)) * vn) / kn
    _vt.copy(_vc).addScaledVector(n, -vn)
    const vtl = _vt.length()
    _J.copy(n).multiplyScalar(jn)
    if (vtl > 1e-5) {
      _vt.divideScalar(vtl)
      _t1.crossVectors(_r, _vt)
      this.inv(b, k, _t1, _t2)
      _t3.crossVectors(_t2, _r)
      const jt = Math.min(vtl / (im + _vt.dot(_t3)), mu * jn)
      _J.addScaledVector(_vt, -jt)
    }
    b.v.addScaledVector(_J, im)
    _t1.crossVectors(_r, _J)
    this.inv(b, k, _t1, _t2)
    b.w.add(_t2)
    if (-vn > 1.6 && b.hits <= 0) (this.onHit(-vn), (b.hits = 0.15))
  }
  // the inverse inertia (a solid box or ball) applied to a world vector
  private inv(b: Body, k: Kind, x: THREE.Vector3, out: THREE.Vector3) {
    _qi.copy(b.q).invert()
    out.copy(x).applyQuaternion(_qi)
    if (k.ball) out.multiplyScalar(1 / (0.4 * k.mass * k.ball * k.ball))
    else {
      const [a, c, e] = k.h, m = k.mass / 3
      out.set(out.x / (m * (c * c + e * e)), out.y / (m * (a * a + e * e)), out.z / (m * (a * a + c * c)))
    }
    out.applyQuaternion(b.q)
  }
  // bodies against each other (as balls the size of their middles)
  private pairs() {
    const all = this.all
    for (let i = 0; i < all.length; i++) {
      const a = all[i]
      if (!a.awake && !a.held) continue
      const ka = KINDS[a.kind], ra = ka.ball ?? (ka.h[0] + ka.h[1] + ka.h[2]) / 3
      for (let j = 0; j < all.length; j++) {
        const b = all[j]
        if (b === a || ((b.awake || b.held) && j < i)) continue
        const kb = KINDS[b.kind], rb = kb.ball ?? (kb.h[0] + kb.h[1] + kb.h[2]) / 3
        _a.subVectors(b.p, a.p)
        const d2 = _a.lengthSq(), rr = ra + rb
        if (d2 >= rr * rr || d2 < 1e-8) continue
        const d = Math.sqrt(d2)
        _a.divideScalar(d)
        const ma = a.held ? 0 : 1 / ka.mass, mb = b.held ? 0 : 1 / kb.mass
        if (ma + mb <= 0) continue
        const push = (rr - d) / (ma + mb)
        a.p.addScaledVector(_a, -push * ma * 0.8)
        b.p.addScaledVector(_a, push * mb * 0.8)
        const vn = _b.subVectors(b.v, a.v).dot(_a)
        if (vn < 0) {
          const j = (-(1 + 0.3) * vn) / (ma + mb)
          a.v.addScaledVector(_a, -j * ma)
          b.v.addScaledVector(_a, j * mb)
        }
        b.awake = true
        b.still = 0
      }
    }
    for (const b of all) if (b.hits > 0) b.hits -= 1 / 120
  }
}
let _floorE = -1
