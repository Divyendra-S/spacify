import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Builder, SURF, baseLight, litMaterial } from '../render/lit'
import type { Lamps } from '../render/lamps'
import type { Box, Disc } from '../base/cistern'
import { VESK } from '../space/units'
import { DOME, GATES } from './air'
import { HILL, POND, domeRelief, outsideTown } from './relief'
import { buildPond } from './pond'
import { buildDome } from './dome'
import { fence, house, type HouseInfo } from './houses'
import { TREE, buildTrees } from './trees'

// Vesk Station, the old town: forty years of the Vesk Combine on a grid of streets, 1.8 km west of the Cistern.
// Some 2,400 people (most of the floor space grows their food) in buildings with dirt banked round their ground floors
// and two metres of it on their roofs (the cheapest radiation shield there is), small windows, an airlock each, and
// pressurised tubes between neighbours. A greenhouse dome in the square, tank farms and radiators to the east, a landing
// field to the west, and a mass driver that flings ore buckets off the north edge at Vesk's escape speed (597 m/s,
// √(2gR)).
//
// Built in its own frame (x east, y up, z south, y = 0 on the levelled ground at the square), tilted from the
// Cistern's by the curve of the moon between them. Draw calls: a handful of merged meshes and instanced crowds.
// Facade windows, panel joints, the streets' ruts and the dirt's grain are drawn by the shader (`litMaterial(..., town)`,
// by the Builder's surface types), not modelled.

const CELL = 70 // street spacing, m
const STREET = 9
const RADIUS = 390
const MD = { x: 120, z: -330, len: 900, rise: 0.07, cycle: 9, t: 3 } // the mass driver: 900 m, 3 s on the rail

let seed = 20260
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
let seed2 = 7031 // details' own stream, so adding one doesn't move a building
const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647
const pick2 = <T,>(a: T[]) => a[Math.floor(rnd2() * a.length)]
const drop = (x: number, z: number) => (x * x + z * z) / (2 * VESK.radius) // the moon curving away under the grid

const HDR = (r: number, g: number, b: number) => new THREE.Color(r, g, b)

export type Town = ReturnType<typeof buildTown>
export const GRID = { cell: CELL, radius: RADIUS, street: STREET, driver: MD }

