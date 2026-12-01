import * as THREE from 'three'
import { LOOK, type Builder } from '../render/lit'
import type { Box } from '../base/cistern'

// The houses under the dome (AGENTS.md "The dome"): what the Combine's first families built once there was air to
// build in, as their grandparents' towns were. Plaster on a stone plinth, some of them timber-framed; tiled roofs, a
// chimney (a vent: nothing burns under the dome), shutters, a step to the door. Every part is a piece (Builder.piece)
// the town's program paints as what it's made of, so a house is a few dozen boxes and no textures.

export type HouseRng = () => number
const PLASTER = ['#efe4cb', '#f1dcb4', '#ebc9a6', '#d9e2cf', '#dfe4ea', '#f4ece0', '#e9bfa0', '#e8d7a8']
const ROOF = ['#c2643a', '#b0553a', '#c8743f', '#a34a35', '#6c6f78', '#c2643a']
const SHUTTER = ['#3f6b4a', '#3d5f86', '#8a3b2e', '#5b7f8c', '#6d5a8a', '#2f4f3a']
const TIMBER = '#553a26'
const STONE = '#a89f90'

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _v = new THREE.Vector3()
const ONE = new THREE.Vector3(1, 1, 1)

// One house. (cx, cz): its middle; w along its front, d deep; `face`: which way its front looks (0 -z, 1 +x, 2 +z,
// 3 -x); g: the ground's height there. Returns where its door is.
export function house(b: Builder, glow: Builder, boxes: Box[], rnd: HouseRng, cx: number, cz: number, w: number, d: number, face: number, g: number, floors: number) {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
  const yaw = -face * (Math.PI / 2) // local -v (its front) points the way it faces
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  // local (u along the front, y, v back from the front) to the town's frame
  const at = (u: number, y: number, v: number) => [cx + u * cy + v * sy, y, cz - u * sy + v * cy]
  // a box piece from local corners
  const P = (look: number, col: THREE.ColorRepresentation, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, extraYaw = 0) =>
    b.block(look, col, Math.abs(u1 - u0), Math.abs(y1 - y0), Math.abs(v1 - v0), at((u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2), yaw + extraYaw)
  // a box piece like P's, but its front face (-v) has an opening in it from its foot up to `top`, DOOR.half either side
  // of `door` (the rest of the box as BoxGeometry has it: the same measure, so the shader lays its courses the same)
  const holed = (look: number, col: THREE.ColorRepresentation, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, door: number, top: number) => {
    const sx = u1 - u0, sy = y1 - y0, sz = v1 - v0, box = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed()
    const P0 = box.getAttribute('position').array as Float32Array, N0 = box.getAttribute('normal').array as Float32Array
    const pos: number[] = [], nor: number[] = []
    for (let i = 0; i < P0.length / 3; i++) if (N0[i * 3 + 2] > -0.5) (pos.push(P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]), nor.push(N0[i * 3], N0[i * 3 + 1], N0[i * 3 + 2]))
    const z = -sz / 2, hx0 = door - DOOR.half - (u0 + u1) / 2, hx1 = door + DOOR.half - (u0 + u1) / 2, hy = top - (y0 + y1) / 2
    // (wound to face -z: (x0,y0) (x0,y1) (x1,y0), (x1,y0) (x0,y1) (x1,y1))
    const quad = (x0: number, a0: number, x1: number, a1: number) => {
      pos.push(x0, a0, z, x0, a1, z, x1, a0, z, x1, a0, z, x0, a1, z, x1, a1, z)
      for (let k = 0; k < 6; k++) nor.push(0, 0, -1)
    }
    quad(-sx / 2, -sy / 2, hx0, sy / 2)
    quad(hx1, -sy / 2, sx / 2, sy / 2)
    quad(hx0, hy, hx1, sy / 2)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ'))
    const [x, y, zz] = at((u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2)
    b.piece(look, col, geo, _m.compose(_v.set(x, y, zz), _q, ONE))
    box.dispose()
  }
  const style = rnd() // < 0.5 timber-framed, < 0.78 rendered with trim, else a stone ground floor
  const framed = style < 0.5, stoneFloor = style >= 0.78
  const wall = framed ? pick(['#efe4cb', '#f4ece0', '#f1dcb4']) : pick(PLASTER)
  const roof = pick(ROOF), shutter = pick(SHUTTER), trim = framed ? TIMBER : '#f6f1e6'
  const FH = 2.8, base = g + 0.55, H = base + floors * FH
  const w2 = w / 2, d2 = d / 2

  // plinth (the walls go up once the door's placed: they have its opening in them)
  P(LOOK.stone, STONE, -w2 - 0.08, g - 0.5, -d2 - 0.08, w2 + 0.08, base, d2 + 0.08)

  // the frame: posts at the corners, a beam at each floor and the eaves; studs between the windows (framed houses);
  // or painted quoins and a band at each floor (rendered ones)
  const t = framed ? 0.22 : 0.3, o = framed ? 0.04 : 0.03
  for (const [u, v] of [[-w2, -d2], [w2, -d2], [w2, d2], [-w2, d2]]) {
    const su = Math.sign(u), sv = Math.sign(v)
    P(framed ? LOOK.timber : LOOK.plaster, trim, u - su * (t - o), stoneFloor ? base + FH : base, v + sv * o, u + su * o, H, v - sv * (t - o))
  }
  for (let f = framed ? 0 : 1; f <= floors; f++) {
    const y = base + f * FH, hh = framed ? 0.11 : 0.07
    if (!framed && f === floors) continue
    P(framed ? LOOK.timber : LOOK.plaster, trim, -w2 - o, y - hh, -d2 - o, w2 + o, y + hh, -d2 + 0.1)
    P(framed ? LOOK.timber : LOOK.plaster, trim, -w2 - o, y - hh, d2 - 0.1, w2 + o, y + hh, d2 + o)
    P(framed ? LOOK.timber : LOOK.plaster, trim, -w2 - o, y - hh, -d2 - o, -w2 + 0.1, y + hh, d2 + o)
    P(framed ? LOOK.timber : LOOK.plaster, trim, w2 - 0.1, y - hh, -d2 - o, w2 + o, y + hh, d2 + o)
  }

  // windows: front and back, a row a floor; one a floor in each end wall. The door's in the front, off the middle.
  const n = Math.max(1, Math.floor((w - 1.2) / 2.5))
  const doorAt = (Math.floor(rnd() * n) + 0.5) / n * w - w2
  // the walls, the door's opening through the front (homes.ts furnishes what's behind it)
  if (stoneFloor) {
    holed(LOOK.stone, '#b4aa98', -w2, base, -d2, w2, base + FH, d2, doorAt, base + DOOR.h)
    P(LOOK.plaster, wall, -w2, base + FH, -d2, w2, H, d2)
    P(LOOK.stone, '#9d9484', -w2 - 0.06, base + FH - 0.12, -d2 - 0.06, w2 + 0.06, base + FH + 0.06, d2 + 0.06)
  } else holed(LOOK.plaster, wall, -w2, base, -d2, w2, H, d2, doorAt, base + DOOR.h)
  // A framed house's walls are its frame: a stud between each two windows, a rail under them, studs beside the end walls'
  // windows and braces in the bays outside those, and in each gable two struts up to its king post. (Pieces of timber
  // proud of the plaster, as the posts are; after Small Magic's cottage, v2.2.1 src/structures.js, MIT.)
  const U = new THREE.Vector3(cy, 0, -sy), Vv = new THREE.Vector3(sy, 0, cy), Y = new THREE.Vector3(0, 1, 0)
  const X = new THREE.Vector3(), Yb = new THREE.Vector3(), Z = new THREE.Vector3()
  // a timber from (a0, y0) to (a1, y1) in a wall: along u at v = off (front and back), or along v at u = off (the ends)
  const timber = (a0: number, y0: number, a1: number, y1: number, off: number, alongU: boolean, out: number) => {
    const A = alongU ? U : Vv, N = alongU ? Vv : U
    X.copy(A).multiplyScalar(a1 - a0).addScaledVector(Y, y1 - y0)
    const L = X.length()
    X.normalize()
    Z.copy(N).multiplyScalar(out)
    Yb.crossVectors(Z, X)
    const [x, y, z] = alongU ? at((a0 + a1) / 2, (y0 + y1) / 2, off) : at(off, (y0 + y1) / 2, (a0 + a1) / 2)
    _m.makeBasis(X, Yb, Z).setPosition(x, y, z)
    b.piece(LOOK.timber, TIMBER, new THREE.BoxGeometry(L, 0.17, 0.1), _m)
  }
  if (framed) {
    for (let f = 0; f < floors; f++) {
      const y0 = base + f * FH + 0.11, y1 = base + (f + 1) * FH - 0.11, rail = base + f * FH + 0.52
      for (const side of [-1, 1]) {
        const v = side * (d2 + 0.02)
        for (let k = 1; k < n; k++) P(LOOK.timber, TIMBER, k / n * w - w2 - 0.09, y0, v - 0.05, k / n * w - w2 + 0.09, y1, v + 0.05)
        // (the rail stops at the door)
        const gaps = f === 0 && side < 0 ? [[-w2, doorAt - 0.62], [doorAt + 0.62, w2]] : [[-w2, w2]]
        for (const [a0, a1] of gaps) if (a1 - a0 > 0.3) P(LOOK.timber, TIMBER, a0, rail - 0.08, v - 0.05, a1, rail + 0.08, v + 0.05)
        // the ends
        const u = side * (w2 + 0.02)
        for (const e of [-1, 1]) {
          P(LOOK.timber, TIMBER, u - 0.05, y0, e * 1.15 - 0.09, u + 0.05, y1, e * 1.15 + 0.09)
          timber(e * (d2 - 0.2), y0 + 0.05, e * 1.32, y1 - 0.05, u, false, side)
        }
        P(LOOK.timber, TIMBER, u - 0.05, rail - 0.08, -d2, u + 0.05, rail + 0.08, d2)
      }
    }
  }
  const shutters = rnd() < 0.7, frameCol = framed ? '#e9e4d8' : pick(['#f6f1e6', '#f6f1e6', shutter])
  const wins: HouseWindow[] = [] // the ground floor's, for the room behind them (homes.ts)
  const win = (u: number, y: number, side: number, along: boolean) => {
    // side: which wall (front -1, back +1 for along-u walls; left -1, right +1 for the ends)
    const ww = 1.0, wh = 1.3
    if (y < base + FH) wins.push({ wall: along ? (side < 0 ? 0 : 1) : side < 0 ? 2 : 3, a: u, y0: y - base, y1: y - base + wh, hw: ww / 2 })
    if (along) {
      const v = side * (d2 + 0.03)
      P(LOOK.glass, frameCol, u - ww / 2, y, v - 0.07, u + ww / 2, y + wh, v + 0.07)
      P(LOOK.stone, '#cfc6b4', u - ww / 2 - 0.12, y - 0.1, v - side * 0.02, u + ww / 2 + 0.12, y, v + side * 0.16)
      if (framed) P(LOOK.timber, TIMBER, u - ww / 2 - 0.1, y + wh, v - side * 0.0, u + ww / 2 + 0.1, y + wh + 0.18, v + side * 0.06)
      if (shutters) for (const s of [-1, 1]) P(LOOK.boards, shutter, u + s * (ww / 2 + 0.03), y - 0.02, v - side * 0.0, u + s * (ww / 2 + 0.52), y + wh + 0.02, v + side * 0.05)
      if (y < base + FH && rnd() < 0.45) P(LOOK.boards, pick(['#7a5a3a', shutter]), u - ww / 2, y - 0.38, v, u + ww / 2, y - 0.1, v + side * 0.28) // a box for flowers
    } else {
      const uu = side * (w2 + 0.03)
      P(LOOK.glass, frameCol, uu - 0.07, y, u - ww / 2, uu + 0.07, y + wh, u + ww / 2)
      P(LOOK.stone, '#cfc6b4', uu - side * 0.02, y - 0.1, u - ww / 2 - 0.12, uu + side * 0.16, y, u + ww / 2 + 0.12)
      if (shutters) for (const s of [-1, 1]) P(LOOK.boards, shutter, uu, y - 0.02, u + s * (ww / 2 + 0.03), uu + side * 0.05, y + wh + 0.02, u + s * (ww / 2 + 0.52))
    }
  }
  for (let f = 0; f < floors; f++) {
    const y = base + f * FH + 0.75
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n * w - w2
      if (!(f === 0 && Math.abs(u - doorAt) < 0.1)) win(u, y, -1, true)
      if (rnd() < 0.85) win(u, y, 1, true)
    }
    if (d > 6.5) for (const s of [-1, 1]) if (rnd() < 0.7) win(0, y, s, false)
  }
  // the door: boards in a stone frame, a step, a lamp over it. The door itself swings (homes.ts draws it), so here
  // there's its frame round the opening: two jambs and a lintel.
  const dv = -d2 - 0.03
  P(LOOK.stone, '#c4bba8', doorAt - 0.75, base - 0.05, dv - 0.08, doorAt - DOOR.half, base + DOOR.h, dv + 0.03)
  P(LOOK.stone, '#c4bba8', doorAt + DOOR.half, base - 0.05, dv - 0.08, doorAt + 0.75, base + DOOR.h, dv + 0.03)
  P(LOOK.stone, '#c4bba8', doorAt - 0.75, base + DOOR.h, dv - 0.08, doorAt + 0.75, base + 2.45, dv + 0.03)
  const doorCol = new THREE.Color(pick(['#6b3d26', shutter, '#2f4f3a', '#7a2f28']))
  P(LOOK.stone, STONE, doorAt - 0.9, g - 0.2, dv - 0.75, doorAt + 0.9, base - 0.02, dv)
  if (rnd() < 0.5) P(LOOK.tile, roof, doorAt - 0.9, base + 2.55, dv - 0.75, doorAt + 0.9, base + 2.68, dv + 0.05) // a little hood
  const [lx, ly, lz] = at(doorAt + 0.95, base + 2.1, dv - 0.12)
  glow.box(new THREE.Color(2.4, 1.7, 0.9), lx - 0.06, ly, lz - 0.06, lx + 0.06, ly + 0.19, lz + 0.06)
  // (its iron: a cap and a sill to the glass, and an arm back to the wall)
  P(LOOK.timber, '#24211e', doorAt + 0.95 - 0.1, base + 2.29, dv - 0.22, doorAt + 0.95 + 0.1, base + 2.34, dv - 0.02)
  P(LOOK.timber, '#24211e', doorAt + 0.95 - 0.08, base + 2.07, dv - 0.2, doorAt + 0.95 + 0.08, base + 2.1, dv - 0.04)
  P(LOOK.timber, '#24211e', doorAt + 0.95 - 0.02, base + 2.2, dv - 0.05, doorAt + 0.95 + 0.02, base + 2.24, dv + 0.02)

  // the roof: two slopes of tile, the ridge capped, barge boards down the gables, the gables filled
  const pitch = THREE.MathUtils.degToRad(36 + rnd() * 12), over = 0.5, rise = d2 * Math.tan(pitch)
  const L = (d2 + over) / Math.cos(pitch), wr = w + 0.7
  for (const side of [-1, 1]) {
    // its middle, half way down from the ridge to the eaves, lifted off the wall's top by half its thickness
    const vm = side * (d2 + over) / 2, ym = H + rise - ((d2 + over) / 2) * Math.tan(pitch)
    const nx = Math.sin(pitch) * side, ny = Math.cos(pitch)
    const [x, y, z] = at(0, ym + ny * 0.09, vm + nx * 0.09)
    b.block(LOOK.tile, roof, wr, 0.16, L, [x, y, z], yaw + (side < 0 ? Math.PI : 0), pitch)
    for (const e of [-1, 1]) {
      const [bx, by, bz] = at(e * (wr / 2 + 0.03), ym + ny * 0.02, vm + nx * 0.02)
      b.block(LOOK.timber, TIMBER, 0.07, 0.3, L, [bx, by, bz], yaw + (side < 0 ? Math.PI : 0), pitch)
    }
  }
  P(LOOK.tile, new THREE.Color(roof).multiplyScalar(0.8), -wr / 2 - 0.05, H + rise + 0.02, -0.2, wr / 2 + 0.05, H + rise + 0.24, 0.2)
  const tri = new THREE.Shape([new THREE.Vector2(-d2, 0), new THREE.Vector2(d2, 0), new THREE.Vector2(0, rise)])
  for (const e of [-1, 1]) {
    const gg = new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).translate(0, -rise / 2, -0.1)
    _q.setFromEuler(_e.set(0, yaw - Math.PI / 2, 0, 'YXZ'))
    const [x, y, z] = at(e * (w2 - 0.1), H + rise / 2, 0)
    b.piece(framed ? LOOK.plaster : LOOK.plaster, wall, gg, _m.compose(_v.set(x, y, z), _q, ONE))
    if (framed) {
      P(LOOK.timber, TIMBER, e * w2 - 0.1, H + 0.02, -0.1, e * w2 + e * 0.05, H + rise * 0.85, 0.1)
      for (const sv of [-1, 1]) timber(sv * d2 * 0.62, H + 0.1, sv * 0.12, H + rise * 0.55, e * (w2 + 0.02), false, e)
    }
  }
  // the chimney, through the roof near one end
  if (rnd() < 0.8) {
    const cu = (rnd() < 0.5 ? -1 : 1) * (w2 - 1.2), cv = (rnd() - 0.5) * d2 * 0.6
    const top = H + rise + 0.9 + rnd() * 0.5
    P(LOOK.brick, pick(['#9a5a44', '#a8664c', '#8c5544']), cu - 0.38, H + rise * 0.3, cv - 0.38, cu + 0.38, top, cv + 0.38)
    P(LOOK.stone, '#9d9484', cu - 0.48, top, cv - 0.48, cu + 0.48, top + 0.14, cv + 0.48)
  }
  const box = boxes.length
  boxes.push({ x0: Math.min(...[at(-w2, 0, -d2)[0], at(w2, 0, d2)[0]]) - 0.25, x1: Math.max(...[at(-w2, 0, -d2)[0], at(w2, 0, d2)[0]]) + 0.25, z0: Math.min(...[at(-w2, 0, -d2)[2], at(w2, 0, d2)[2]]) - 0.25, z1: Math.max(...[at(-w2, 0, -d2)[2], at(w2, 0, d2)[2]]) + 0.25, y0: g - 1, y1: H + rise })
  const door = at(doorAt, g, dv - 1.2)
  const info: HouseInfo = { cx, cz, w, d, yaw, g, base, floors, doorAt, wins, doorCol, wall: new THREE.Color(wall), framed, box, top: H + rise }
  return { door: [door[0], door[2]], top: H + rise, info }
}