export function buildTown(parent: THREE.Object3D, pos: THREE.Vector3, quat: THREE.Quaternion, detail: THREE.Texture, lamps: Lamps) {
  const group = new THREE.Group()
  group.position.copy(pos)
  group.quaternion.copy(quat)
  parent.add(group)
  const amb = new THREE.Color(0.004, 0.004, 0.005)
  const litOut = litMaterial(detail, true, amb)
  const litWin = litMaterial(detail, true, amb, true, 0.12)
  const hull = new Builder() // everything else (plain, dirt, streets)
  const fac = new Builder() // walls with windows
  fac.surf = SURF.facade
  const glow = new Builder() // bulbs, strips, signs' lights
  const beacons = new Builder() // red aviation lights, blinking together
  const boxes: Box[] = [] // walker colliders, town frame (converted to the Cistern's frame by the game)
  const discs: Disc[] = []
  const night = () => 1 - 0.85 * baseLight.uSunI.value
  // (under the dome there's a sky's light by day, so its lanterns are off then, and come on as the sun goes)
  const dusk = () => Math.max(0, 1 - 1.25 * baseLight.uSunI.value)

  // darkish paint: under a raw sun with no air, anything paler than this burns out to white
  const concrete = [0x8a857c, 0x7d7a73, 0x958e82, 0x74716b, 0x878075, 0x6f6c66], roofDirt = 0x75726c, white = 0xa9a69f, dark = 0x2f2e2c
  // A frustum of dirt: one rectangle at y0, another at y1, sloped sides (outward-facing), and a top if `cap`.
  const mound = (b: Builder, color: number, bx0: number, bz0: number, bx1: number, bz1: number, tx0: number, tz0: number, tx1: number, tz1: number, y0: number, y1: number, cap: boolean) => {
    const B = [[bx0, y0, bz0], [bx1, y0, bz0], [bx1, y0, bz1], [bx0, y0, bz1]]
    const T = [[tx0, y1, tz0], [tx1, y1, tz0], [tx1, y1, tz1], [tx0, y1, tz1]]
    const p: number[] = []
    const quad = (a: number[], b: number[], c: number[], d: number[]) => p.push(...a, ...b, ...c, ...a, ...c, ...d)
    for (let i = 0; i < 4; i++) quad(B[(i + 1) % 4], B[i], T[i], T[(i + 1) % 4])
    if (cap) quad(T[3], T[2], T[1], T[0])
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    b.add(g, color)
  }
  // the Combine paints each block its own colour (muted: a raw sun burns anything bright out to white)
  const ACCENTS = [0x9c7b4a, 0x4f7a7c, 0x8e5a3c, 0x5a6c8a, 0x7a7d4a, 0xa08f6a, 0x7a4f5a]
  const doors: number[][] = [] // where the airlocks open, so nothing's left in front of them
  const BERM = 1.8 // m: regolith banked against the ground floor
  const SPREAD = 2.6 // m: how far out its foot is (the walker's kept 1.9 m off the wall, where it's ankle-deep)
  // lumps: smooth value noise, a few metres across
  const hash = (i: number, j: number) => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
    return h - Math.floor(h)
  }
  const vnoise = (x: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz)
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
  // Regolith bulldozed against a building's ground floor: a lumpy ring round its footprint (the corners rounded by
  // sweeping the outward normal), steep at the wall and spreading at its foot, whose edge sinks below grade so it
  // meets the ground without a seam.
  const berm = (x0: number, z0: number, x1: number, z1: number, ground: number) => {
    const out: number[][] = [] // x, z, nx, nz at the wall
    const sides = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]]
    for (let k = 0; k < 4; k++) {
      const [ax, az, bx, bz, nx, nz] = sides[k], m = sides[(k + 1) % 4]
      const steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.6))
      for (let i = 0; i < steps; i++) out.push([ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps, nx, nz])
      const a0 = Math.atan2(nz, nx)
      let a1 = Math.atan2(m[5], m[4])
      if (a1 < a0) a1 += Math.PI * 2
      for (let j = 0; j < 3; j++) {
        const a = a0 + ((a1 - a0) * j) / 3
        out.push([bx, bz, Math.cos(a), Math.sin(a)])
      }
    }
    const ROWS = 4, cols = out.length, pos: number[] = [], idx: number[] = []
    for (const [wx, wz, nx, nz] of out)
      for (let r = 0; r <= ROWS; r++) {
        const t = r / ROWS, d = 0.05 + (SPREAD - 0.05) * t
        const x = wx + nx * d, z = wz + nz * d
        const lump = (vnoise(x / 2.3, z / 2.3) - 0.5) * 0.5 + (vnoise(x / 0.9 + 17, z / 0.9) - 0.5) * 0.22
        const y = r === ROWS ? ground - 0.3 : ground + BERM * Math.pow(1 - t, 1.3) + lump * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 1.6)))
        pos.push(x, y, z)
      }
    for (let c = 0; c < cols; c++) {
      const a = c * (ROWS + 1), b = ((c + 1) % cols) * (ROWS + 1)
      for (let r = 0; r < ROWS; r++) idx.push(a + r, b + r, b + r + 1, a + r, b + r + 1, a + r + 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    // darker in the crease against the wall, where little of the sunlit world round about is seen
    const dc = new THREE.Color(roofDirt), col: number[] = []
    for (let i = 0; i < pos.length / 3; i++) {
      const r = i % (ROWS + 1), ao = r === 0 ? 0.55 : r === 1 ? 0.85 : 1
      col.push(dc.r * ao, dc.g * ao, dc.b * ao)
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setAttribute('surf', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(SURF.dirt), 1))
    hull.addRaw(g.toNonIndexed())
  }
  // A building: walls with windows above the berm, two metres of dirt on the roof (the cheapest radiation shield
  // there is), an airlock out to the nearest street, and roof clutter.
  const wall = (x0: number, z0: number, x1: number, z1: number, h: number, color: number) => {
    const y0 = -drop((x0 + x1) / 2, (z0 + z1) / 2) - 0.6
    const top = y0 + 0.6 + h
    fac.box(color, x0, y0, z0, x1, top, z1)
    berm(x0, z0, x1, z1, y0 + 0.6)
    hull.surf = SURF.dirt
    mound(hull, roofDirt, x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3, x0 + 2.6, z0 + 2.6, x1 - 2.6, z1 - 2.6, top, top + 2.2, true)
    hull.surf = SURF.plain
    // a cast slab edge at every floor (catching the low sun in a line of shadow), a coping where the roof's dirt is
    // retained, and the conduits that came after the building did
    const c = new THREE.Color(color).multiplyScalar(0.86).getHex()
    for (let f = 3; f < top - 2; f += 3) hull.box(c, x0 - 0.12, f - 0.1, z0 - 0.12, x1 + 0.12, f + 0.1, z1 + 0.12)
    hull.box(0x5d5a55, x0 - 0.2, top - 0.5, z0 - 0.2, x1 + 0.2, top + 0.05, z1 + 0.2)
    for (let k = 0, n = 1 + Math.floor(rnd2() * 2); k < n; k++) {
      const s = Math.floor(rnd2() * 4), f = 0.1 + 0.8 * rnd2()
      const px = s < 2 ? THREE.MathUtils.lerp(x0, x1, f) : s === 2 ? x0 - 0.3 : x1 + 0.3
      const pz = s >= 2 ? THREE.MathUtils.lerp(z0, z1, f) : s === 0 ? z0 - 0.3 : z1 + 0.3
      hull.add(new THREE.CylinderGeometry(0.11, 0.11, top - y0 - 1.4, 6, 1, true), 0x8a8d92, [px, (y0 + 1.4 + top) / 2, pz])
    }
    // its colour: down the corners, in a band under the coping, and on the airlock's door
    const accent = ACCENTS[Math.floor(rnd2() * ACCENTS.length)], yb = y0 + 0.6 + BERM - 0.4
    for (const [px, pz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
      const ix = px === x0 ? 1 : -1, iz = pz === z0 ? 1 : -1
      hull.box(accent, Math.min(px - ix * 0.07, px + ix * 0.55), yb, Math.min(pz - iz * 0.07, pz + iz * 0.55), Math.max(px - ix * 0.07, px + ix * 0.55), top - 0.5, Math.max(pz - iz * 0.07, pz + iz * 0.55))
    }
    hull.box(accent, x0 - 0.06, top - 0.8, z0 - 0.06, x1 + 0.06, top - 0.5, z1 + 0.06)
    boxes.push({ x0: x0 - 1.9, z0: z0 - 1.9, x1: x1 + 1.9, z1: z1 + 1.9, y0: y0 - 1, y1: top + 2.2 })
    // the airlock, on the side nearest a street: a module through the berm, its door, a light over it
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const i = Math.max(0, Math.min(lines.length - 2, Math.floor((cx - lines[0]) / CELL)))
    const j = Math.max(0, Math.min(lines.length - 2, Math.floor((cz - lines[0]) / CELL)))
    const gap = [x0 - lines[i], lines[i + 1] - x1, z0 - lines[j], lines[j + 1] - z1] // W, E, N, S
    const side = gap.indexOf(Math.min(...gap))
    const sx = side === 0 ? -1 : side === 1 ? 1 : 0, sz = side === 2 ? -1 : side === 3 ? 1 : 0
    const along = THREE.MathUtils.lerp(-0.3, 0.3, rnd()) * (sz ? x1 - x0 : z1 - z0)
    const ex = sx ? (sx < 0 ? x0 : x1) : cx + along, ez = sz ? (sz < 0 ? z0 : z1) : cz + along
    const g = -drop(ex, ez)
    const out = 2.6, w = 1.7 // through the berm, stopping short of the street
    const ax0 = sx ? Math.min(ex, ex + sx * out) : ex - w, ax1 = sx ? Math.max(ex, ex + sx * out) : ex + w
    const az0 = sz ? Math.min(ez, ez + sz * out) : ez - w, az1 = sz ? Math.max(ez, ez + sz * out) : ez + w
    hull.box(white, ax0, g - 0.3, az0, ax1, g + 3.3, az1)
    hull.box(0x5a5d62, ax0 - 0.12, g + 3.3, az0 - 0.12, ax1 + 0.12, g + 3.55, az1 + 0.12) // its roof's lip
    const dx = ex + sx * (out + 0.06), dz = ez + sz * (out + 0.06)
    if (sx) hull.box(accent, dx - 0.06, g, dz - 0.7, dx + 0.06, g + 2.3, dz + 0.7)
    else hull.box(accent, dx - 0.7, g, dz - 0.06, dx + 0.7, g + 2.3, dz + 0.06)
    doors.push([dx, dz])
    if (sx) glow.box(HDR(2.6, 2.2, 1.6), dx - 0.1, g + 2.55, dz - 0.5, dx + 0.1, g + 2.7, dz + 0.5)
    else glow.box(HDR(2.6, 2.2, 1.6), dx - 0.5, g + 2.55, dz - 0.1, dx + 0.5, g + 2.7, dz + 0.1)
    if (sx) glow.box(HDR(0.3, 2.4, 0.6), dx - 0.08, g + 1.3, dz + 0.85, dx + 0.08, g + 1.45, dz + 1.0)
    else glow.box(HDR(0.3, 2.4, 0.6), dx + 0.85, g + 1.3, dz - 0.08, dx + 1.0, g + 1.45, dz + 0.08)
    boxes.push({ x0: ax0, z0: az0, x1: ax1, z1: az1, y0: g - 1, y1: g + 3.6 })
    // roof clutter: radiators, hatches, now and then an aerial with a red light, or a dish
    const n = 1 + Math.floor(rnd() * 3)
    for (let k = 0; k < n; k++) {
      const rx = THREE.MathUtils.lerp(x0 + 4, x1 - 4, rnd()), rz = THREE.MathUtils.lerp(z0 + 4, z1 - 4, rnd())
      hull.box(pick([white, dark, 0x8a8f96]), rx - 1.2, top + 2.1, rz - 0.8, rx + 1.2, top + 3.2, rz + 0.8)
    }
    if (rnd() < 0.3) dishes.push(new THREE.Vector3(THREE.MathUtils.lerp(x0 + 4, x1 - 4, rnd()), top + 2.2, THREE.MathUtils.lerp(z0 + 4, z1 - 4, rnd())))
    if (h > 14 && rnd() < 0.6) {
      hull.add(new THREE.CylinderGeometry(0.12, 0.18, 8, 5), 0x9a9da3, [cx, top + 6, cz])
      beacons.add(new THREE.SphereGeometry(0.35, 8, 6), HDR(7, 0.5, 0.25), [cx, top + 10.2, cz])
    }
    return top
  }
  // a pressurised tube across the gap between two buildings, overhead (people go between them without suits)
  const tube = (ax: number, az: number, bx: number, bz: number) => {
    const y = -drop((ax + bx) / 2, (az + bz) / 2) + 4.6, len = Math.hypot(bx - ax, bz - az) + 1
    hull.add(new THREE.CylinderGeometry(1.25, 1.25, len, 12), 0xb4b0a6, [(ax + bx) / 2, y, (az + bz) / 2], ax === bx ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2])
    for (const f of [0.25, 0.75]) {
      const x = THREE.MathUtils.lerp(ax, bx, f), z = THREE.MathUtils.lerp(az, bz, f)
      hull.add(new THREE.TorusGeometry(1.3, 0.1, 5, 14), 0x6e7178, [x, y, z], ax === bx ? [0, 0, 0] : [0, Math.PI / 2, 0])
    }
  }
  const dishes: THREE.Vector3[] = []
  // a cargo container (6 m), and a rover parked
  const container = (x: number, y: number, z: number, alongX: boolean, color: number) => {
    const hx = alongX ? 3.05 : 1.2, hz = alongX ? 1.2 : 3.05
    hull.box(color, x - hx, y, z - hz, x + hx, y + 2.6, z + hz)
    for (const f of [-0.7, 0, 0.7]) {
      const rx = alongX ? x + f * 3.05 : x, rz = alongX ? z : z + f * 3.05
      hull.box(0x3d3f44, rx - (alongX ? 0.06 : 1.22), y + 0.1, rz - (alongX ? 1.22 : 0.06), rx + (alongX ? 0.06 : 1.22), y + 2.5, rz + (alongX ? 1.22 : 0.06))
    }
  }
  const parked = (x: number, z: number, yaw: number) => {
    const y = -drop(x, z), c = Math.cos(yaw), sn = Math.sin(yaw)
    const at = (u: number, h: number, w: number) => [x + u * sn + w * c, y + h, z + u * c - w * sn]
    hull.add(new THREE.BoxGeometry(2.6, 1.2, 4.8), 0xa8a297, at(0, 1.3, 0), [0, yaw, 0])
    hull.add(new THREE.BoxGeometry(2.2, 0.7, 2.4), 0x2f5f8a, at(-0.2, 2.25, 0), [0, yaw, 0])
    for (const [w, u] of [[-1.3, -1.6], [1.3, -1.6], [-1.3, 0], [1.3, 0], [-1.3, 1.6], [1.3, 1.6]]) hull.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10), 0x2a2a2a, at(u, 0.55, w), [0, yaw, Math.PI / 2])
    discs.push({ x, z, r: 2.4, y0: y - 1, y1: y + 2.6 })
  }

  // ---- streets on a grid, lamps at the crossings
  const lines: number[] = []
  for (let v = -CELL * 4.5; v <= CELL * 4.5 + 1; v += CELL) lines.push(v)
  const road = 0x6a6660 // graded regolith, a shade darker than the ground's
  // (under the dome the streets are lanes through the gardens, painted on the ground: garden.ts)
  const outside = (a: number, b: number, v: number) => {
    const e = Math.abs(v) < DOME.r ? Math.sqrt(DOME.r * DOME.r - v * v) - 1 : 0
    const out: number[][] = []
    if (a < -e) out.push([a, Math.min(b, -e)])
    if (b > e) out.push([Math.max(a, e), b])
    return out
  }
  for (const v of lines) {
    const half = Math.sqrt(Math.max(0, RADIUS * RADIUS - v * v))
    if (half < 40) continue
    for (let a0 = -half; a0 < half; a0 += 30)
      for (const [a, b] of outside(a0, Math.min(a0 + 30, half), v)) {
        const m = (a + b) / 2
        hull.surf = SURF.roadNS
        hull.box(road, v - STREET / 2, -drop(v, m) - 0.25, a, v + STREET / 2, -drop(v, m) + 0.06, b) // north-south
        hull.surf = SURF.roadEW // (a hair higher, so the crossings don't flicker between the two)
        hull.box(road, a, -drop(m, v) - 0.25, v - STREET / 2, b, -drop(m, v) + 0.08, v + STREET / 2) // east-west
        hull.surf = SURF.plain
      }
  }
  const inDome = (x: number, z: number, m = 0) => Math.hypot(x, z) < DOME.r + m
  // lamps where streets cross; edge lights along the main avenues
  for (const x of lines)
    for (const z of lines) {
      if (Math.hypot(x, z) > RADIUS - 20 || Math.hypot(x, z) < 50) continue
      const px = x + STREET / 2 + 0.6, pz = z + STREET / 2 + 0.6, y = -drop(px, pz)
      if (inDome(px, pz, 4)) {
        if (outsideTown(px, pz) > -2) continue // (past the town's blocks the land rises into woods: no lanes, no lamps)
        // under the dome: a lantern on an iron post at the corner of the lane. A fluted foot, the shaft, a collar with
        // the ladder's rest through it; the lantern four panes of glass in a frame, its roof a pyramid, a knob on top.
        const lx = px - 1.5, lz = pz - 1.5, iron = 0x26302c
        hull.add(new THREE.CylinderGeometry(0.13, 0.2, 0.55, 8), iron, [lx, y + 0.27, lz])
        hull.add(new THREE.CylinderGeometry(0.2, 0.22, 0.08, 8), iron, [lx, y + 0.04, lz])
        hull.add(new THREE.CylinderGeometry(0.05, 0.075, 2.9, 8), iron, [lx, y + 1.98, lz])
        hull.add(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 8), iron, [lx, y + 3.2, lz])
        hull.add(new THREE.BoxGeometry(0.62, 0.04, 0.04), iron, [lx, y + 3.12, lz])
        hull.add(new THREE.CylinderGeometry(0.17, 0.07, 0.12, 4), iron, [lx, y + 3.42, lz], [0, Math.PI / 4, 0])
        for (const [ex, ez] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) hull.add(new THREE.BoxGeometry(0.035, 0.5, 0.035), iron, [lx + ex * 0.13, y + 3.73, lz + ez * 0.13])
        glow.add(new THREE.BoxGeometry(0.24, 0.44, 0.24), HDR(2.6, 1.9, 1.0), [lx, y + 3.73, lz])
        hull.add(new THREE.ConeGeometry(0.27, 0.26, 4), iron, [lx, y + 4.11, lz], [0, Math.PI / 4, 0])
        hull.add(new THREE.SphereGeometry(0.045, 8, 6), iron, [lx, y + 4.27, lz])
        lamps.add(group, new THREE.Vector3(lx, y + 3.7, lz), new THREE.Color(1, 0.8, 0.55), 5, 16, dusk, 1)
        continue
      }
      hull.add(new THREE.CylinderGeometry(0.14, 0.2, 7.5, 6), 0x7d8087, [px, y + 3.75, pz])
      hull.box(0x6b6e74, px - 1.6, y + 7.3, pz - 0.25, px + 0.2, y + 7.6, pz + 0.25)
      glow.box(HDR(5, 4.4, 3.4), px - 1.5, y + 7.15, pz - 0.18, px - 0.4, y + 7.3, pz + 0.18)
      lamps.add(group, new THREE.Vector3(px - 1, y + 7, pz), new THREE.Color(1, 0.86, 0.66), 12, 24, night)
    }
  for (const v of [-CELL * 0.5, CELL * 0.5])
    for (let a = -RADIUS + 30; a < RADIUS - 30; a += 14) {
      if (Math.abs(a) < 62 || inDome(v, a, 6)) continue
      for (const s of [-1, 1]) {
        glow.box(HDR(3.2, 1.7, 0.4), v + s * (STREET / 2 + 0.1) - 0.12, -drop(v, a), a - 0.12, v + s * (STREET / 2 + 0.1) + 0.12, -drop(v, a) + 0.14, a + 0.12)
        glow.box(HDR(3.2, 1.7, 0.4), a - 0.12, -drop(a, v), v + s * (STREET / 2 + 0.1) - 0.12, a + 0.12, -drop(a, v) + 0.14, v + s * (STREET / 2 + 0.1) + 0.12)
      }
    }

  // ---- the dome over the middle of the town, and under it the gardens: houses round courtyards, the square a green
  const domeMeshes = buildDome(group, hull, glow, boxes)
  const garden = { houses: [] as { x0: number; z0: number; x1: number; z1: number; door: number[]; info: HouseInfo }[], trees: [] as number[][], parks: [] as number[][], pitch: null as number[] | null }
  // (the first green out of the square is a football pitch (play.ts): its trees stand back from it, along its sides)
  const offPitch = (x: number, z: number) => {
    const p = garden.pitch
    if (!p || x < p[0] - 3 || x > p[2] + 3 || z < p[1] - 4 || z > p[3] + 4) return [x, z]
    const cz = (p[1] + p[3]) / 2, s = z < cz ? -1 : 1
    return [x, cz + s * ((p[3] - p[1]) / 2 + 4 + (Math.abs(z - cz) % 3))]
  }
  const ground = (x: number, z: number) => -drop(x, z) + domeRelief(x, z) // (and under the dome, its hills: relief.ts)

  // ---- blocks: houses and workshops between the streets; tank farm east, landing field west, the driver north
  const pads: THREE.Vector3[] = []
  for (let i = 0; i < lines.length - 1; i++)
    for (let j = 0; j < lines.length - 1; j++) {
      const cx = (lines[i] + lines[i + 1]) / 2, cz = (lines[j] + lines[j + 1]) / 2
      const d = Math.hypot(cx, cz)
      if (d > RADIUS - 30) continue
      const bx0 = lines[i] + STREET / 2, bx1 = lines[i + 1] - STREET / 2, bz0 = lines[j] + STREET / 2, bz1 = lines[j + 1] - STREET / 2
      const far = Math.max(...[[bx0, bz0], [bx1, bz0], [bx1, bz1], [bx0, bz1]].map(([x, z]) => Math.hypot(x, z)))
      if (far < DOME.r - 10) {
        // under the dome. The square, and one block in four, is a green: trees, grass, flowers, paths
        if (d < 60 || rnd2() < 0.22) {
          garden.parks.push([bx0, bz0, bx1, bz1])
          if (d >= 60 && !garden.pitch) garden.pitch = [cx - 21, cz - 12.5, cx + 21, cz + 12.5]
          const n = d < 60 ? 9 : 5 + Math.floor(rnd2() * 3)
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2 + rnd2() * 0.5, r = (d < 60 ? 17 : 10) + rnd2() * 9
            garden.trees.push([...offPitch(cx + Math.cos(a) * r, cz + Math.sin(a) * r), 0.75 + rnd2() * 0.45])
          }
          if (d >= 60) garden.trees.push([...offPitch(cx + (rnd2() - 0.5) * 8, cz + (rnd2() - 0.5) * 8), 1.1])
          continue
        }
        // houses along each side of the block, fronts to the lane, gardens behind: the long sides whole, the short
        // ones between them
        for (let side = 0; side < 4; side++) {
          const ns = side === 0 || side === 2 // along x (fronts north or south)
          const a0 = ns ? bx0 + 3 : bz0 + 15, a1 = ns ? bx1 - 3 : bz1 - 15
          let a = a0 + rnd2() * 2
          while (true) {
            const w = 7.5 + rnd2() * 3.5, dd = 7.5 + rnd2() * 2.5
            if (a + w > a1) break
            const set = 3 + rnd2() * 1.5, mid = a + w / 2
            const hx = ns ? mid : side === 1 ? bx1 - set - dd / 2 : bx0 + set + dd / 2
            const hz = ns ? (side === 0 ? bz0 + set + dd / 2 : bz1 - set - dd / 2) : mid
            const face = side === 0 ? 0 : side === 1 ? 1 : side === 2 ? 2 : 3
            const floors = rnd2() < 0.22 ? 3 : 2
            const h = house(hull, glow, boxes, rnd2, hx, hz, w, dd, face, ground(hx, hz), floors)
            const fw = ns ? w : dd, fd = ns ? dd : w
            garden.houses.push({ x0: hx - (ns ? fw : fd) / 2, z0: hz - (ns ? fd : fw) / 2, x1: hx + (ns ? fw : fd) / 2, z1: hz + (ns ? fd : fw) / 2, door: h.door, info: h.info })
            // a picket fence along the front garden, with a gap at the gate
            if (rnd2() < 0.55) {
              const e = 0.8
              if (side === 0) fence(hull, a - 0.4, bz0 + e, a + w + 0.4, bz0 + e, ground, (h.door[0] - (a - 0.4)) / (w + 0.8))
              if (side === 2) fence(hull, a - 0.4, bz1 - e, a + w + 0.4, bz1 - e, ground, (h.door[0] - (a - 0.4)) / (w + 0.8))
              if (side === 1) fence(hull, bx1 - e, a - 0.4, bx1 - e, a + w + 0.4, ground, (h.door[1] - (a - 0.4)) / (w + 0.8))
              if (side === 3) fence(hull, bx0 + e, a - 0.4, bx0 + e, a + w + 0.4, ground, (h.door[1] - (a - 0.4)) / (w + 0.8))
            }
            a += w + 2.5 + rnd2() * 3
          }
        }
        // the courtyard: a few trees
        for (let k = 0, n = 2 + Math.floor(rnd2() * 2); k < n; k++) garden.trees.push([cx + (rnd2() - 0.5) * 20, cz + (rnd2() - 0.5) * 20, 0.7 + rnd2() * 0.4])
        continue
      }
      if (Math.hypot(cx, cz) < DOME.r + 40) continue // (the blocks the dome's wall cuts through are left open)
      const x0 = lines[i] + STREET / 2 + 3, x1 = lines[i + 1] - STREET / 2 - 3
      const z0 = lines[j] + STREET / 2 + 3, z1 = lines[j + 1] - STREET / 2 - 3
      if (cx < -240) {
        // the landing field: a pad per block, lit round its edge
        const y = -drop(cx, cz)
        hull.add(new THREE.CylinderGeometry(16, 16.5, 0.5, 40), 0x55534f, [cx, y - 0.1, cz])
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2
          glow.box(HDR(0.6, 1.8, 3.2), cx + Math.cos(a) * 15.5 - 0.15, y + 0.15, cz + Math.sin(a) * 15.5 - 0.15, cx + Math.cos(a) * 15.5 + 0.15, y + 0.4, cz + Math.sin(a) * 15.5 + 0.15)
        }
        pads.push(new THREE.Vector3(cx, y + 0.15, cz))
        // freight waiting by the pad
        if (rnd() < 0.7) {
          container(cx + 24, y, cz - 18, false, pick([0x8a4a2a, 0x3c5a78, 0x6d6f73]))
          container(cx + 24, y, cz + 18, false, pick([0x8a4a2a, 0x3c5a78, 0x7a6a3a]))
          boxes.push({ x0: cx + 22.5, z0: cz - 21.5, x1: cx + 25.5, z1: cz - 14.5, y0: y - 1, y1: y + 2.8 }, { x0: cx + 22.5, z0: cz + 14.5, x1: cx + 25.5, z1: cz + 21.5, y0: y - 1, y1: y + 2.8 })
          if (rnd() < 0.6) parked(cx + 24, cz + (rnd() - 0.5) * 6, 0) // and the rover that brought it
        }
        continue
      }
      if (cx > 240 || (cx > 160 && rnd() < 0.5)) {
        // industry: tanks on legs, upright cylinders, radiator fins
        const y = -drop(cx, cz)
        for (let k = 0; k < 2; k++) {
          const tx = cx + (k ? 13 : -13), tz = cz + (rnd() - 0.5) * 20
          hull.add(new THREE.SphereGeometry(7, 20, 12), white, [tx, y + 10, tz])
          for (const [lx, lz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) hull.box(0x8a8d92, tx + lx - 0.3, y - 0.5, tz + lz - 0.3, tx + lx + 0.3, y + 8, tz + lz + 0.3)
          discs.push({ x: tx, z: tz, r: 6, y0: y - 1, y1: y + 17 })
        }
        hull.add(new THREE.CylinderGeometry(4.5, 4.5, 16, 20), 0xc8c2b4, [cx, y + 8, cz + 22])
        discs.push({ x: cx, z: cz + 22, r: 4.5, y0: y - 1, y1: y + 16 })
        for (let k = 0; k < 4; k++) hull.box(0xe4e6ea, cx - 22 + k * 4, y + 1, cz - 28, cx - 21.7 + k * 4, y + 14, cz - 12)
        // a container yard in the corner
        for (let k = 0; k < 3; k++) {
          const z = cz - 27 + k * 3.4, col = pick([0x8a4a2a, 0x3c5a78, 0x6d6f73, 0x7a6a3a])
          container(cx + 15, y, z, true, col)
          if (rnd() < 0.5) container(cx + 15, y + 2.6, z, true, pick([0x8a4a2a, 0x3c5a78, 0x6d6f73]))
        }
        boxes.push({ x0: cx + 11.5, z0: cz - 28.5, x1: cx + 18.5, z1: cz - 18.5, y0: y - 1, y1: y + 5.4 })
        continue
      }
      // homes and workshops: one big block, two, or four small ones; now and then a tower
      const pattern = rnd()
      const h = () => 3 * (2 + Math.floor(rnd() * (d < 180 ? 6 : 3)))
      if (pattern < 0.12 && d < 260) {
        const y = -drop(cx, cz)
        const r = 8 + rnd() * 3, th = 30 + Math.floor(rnd() * 6) * 3
        fac.add(new THREE.CylinderGeometry(r, r, th, 20), pick(concrete), [cx, y + th / 2 - 0.5, cz])
        hull.surf = SURF.dirt
        hull.add(new THREE.CylinderGeometry(r + 0.05, r + BERM, BERM + 0.3, 20, 1, true), roofDirt, [cx, y + BERM / 2 - 0.35, cz])
        hull.add(new THREE.CylinderGeometry(r - 2.4, r - 0.3, 2.2, 20), roofDirt, [cx, y + th + 0.6, cz])
        hull.surf = SURF.plain
        hull.add(new THREE.CylinderGeometry(0.15, 0.2, 10, 5), 0x9a9da3, [cx, y + th + 5, cz])
        beacons.add(new THREE.SphereGeometry(0.4, 8, 6), HDR(7, 0.5, 0.25), [cx, y + th + 10.3, cz])
        wall(x0, z0, x0 + 18, z0 + 18, 6, pick(concrete))
        discs.push({ x: cx, z: cz, r: r + 1.4, y0: y - 1, y1: y + th })
      } else if (pattern < 0.4) wall(x0, z0, x1, z1, h(), pick(concrete))
      else if (pattern < 0.7) {
        const m = (x0 + x1) / 2
        wall(x0, z0, m - 3, z1, h(), pick(concrete))
        wall(m + 3, z0, x1, z1, h(), pick(concrete))
        tube(m - 3, (z0 + z1) / 2, m + 3, (z0 + z1) / 2)
      } else {
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2
        wall(x0, z0, mx - 2.5, mz - 2.5, h(), pick(concrete))
        wall(mx + 2.5, z0, x1, mz - 2.5, h(), pick(concrete))
        wall(x0, mz + 2.5, mx - 2.5, z1, h(), pick(concrete))
        tube(mx - 2.5, (z0 + mz) / 2, mx + 2.5, (z0 + mz) / 2)
        tube((x0 + mx) / 2, mz - 2.5, (x0 + mx) / 2, mz + 2.5)
        if (rnd() < 0.7) {
          wall(mx + 2.5, mz + 2.5, x1, z1, h(), pick(concrete))
          tube((mx + x1) / 2, mz - 2.5, (mx + x1) / 2, mz + 2.5)
        }
      }
    }

  // ---- what's left out at the streets' edges: crates, drums, cable reels, a cabinet with its light on (each with a
  // collider; clear of the crossings, the square and the airlocks' doors)
  const CRATES = [0x6d6f73, 0x8a8478, 0x7a6a3a, 0x3c5a78, 0x8a4a2a], DRUMS = [0x3c5a78, 0x8a4a2a, 0x9a8f6a, 0x5c6d4a, 0x8e8b84]
  for (const v of lines) {
    const half = Math.sqrt(Math.max(0, RADIUS * RADIUS - v * v)) - 25
    for (const ns of [true, false])
      for (const s of [-1, 1])
        for (let a = -half; a < half; a += 6 + rnd2() * 10) {
          const x = ns ? v + s * 4.1 : a, z = ns ? a : v + s * 4.1
          if (Math.abs(a - lines[0] - Math.round((a - lines[0]) / CELL) * CELL) < 9 || inDome(x, z, 12)) continue
          if (doors.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 4.5) || rnd2() < 0.5) continue
          const y = -drop(x, z) + 0.06, k = rnd2()
          const at = (u: number, w: number, h: number) => [ns ? x + w : x + u, y + h, ns ? z + u : z + w] // u along, w across
          let len = 0.6, tall = 1
          if (k < 0.35) {
            const n = 1 + Math.floor(rnd2() * 3), c = pick2(CRATES)
            for (let i = 0; i < n; i++) {
              const e = 0.7 + rnd2() * 0.2, top = i === 2
              hull.add(new THREE.BoxGeometry(e, e, e), i ? pick2(CRATES) : c, at(top ? 0.4 : i * 0.95, (rnd2() - 0.5) * 0.1, top ? e * 1.5 : e / 2), [0, (rnd2() - 0.5) * 0.3, 0])
            }
            len = n > 1 ? 1.5 : 0.5
            tall = n > 2 ? 2 : 1
          } else if (k < 0.6) {
            const n = 1 + Math.floor(rnd2() * 3), c = pick2(DRUMS) // two side by side, and one on top
            for (let i = 0; i < n; i++) hull.add(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 9), rnd2() < 0.7 ? c : pick2(DRUMS), at(i === 2 ? 0.31 : i * 0.62, 0, i === 2 ? 1.32 : 0.44))
            len = n > 1 ? 1.0 : 0.35
            tall = n > 2 ? 1.8 : 0.9
          } else if (k < 0.75) {
            hull.add(new THREE.CylinderGeometry(0.5, 0.5, 0.45, 12), 0x6b5a44, at(0, 0, 0.5), ns ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0])
            hull.add(new THREE.CylinderGeometry(0.3, 0.3, 0.47, 10), 0x2a2a2a, at(0, 0, 0.5), ns ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0])
          } else {
            hull.add(new THREE.BoxGeometry(ns ? 0.4 : 0.7, 1.3, ns ? 0.7 : 0.4), 0x8e9196, at(0, 0, 0.65))
            const [lx, ly, lz] = at(0, -s * 0.21, 1.1)
            glow.box(rnd2() < 0.7 ? HDR(0.3, 2.4, 0.6) : HDR(3, 1.6, 0.2), lx - 0.04, ly, lz - 0.04, lx + 0.04, ly + 0.06, lz + 0.04)
            tall = 1.3
          }
          const [cx0, , cz0] = at(-0.5, -0.45, 0), [cx1, , cz1] = at(len + 0.1, 0.45, 0)
          boxes.push({ x0: Math.min(cx0, cx1), z0: Math.min(cz0, cz1), x1: Math.max(cx0, cx1), z1: Math.max(cz0, cz1), y0: y - 1, y1: y + tall })
        }
  }

  // ---- dishes on the roofs
  for (const d of dishes) {
    const tilt = 0.5 + rnd() * 0.4, yaw = rnd() * Math.PI * 2
    hull.add(new THREE.CylinderGeometry(0.12, 0.16, 1.4, 6), 0x8a8f96, [d.x, d.y + 0.7, d.z])
    hull.add(new THREE.SphereGeometry(1.6, 14, 4, 0, Math.PI * 2, Math.PI - 0.7, 0.7), 0xd8d6d0, [d.x, d.y + 2.3, d.z], [tilt * Math.cos(yaw), 0, tilt * Math.sin(yaw)])
  }

  // ---- two haulers parked on the field, and one that comes and goes
  const hauler = (b: Builder, x: number, y: number, z: number, yaw: number) => {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const at = (u: number, w: number): [number, number] => [x + u * c - w * s, z + u * s + w * c]
    const [bx, bz] = at(0, 0)
    b.add(new THREE.BoxGeometry(22, 6, 8), 0x9c978c, [bx, y + 5, bz], [0, -yaw, 0])
    const [rx, rz] = at(-2, 0)
    b.add(new THREE.BoxGeometry(14, 1.2, 9), 0x6d6a64, [rx, y + 8.6, rz], [0, -yaw, 0])
    const [nx, nz] = at(12.5, 0)
    b.add(new THREE.BoxGeometry(4, 4, 6), 0x9a3f22, [nx, y + 5.5, nz], [0, -yaw, 0])
    for (const [u, w] of [[-8, -3.5], [8, -3.5], [-8, 3.5], [8, 3.5]]) {
      const [lx, lz] = at(u, w)
      b.add(new THREE.CylinderGeometry(0.3, 0.5, 2.5, 6), 0x5a5c60, [lx, y + 1.25, lz])
    }
    const [ex, ez] = at(-12, 0)
    b.add(new THREE.CylinderGeometry(1.6, 2.2, 2.4, 12), dark, [ex, y + 5, ez], [0, 0, Math.PI / 2 + 0], [1, 1, 1])
  }
  pads.sort((a, b) => a.z - b.z)
  pads.slice(0, 2).forEach((p, i) => {
    hauler(hull, p.x, p.y, p.z, i ? 0.4 : -0.3)
    discs.push({ x: p.x, z: p.z, r: 11, y0: p.y - 1, y1: p.y + 9 })
  })
  const hb = new Builder()
  hauler(hb, 0, 0, 0, 0)
  const flier = new THREE.Group()
  flier.add(hb.mesh(litOut))
  const flame = new THREE.Mesh(new THREE.ConeGeometry(2.2, 9, 12, 1, true).translate(0, -4.5, 0).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: HDR(4, 2.2, 0.9) }))
  flame.position.set(0, 2.4, 0)
  flier.add(flame)
  let thrust = 0
  lamps.add(flier, new THREE.Vector3(0, -2, 0), new THREE.Color(1, 0.6, 0.3), 30, 60, () => thrust)
  group.add(flier)
  const home = pads[2] ?? new THREE.Vector3(-300, 0, 0)

  // ---- the mass driver: a rail on pylons, rising north, and the bucket that rides it
  const mdDir = new THREE.Vector3(0, MD.rise, -1).normalize()
  for (let u = 0; u <= MD.len; u += 30) {
    const x = MD.x, z = MD.z - u, top = u * MD.rise + 4, y = -drop(x, z)
    hull.box(0x8b8e94, x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + top, z + 0.5)
    hull.box(0xb8bcc2, x - 1.6, y + top, z - 15.2, x + 1.6, y + top + 0.8, z + 15.2)
    glow.box(HDR(0.5, 2, 3.4), x - 1.7, y + top + 0.8, z - 0.2, x - 1.5, y + top + 1.0, z + 0.2)
  }
  const bucket = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 1), new THREE.MeshBasicMaterial({ color: HDR(6, 4, 2) }))
  group.add(bucket)
  hull.box(0x77736b, MD.x - 9, -drop(MD.x, MD.z) - 0.5, MD.z - 6, MD.x + 9, -drop(MD.x, MD.z) + 7, MD.z + 12) // the loader
  boxes.push({ x0: MD.x - 9, z0: MD.z - 6, x1: MD.x + 9, z1: MD.z + 12, y0: -5, y1: 8 })

  // ---- the town's name, on the approach from the field
  const sign = (() => {
    const cv = document.createElement('canvas')
    cv.width = 1024
    cv.height = 256
    const g = cv.getContext('2d')!
    g.fillStyle = '#0b0d10'
    g.fillRect(0, 0, 1024, 256)
    g.strokeStyle = '#ffb347'
    g.lineWidth = 6
    g.strokeRect(10, 10, 1004, 236)
    g.fillStyle = '#ffd9a0'
    g.font = '600 112px ui-monospace, Menlo, monospace'
    g.textAlign = 'center'
    g.fillText('VESK STATION', 512, 138)
    g.font = '36px ui-monospace, Menlo, monospace'
    g.fillStyle = '#9fd8ff'
    g.fillText('VESK COMBINE · EST. 371 AL · POP. 2,380', 512, 208)
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    // printed on both faces of a board (one face, double-sided, would read backwards from the town)
    const faces = mergeGeometries([new THREE.PlaneGeometry(24, 6).translate(0, 0, 0.17), new THREE.PlaneGeometry(24, 6).rotateY(Math.PI).translate(0, 0, -0.17)])
    const m = new THREE.Mesh(faces, new THREE.MeshBasicMaterial({ map: tex, color: HDR(1.7, 1.7, 1.7) }))
    m.position.set(-220, 9 - drop(-220, 60), 60)
    m.rotation.y = -Math.PI / 2
    hull.box(0x2a2c30, -220.15, 5.9 - drop(-220, 60), 47.9, -219.85, 12.1 - drop(-220, 60), 72.1)
    hull.box(0x6b6e74, -220.3, -drop(-220, 49) - 0.5, 48.6, -219.7, -drop(-220, 49) + 12, 49.4)
    hull.box(0x6b6e74, -220.3, -drop(-220, 71) - 0.5, 70.6, -219.7, -drop(-220, 71) + 12, 71.4)
    return m
  })()
  group.add(sign)
  lamps.add(group, new THREE.Vector3(-226, 4, 60), new THREE.Color(1, 0.8, 0.5), 5, 14)

  // ---- rovers on loops round the blocks, and people in suits walking the streets (instanced: one draw each)
  const rb = new Builder()
  rb.box(0xa8a297, -1.3, 0.7, -2.4, 1.3, 1.9, 2.4)
  rb.box(0x2f5f8a, -1.1, 1.9, -1.4, 1.1, 2.6, 1.0)
  for (const [x, z] of [[-1.3, -1.6], [1.3, -1.6], [-1.3, 0], [1.3, 0], [-1.3, 1.6], [1.3, 1.6]]) rb.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10), 0x2a2a2a, [x, 0.55, z], [0, 0, Math.PI / 2])
  const ROVERS = 10
  const rovers = new THREE.InstancedMesh(rb.mesh(litOut).geometry, litOut, ROVERS)
  const lb = new Builder()
  lb.box(HDR(6, 5.6, 4.8), -1.1, 1.1, -2.45, -0.6, 1.4, -2.4)
  lb.box(HDR(6, 5.6, 4.8), 0.6, 1.1, -2.45, 1.1, 1.4, -2.4)
  lb.box(HDR(4, 0.2, 0.1), -1.1, 1.1, 2.4, -0.7, 1.3, 2.45)
  lb.box(HDR(4, 0.2, 0.1), 0.7, 1.1, 2.4, 1.1, 1.3, 2.45)
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true })
  const roverLights = new THREE.InstancedMesh(lb.mesh(glowMat).geometry, glowMat, ROVERS)
  const roverRoute = Array.from({ length: ROVERS }, (_, i) => ({ s: 245, u: (i / ROVERS) * 4 + rnd() * 0.2, v: (6 + rnd() * 4) * (i % 2 ? 1 : -1) })) // (round outside the dome)
  rovers.frustumCulled = roverLights.frustumCulled = false
  group.add(rovers, roverLights)

  const pb = new Builder()
  pb.add(new THREE.CapsuleGeometry(0.3, 0.7, 4, 8), 0xb4b1ab, [0, 1.05, 0])
  pb.add(new THREE.SphereGeometry(0.22, 10, 8), 0xbdbab4, [0, 1.75, 0])
  pb.box(0x3a3226, -0.15, 1.64, -0.22, 0.15, 1.82, -0.12)
  pb.box(0x8e9298, -0.24, 0.95, 0.18, 0.24, 1.55, 0.42)
  pb.add(new THREE.CapsuleGeometry(0.11, 0.55, 3, 6), 0xaaa7a0, [-0.13, 0.36, 0])
  pb.add(new THREE.CapsuleGeometry(0.11, 0.55, 3, 6), 0xaaa7a0, [0.13, 0.36, 0])
  const PEOPLE = 28
  const people = new THREE.InstancedMesh(pb.mesh(litOut).geometry, litOut, PEOPLE)
  people.frustumCulled = false
  group.add(people)
  const walkers = Array.from({ length: PEOPLE }, () => {
    const line = pick(lines.slice(1, -1)), along = rnd() < 0.5
    const l = line + (rnd() < 0.5 ? -1 : 1) * (STREET / 2 + 1.2), e = Math.sqrt(Math.max(0, (DOME.r + 10) ** 2 - l * l))
    return { line: l, along, u: (rnd() < 0.5 ? -1 : 1) * (e + rnd() * (320 - e)), v: (0.9 + rnd() * 0.7) * (rnd() < 0.5 ? 1 : -1), phase: rnd() * 6 }
  })

  // trees along the paved avenues (both sides), as far as the town's blocks go
  for (const v of [-35, 35])
    for (let a = -DOME.r + 20; a < DOME.r - 20; a += 26)
      for (const sd of [-1, 1]) {
        const off = v + sd * (STREET / 2 + 0.2)
        if (Math.abs(a) < 45 || Math.abs(Math.abs(a) - 105) < 8 || Math.abs(Math.abs(a) - 175) < 8 || Math.abs(Math.abs(a) - 35) < 8) continue
        for (const [x, z] of [[off, a + sd * 6], [a + sd * 6, off]]) if (outsideTown(x, z) < 1) garden.trees.push([x, z, 0.6 + rnd2() * 0.2])
      }
  // and past them, the woods on the hills (relief.ts): in groves at first, thick toward the wall (which they hide), round
  // trees and dark pines, bushes at their edges; the hill's top left open, and the cuttings to the gates clear
  const grove = (x: number, z: number) => {
    const n = (u: number, v: number) => { const h = Math.sin(Math.floor(u) * 127.1 + Math.floor(v) * 311.7) * 43758.5453; return h - Math.floor(h) }
    const sm = (u: number, v: number) => {
      const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, a = fu * fu * (3 - 2 * fu), b = fv * fv * (3 - 2 * fv)
      return n(i, j) * (1 - a) * (1 - b) + n(i + 1, j) * a * (1 - b) + n(i, j + 1) * (1 - a) * b + n(i + 1, j + 1) * a * b
    }
    return sm(x * 0.03 + 5, z * 0.03) * 0.7 + sm(x * 0.09, z * 0.09 + 3) * 0.3
  }
  const ss = THREE.MathUtils.smoothstep
  for (let gx = -DOME.r; gx <= DOME.r; gx += 7.5)
    for (let gz = -DOME.r; gz <= DOME.r; gz += 7.5) {
      const x = gx + (rnd2() - 0.5) * 6, z = gz + (rnd2() - 0.5) * 6, d = Math.hypot(x, z), out = outsideTown(x, z)
      if (out < 7 || d > DOME.r - 2.2) continue
      if ((x < 0 && Math.abs(z - 35) < 11) || (x > 0 && Math.abs(z + 35) < 11) || (z < 0 && Math.abs(x - 35) < 11) || (z > 0 && Math.abs(x + 35) < 11)) continue
      const hill = Math.hypot(x - HILL.x, z - HILL.z)
      if (hill < 13 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 5) continue
      const wall = ss(d, DOME.r - 30, DOME.r - 12)
      const thick = Math.max(ss(grove(x, z), 0.45, 0.65) * ss(out, 7, 30) * 0.9, wall) * (hill < 22 ? 0.4 : 1)
      const k = rnd2()
      if (k > thick * 0.95) {
        // the edge of a grove: now and then a bush
        if (k < thick + 0.15 && rnd2() < 0.55) garden.trees.push([x, z, 0.8 + rnd2() * 0.6, TREE.bush])
        continue
      }
      // (and at the wall's foot, under the trees, a hedge of bushes)
      if (d > DOME.r - 7 && rnd2() < 0.5) garden.trees.push([x, z, 1.2 + rnd2() * 0.6, TREE.bush])
      else if (rnd2() < 0.2 + 0.3 * wall) garden.trees.push([x, z, 10 + rnd2() * 10, TREE.pine])
      else garden.trees.push([x, z, 0.6 + rnd2() * rnd2() * 1.4 + 0.25 * wall, TREE.woods])
    }
  // a few bushes in the greens, by their trees
  for (const [bx0, bz0, bx1, bz1] of garden.parks)
    for (let k = 0; k < 4 && bx0 * bx1 > 0; k++) garden.trees.push([...offPitch(bx0 + 6 + rnd2() * (bx1 - bx0 - 12), bz0 + 6 + rnd2() * (bz1 - bz0 - 12)), 0.7 + rnd2() * 0.4, TREE.bush]) // (not in the square: its paths)
  const trees = buildTrees(group, hull, garden.trees, discs, ground)
  buildPond(group)
  // (you can wade in at its edge, but no further: its water's edge is about 12 m out, give or take its banks' wander)
  discs.push({ x: POND.x, z: POND.z, r: 10.8, y0: ground(POND.x, POND.z) - 3, y1: ground(POND.x, POND.z) + 3 })
  const solid = hull.meshes(litWin, 100)
  const facades = fac.mesh(litWin)
  const glows = glow.mesh(new THREE.MeshBasicMaterial({ vertexColors: true }))
  const beaconMat = new THREE.MeshBasicMaterial({ vertexColors: true })
  const blinkers = beacons.mesh(beaconMat)
  group.add(solid, facades, glows, blinkers)

  const _o = new THREE.Object3D()
  const _p = new THREE.Vector3()
  const _z = new THREE.Vector3(0, 0, 1)
  return {
    group,
    boxes,
    discs,
    pads,
    home,
    garden,
    trees,
    ground,
    litWin,
    dome: domeMeshes,
    lines,
    update(time: number, dt: number) {
      if (!group.visible) return
      beaconMat.color.setScalar(Math.sin(time * 3) > 0.6 ? 1 : 0.05)
      // rovers: round their square, turning at the corners
      for (let i = 0; i < ROVERS; i++) {
        const r = roverRoute[i]
        r.u = (((r.u + (r.v * dt) / (2 * r.s)) % 4) + 4) % 4
        const side = Math.floor(r.u), f = r.u - side, s = r.s + STREET / 4
        const pts = [[-s, -s], [s, -s], [s, s], [-s, s]]
        const [ax, az] = pts[side], [bx, bz] = pts[(side + 1) % 4]
        const x = ax + (bx - ax) * f, z = az + (bz - az) * f
        _o.position.set(x, -drop(x, z), z)
        _o.rotation.set(0, Math.atan2(-(bx - ax), -(bz - az)) + (r.v < 0 ? Math.PI : 0), 0)
        _o.updateMatrix()
        rovers.setMatrixAt(i, _o.matrix)
        roverLights.setMatrixAt(i, _o.matrix)
      }
      rovers.instanceMatrix.needsUpdate = roverLights.instanceMatrix.needsUpdate = true
      // people: the long low-gravity lope, a hop each stride
      for (let i = 0; i < PEOPLE; i++) {
        const p = walkers[i]
        p.u += p.v * dt
        // (out on the streets, between the dome's wall and the town's edge)
        if (Math.abs(p.u) > 330) p.v = -Math.sign(p.u) * Math.abs(p.v)
        else if (Math.hypot(p.u, p.line) < DOME.r + 8) p.v = Math.sign(p.u || 1) * Math.abs(p.v)
        p.phase += Math.abs(p.v) * dt * 2.6
        const x = p.along ? p.u : p.line, z = p.along ? p.line : p.u
        const hop = Math.abs(Math.sin(p.phase)) * 0.22
        _o.position.set(x, -drop(x, z) + hop, z)
        _o.rotation.set(0.12, p.along ? (p.v > 0 ? -Math.PI / 2 : Math.PI / 2) : p.v > 0 ? Math.PI : 0, 0)
        _o.updateMatrix()
        people.setMatrixAt(i, _o.matrix)
      }
      people.instanceMatrix.needsUpdate = true
      // the hauler: lifts off its pad, climbs out east, comes back and sets down (a 90 s loop)
      const c = time % 90
      const up = c < 15 ? 0 : c < 40 ? THREE.MathUtils.smoothstep(c, 15, 40) : c < 55 ? 1 : c < 80 ? 1 - THREE.MathUtils.smoothstep(c, 55, 80) : 0
      const out = THREE.MathUtils.smoothstep(c, 25, 47) - THREE.MathUtils.smoothstep(c, 48, 70)
      flier.position.set(home.x + out * 900, home.y + up * 320 - drop(home.x + out * 900, home.z), home.z - out * 300)
      flier.rotation.set(0, 0.5, 0)
      thrust = (c > 13 && c < 42) || (c > 53 && c < 81) ? 1 : 0
      flame.visible = thrust > 0
      flame.scale.y = 0.8 + 0.25 * Math.sin(time * 40)
      // the mass driver: 3 s up the rail at 200 m/s², off the end at escape speed, then gone
      const m = time % MD.cycle
      if (m < MD.t + 4) {
        const a = (2 * MD.len) / (MD.t * MD.t)
        const s = m < MD.t ? 0.5 * a * m * m : MD.len + a * MD.t * (m - MD.t)
        _p.set(MD.x, -drop(MD.x, MD.z) + 5, MD.z).addScaledVector(mdDir, s)
        bucket.position.copy(_p)
        bucket.quaternion.setFromUnitVectors(_z, mdDir)
        bucket.scale.set(1, 1, 1 + Math.min(m, MD.t) * a * 0.012)
        bucket.visible = true
      } else bucket.visible = false
    },
  }
}