// The door's opening (its half width, its height over the floor), and what a house tells the room behind its door.
export const DOOR = { half: 0.5, h: 2.2 }
// a ground-floor window: which wall (0 front, -v; 1 back, +v; 2 left, -u; 3 right, +u), where along it (u along the
// front and back, v along the ends), its sill and head over the floor, and its half width
export type HouseWindow = { wall: number; a: number; y0: number; y1: number; hw: number }
// (cx, cz): its middle in the town's frame; local u = along its front, v = back from it, turned by yaw; base: its floor
export type HouseInfo = { cx: number; cz: number; w: number; d: number; yaw: number; g: number; base: number; floors: number; doorAt: number; wins: HouseWindow[]; doorCol: THREE.Color; wall: THREE.Color; framed: boolean; box: number; top: number }

// A picket fence along a line in the town's frame (x0, z0) to (x1, z1), on the ground, with a gap for a gate at `gap`
// (a fraction along it) if given.
export function fence(b: Builder, x0: number, z0: number, x1: number, z1: number, ground: (x: number, z: number) => number, gap = -1, col = '#efe8da') {
  const len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(-(z1 - z0), x1 - x0)
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len
  const n = Math.max(1, Math.round(len / 2.2))
  for (let i = 0; i < n; i++) {
    const a = i / n, c = (i + 1) / n
    if (gap >= 0 && Math.abs((a + c) / 2 - gap) < 0.5 / n) continue
    const mx = x0 + ux * len * (a + c) / 2, mz = z0 + uz * len * (a + c) / 2, y = ground(mx, mz)
    for (const h of [0.35, 0.75]) b.block(LOOK.boards, col, len / n, 0.08, 0.04, [mx, y + h, mz], yaw)
    for (let k = 0; k < 5; k++) {
      const f = a + (c - a) * (k + 0.5) / 5, px = x0 + ux * len * f, pz = z0 + uz * len * f
      b.block(LOOK.boards, col, 0.09, 0.95, 0.03, [px + Math.sin(yaw) * 0.04, y + 0.47, pz + Math.cos(yaw) * 0.04], yaw)
    }
  }
}
