import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Level, Ring } from '../people/walker'
import { IN, Kit, S } from './land'
import { PLANET } from './night'
import { HAVEN, PURSES, BIGTREE, BRIDGES, FAR, FIELD, FIRE, HOUSES, JETTY, ORRERY, REGIONS, SCOPE, STARS, LIGHTHOUSE, LOOKOUT, MAPPED, MARKET, MARKET_SQ, MILL, PATHS, PLAZA, POND, SHRINE, STONES, TENT, TOWNS, TREE, WINDMILL, deckAt, discs, groundY, inIsle, mainTop, noise, regionOf, rng, type House } from './shape'
import { buildRegions } from './regions'

// The village on the main isle (AGENTS.md "The Isles"): round houses of cream plaster, dug into the hillsides, under
// domes of turf with a lip of moss, their doors arched in stone and their round windows lamplit; stepping stones
// between them; a shrine in the square with a star in it; lantern posts with bunting strung between; low walls of
// big rounded stones; the old tree's trunk (its leaves are flora.ts's); and the ruins on the far isles. All of it is
// merged into two meshes (solid, and cloth seen from both sides) built once at load.

export type LampSpot = { p: THREE.Vector3; color: THREE.Color; intensity: number; reach: number }
export type Glow = { p: THREE.Vector3; color: THREE.Color; size: number }
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
export const M = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(V(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), V(sx, sy, sz))

const WARM = new THREE.Color(1.0, 0.6, 0.28)
const LANTERN = new THREE.Color(1.0, 0.68, 0.36)
const STONE = new THREE.Color('#b6aebf')
const STONE2 = new THREE.Color('#a49bb0')
const WOOD = new THREE.Color('#7a4c30')
const DOOR = new THREE.Color('#6a3a26')
const PLASTERS = ['#f1e4ce', '#ecdcc2', '#f3e8da', '#efdcc8'].map(c => new THREE.Color(c))
const BANNERS = ['#3e4fa0', '#5b4aa6', '#7a4aa0', '#3d6aa8'].map(c => new THREE.Color(c))
const FLOORS = ['#8a5a38', '#9a6a44', '#7a4e32'].map(c => new THREE.Color(c))
const RUGS = ['#a8443c', '#3e5a9a', '#6a4a8a', '#8a6a2a'].map(c => new THREE.Color(c))
const QUILTS = ['#5a6ab8', '#b85a6a', '#5a9a7a', '#c89a4a'].map(c => new THREE.Color(c))
const BOOKS = ['#7a2a2a', '#2a4a7a', '#2a6a4a', '#8a6a2a', '#5a3a6a', '#c8b898', '#3a3a3a'].map(c => new THREE.Color(c))
const xz = (p: THREE.Vector3) => ({ x: p.x, z: p.z })
const FLAGS = ['#f4ead2', '#9b88d8', '#e59ab4', '#e8c069', '#8fb4e6'].map(c => new THREE.Color(c))
const TILES = ['#b5583a', '#a8482e', '#c06a44', '#9a4a34'].map(c => new THREE.Color(c))

// an arch's outline: a rectangle w wide, its top a half circle, h high in all (x across, y up, from its foot)
function arch<P extends THREE.Path>(w: number, h: number, s: P): P {
  s.moveTo(-w / 2, 0)
  s.lineTo(w / 2, 0)
  s.lineTo(w / 2, h - w / 2)
  s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false)
  s.lineTo(-w / 2, 0)
  return s
}
// a tube that tapers, along a curve: for trunks and branches
function taper(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, seg = 10, rad = 9) {
  const pos: number[] = [], idx: number[] = [], f = curve.computeFrenetFrames(seg, false)
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = curve.getPointAt(t), r = r0 + (r1 - r0) * Math.pow(t, 0.8)
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * Math.PI * 2, n = f.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(f.binormals[i], Math.sin(a))
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r)
    }
  }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < rad; j++) {
      const a = i * rad + j, b = i * rad + ((j + 1) % rad)
      idx.push(a, a + rad, b, b, a + rad, b + rad)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// a flat stone, pillowed, its rim a little uneven, a skirt under it for slopes (unit radius, 1 high; uv: across it)
function pebble(seed: number) {
  const r = rng(seed * 31 + 5), SEG = 20, RINGS = 4, wob = Array.from({ length: 4 }, () => [r() * 6.28, 0.04 + r() * 0.06])
  const pos: number[] = [0, 1, 0], uv: number[] = [0.5, 0.5], idx: number[] = []
  for (let k = 1; k <= RINGS + 1; k++) {
    const t = Math.min(k / RINGS, 1.06)
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2
      let rr = 1
      wob.forEach(([ph, amp], j) => (rr += amp * Math.sin(a * (2 + j) + ph)))
      const x = Math.cos(a) * t * rr, z = Math.sin(a) * t * rr
      pos.push(x, k > RINGS ? -0.6 : Math.pow(1 - t * t, 0.45), z)
      uv.push(0.5 + 0.5 * Math.cos(a) * Math.min(t, 1), 0.5 + 0.5 * Math.sin(a) * Math.min(t, 1))
    }
  }
  for (let i = 0; i < SEG; i++) idx.push(0, 1 + ((i + 1) % SEG), 1 + i)
  for (let k = 0; k < RINGS; k++)
    for (let i = 0; i < SEG; i++) {
      const a = 1 + k * SEG + i, b = 1 + k * SEG + ((i + 1) % SEG)
      idx.push(a, b, a + SEG, b, b + SEG, a + SEG)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// a rowing boat's hull (local: bow to +x, the gunwale at y 0): sections along it, each a U, fuller amidships, closing
// to a stem at either end, which rises
export function hullGeometry() {
  const NU = 18, NV = 12, L = 3.0, pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, x = (u - 0.5) * L
    const w = 0.62 * Math.pow(Math.sin(Math.PI * u), 0.6), sheer = 0.16 * (2 * u - 1) ** 4, deep = 0.42 - 0.12 * (2 * u - 1) ** 2
    for (let j = 0; j <= NV; j++) {
      const ph = (j / NV - 0.5) * Math.PI
      pos.push(x, sheer - (sheer + deep) * Math.pow(Math.cos(ph), 0.8), w * Math.sin(ph))
      uv.push(u, j / NV)
    }
  }
  for (let i = 0; i < NU; i++)
    for (let j = 0; j < NV; j++) {
      const a = i * (NV + 1) + j, b = a + NV + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function buildVillage() {
  // (one kit of each per region: what's built goes into the region it stands in, `into()`; each region's is its own
  // mesh, culled by itself)
  const kits = REGIONS.map(() => new Kit()), cloths = REGIONS.map(() => new Kit())
  let kit = kits[0], cloth = cloths[0]
  const into = (x: number, z: number) => {
    const i = REGIONS.indexOf(regionOf(x, z))
    kit = kits[i]
    cloth = cloths[i]
  }
  const lamps: LampSpot[] = []
  const glows: Glow[] = [] // halos round what's lit (life.ts draws them)
  const levels: Level[] = []
  const rnd = rng(42)
  const roofSpots: { p: THREE.Vector3; n: THREE.Vector3 }[] = [] // for flowers on the roofs
  const chimneys: THREE.Vector3[] = [] // their tops (smoke, at Frostpeak)
  const vines: { p: THREE.Vector3; out: THREE.Vector3; len: number; lilac: boolean }[] = [] // where ivy hangs from
  const roofMoss: { p: THREE.Vector3; n: THREE.Vector3 }[] = [] // tufts of moss on the roofs
  const bushes: THREE.Vector3[] = []
  const boxBeds: THREE.Vector3[] = [] // window boxes, for flowers
  const lamp = (p: THREE.Vector3, color: THREE.Color, intensity: number, reach: number, halo = 0.5 + intensity * 0.15) => {
    lamps.push({ p, color, intensity, reach })
    if (halo > 0) glows.push({ p, color, size: halo })
  }

  // walls you walk inside (a house's, the lighthouse's), ceilings, and the floors of rooms
  const rings: Ring[] = [], ceils: Level[] = []
  const disc = (cx: number, cz: number, r: number, y: number): Level => ({ x0: 0, x1: 0, z0: 0, z1: 0, cx, cz, r, y, gx: 0, gz: 0 })
  // (a surface turned to face the other way: walls and ceilings seen from inside)
  const inward = (g: THREE.BufferGeometry) => {
    const idx = g.index!
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i + 1)
      idx.setX(i + 1, idx.getX(i + 2))
      idx.setX(i + 2, a)
    }
    const n = g.getAttribute('normal')
    for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i))
    return g
  }

  // shared shapes
  const unitCyl = new THREE.CylinderGeometry(1, 1.06, 1, 9, 1)
  const box = new THREE.BoxGeometry(1, 1, 1)
  const block = new RoundedBoxGeometry(1, 1, 1, 2, 0.16)

  // ---- a lantern hung from an arm (world position of where it hangs from)
  const hangLantern = (x: number, y: number, z: number) => {
    kit.add(box, M(x, y - 0.12, z, 0, 0.03, 0.24, 0.03), S.iron)
    kit.add(new THREE.ConeGeometry(0.2, 0.14, 4), M(x, y - 0.3, z, Math.PI / 4), S.iron)
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.add(box, M(x + dx * 0.11, y - 0.53, z + dz * 0.11, 0, 0.025, 0.42, 0.025), S.iron)
    kit.add(box, M(x, y - 0.76, z, 0, 0.27, 0.05, 0.27), S.iron)
    kit.add(box, M(x, y - 0.53, z, 0, 0.17, 0.36, 0.17), S.glow, [LANTERN.r * 4, LANTERN.g * 4, LANTERN.b * 4])
    lamp(V(x, y - 0.53, z), LANTERN, 2.1, 9, 1.0)
  }
  // ---- a lantern post: a post, an arm out from it, a lantern on the arm; returns the arm's top (for bunting)
  const post = (x: number, z: number, ry: number) => {
    const y = groundY(x, 0, z)
    kit.add(box, M(x, y + 1.3, z, ry, 0.15, 2.9, 0.15), S.wood, WOOD)
    kit.add(box, M(x, y + 2.7, z, ry, 0.9, 0.12, 0.12), S.wood, WOOD)
    kit.add(box, M(x + Math.cos(ry) * 0.18, y + 2.52, z - Math.sin(ry) * 0.18, ry, 0.38, 0.08, 0.08, 0, Math.PI / 4), S.wood, WOOD)
    kit.add(box, M(x, y + 0.06, z, ry, 0.34, 0.12, 0.34), S.stone, STONE2)
    hangLantern(x + Math.cos(ry) * 0.38, y + 2.64, z - Math.sin(ry) * 0.38)
    discs.push({ x, z, r: 0.15, y0: y - 1, y1: y + 3 })
    return V(x - Math.cos(ry) * 0.4, y + 2.75, z + Math.sin(ry) * 0.4)
  }
  // ---- a stone lantern: a pillar with a star of light in each face, under a little roof
  const stoneLantern = (x: number, z: number, ry: number) => {
    const y = groundY(x, 0, z)
    kit.add(block, M(x, y + 0.08, z, ry, 0.62, 0.22, 0.62), S.stone, STONE2)
    kit.add(block, M(x, y + 0.55, z, ry, 0.44, 0.78, 0.44), S.stone, STONE)
    kit.add(new THREE.ConeGeometry(0.46, 0.34, 4), M(x, y + 1.12, z, ry + Math.PI / 4), S.stone, STONE2)
    kit.add(new THREE.SphereGeometry(0.07, 8, 6), M(x, y + 1.32, z), S.stone, STONE2)
    for (let k = 0; k < 4; k++) {
      const a = ry + (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a)
      kit.add(new THREE.OctahedronGeometry(0.12, 0), M(x + c * 0.2, y + 0.62, z - s * 0.2, a, 0.18, 1.25, 0.9), S.glow, [4.2, 3, 1.6])
    }
    lamp(V(x, y + 0.62, z), LANTERN, 1.2, 5)
    discs.push({ x, z, r: 0.34, y0: y - 1, y1: y + 1.3 })
  }
  // ---- a low wall of big stones along a line
  const wall = (pts: [number, number][], h = 0.7) => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 1.05)), ry = -Math.atan2(bz - az, bx - ax)
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = groundY(x, 0, z)
        const hh = h * (0.8 + 0.4 * rnd())
        kit.add(block, M(x, y + hh / 2 - 0.12, z, ry + (rnd() - 0.5) * 0.15, (L / n) * (0.95 + 0.08 * rnd()), hh, 0.62 + 0.15 * rnd()), S.stone, rnd() < 0.5 ? STONE : STONE2)
        if (rnd() < 0.35) kit.add(block, M(x, y + hh + 0.12, z, ry + (rnd() - 0.5) * 0.4, 0.55 + 0.3 * rnd(), 0.3, 0.5), S.stone, STONE)
        discs.push({ x, z, r: 0.45, y0: y - 1, y1: y + hh })
      }
    }
  }

  // ---- bunting from a to b, sagging, small flags of five colours (k: which colour starts)
  const bunting = (a: THREE.Vector3, b: THREE.Vector3, k: number, n = Math.max(6, Math.round(a.distanceTo(b) / 0.55))) => {
    let prev = a
    const along = Math.atan2(b.z - a.z, b.x - a.x)
    for (let i = 1; i <= n; i++) {
      const t = i / n, p = a.clone().lerp(b, t)
      p.y -= 0.075 * a.distanceTo(b) * 4 * t * (1 - t)
      const mid = prev.clone().add(p).multiplyScalar(0.5), L = prev.distanceTo(p)
      const m = new THREE.Matrix4().lookAt(prev, p, V(0, 1, 0)).setPosition(mid)
      kit.add(box, m.multiply(M(0, 0, 0, 0, 0.02, 0.02, L)), S.iron)
      if (i < n) {
        const f = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.15, 0, 0, 0.15, 0, 0, 0, -0.36, 0], 3))
        f.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0], 2))
        f.computeVertexNormals()
        const py = p.y
        cloth.add(f, M(p.x, p.y - 0.02, p.z, -along), S.cloth, FLAGS[(k * 3 + i) % FLAGS.length], q => (py - q.y) * 1.6)
      }
      prev = p
    }
  }
  // ---- a fence along a line: posts, two rails
  const fence = (pts: [number, number][], h = 1.05) => {
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i], y = groundY(x, 0, z)
      kit.add(box, M(x, y + h / 2 - 0.05, z, rnd() * 0.2, 0.12, h, 0.12), S.wood, WOOD)
      discs.push({ x, z, r: 0.2, y0: y - 1, y1: y + h })
      if (!i) continue
      const [px, pz] = pts[i - 1], py = groundY(px, 0, pz), L = Math.hypot(x - px, z - pz), ry = -Math.atan2(z - pz, x - px)
      for (const ry0 of [h * 0.5, h * 0.84]) kit.add(box, M((x + px) / 2, (y + py) / 2 + ry0, (z + pz) / 2, ry, L, 0.08, 0.06, 0, Math.atan2(y - py, L)), S.wood, WOOD)
    }
  }

  // ---- the houses
  for (const h of HOUSES) into(h.x, h.z), houseAt(h)
  into(0, 0)
  function houseAt(h: House) {
    const r = rng(h.seed * 977)
    const base = new THREE.Matrix4().compose(V(h.x, h.y, h.z), _q.setFromAxisAngle(V(0, 1, 0), -h.face), V(1, 1, 1))
    const L = (m: THREE.Matrix4) => base.clone().multiply(m)
    const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(base)
    // on the wall at angle a from the door (local +x), height y, out off it by `off`: a part facing out
    const onWall = (a: number, y: number, off = 0) => M(Math.cos(a) * (h.r + off), y, Math.sin(a) * (h.r + off), Math.PI / 2 - a)
    const W = h.wall, R = h.r, rr = R + 0.45, roofH = R * 0.62, snowy = h.style === 'snow', tiled = h.style === 'tile', room = h.tall ? 2.8 : W
    const dw = 1.12, dh = Math.min(2.05, W - 0.15), PL = PLASTERS[h.seed % PLASTERS.length]
    // the wall, its doorway open (a cylinder's angle θ is π/2 - ours), the same again inside, and over the door
    const gap = Math.asin((dw / 2 + 0.02) / R), gin = Math.asin((dw / 2 + 0.02) / (R - 0.12))
    kit.add(new THREE.CylinderGeometry(R, R * 1.03, W + 0.6, 48, 3, true, Math.PI / 2 + gap, Math.PI * 2 - 2 * gap), L(M(0, W / 2 - 0.3, 0)), S.plaster, PL)
    kit.add(new THREE.CylinderGeometry(R, R, W + 0.3 - dh, 6, 1, true, Math.PI / 2 - gap, 2 * gap), L(M(0, (W + 0.3 + dh) / 2, 0)), S.plaster, PL)
    const inner = (g: THREE.BufferGeometry, m: THREE.Matrix4) => kit.add(inward(g), L(m), S.plaster + IN, [0.93, 0.86, 0.74])
    inner(new THREE.CylinderGeometry(R - 0.12, R - 0.12, W + 0.4, 48, 2, true, Math.PI / 2 + gin, Math.PI * 2 - 2 * gin), M(0, W / 2 + 0.1, 0))
    inner(new THREE.CylinderGeometry(R - 0.12, R - 0.12, W + 0.3 - dh, 6, 1, true, Math.PI / 2 - gin, 2 * gin), M(0, (W + 0.3 + dh) / 2, 0))
    // (the reveal: the wall's thickness, either side of the doorway)
    for (const sd of [-1, 1]) kit.add(box, L(M(R - 0.06, dh / 2, sd * (dw / 2 + 0.03), 0, 0.14, dh, 0.04)), S.plaster, PL)
    // the ceiling: the roof's dome seen from inside, a ring of beams under it
    // (it meets the inside of the wall, and stays inside the roof)
    const ceilH = roofH * 0.75
    if (h.tall) {
      // (two storeys: the room under a flat ceiling of boards, beams across it)
      kit.add(inward(new THREE.CircleGeometry(R - 0.1, 40).rotateX(-Math.PI / 2)), L(M(0, room, 0)), S.floor + IN, FLOORS[(h.seed + 1) % FLOORS.length])
      for (let k = -1; k <= 1; k++) kit.add(box, L(M(0, room - 0.08, k * R * 0.5, 0, 2 * Math.sqrt(Math.max(0.1, (R - 0.15) ** 2 - (k * R * 0.5) ** 2)), 0.16, 0.14)), S.wood + IN, WOOD)
    } else {
      inner(new THREE.SphereGeometry(R - 0.1, 36, 10, 0, Math.PI * 2, 0, Math.PI / 2), M(0, W + 0.2, 0, 0, 1, ceilH / (R - 0.1), 1))
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3, len = R - 0.2
        kit.add(box, L(M(Math.cos(a) * len * 0.5, W + 0.35, Math.sin(a) * len * 0.5, -a, len, 0.12, 0.1, 0, 0.35)), S.wood + IN, WOOD)
      }
    }
    rings.push({ x: h.x, z: h.z, r: R - 0.06, w: 0.12, gaps: [h.face], gap: dw / 2 - 0.08, y0: h.y - 0.5, top: h.y + W + 0.3 })
    ceils.push(disc(h.x, h.z, R - 0.1, h.y + (h.tall ? room + 0.1 : W + 0.45)))
    // (the roof, to stand on: its dome, or Haven's cone)
    levels.push(tiled ? { ...disc(h.x, h.z, rr + 0.25, h.y + W - 0.05), cone: roofH * 2.1 } : { ...disc(h.x, h.z, rr, h.y + W - 0.1), dome: roofH })
    furnish(h, L, P, room)
    kit.add(new THREE.CylinderGeometry(R + 0.07, R + 0.12, 0.55, 48, 1, true), L(M(0, 0.0, 0)), S.stone, STONE2)
    // the roof: a lumpy dome of turf, a thick lip of moss round its foot (under snow at Frostpeak); at Haven, a cone
    // of clay tiles over wide eaves
    if (tiled) {
      kit.add(new THREE.ConeGeometry(rr + 0.25, roofH * 2.1, 40, 5, true), L(M(0, W - 0.05 + roofH * 1.05, 0)), S.tile, TILES[h.seed % TILES.length])
      kit.add(new THREE.TorusGeometry(R + 0.3, 0.12, 6, 48), L(M(0, W - 0.02, 0, 0, 1, 1, 1, Math.PI / 2)), S.wood, WOOD)
      kit.add(new THREE.CylinderGeometry(R + 0.66, R + 0.66, 0.04, 40, 1, true), L(M(0, W - 0.08, 0)), S.wood, WOOD) // (the eaves' edge)
      kit.add(new THREE.SphereGeometry(0.16, 10, 6), L(M(0, W - 0.05 + roofH * 2.1 + 0.05, 0)), S.iron)
    } else {
      const dome = new THREE.SphereGeometry(rr, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2)
      const dp = dome.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < dp.count; i++) {
        const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i)
        const k = 1 + 0.07 * (noise(x * 0.9 + h.seed * 7, z * 0.9 + y * 1.3) - 0.5)
        dp.setXYZ(i, x * k, y * k, z * k)
      }
      dome.computeVertexNormals()
      kit.add(dome, L(M(0, W - 0.1, 0, 0, 1, roofH / rr, 1)), snowy ? S.snow : S.moss)
      kit.add(new THREE.TorusGeometry(R + 0.22, 0.3, 8, 48), L(M(0, W, 0, 0, 1, 1, 0.75, Math.PI / 2)), snowy ? S.snow : S.moss)
    }
    for (let i = 0; i < 46 + 260; i++) {
      if (snowy || tiled) break
      // (flowers on it, and tufts of moss, thickest round its lip: points on the dome, and which way is out there)
      const a = r() * Math.PI * 2, e = i < 46 ? Math.acos(1 - r() * 0.95) : 0.75 + Math.pow(r(), 0.6) * 0.85
      const lp = V(Math.cos(a) * Math.sin(e) * rr, Math.cos(e) * roofH + W - 0.1, Math.sin(a) * Math.sin(e) * rr)
      const ln = V(Math.cos(a) * Math.sin(e) / rr, Math.cos(e) / roofH, Math.sin(a) * Math.sin(e) / rr).normalize()
      ;(i < 46 ? roofSpots : roofMoss).push({ p: lp.applyMatrix4(base), n: ln.transformDirection(base) })
    }
    // (and along the lip)
    for (let i = 0; i < (snowy || tiled ? 0 : 110); i++) {
      const a = (i / 110) * Math.PI * 2 + r() * 0.05, lr = R + 0.32 + 0.12 * r()
      roofMoss.push({ p: P(Math.cos(a) * lr, W + 0.05 + 0.15 * r(), Math.sin(a) * lr), n: V(Math.cos(a), 0.6, Math.sin(a)).normalize().transformDirection(base) })
    }
    // the door, in its stone arch, standing open (swung in on its hinge), a step before it
    kit.add(new THREE.ExtrudeGeometry(arch(dw, dh, new THREE.Shape()), { depth: 0.08, bevelEnabled: false, curveSegments: 10 }).translate(dw / 2, 0, 0), L(M(R - 0.16, 0.02, dw / 2, Math.PI / 2 + 1.75)), S.wood, DOOR)
    const frame = arch(dw + 0.46, dh + 0.26, new THREE.Shape())
    frame.holes.push(arch(dw, dh, new THREE.Path()))
    kit.add(new THREE.ExtrudeGeometry(frame, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1, curveSegments: 12 }), L(onWall(0, -0.05, -0.08)), S.stone, STONE)
    for (const hy of [0.45, 1.35]) kit.add(box, L(onWall(0, hy, 0.06).multiply(M(-0.18, 0, 0, 0, 0.6, 0.06, 0.02))), S.iron)
    kit.add(new THREE.OctahedronGeometry(0.1, 0), L(onWall(0, dh - 0.48, 0.06).multiply(M(0, 0, 0, 0, 1.2, 1.8, 0.4))), S.glow, [4.6, 3.2, 1.65])
    kit.add(block, L(M(R + 0.55, -0.08, 0, 0, 0.9, 0.24, 1.5)), S.stone, STONE)
    // the windows: round, lamplit, in stone rings, a box of flowers under one
    const wins = R > 3 ? [-1.0, 0.95, -2.25] : [-0.95, 1.0]
    for (const [i, a] of wins.entries()) {
      const wy = 1.35 + 0.1 * r()
      kit.add(new THREE.CircleGeometry(0.4, 24), L(onWall(a, wy, 0.03)), S.window, [WARM.r * 7, WARM.g * 7, WARM.b * 7])
      kit.add(new THREE.CircleGeometry(0.4, 24), L(onWall(a, wy, -0.13).multiply(M(0, 0, 0, Math.PI))), S.pane + IN)
      kit.add(new THREE.TorusGeometry(0.43, 0.05, 6, 24), L(onWall(a, wy, -0.13)), S.wood + IN, WOOD)
      glows.push({ p: P(Math.cos(a) * (R + 0.15), wy, Math.sin(a) * (R + 0.15)), color: WARM, size: 0.75 })
      kit.add(new THREE.TorusGeometry(0.44, 0.075, 6, 24), L(onWall(a, wy, 0.04)), S.stone, STONE)
      if (i === 0) {
        kit.add(box, L(onWall(a, wy - 0.62, 0.2).multiply(M(0, 0, 0, 0, 0.95, 0.24, 0.34))), S.wood, WOOD)
        if (!snowy) boxBeds.push(P(Math.cos(a) * (R + 0.2), wy - 0.5, Math.sin(a) * (R + 0.2)))
      }
    }
    // a row of windows upstairs, in the tall ones, lit
    if (h.tall)
      for (const a of [-0.9, 0.0, 0.95, -2.3, 2.4]) {
        const wy = room + 1.35
        kit.add(new THREE.CircleGeometry(0.36, 20), L(onWall(a, wy, 0.03)), S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
        kit.add(new THREE.TorusGeometry(0.4, 0.07, 6, 20), L(onWall(a, wy, 0.04)), S.stone, STONE)
        if ((h.seed + Math.round(a * 3)) % 2) glows.push({ p: P(Math.cos(a) * (R + 0.15), wy, Math.sin(a) * (R + 0.15)), color: WARM, size: 0.6 })
      }
    // a round window high in the dome of the big ones
    if (R > 3.2 && !tiled) {
      const e = 0.55, lp = V(rr * Math.cos(e), W - 0.1 + roofH * Math.sin(e), 0), ln = V(Math.cos(e) / rr, Math.sin(e) / roofH, 0).normalize()
      const m = new THREE.Matrix4().compose(lp.addScaledVector(ln, 0.02), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), ln), V(0.75, 0.75, 0.75))
      kit.add(new THREE.CircleGeometry(0.4, 24), L(m), S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
      kit.add(new THREE.TorusGeometry(0.44, 0.08, 6, 24), L(m), S.stone, STONE)
    }
    // the chimney, at the back
    const cx = -R * 0.45, cz = R * 0.3, cd = Math.hypot(cx, cz), cy = W - 0.1 + (tiled ? roofH * 2.1 * (1 - cd / (rr + 0.25)) : roofH * Math.sqrt(Math.max(0, 1 - (cd / rr) ** 2)))
    chimneys.push(P(cx, cy + 1.45, cz))
    kit.add(new THREE.CylinderGeometry(0.3, 0.38, 1.4, 10), L(M(cx, cy + 0.55, cz)), S.stone, STONE2)
    kit.add(new THREE.CylinderGeometry(0.42, 0.42, 0.16, 10), L(M(cx, cy + 1.3, cz)), S.stone, STONE)
    // a banner by the door, from a rod; a lantern on the other side
    const ba = 0.62, by = Math.min(W - 0.05, 2.35)
    kit.add(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), L(onWall(ba, by, 0.12).multiply(M(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2))), S.wood, WOOD)
    const banner = new THREE.PlaneGeometry(0.72, 1.15, 1, 6).translate(0, -0.6, 0)
    cloth.add(banner, L(onWall(ba, by, 0.14)), S.banner, BANNERS[h.seed % BANNERS.length], p => Math.max(0, by + h.y - p.y) * 0.5)
    const la = -0.6, lp = P(Math.cos(la) * (R + 0.42), 2.15, Math.sin(la) * (R + 0.42))
    kit.add(box, L(onWall(la, 2.2, 0.22).multiply(M(0, 0, 0.0, 0, 0.05, 0.05, 0.5))), S.iron)
    hangLantern(lp.x, lp.y + 0.08, lp.z)
    // ivy hanging from the lip round the door, and bushes by the wall
    const lilac = h.seed % 3 === 1
    for (let i = 0; i < (snowy ? 0 : 18); i++) {
      // (in curtains either side of the door, clear of it)
      const a = (r() < 0.5 ? -1 : 1) * (0.32 + r() * 1.3), out = V(Math.cos(a), 0, Math.sin(a)).transformDirection(base)
      vines.push({ p: P(Math.cos(a) * (R + 0.35), W - 0.1, Math.sin(a) * (R + 0.35)), out, len: 0.5 + r() * 1.6, lilac })
    }
    for (let i = 0; i < (snowy ? 0 : 3); i++) {
      const a = Math.PI + (r() - 0.5) * 2.6
      bushes.push(P(Math.cos(a) * (R + 0.6), 0.2, Math.sin(a) * (R + 0.6)))
    }
  }

  // ---- a house's room (local: the door at +x, the floor at 0): floorboards and a rug, the hearth under the
  // chimney, a bed, a table and stools, books, a painting, a chest under a window, a lamp hung from the middle
  function furnish(h: House, L: (m: THREE.Matrix4) => THREE.Matrix4, P: (x: number, y: number, z: number) => THREE.Vector3, W: number) {
    const r = rng(h.seed * 131 + 7), R = h.r
    const put = (g: THREE.BufferGeometry, m: THREE.Matrix4, surf: number, col?: THREE.ColorRepresentation | [number, number, number]) => kit.add(g, L(m), surf + IN, col)
    // (against the wall at angle a, d out from the middle: local x along the wall, +z into the room)
    const wallM = (a: number, d: number, y: number) => M(Math.cos(a) * d, y, Math.sin(a) * d, Math.PI / 2 - a + Math.PI)
    const along = (a: number, d: number, y: number, x: number, z: number, sx: number, sy: number, sz: number) => wallM(a, d, y).multiply(M(x, 0, z, 0, sx, sy, sz))
    const at = (a: number, d: number, y = 0) => P(Math.cos(a) * d, y, Math.sin(a) * d)
    put(new THREE.CircleGeometry(R - 0.1, 40).rotateX(-Math.PI / 2), M(0, 0.05, 0), S.floor, FLOORS[h.seed % FLOORS.length])
    put(new THREE.CircleGeometry(1.1, 32).rotateX(-Math.PI / 2), M(0.25, 0.065, 0), S.rug, RUGS[h.seed % RUGS.length])
    // the hearth, its fire, a mantel with candles, its flue up to the chimney
    const ah = Math.atan2(0.3, -0.45), dh = R - 0.42
    put(block, along(ah, dh, 0.55, 0, 0, 1.3, 1.1, 0.55), S.stone, STONE2)
    put(box, along(ah, dh, 0.38, 0, 0.2, 0.72, 0.5, 0.2), S.iron)
    put(new THREE.OctahedronGeometry(0.15, 0), along(ah, dh, 0.3, 0, 0.26, 1.7, 1.3, 1), S.glow, [7, 2.6, 0.6])
    put(box, along(ah, dh, 1.14, 0, 0.05, 1.55, 0.08, 0.7), S.wood, WOOD)
    put(box, along(ah, dh + 0.05, (1.18 + W + 0.6) / 2, 0, 0, 0.6, W + 0.6 - 1.18, 0.38), S.stone, STONE)
    for (const x of [-0.55, 0.5]) {
      put(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), along(ah, dh, 1.26, x, 0.12, 1, 1, 1), S.plaster, [0.95, 0.9, 0.8])
      put(new THREE.OctahedronGeometry(0.025, 0), along(ah, dh, 1.37, x, 0.12, 1, 1.8, 1), S.glow, [9, 6, 2.5])
    }
    lamp(at(ah, dh - 0.6, 0.6), new THREE.Color(1.0, 0.45, 0.18), 1.3, 4.5, 0)
    discs.push({ ...xz(at(ah, dh)), r: 0.6, y0: h.y - 1, y1: h.y + 1.2 })
    // the bed along the wall (a level: you can get on it)
    const ab = Math.PI / 2 + 0.4, db = R - 0.85
    put(box, along(ab, db, 0.2, 0, 0, 1.8, 0.3, 0.95), S.wood, WOOD)
    put(box, along(ab, db, 0.42, 0, 0, 1.76, 0.15, 0.9), S.cloth, [0.92, 0.88, 0.8])
    put(box, along(ab, db, 0.51, 0.28, 0, 1.2, 0.06, 0.94), S.cloth, QUILTS[h.seed % QUILTS.length])
    put(block, along(ab, db, 0.56, -0.62, 0, 0.36, 0.12, 0.62), S.cloth, [0.97, 0.95, 0.9])
    put(box, along(ab, db, 0.5, -0.92, 0, 0.08, 0.95, 0.95), S.wood, WOOD)
    const bc = at(ab, db)
    levels.push(disc(bc.x, bc.z, 0.5, h.y + 0.5))
    // a painting over it
    put(box, wallM(ab, R - 0.16, 1.55).multiply(M(0, 0, 0, 0, 0.8, 0.58, 0.04)), S.wood, WOOD)
    put(new THREE.PlaneGeometry(0.7, 0.48), wallM(ab, R - 0.185, 1.55), S.paint, [r(), 0, 0])
    // the table and two stools
    const at2 = -Math.PI / 2 - 0.15, dt = R - 1.3, tc = at(at2, dt)
    if (Math.hypot(h.x - HAVEN.x, h.z - HAVEN.z) < 160) PURSES.push(P(Math.cos(at2) * dt - 0.2, 0.77, Math.sin(at2) * dt - 0.15)) // (a purse on it)
    put(new THREE.CylinderGeometry(0.48, 0.48, 0.05, 20), M(Math.cos(at2) * dt, 0.74, Math.sin(at2) * dt), S.wood, WOOD)
    put(new THREE.CylinderGeometry(0.06, 0.08, 0.7, 8), M(Math.cos(at2) * dt, 0.37, Math.sin(at2) * dt), S.wood, WOOD)
    put(new THREE.CylinderGeometry(0.3, 0.32, 0.04, 14), M(Math.cos(at2) * dt, 0.02, Math.sin(at2) * dt), S.wood, WOOD)
    put(new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M(Math.cos(at2) * dt + 0.1, 0.9, Math.sin(at2) * dt), S.plaster, [0.75, 0.5, 0.35])
    put(new THREE.CylinderGeometry(0.035, 0.035, 0.13, 8), M(Math.cos(at2) * dt - 0.15, 0.83, Math.sin(at2) * dt + 0.1), S.plaster, [0.95, 0.9, 0.8])
    put(new THREE.OctahedronGeometry(0.025, 0), M(Math.cos(at2) * dt - 0.15, 0.93, Math.sin(at2) * dt + 0.1, 0, 1, 1.8, 1), S.glow, [9, 6, 2.5])
    for (const sd of [-1, 1]) {
      const a = at2 + sd * 0.42
      put(new THREE.CylinderGeometry(0.19, 0.17, 0.44, 12), M(Math.cos(a) * dt, 0.22, Math.sin(a) * dt), S.wood, [0.5, 0.33, 0.21])
    }
    discs.push({ ...xz(tc), r: 0.5, y0: h.y - 1, y1: h.y + 0.8 })
    // books on a shelf
    const as = R > 3 ? -2.8 : -2.45, ds = R - 0.3
    put(box, along(as, ds, 0.85, 0, 0, 1.0, 1.7, 0.3), S.wood, WOOD)
    for (let k = 0; k < 3; k++) {
      let x = -0.42
      put(box, along(as, ds - 0.02, 0.42 + k * 0.48, 0, 0.0, 0.92, 0.03, 0.3), S.wood, [0.42, 0.27, 0.17])
      while (x < 0.4) {
        const w = 0.04 + r() * 0.04, hh = 0.2 + r() * 0.12
        if (r() < 0.85) put(box, along(as, ds - 0.03, 0.44 + k * 0.48 + hh / 2, x + w / 2, 0.02, w, hh, 0.22), S.cloth, BOOKS[Math.floor(r() * BOOKS.length)])
        x += w + 0.008
      }
    }
    // a chest under a window, a pot of moss by the door
    put(block, along(-1.0, R - 0.42, 0.26, 0, 0, 0.9, 0.5, 0.5), S.wood, [0.52, 0.34, 0.2])
    put(new THREE.CylinderGeometry(0.17, 0.13, 0.32, 12), M(Math.cos(0.62) * (R - 0.45), 0.16, Math.sin(0.62) * (R - 0.45)), S.plaster, [0.72, 0.42, 0.28])
    put(new THREE.SphereGeometry(0.2, 10, 8), M(Math.cos(0.62) * (R - 0.45), 0.38, Math.sin(0.62) * (R - 0.45), 0, 1, 0.8, 1), S.moss)
    // the lamp, hung from the middle on a chain
    put(box, M(0, W + 0.2 + R * 0.24, 0, 0, 0.03, R * 0.48 + 0.3, 0.03), S.iron)
    put(new THREE.ConeGeometry(0.22, 0.14, 6), M(0, W + 0.05, 0), S.iron)
    put(box, M(0, W - 0.15, 0, 0, 0.17, 0.26, 0.17), S.glow, [LANTERN.r * 4, LANTERN.g * 4, LANTERN.b * 4])
    lamp(P(0, W - 0.2, 0), new THREE.Color(1.0, 0.7, 0.42), 1.5, 5.5, 0)
  }

  // ---- the ways: stepping stones (laid out in shape.ts), or steps where they climb
  const pebbles = [0, 1, 2, 3].map(k => pebble(k))
  STONES.forEach((st, i) => {
    into(st.x, st.z)
    const y = groundY(st.x, 0, st.z)
    if (st.step) kit.add(block, M(st.x, y - 0.06, st.z, st.ry, st.rx * 2, 0.36, st.rz * 2), S.stone, rnd() < 0.5 ? STONE : STONE2)
    else kit.add(pebbles[i % 4], M(st.x, y - 0.03, st.z, st.ry, st.rx, 0.11 + 0.04 * rnd(), st.rz), S.flag, rnd() < 0.5 ? STONE : STONE2)
  })
  into(0, 0)
  // the square: rings of flagstones round the shrine
  const py = mainTop(PLAZA.x, PLAZA.z)
  for (let ring = 2.7; ring < PLAZA.r + 0.6; ring += 1.05) {
    const n = Math.round((2 * Math.PI * ring) / 1.1), a0 = rnd() * 6
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2, x = PLAZA.x + Math.cos(a) * ring, z = PLAZA.z + Math.sin(a) * ring
      kit.add(unitCyl, M(x, groundY(x, 0, z) - 0.03, z, rnd() * 6.28, 0.5 + rnd() * 0.06, 0.12, 0.44 + rnd() * 0.06), S.flag, rnd() < 0.5 ? STONE : STONE2)
    }
  }
  // the shrine: a round step and a plinth, two stones curved like hands, a star of light held between them
  kit.add(new THREE.CylinderGeometry(2.3, 2.45, 0.7, 40), M(SHRINE.x, py - 0.05, SHRINE.z), S.stone, STONE2)
  kit.add(new THREE.CylinderGeometry(1.55, 1.65, 0.5, 36), M(SHRINE.x, py + 0.5, SHRINE.z), S.stone, STONE)
  levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: SHRINE.x, cz: SHRINE.z, y: py + 0.3, gx: 0, gz: 0, r: 2.3 })
  levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: SHRINE.x, cz: SHRINE.z, y: py + 0.75, gx: 0, gz: 0, r: 1.5 })
  for (const sd of [-1, 1]) {
    const hand = new THREE.TorusGeometry(0.95, 0.24, 10, 24, Math.PI * 0.95)
    kit.add(hand, M(SHRINE.x + sd * 0.42, py + 0.78, SHRINE.z, Math.PI / 2 - 0.5, 1, 1.5, 0.8, 0, sd > 0 ? Math.PI * 0.55 : Math.PI * -0.5 + Math.PI), S.stone, [0.86, 0.82, 0.88])
  }
  const sy = py + 2.15
  kit.add(new THREE.OctahedronGeometry(0.4, 0), M(SHRINE.x, sy, SHRINE.z, 0.6, 0.55, 1.3, 0.25), S.glow, [3.8, 2.7, 1.4])
  kit.add(new THREE.OctahedronGeometry(0.4, 0), M(SHRINE.x, sy, SHRINE.z, 0.6, 1.3, 0.55, 0.25), S.glow, [3.8, 2.7, 1.4])
  lamp(V(SHRINE.x, sy, SHRINE.z), new THREE.Color(1.0, 0.8, 0.55), 2.6, 11, 2.4)
  discs.push({ x: SHRINE.x, z: SHRINE.z, r: 1.0, y0: py + 0.7, y1: py + 3 })
  // benches round the square
  for (const a of [0.9, 2.3, 4.1]) {
    const x = PLAZA.x + Math.cos(a) * (PLAZA.r - 0.6), z = PLAZA.z + Math.sin(a) * (PLAZA.r - 0.6), y = groundY(x, 0, z), ry = -a + Math.PI / 2
    kit.add(box, M(x, y + 0.45, z, ry, 1.6, 0.08, 0.42), S.wood, WOOD)
    kit.add(box, M(x + Math.cos(a) * 0.2, y + 0.75, z + Math.sin(a) * 0.2, ry, 1.6, 0.36, 0.06), S.wood, WOOD)
    for (const e of [-0.65, 0.65]) kit.add(block, M(x + Math.cos(ry) * e, y + 0.2, z - Math.sin(ry) * e, ry, 0.16, 0.45, 0.4), S.stone, STONE2)
    discs.push({ x, z, r: 0.55, y0: y - 1, y1: y + 0.5 })
  }
  // lantern posts: round the square (with bunting between them) and along the ways
  const tops: THREE.Vector3[] = []
  for (let k = 0; k < 5; k++) {
    const a = 0.55 + (k / 5) * Math.PI * 2, x = PLAZA.x + Math.cos(a) * (PLAZA.r + 0.9), z = PLAZA.z + Math.sin(a) * (PLAZA.r + 0.9)
    tops.push(post(x, z, -a))
  }
  for (const [path, every, from] of [[PATHS[0], 10, 4], [PATHS[3], 9, 3], [PATHS[1], 8, 3]] as const) {
    let side = 1, run = 0
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len
      for (let s = i === 1 ? from : 0; s < len; s += 0.5) {
        if ((run += 0.5) < every) continue
        run = 0
        const x = ax + dx * s - dz * 1.9 * side, z = az + dz * s + dx * 1.9 * side
        if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 2) continue
        post(x, z, Math.atan2(dx * side, dz * side)) // (its lantern out over the way)
        side = -side
      }
    }
  }
  // bunting: from post to post round the square, sagging, small flags of five colours
  for (let k = 0; k < tops.length; k++) bunting(tops[k], tops[(k + 1) % tops.length], k)
  // stone lanterns: by the square, the pond, the north steps, the way in
  for (const [x, z] of [[-8.5, -5], [8.6, -4.5], [-6, 9.5], [25.5, 15], [39, 15], [-3.2, -14], [4.6, -15.5], [-27, 36], [-14, 18], [12, -27], [-25, -16]] as const) stoneLantern(x, z, rnd() * 6)
  // walls of big stones: along the way up to the terrace, round the square's north, along the way in
  wall([[-3, -6], [-3.4, -12], [-2.4, -19]])
  wall([[3, -6], [3.6, -12], [4.6, -18]])
  wall([[-6.5, -6.6], [-7.1, -6.0]]) // (a gap where the way to the mill goes through, by its lantern)
  wall([[-8.4, -4.8], [-9.6, -3.6]])
  wall([[6.5, -6.6], [9.8, -2.4]])
  wall([[-19.5, 29], [-13, 20], [-7, 14.5]], 0.6)
  wall([[16, 7.5], [22, 12.5]], 0.55)
  // a fence by the pond, and a bench looking out over the falls
  for (let i = 0; i < 7; i++) {
    const t = i / 6, a = -0.4 + t * 1.6, x = POND.x + Math.cos(a) * (POND.r + 3.4), z = POND.z + Math.sin(a) * (POND.r + 3.4), y = groundY(x, 0, z)
    kit.add(box, M(x, y + 0.5, z, 0, 0.12, 1.1, 0.12), S.wood, WOOD)
    if (i) {
      const pa = -0.4 + ((i - 1) / 6) * 1.6, px = POND.x + Math.cos(pa) * (POND.r + 3.4), pz = POND.z + Math.sin(pa) * (POND.r + 3.4)
      const L = Math.hypot(x - px, z - pz), ry = -Math.atan2(z - pz, x - px)
      for (const ry0 of [0.55, 0.9]) kit.add(box, M((x + px) / 2, (y + groundY(px, 0, pz)) / 2 + ry0, (z + pz) / 2, ry, L, 0.08, 0.06), S.wood, WOOD)
    }
    discs.push({ x, z, r: 0.2, y0: y - 1, y1: y + 1.1 })
  }

  // lily pads in the pond, in drifts near its shore, some in flower
  const padFlowers: THREE.Vector3[] = []
  {
    const pad = new THREE.CircleGeometry(1, 18, 0.35, Math.PI * 2 - 0.35).rotateX(-Math.PI / 2)
    for (let c = 0; c < 5; c++) {
      const ca = rnd() * Math.PI * 2, cd = POND.r * (0.55 + 0.3 * rnd())
      for (let i = 0; i < 6; i++) {
        const x = POND.x + Math.cos(ca) * cd + (rnd() - 0.5) * 2.6, z = POND.z + Math.sin(ca) * cd + (rnd() - 0.5) * 2.6
        if (Math.hypot(x - POND.x, z - POND.z) > POND.r - 0.6) continue
        const s = 0.22 + rnd() * 0.25
        kit.add(pad, M(x, POND.y + 0.012 + i * 0.001, z, rnd() * 6.28, s, 1, s), S.pad)
        if (rnd() < 0.4) padFlowers.push(V(x + (rnd() - 0.5) * s * 0.6, POND.y + 0.01, z + (rnd() - 0.5) * s * 0.6))
      }
    }
  }

  // ---- the old tree: a trunk that flares into roots and splits into boughs; the ends of its boughs, for its crown
  const crown: { c: THREE.Vector3; r: number; kind?: number; share?: number }[] = []
  {
    const ty = groundY(TREE.x, 0, TREE.z) - 0.3
    const trunk = new THREE.CatmullRomCurve3([V(TREE.x, ty, TREE.z), V(TREE.x + 0.3, ty + 2.5, TREE.z - 0.2), V(TREE.x - 0.2, ty + 5.2, TREE.z + 0.3)])
    kit.add(taper(trunk, TREE.r * 1.25, TREE.r * 0.7, 8, 12), null, S.bark, [0.45, 0.33, 0.28])
    const R = rng(7)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + R() * 0.5, out = 7 + R() * 4, up = 4 + R() * 3.5
      const c = V(TREE.x - 0.2 + Math.cos(a) * out, ty + 5 + up, TREE.z + 0.3 + Math.sin(a) * out)
      const bough = new THREE.CatmullRomCurve3([V(TREE.x - 0.1, ty + 4.6, TREE.z + 0.2), V(TREE.x + Math.cos(a) * out * 0.45, ty + 5.4 + up * 0.7, TREE.z + Math.sin(a) * out * 0.45), c])
      kit.add(taper(bough, 0.48, 0.14, 8, 8), null, S.bark, [0.45, 0.33, 0.28])
      crown.push({ c, r: 3.2 + R() * 1.4 })
    }
    crown.push({ c: V(TREE.x, ty + 11.5, TREE.z), r: 4.6 })
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4, root = new THREE.CatmullRomCurve3([V(TREE.x, ty + 1.4, TREE.z), V(TREE.x + Math.cos(a) * 1.4, ty + 0.5, TREE.z + Math.sin(a) * 1.4), V(TREE.x + Math.cos(a) * 3.0, ty - 0.2, TREE.z + Math.sin(a) * 3.0)])
      kit.add(taper(root, 0.45, 0.12, 6, 7), null, S.bark, [0.45, 0.33, 0.28])
    }
  }
  // bushes along the ways
  for (let i = 0; i < 70; i++) {
    const path = PATHS[i % PATHS.length], k = 1 + Math.floor(rnd() * (path.length - 1)), t = rnd()
    const [ax, az] = path[k - 1], [bx, bz] = path[k], len = Math.hypot(bx - ax, bz - az) || 1, side = rnd() < 0.5 ? -1 : 1
    const x = ax + (bx - ax) * t + ((bz - az) / len) * side * (2.6 + rnd() * 1.5), z = az + (bz - az) * t - ((bx - ax) / len) * side * (2.6 + rnd() * 1.5)
    if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 1.5 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 1) continue
    if (Math.hypot(x - MARKET_SQ.x, z - MARKET_SQ.z) < MARKET_SQ.r + 6 || Math.hypot(x - TENT.x, z - TENT.z) < 5 || Math.hypot(x - WINDMILL.x, z - WINDMILL.z) < 6 || Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 5) continue
    if (x > FIELD.x0 - 1.5 && x < FIELD.x1 + 1.5 && z > FIELD.z0 - 1.5 && z < FIELD.z1 + 1.5) continue
    if (!MAPPED.some(sl => inIsle(sl, x, z, 2.5)) || regionOf(x, z) === REGIONS[1]) continue
    if (HOUSES.some(h => Math.hypot(x - h.x, z - h.z) < h.r + 1.2)) continue
    bushes.push(V(x, 0, z))
  }
  for (const b of bushes) b.y = groundY(b.x, 0, b.z)

  // ---- the rope bridges: planks on a sagging deck, rope rails on posts, a lantern at each end
  const ROPE = new THREE.Color('#8a6a48'), PLANK = new THREE.Color('#8a5a3a'), PLANK2 = new THREE.Color('#9a6a46')
  for (const b of BRIDGES) {
    into(b.ax, b.az)
    const vx = b.bx - b.ax, vz = b.bz - b.az, L = Math.hypot(vx, vz), dx = vx / L, dz = vz / L, sx = -dz, sz = dx
    const ry = Math.atan2(dx, dz)
    const deck = (t: number) => deckAt(b, b.ax + vx * t, b.az + vz * t)
    const n = Math.round(L / 0.34)
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = b.ax + vx * t, z = b.az + vz * t, y = deck(Math.min(Math.max(t, 1e-4), 1 - 1e-4)) - 0.04
      const slope = (deck(Math.min(t + 0.01, 1 - 1e-4)) - deck(Math.max(t - 0.01, 1e-4))) / (0.02 * L)
      kit.add(box, M(x, y, z, ry + (rnd() - 0.5) * 0.06, b.half * 2 + 0.25, 0.07, 0.26, -Math.atan(slope)), S.wood, rnd() < 0.5 ? PLANK : PLANK2)
    }
    // the rails, either side, their own sag over the deck's; a hanger down to the deck every few planks
    for (const side of [-1, 1]) {
      const off = side * (b.half + 0.12)
      let prev: THREE.Vector3 | null = null
      for (let i = 0; i <= 24; i++) {
        const t = i / 24, x = b.ax + vx * t + sx * off, z = b.az + vz * t + sz * off
        const y = deck(Math.min(Math.max(t, 1e-4), 1 - 1e-4)) + 0.95 + 0.25 * 4 * t * (1 - t)
        const p = V(x, y, z)
        if (prev) {
          const mid = prev.clone().add(p).multiplyScalar(0.5)
          kit.add(box, new THREE.Matrix4().lookAt(prev, p, V(0, 1, 0)).setPosition(mid).multiply(M(0, 0, 0, 0, 0.05, 0.05, prev.distanceTo(p))), S.wood, ROPE)
        }
        if (i % 2 === 0 && i > 0 && i < 24) kit.add(box, M(x, (y + deck(t)) / 2, z, ry, 0.025, y - deck(t), 0.025), S.wood, ROPE)
        prev = p
      }
      // (posts at both ends, and rails you can't walk through)
      for (const t of [0, 1]) {
        const x = b.ax + vx * t + sx * off, z = b.az + vz * t + sz * off, y = groundY(x, 0, z)
        kit.add(box, M(x, y + 0.75, z, ry, 0.2, 1.7, 0.2), S.wood, WOOD)
        kit.add(new THREE.ConeGeometry(0.16, 0.2, 4), M(x, y + 1.7, z, ry + Math.PI / 4), S.wood, WOOD)
      }
      for (let d = 0.5; d < L - 0.5; d += 0.45) {
        const t = d / L
        discs.push({ x: b.ax + vx * t + sx * side * (b.half + 0.15), z: b.az + vz * t + sz * side * (b.half + 0.15), r: 0.13, y0: deck(t) - 0.6, y1: deck(t) + 1.3 })
      }
    }
    for (const t of [0, 1]) {
      const x = b.ax + vx * t + sx * (b.half + 0.12), z = b.az + vz * t + sz * (b.half + 0.12), y = groundY(x, 0, z)
      kit.add(box, M(x + sx * 0.25, y + 1.62, z + sz * 0.25, ry + Math.PI / 2, 0.06, 0.06, 0.55), S.iron)
      hangLantern(x + sx * 0.45, y + 1.62, z + sz * 0.45)
    }
  }

  into(0, 0)
  // ---- the market: a square of flagstones round a well; stalls under striped awnings; the band's tent
  const AWNINGS = ['#c8504a', '#4a72b8', '#d8a03a', '#6a9a52', '#9a5aa8'].map(c => new THREE.Color(c))
  const GOODS = ['#e0703a', '#d8c04a', '#b83a3a', '#7aa84a', '#e8d8b8', '#8a5ab8', '#c89a6a'].map(c => new THREE.Color(c))
  {
    const { x: mx, z: mz, r: mr } = MARKET_SQ, my = groundY(mx, 0, mz)
    for (let ring = 2.2; ring < mr + 0.4; ring += 1.05) {
      const n = Math.round((2 * Math.PI * ring) / 1.1), a0 = rnd() * 6
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n) * Math.PI * 2, x = mx + Math.cos(a) * ring, z = mz + Math.sin(a) * ring
        kit.add(pebbles[k % 4], M(x, groundY(x, 0, z) - 0.03, z, rnd() * 6.28, 0.5 + rnd() * 0.06, 0.1, 0.44 + rnd() * 0.06), S.flag, rnd() < 0.5 ? STONE : STONE2)
      }
    }
    // the well: a ring of stone, dark water in it, a little roof on two posts, its windlass and bucket
    kit.add(new THREE.CylinderGeometry(1.15, 1.25, 0.95, 28, 1, true), M(mx, my + 0.42, mz), S.stone, STONE)
    kit.add(new THREE.CylinderGeometry(0.9, 0.9, 0.95, 28, 1, true), M(mx, my + 0.42, mz), S.stone, STONE2)
    kit.add(new THREE.TorusGeometry(1.03, 0.16, 8, 28), M(mx, my + 0.9, mz, 0, 1, 1, 1, Math.PI / 2), S.stone, STONE)
    kit.add(new THREE.CircleGeometry(0.9, 24).rotateX(-Math.PI / 2), M(mx, my + 0.35, mz), S.iron)
    for (const sd of [-1, 1]) kit.add(box, M(mx + sd * 1.05, my + 1.45, mz, 0, 0.14, 2.0, 0.14), S.wood, WOOD)
    kit.add(new THREE.CylinderGeometry(0.1, 0.1, 2.3, 8), M(mx, my + 1.55, mz, 0, 1, 1, 1, 0, Math.PI / 2), S.wood, WOOD)
    kit.add(new THREE.ConeGeometry(1.75, 1.1, 4), M(mx, my + 2.85, mz, Math.PI / 4, 1, 1, 0.75), S.thatch, [0.62, 0.46, 0.28])
    kit.add(new THREE.CylinderGeometry(0.16, 0.13, 0.26, 10), M(mx + 0.3, my + 1.05, mz), S.wood, WOOD)
    discs.push({ x: mx, z: mz, r: 1.3, y0: my - 1, y1: my + 3.2 })
    // stalls, facing in
    const stallAt = (a: number, i: number) => {
      const cx = mx + Math.cos(a) * (mr + 2.4), cz = mz + Math.sin(a) * (mr + 2.4), y = groundY(cx, 0, cz), ry = Math.PI / 2 - a + Math.PI
      const P = (lx: number, ly: number, lz: number) => V(lx, ly, lz).applyAxisAngle(V(0, 1, 0), ry).add(V(cx, y, cz))
      for (const [lx, lz, h] of [[-1.1, -0.8, 2.3], [1.1, -0.8, 2.3], [-1.1, 0.8, 1.8], [1.1, 0.8, 1.8]]) {
        const q = P(lx, h / 2, lz)
        kit.add(box, M(q.x, q.y, q.z, ry, 0.1, h, 0.1), S.wood, WOOD)
      }
      const c = P(0, 0.45, -0.55)
      kit.add(box, M(c.x, c.y, c.z, ry, 2.2, 0.9, 0.7), S.wood, WOOD)
      for (let g = 0; g < 9; g++) {
        const q = P(-0.85 + (g % 5) * 0.42 + (rnd() - 0.5) * 0.1, 0.98, -0.55 + (g < 5 ? -0.12 : 0.15))
        if (rnd() < 0.5) kit.add(new THREE.SphereGeometry(0.11, 8, 6), M(q.x, q.y, q.z), S.plaster, GOODS[(i * 3 + g) % GOODS.length])
        else kit.add(new THREE.CylinderGeometry(0.1, 0.13, 0.22, 8), M(q.x, q.y + 0.02, q.z), S.plaster, GOODS[(i * 5 + g) % GOODS.length])
      }
      // (its awning sloping down toward the front, the hem free)
      const aw = new THREE.PlaneGeometry(2.6, 2.0, 6, 4).rotateX(-Math.PI / 2 + 0.28)
      const ac = P(0, 2.1, 0)
      cloth.add(aw, M(ac.x, ac.y, ac.z, ry), S.awning, AWNINGS[i % AWNINGS.length], q => Math.max(0, ac.y + 0.1 - q.y) * 0.8)
      // crates and a barrel by it
      for (let k = 0; k < 2; k++) {
        const q = P(1.55 + k * 0.1, 0.24 + k * 0.48, -0.3 - k * 0.1)
        kit.add(block, M(q.x, q.y, q.z, ry + rnd() * 0.3, 0.5, 0.48, 0.5), S.wood, [0.55, 0.38, 0.24])
      }
      const bq = P(-1.6, 0.42, -0.2)
      kit.add(new THREE.CylinderGeometry(0.3, 0.27, 0.84, 12), M(bq.x, bq.y, bq.z), S.wood, [0.5, 0.33, 0.2])
      lamp(P(0, 1.95, -0.9), LANTERN, 1.4, 5, 0.45)
      kit.add(box, M(...P(0, 1.95, -0.9).toArray(), ry, 0.16, 0.22, 0.16), S.glow, [LANTERN.r * 4, LANTERN.g * 4, LANTERN.b * 4])
      discs.push({ x: cx, z: cz, r: 1.25, y0: y - 1, y1: y + 2.4 })
    }
    ;[-2.3, -0.4, 0.95, 2.55].forEach(stallAt)
    // lantern posts round the square, bunting from each to the well's roof
    const mtops: THREE.Vector3[] = []
    for (let k = 0; k < 4; k++) {
      const a = -1.6 + (k / 4) * Math.PI * 2 + 0.75, x = mx + Math.cos(a) * (mr + 0.7), z = mz + Math.sin(a) * (mr + 0.7)
      mtops.push(post(x, z, -a))
    }
    for (let k = 0; k < mtops.length; k++) bunting(mtops[k], V(mx, my + 3.2, mz), k + 2)
    // the band's tent: a sheet on four posts, lanterns at its corners, benches and stools and a table under it
    const { x: tx, z: tz, ry: tr } = TENT, ty = groundY(tx, 0, tz)
    const TP = (lx: number, ly: number, lz: number) => V(lx, ly, lz).applyAxisAngle(V(0, 1, 0), tr).add(V(tx, ty, tz))
    for (const [lx, lz] of [[-2.4, -1.8], [2.4, -1.8], [-2.4, 1.8], [2.4, 1.8]]) {
      const q = TP(lx, 1.35, lz)
      kit.add(box, M(q.x, q.y, q.z, tr, 0.14, 2.7, 0.14), S.wood, WOOD)
      discs.push({ x: q.x, z: q.z, r: 0.15, y0: ty - 1, y1: ty + 2.7 })
      const l = TP(lx * 0.92, 2.55, lz * 0.92)
      hangLantern(l.x, l.y, l.z)
    }
    const sheet = new THREE.PlaneGeometry(5.4, 4.2, 12, 9).rotateX(-Math.PI / 2)
    const sp = sheet.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < sp.count; i++) {
      const u = sp.getX(i) / 2.7, v = sp.getZ(i) / 2.1
      sp.setY(i, -0.45 * (1 - u * u) * (1 - v * v))
    }
    sheet.computeVertexNormals()
    const sc = TP(0, 2.75, 0)
    cloth.add(sheet, M(sc.x, sc.y, sc.z, tr), S.cloth, '#efe2c8', q => Math.max(0, sc.y - q.y) * 0.9)
    const tb = TP(0, 0.5, 0.2)
    kit.add(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 16), M(tb.x, tb.y + 0.25, tb.z), S.wood, WOOD)
    kit.add(new THREE.CylinderGeometry(0.1, 0.14, 0.72, 8), M(tb.x, tb.y - 0.1, tb.z), S.wood, WOOD)
    for (let k = 0; k < 3; k++) {
      const q = TP(-0.2 + k * 0.2, 0.86, 0.1 + (k % 2) * 0.2)
      kit.add(new THREE.CylinderGeometry(0.05, 0.045, 0.12, 8), M(q.x, q.y, q.z), S.plaster, [0.85, 0.78, 0.68])
    }
    for (const [lx, lz, a] of [[-1.3, 0.9, 0.4], [1.3, 0.9, -0.4], [0, -1.0, 0], [-1.5, -0.6, 1.2], [1.5, -0.5, -1.2]] as const) {
      const q = TP(lx, 0.22, lz)
      kit.add(new THREE.CylinderGeometry(0.22, 0.24, 0.44, 10), M(q.x, q.y, q.z, tr + a), S.wood, [0.5, 0.34, 0.22])
    }
    const bq = TP(0, 0.42, 1.55)
    kit.add(box, M(bq.x, bq.y, bq.z, tr, 2.2, 0.08, 0.4), S.wood, WOOD)
    discs.push({ x: tb.x, z: tb.z, r: 0.65, y0: ty - 1, y1: ty + 1 })
  }

  // ---- the mill: a tower of plaster on a stone foot, its cap of thatch, sails (their own mesh: they turn); haystacks;
  // a fence round the lavender
  const sails = new Kit()
  const hub = new THREE.Vector3()
  const hubYaw = Math.atan2(-WINDMILL.x, -WINDMILL.z) // (its sails face the village)
  {
    const { x: wx, z: wz, r: wr, h: wh } = WINDMILL, wy = groundY(wx, 0, wz)
    kit.add(new THREE.CylinderGeometry(wr * 0.72, wr, wh, 28, 4, true), M(wx, wy + wh / 2 - 0.2, wz), S.plaster, PLASTERS[1])
    kit.add(new THREE.CylinderGeometry(wr + 0.12, wr + 0.2, 1.1, 28, 1, true), M(wx, wy + 0.3, wz), S.stone, STONE2)
    kit.add(new THREE.TorusGeometry(wr * 0.74, 0.14, 6, 28), M(wx, wy + wh - 0.25, wz, 0, 1, 1, 1, Math.PI / 2), S.wood, WOOD)
    kit.add(new THREE.ConeGeometry(wr * 0.95, 2.6, 28, 3), M(wx, wy + wh + 1.0, wz), S.thatch, [0.66, 0.5, 0.3])
    // a door and windows up it, lamplit
    const face = Math.atan2(MILL.z - wz, MILL.x - wx) + 0.5
    const onTower = (a: number, y: number, r: number) => M(wx + Math.cos(a) * r, wy + y, wz + Math.sin(a) * r, Math.PI / 2 - a)
    kit.add(new THREE.ExtrudeGeometry(arch(1.0, 1.9, new THREE.Shape()), { depth: 0.12, bevelEnabled: false, curveSegments: 8 }), onTower(face, 0.0, wr - 0.02), S.wood, DOOR)
    for (const [a, y] of [[face + 1.6, 3.2], [face - 1.2, 5.6], [face + 0.3, 7.2]]) {
      const r = wr * (1 - 0.28 * (y / wh)) + 0.02
      kit.add(new THREE.CircleGeometry(0.32, 18), onTower(a, y, r), S.window, [WARM.r * 7, WARM.g * 7, WARM.b * 7])
      kit.add(new THREE.TorusGeometry(0.36, 0.06, 6, 18), onTower(a, y, r + 0.01), S.stone, STONE)
      glows.push({ p: V(wx + Math.cos(a) * (r + 0.1), wy + y, wz + Math.sin(a) * (r + 0.1)), color: WARM, size: 0.6 })
    }
    discs.push({ x: wx, z: wz, r: wr + 0.1, y0: wy - 1, y1: wy + wh + 2 })
    // the sails, about their hub (local: +z out of the cap, toward what they face)
    hub.set(wx + Math.sin(hubYaw) * (wr * 0.85), wy + wh + 0.4, wz + Math.cos(hubYaw) * (wr * 0.85))
    sails.add(new THREE.CylinderGeometry(0.3, 0.3, 0.6, 12).rotateX(Math.PI / 2), null, S.wood, WOOD)
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2, m = new THREE.Matrix4().makeRotationZ(a)
      sails.add(box, m.clone().multiply(M(0, 3.9, 0.25, 0, 0.16, 7.6, 0.16)), S.wood, WOOD)
      for (let j = 0; j < 7; j++) sails.add(box, m.clone().multiply(M(0.55, 1.3 + j * 0.95, 0.25, 0, 1.1, 0.06, 0.05)), S.wood, WOOD)
      sails.add(new THREE.PlaneGeometry(1.0, 6.2), m.clone().multiply(M(0.58, 4.4, 0.3)), S.cloth, '#efe4cc')
    }
    // haystacks by the field, and its fence
    for (const [hx, hz] of [[FIELD.x0 - 2.2, FIELD.z0 + 1], [FIELD.x0 - 2.6, FIELD.z1 - 1.5], [FIELD.x1 + 1.8, FIELD.z0 - 1.6], [FIELD.x0 + 4, FIELD.z0 - 2.4]]) {
      const y = groundY(hx, 0, hz), r = 0.9 + rnd() * 0.4
      kit.add(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(hx, y - 0.1, hz, 0, 1, 1.35, 1), S.thatch, [0.78, 0.62, 0.34])
      discs.push({ x: hx, z: hz, r: r + 0.1, y0: y - 1, y1: y + r * 1.3 })
    }
    const f0 = FIELD.x0 - 0.6, f1 = FIELD.x1 + 0.6, g0 = FIELD.z0 - 0.6, g1 = FIELD.z1 + 0.6
    fence([[f0 + 3, g0], [f1, g0], [f1, g1], [f0, g1], [f0, g0 + 3]])
  }

  // ---- the lookout: a lighthouse at the far edge, its lamp turning; benches facing the sun going down; a telescope
  const beacon = new THREE.Vector3(), tower = new THREE.Vector3()
  {
    const { x: lx, z: lz, r: lr, h: lh } = LIGHTHOUSE, ly = groundY(lx, 0, lz)
    const face = Math.atan2(LOOKOUT.z - lz, LOOKOUT.x - lx), th = Math.PI / 2 - face // (a cylinder's θ, at the door)
    const rAt = (y: number) => lr * (1 - 0.3 * (y / lh))
    for (let k = 0; k < 5; k++) {
      // (in bands, plaster and stone; the lowest open at the door; inside, plaster all the way up)
      const y0 = (k / 5) * lh, y1 = ((k + 1) / 5) * lh, r0 = rAt(y0), r1 = rAt(y1), g = k ? 0 : Math.asin(0.56 / r0)
      kit.add(new THREE.CylinderGeometry(r1, r0, y1 - y0, 28, 1, true, th + g, Math.PI * 2 - 2 * g), M(lx, ly + (y0 + y1) / 2, lz), k % 2 ? S.stone : S.plaster, k % 2 ? STONE2 : PLASTERS[2])
      const gi = k ? 0 : Math.asin(0.56 / (r0 - 0.18))
      kit.add(inward(new THREE.CylinderGeometry(r1 - 0.18, r0 - 0.18, y1 - y0, 28, 1, true, th + gi, Math.PI * 2 - 2 * gi)), M(lx, ly + (y0 + y1) / 2, lz), S.plaster + IN, [0.9, 0.85, 0.76])
      rings.push({ x: lx, z: lz, r: (r0 + r1) / 2 - 0.08, w: 0.12, gaps: k ? [] : [face], gap: 0.5, y0: ly + y0 - (k ? 0 : 0.5), top: ly + y1 })
      if (k === 0) {
        kit.add(new THREE.CylinderGeometry(r1, r1 + (r0 - r1) * 0.2, y1 - 2.05, 6, 1, true, th - g, 2 * g), M(lx, ly + (y1 + 2.05) / 2, lz), S.plaster, PLASTERS[2])
        kit.add(inward(new THREE.CylinderGeometry(r1 - 0.18, r1 - 0.18, y1 - 2.05, 6, 1, true, th - gi, 2 * gi)), M(lx, ly + (y1 + 2.05) / 2, lz), S.plaster + IN, [0.9, 0.85, 0.76])
      }
    }
    // (a stone floor; a column up the middle, the stair winding round it, each step a level)
    kit.add(new THREE.CircleGeometry(lr - 0.15, 28).rotateX(-Math.PI / 2), M(lx, ly + 0.04, lz), S.stone + IN, STONE2)
    kit.add(new THREE.CylinderGeometry(0.22, 0.26, lh, 12), M(lx, ly + lh / 2, lz), S.stone + IN, STONE)
    discs.push({ x: lx, z: lz, r: 0.3, y0: ly - 1, y1: ly + lh })
    const STEPS = 60, rise = (lh + 0.25) / STEPS, turn = (Math.PI * 2) / 14, a0 = face + 1.25
    let last = 0
    for (let k = 0; k < STEPS; k++) {
      const a = a0 + k * turn, y = ly + rise * (k + 1)
      kit.add(box, M(lx + Math.cos(a) * 0.82, y - 0.05, lz + Math.sin(a) * 0.82, -a, 1.14, 0.1, 0.46), S.wood + IN, k % 2 ? WOOD : [0.55, 0.36, 0.22])
      levels.push(disc(lx + Math.cos(a) * 0.82, lz + Math.sin(a) * 0.82, 0.42, y))
      last = a
    }
    rings.push({ x: lx, z: lz, r: 1.48, w: 0.08, gaps: [], gap: 0, y0: ly + 2.0, top: ly + lh - 0.15 })
    for (const [y, a] of [[3.2, face + 2.6], [6.6, face - 1.4], [10.2, face + 0.9]]) {
      // slit windows, lit; a lamp inside by each
      const rw = rAt(y)
      kit.add(new THREE.PlaneGeometry(0.32, 0.8), M(lx + Math.cos(a) * (rw + 0.02), ly + y, lz + Math.sin(a) * (rw + 0.02), Math.PI / 2 - a), S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
      kit.add(new THREE.PlaneGeometry(0.32, 0.8), M(lx + Math.cos(a) * (rw - 0.19), ly + y, lz + Math.sin(a) * (rw - 0.19), -Math.PI / 2 - a), S.pane + IN)
      lamp(V(lx + Math.cos(a + 0.5) * (rw - 0.6), ly + y + 0.4, lz + Math.sin(a + 0.5) * (rw - 0.6)), new THREE.Color(1.0, 0.7, 0.42), 1.2, 4.5, 0)
    }
    // the gallery at the top: a stone floor with a hatch where the stair comes up, a rail round it, the lamp in its
    // glass in the middle
    const hx = Math.cos(last - turn) * 0.85, hz = Math.sin(last - turn) * 0.85
    const cap = new THREE.Shape().absarc(0, 0, lr * 0.95, 0, Math.PI * 2, false)
    cap.holes.push(new THREE.Path().absarc(hx, -hz, 0.5, 0, Math.PI * 2, true))
    kit.add(new THREE.ExtrudeGeometry(cap, { depth: 0.3, bevelEnabled: false, curveSegments: 28 }).rotateX(-Math.PI / 2), M(lx, ly + lh - 0.05, lz), S.stone, STONE)
    levels.push(disc(lx, lz, lr * 0.93, ly + lh + 0.25))
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      kit.add(box, M(lx + Math.cos(a) * lr * 0.9, ly + lh + 0.6, lz + Math.sin(a) * lr * 0.9, -a, 0.05, 0.7, 0.05), S.iron)
    }
    kit.add(new THREE.TorusGeometry(lr * 0.9, 0.04, 4, 32), M(lx, ly + lh + 0.95, lz, 0, 1, 1, 1, Math.PI / 2), S.iron)
    rings.push({ x: lx, z: lz, r: lr * 0.9, w: 0.05, gaps: [], gap: 0, y0: ly + lh + 0.2, top: ly + lh + 1.05 })
    kit.add(new THREE.CylinderGeometry(0.42, 0.42, 1.2, 16), M(lx, ly + lh + 0.95, lz), S.glow, [7, 5.2, 3])
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2
      kit.add(box, M(lx + Math.cos(a) * 0.5, ly + lh + 0.95, lz + Math.sin(a) * 0.5, -a, 0.04, 1.25, 0.04), S.iron)
    }
    kit.add(new THREE.ConeGeometry(0.75, 0.7, 16), M(lx, ly + lh + 1.9, lz), S.iron)
    discs.push({ x: lx, z: lz, r: 0.6, y0: ly + lh, y1: ly + lh + 2.4 })
    beacon.set(lx, ly + lh + 0.95, lz)
    lamp(beacon.clone().setY(ly + lh + 2.6), new THREE.Color(1.0, 0.8, 0.5), 2.6, 16, 0)
    glows.push({ p: beacon.clone(), color: new THREE.Color(1.0, 0.8, 0.5), size: 2.4 })
    // its door, open
    kit.add(new THREE.ExtrudeGeometry(arch(1.0, 1.95, new THREE.Shape()), { depth: 0.08, bevelEnabled: false, curveSegments: 8 }).translate(0.5, 0, 0), M(lx + Math.cos(face) * (lr - 0.2) - Math.sin(face) * 0.5, ly + 0.02, lz + Math.sin(face) * (lr - 0.2) + Math.cos(face) * 0.5, Math.PI / 2 - face + 1.7), S.wood, DOOR)
    tower.set(lx, ly, lz)
    // benches along the west rim, looking out
    for (const [bx, bz] of [[-12, -4], [-13, 3], [-10, 10]]) {
      const x = LOOKOUT.x + bx, z = LOOKOUT.z + bz, y = groundY(x, 0, z), ry = Math.PI / 2 + Math.PI / 2
      kit.add(box, M(x, y + 0.45, z, ry, 1.6, 0.08, 0.42), S.wood, WOOD)
      kit.add(box, M(x + 0.2, y + 0.75, z, ry, 1.6, 0.36, 0.06), S.wood, WOOD)
      for (const e of [-0.65, 0.65]) kit.add(block, M(x, y + 0.2, z + e, ry, 0.16, 0.45, 0.4), S.stone, STONE2)
      discs.push({ x, z, r: 0.55, y0: y - 1, y1: y + 0.5 })
    }
    const tx = LOOKOUT.x - 9, tz = LOOKOUT.z - 9, ty = groundY(tx, 0, tz)
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2
      kit.add(box, M(tx + Math.cos(a) * 0.3, ty + 0.62, tz + Math.sin(a) * 0.3, -a, 0.04, 1.3, 0.04, 0, 0.25), S.wood, WOOD)
    }
    kit.add(new THREE.CylinderGeometry(0.07, 0.1, 1.1, 10), M(tx, ty + 1.35, tz, -0.6, 1, 1, 1, 1.25), S.iron)
    for (const [sx2, sz2] of [[-2, -9], [6, 8]]) stoneLantern(LOOKOUT.x + sx2, LOOKOUT.z + sz2, rnd() * 6)
  }
  // lantern posts along the ways to and through the hamlets
  for (const path of PATHS.slice(4, 14)) {
    let side = 1, run = 0
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len
      for (let s = 0; s < len; s += 0.5) {
        if ((run += 0.5) < 9) continue
        run = 0
        const x = ax + dx * s - dz * 1.9 * side, z = az + dz * s + dx * 1.9 * side
        if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 2 || Math.hypot(x - MARKET_SQ.x, z - MARKET_SQ.z) < MARKET_SQ.r + 4) continue
        if (!MAPPED.some(sl => inIsle(sl, x, z, 1.5)) || HOUSES.some(h => Math.hypot(x - h.x, z - h.z) < h.r + 1)) continue
        post(x, z, Math.atan2(dx * side, dz * side))
        side = -side
      }
    }
  }

  // ---- the lake's jetty: planks on posts out over the water, a lantern at its end; the boat tied up by it
  const boat = new Kit()
  const jy = POND.y + 0.4, jdx = JETTY.dx, jdz = JETTY.dz, jry = Math.atan2(-jdx, -jdz)
  {
    const J = (d: number, side: number) => V(JETTY.x + jdx * d - jdz * side, 0, JETTY.z + jdz * d + jdx * side)
    for (let d = 0; d < JETTY.len; d += 0.31) {
      const q = J(d, 0)
      kit.add(box, M(q.x, jy - 0.03 + (rnd() - 0.5) * 0.01, q.z, jry + (rnd() - 0.5) * 0.03, JETTY.half * 2 + 0.1, 0.06, 0.27), S.wood, rnd() < 0.5 ? [0.55, 0.38, 0.25] : [0.48, 0.33, 0.22])
    }
    for (const side of [-1, 1]) {
      const a = J(0, side * 0.6), b = J(JETTY.len, side * 0.6)
      kit.add(box, M((a.x + b.x) / 2, jy - 0.14, (a.z + b.z) / 2, jry + Math.PI / 2, JETTY.len, 0.14, 0.1), S.wood, WOOD)
      for (let d = 0.8; d <= JETTY.len; d += 1.7) {
        const q = J(d, side * (JETTY.half + 0.02)), by = groundY(q.x, 0, q.z)
        kit.add(new THREE.CylinderGeometry(0.09, 0.1, jy + 0.3 - by, 8), M(q.x, (jy + 0.3 + by) / 2, q.z), S.wood, WOOD)
      }
    }
    for (let d = 0.3; d < JETTY.len; d += 0.6) {
      const q = J(d, 0)
      levels.push(disc(q.x, q.z, 0.88, jy))
    }
    // (its lantern, on a pole at the end)
    const e = J(JETTY.len - 0.15, JETTY.half - 0.1)
    kit.add(box, M(e.x, jy + 1.15, e.z, jry, 0.14, 2.3, 0.14), S.wood, WOOD)
    kit.add(box, M(e.x - jdz * 0.25, jy + 2.25, e.z + jdx * 0.25, jry + Math.PI / 2, 0.08, 0.08, 0.6), S.wood, WOOD)
    hangLantern(e.x - jdz * 0.45, jy + 2.2, e.z + jdx * 0.45)
    discs.push({ x: e.x, z: e.z, r: 0.12, y0: jy - 1, y1: jy + 2.4 })
  }
  // the boat (its own mesh: isles.ts floats it, and rows it when you're in it)
  const boatAt = { x: JETTY.x + jdx * (JETTY.len - 1.6) + jdz * 1.75, z: JETTY.z + jdz * (JETTY.len - 1.6) - jdx * 1.75, h: Math.atan2(jdz, jdx) }
  {
    const PAINT = new THREE.Color('#3f74a8')
    boat.add(hullGeometry(), null, S.wood, PAINT)
    // (a rail of bare wood round the gunwale, thwarts across, the oars shipped)
    const hg = hullGeometry(), hp = hg.getAttribute('position')
    for (const j of [0, 12])
      for (let i = 0; i < 18; i++) {
        const a = V(hp.getX(i * 13 + j), hp.getY(i * 13 + j), hp.getZ(i * 13 + j)), b = V(hp.getX((i + 1) * 13 + j), hp.getY((i + 1) * 13 + j), hp.getZ((i + 1) * 13 + j))
        boat.add(box, new THREE.Matrix4().lookAt(a, b, V(0, 1, 0)).setPosition(a.clone().add(b).multiplyScalar(0.5)).multiply(M(0, 0, 0, 0, 0.07, 0.06, a.distanceTo(b) + 0.02)), S.wood, [0.62, 0.44, 0.28])
      }
    for (const [x, w] of [[-0.75, 0.95], [0.35, 1.15]]) boat.add(box, M(x, -0.12, 0, 0, 0.26, 0.05, w), S.wood, [0.6, 0.42, 0.27])
    boat.add(box, M(0, -0.38, 0, 0, 2.3, 0.04, 0.5), S.wood, [0.5, 0.35, 0.23])
    for (const sd of [-1, 1]) {
      boat.add(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6), M(-0.1, -0.06, sd * 0.36, 0, 1, 1, 1, 0, Math.PI / 2 + 0.06 * sd), S.wood, [0.66, 0.5, 0.32])
      boat.add(box, M(-1.15, -0.1, sd * 0.36, 0, 0.55, 0.03, 0.16), S.wood, [0.66, 0.5, 0.32])
    }
    boat.add(box, M(1.38, 0.32, 0, 0, 0.05, 0.5, 0.05), S.iron)
    boat.add(box, M(1.38, 0.5, 0, 0, 0.12, 0.16, 0.12), S.glow, [LANTERN.r * 4, LANTERN.g * 4, LANTERN.b * 4])
  }

  // ---- the fire, between the square and the lake: a ring of stones round a pit of embers, logs stacked in a cone in it
  // (its flames and sparks are life.ts's and isles.ts's), logs round it to sit on
  const fireAt = new THREE.Vector3()
  {
    const fy = groundY(FIRE.x, 0, FIRE.z)
    fireAt.set(FIRE.x, fy + 0.25, FIRE.z)
    for (let k = 0; k < 13; k++) {
      const a = (k / 13) * Math.PI * 2 + rnd() * 0.1
      kit.add(block, M(FIRE.x + Math.cos(a) * 1.05, fy + 0.08, FIRE.z + Math.sin(a) * 1.05, -a, 0.34 + rnd() * 0.1, 0.26 + rnd() * 0.08, 0.42), S.stone, STONE2)
    }
    kit.add(new THREE.CircleGeometry(0.92, 20).rotateX(-Math.PI / 2), M(FIRE.x, fy + 0.04, FIRE.z), S.glow, [2.2, 0.7, 0.16])
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3
      kit.add(new THREE.CylinderGeometry(0.06, 0.085, 1.15, 7), M(FIRE.x + Math.cos(a) * 0.32, fy + 0.42, FIRE.z + Math.sin(a) * 0.32, -a, 1, 1, 1, 0, 0.5), S.bark, [0.3, 0.2, 0.13])
    }
    glows.push({ p: fireAt.clone().setY(fy + 0.9), color: new THREE.Color(1.0, 0.5, 0.18), size: 3.2 })
    discs.push({ x: FIRE.x, z: FIRE.z, r: 1.25, y0: fy - 1, y1: fy + 1.2 })
    // (seats: four logs, clear of the way in from the north)
    for (let k = 0; k < 4; k++) {
      const a = -Math.PI / 2 + 0.95 + k * 1.45, r = 2.45, x = FIRE.x + Math.cos(a) * r, z = FIRE.z + Math.sin(a) * r, y = groundY(x, 0, z)
      kit.add(new THREE.CylinderGeometry(0.22, 0.24, 1.7, 10), M(x, y + 0.2, z, -a - Math.PI / 2, 1, 1, 1, 0, Math.PI / 2), S.bark, [0.42, 0.3, 0.2])
      for (const e of [-0.55, 0, 0.55]) discs.push({ x: x - Math.sin(a) * e, z: z + Math.cos(a) * e, r: 0.3, y0: y - 1, y1: y + 0.42 })
    }
  }
  // a koi out of the water: one, its own mesh, shown when one leaps or is caught (isles.ts)
  const koi = new Kit()
  {
    koi.add(new THREE.SphereGeometry(1, 18, 10), M(0, 0, 0, 0, 0.3, 0.085, 0.075), S.koi, [0.3, 0, 0])
    koi.add(new THREE.ConeGeometry(0.11, 0.2, 4).rotateZ(Math.PI / 2), M(-0.36, 0, 0, 0, 1, 1, 0.18), S.koi, [0.9, 0, 0])
    koi.add(new THREE.ConeGeometry(0.06, 0.16, 3).rotateZ(-0.3), M(0.02, 0.08, 0, 0, 1, 1, 0.12), S.koi, [0.6, 0, 0])
    for (const sd of [-1, 1]) koi.add(new THREE.ConeGeometry(0.04, 0.1, 3), M(0.1, -0.04, sd * 0.07, 0, 1, 1, 0.3, 0.6 * sd, 2.4), S.koi, [0.5, 0, 0])
  }

  // ---- the Grove: the great tree (its leaves and blossoms are flora's: `crown`), lanterns hung in it, a swing from a
  // bough; round it a ring of standing stones, each with a rune alight; mushrooms that glow among its roots
  const RUNE = new THREE.Color(0.35, 0.95, 1.0)
  {
    const { x: gx, z: gz, r: gr } = BIGTREE, gy = groundY(gx, 0, gz) - 0.4, BARK: [number, number, number] = [0.42, 0.31, 0.27]
    const trunk = new THREE.CatmullRomCurve3([V(gx, gy, gz), V(gx + 0.6, gy + 4, gz - 0.3), V(gx - 0.3, gy + 8.5, gz + 0.4)])
    kit.add(taper(trunk, gr * 1.3, gr * 0.62, 10, 16), null, S.bark, BARK)
    const R = rng(91)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + R() * 0.4, out = 8 + R() * 4, up = 2.5 + R() * 4
      const c = V(gx + Math.cos(a) * out, gy + 9 + up, gz + Math.sin(a) * out)
      const bough = new THREE.CatmullRomCurve3([V(gx - 0.2, gy + 7.4, gz + 0.3), V(gx + Math.cos(a) * out * 0.45, gy + 9 + up * 0.55, gz + Math.sin(a) * out * 0.45), c])
      kit.add(taper(bough, 0.8, 0.2, 10, 8), null, S.bark, BARK)
      crown.push({ c, r: 4.3 + R() * 1.5 })
      crown.push({ c: c.clone().add(V(0, 0.5, 0)), r: 4.5, kind: 5, share: 0.25 })
      const m = bough.getPoint(0.62)
      if (i % 2 === 0) {
        kit.add(box, M(m.x, m.y - 0.6, m.z, 0, 0.03, 1.2, 0.03), S.iron)
        hangLantern(m.x, m.y - 1.1, m.z)
      } else if (i === 3) {
        // the swing: two ropes from the bough to a seat at knee height
        const sy = groundY(m.x, 0, m.z) + 0.55, along = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.32)
        for (const sd of [-1, 1]) kit.add(box, M(m.x + along.x * sd, (m.y + sy) / 2, m.z + along.z * sd, 0, 0.03, m.y - sy, 0.03), S.wood, [0.75, 0.62, 0.45])
        kit.add(box, M(m.x, sy, m.z, -a, 0.28, 0.05, 0.8), S.wood, WOOD)
      }
    }
    crown.push({ c: V(gx, gy + 16, gz), r: 6.2 })
    crown.push({ c: V(gx, gy + 16.6, gz), r: 6.2, kind: 5, share: 0.2 })
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.2, len = 4 + R() * 3, root = new THREE.CatmullRomCurve3([V(gx, gy + 2.2, gz), V(gx + Math.cos(a) * 2.2, gy + 0.8, gz + Math.sin(a) * 2.2), V(gx + Math.cos(a) * len, gy + 0.1, gz + Math.sin(a) * len)])
      kit.add(taper(root, 0.75, 0.15, 8, 8), null, S.bark, BARK)
    }
    discs.push({ x: gx, z: gz, r: gr * 1.25, y0: gy - 1, y1: gy + 9 })
    // the stones, each facing the tree, a rune on that face
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.2, x = gx + Math.cos(a) * 10, z = gz + Math.sin(a) * 10, y = groundY(x, 0, z), hh = 2.4 + R() * 1.3
      const ry = Math.atan2(-Math.cos(a), -Math.sin(a)), lean = (R() - 0.5) * 0.1
      const base = M(x, y - 0.25, z, ry, 1, 1, 1, lean)
      kit.add(block, base.clone().multiply(M(0, hh / 2, 0, 0, 0.95, hh, 0.55)), S.stone, k % 2 ? STONE : STONE2)
      const rc: [number, number, number] = [RUNE.r * 5, RUNE.g * 5, RUNE.b * 5], ry0 = hh * 0.62
      const stroke = (u: number, v: number, w: number, h2: number, rz: number) => kit.add(box, base.clone().multiply(M(u, ry0 + v, 0.285, 0, w, h2, 0.02, 0, rz)), S.glow, rc)
      stroke(0, 0, 0.07, 0.75, 0)
      if (k % 3 === 0) stroke(0, 0.1, 0.5, 0.07, 0)
      if (k % 3 === 1) stroke(0, 0, 0.07, 0.6, 0.8), stroke(0, 0, 0.07, 0.6, -0.8)
      if (k % 3 === 2) stroke(-0.12, 0.18, 0.07, 0.35, 0.6), stroke(0.12, 0.18, 0.07, 0.35, -0.6), stroke(0, -0.2, 0.36, 0.06, 0)
      glows.push({ p: new THREE.Vector3(0, ry0, 0.4).applyMatrix4(base), color: RUNE, size: 1.1 })
      discs.push({ x, z, r: 0.6, y0: y - 1, y1: y + hh })
    }
    // mushrooms, in clusters, their caps alight
    const CAPS = [new THREE.Color(0.3, 0.9, 1.0), new THREE.Color(0.75, 0.45, 1.0), new THREE.Color(1.0, 0.55, 0.75)]
    for (let c = 0; c < 9; c++) {
      const a = R() * Math.PI * 2, d = 3.5 + R() * 9, cx = gx + Math.cos(a) * d, cz = gz + Math.sin(a) * d, col = CAPS[c % 3]
      for (let i = 0; i < 5; i++) {
        const x = cx + (R() - 0.5) * 1.2, z = cz + (R() - 0.5) * 1.2, y = groundY(x, 0, z), sz = 0.1 + R() * 0.16
        kit.add(new THREE.CylinderGeometry(sz * 0.25, sz * 0.32, sz * 1.6, 6), M(x, y + sz * 0.8, z), S.plaster, [0.9, 0.86, 0.78])
        kit.add(new THREE.SphereGeometry(sz, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), M(x, y + sz * 1.5, z, 0, 1, 0.6, 1), S.glow, [col.r * 3, col.g * 3, col.b * 3])
      }
      glows.push({ p: V(cx, groundY(cx, 0, cz) + 0.35, cz), color: col, size: 1.0 })
    }
  }

  // ---- the Observatory: a stone drum, its dome copper gone green with a slit, the telescope out through it; an
  // armillary sphere on a plinth (its rings their own meshes: isles.ts turns them); benches to lie back on; crystals
  const orrery = [new Kit(), new Kit(), new Kit()], orreryAt = new THREE.Vector3(), scopeEye = new THREE.Vector3()
  {
    const { x: ox, z: oz, r: orr } = SCOPE, oy = groundY(ox, 0, oz), BRASS: [number, number, number] = [0.85, 0.64, 0.3]
    // (its frame: the door at local +x, toward the sphere)
    const door = Math.atan2(ORRERY.z - oz, ORRERY.x - ox), base = M(ox, oy, oz, -door)
    const L = (m: THREE.Matrix4) => base.clone().multiply(m)
    const dw = 1.2, dh = 2.2, gap = Math.asin((dw / 2 + 0.02) / orr), gin = Math.asin((dw / 2 + 0.02) / (orr - 0.15))
    // the drum, its doorway open; inside, plaster; the lip; the dome, copper gone green, a slit in it to the planet
    kit.add(new THREE.CylinderGeometry(orr, orr + 0.15, 4.3, 44, 2, true, Math.PI / 2 + gap, Math.PI * 2 - 2 * gap), L(M(0, 2.0, 0)), S.stone, STONE)
    kit.add(new THREE.CylinderGeometry(orr, orr + 0.05, 4.15 - dh, 6, 1, true, Math.PI / 2 - gap, 2 * gap), L(M(0, (4.15 + dh) / 2, 0)), S.stone, STONE)
    const inner = (g: THREE.BufferGeometry, m: THREE.Matrix4, surf = S.plaster + IN, col: [number, number, number] = [0.86, 0.8, 0.7]) => kit.add(inward(g), L(m), surf, col)
    inner(new THREE.CylinderGeometry(orr - 0.15, orr - 0.15, 4.3, 44, 2, true, Math.PI / 2 + gin, Math.PI * 2 - 2 * gin), M(0, 2.0, 0))
    inner(new THREE.CylinderGeometry(orr - 0.15, orr - 0.15, 4.15 - dh, 6, 1, true, Math.PI / 2 - gin, 2 * gin), M(0, (4.15 + dh) / 2, 0))
    for (const sd of [-1, 1]) kit.add(box, L(M(orr - 0.07, dh / 2, sd * (dw / 2 + 0.03), 0, 0.16, dh, 0.04)), S.stone, STONE)
    kit.add(new THREE.TorusGeometry(orr + 0.06, 0.2, 6, 44), M(ox, oy + 4.15, oz, 0, 1, 1, 1, Math.PI / 2), S.stone, STONE2)
    kit.add(new THREE.SphereGeometry(orr + 0.05, 44, 14, 0, Math.PI * 2, 0, Math.PI / 2), M(ox, oy + 4.15, oz), S.plaster, [0.38, 0.62, 0.55])
    // (inside the dome: a chart of the sky, its stars in gold; the floor, boards; a rug)
    inner(new THREE.SphereGeometry(orr - 0.12, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2), M(0, 4.1, 0), S.chart + IN, [0.05, 0.07, 0.18])
    kit.add(new THREE.CylinderGeometry(orr - 0.12, orr - 0.12, 0.08, 40), L(M(0, 0.04, 0)), S.floor + IN, [0.5, 0.33, 0.22])
    kit.add(new THREE.CircleGeometry(1.6, 32).rotateX(-Math.PI / 2), L(M(-0.6, 0.09, 0.4)), S.rug + IN, [0.25, 0.3, 0.6])
    const sa = Math.atan2(PLANET.z, PLANET.x) // (the slit, and the telescope, turned to the planet)
    for (let k = 0; k < 9; k++) {
      const e = (k / 9) * (Math.PI / 2), rr = orr + 0.08
      kit.add(box, M(ox + Math.cos(sa) * Math.cos(e) * rr, oy + 4.15 + Math.sin(e) * rr, oz + Math.sin(sa) * Math.cos(e) * rr, -sa, 0.05, 0.75, 0.9, 0, e - Math.PI / 2), S.iron)
    }
    // the telescope: on a pier in the middle, its tube up through the slit; the eyepiece at the low end, a step to it
    const pivot = V(ox, oy + 2.6, oz), te = 0.75, td = V(Math.cos(sa) * Math.cos(te), Math.sin(te), Math.sin(sa) * Math.cos(te))
    const tq = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), td)
    kit.add(new THREE.CylinderGeometry(0.22, 0.34, 2.5, 12), M(ox, oy + 1.25, oz), S.stone, STONE2)
    kit.add(new THREE.SphereGeometry(0.3, 14, 10), M(pivot.x, pivot.y, pivot.z), S.plaster, BRASS)
    const tc = pivot.clone().addScaledVector(td, 2.15)
    kit.add(new THREE.CylinderGeometry(0.42, 0.3, 6.1, 18), new THREE.Matrix4().compose(tc, tq, V(1, 1, 1)), S.plaster, BRASS)
    for (const f of [-2.9, -1.2, 1.4, 3.0]) kit.add(new THREE.TorusGeometry(0.36 + f * 0.012, 0.05, 6, 18), new THREE.Matrix4().compose(tc.clone().addScaledVector(td, f), tq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2)), V(1, 1, 1)), S.plaster, [0.5, 0.36, 0.16])
    const eye = pivot.clone().addScaledVector(td, -0.95)
    kit.add(new THREE.CylinderGeometry(0.06, 0.08, 0.35, 10), M(eye.x - Math.cos(sa) * 0.1, eye.y - 0.12, eye.z - Math.sin(sa) * 0.1, 0, 1, 1, 1, 0, 0), S.iron)
    scopeEye.set(eye.x - Math.cos(sa) * 0.45, oy, eye.z - Math.sin(sa) * 0.45)
    kit.add(block, M(scopeEye.x, oy + 0.12, scopeEye.z, -sa, 0.7, 0.22, 0.9), S.wood, WOOD)
    discs.push({ x: ox, z: oz, r: 0.36, y0: oy - 1, y1: oy + 3 })
    // a desk under the windows, charts on it, a lamp; a globe of the planet; a shelf of books; a stool
    const at = (a: number, r: number) => [ox + Math.cos(door + a) * r, oz + Math.sin(door + a) * r] as const
    {
      const [x, z] = at(Math.PI * 0.75, orr - 0.75), ry = -(door + Math.PI * 0.75)
      kit.add(box, M(x, oy + 0.78, z, ry, 0.75, 0.06, 1.6), S.wood + IN, WOOD)
      for (const [a, b] of [[-0.3, -0.7], [-0.3, 0.7], [0.3, -0.7], [0.3, 0.7]]) kit.add(box, M(x + Math.cos(-ry) * a - Math.sin(-ry) * b, oy + 0.39, z + Math.sin(-ry) * a + Math.cos(-ry) * b, ry, 0.06, 0.78, 0.06), S.wood + IN, WOOD)
      kit.add(new THREE.PlaneGeometry(0.5, 0.7).rotateX(-Math.PI / 2), M(x, oy + 0.815, z, ry + 0.2), S.chart + IN, [0.12, 0.14, 0.3])
      kit.add(new THREE.PlaneGeometry(0.45, 0.6).rotateX(-Math.PI / 2), M(x - Math.cos(-ry) * 0.05, oy + 0.82, z - Math.sin(-ry) * 0.05 + 0.4, ry - 0.3), S.cloth + IN, [0.9, 0.84, 0.68])
      kit.add(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 6), M(x, oy + 1.03, z - 0.55, ry), S.iron)
      kit.add(new THREE.SphereGeometry(0.1, 10, 8), M(x, oy + 1.28, z - 0.55, ry), S.glow, [4.2, 2.9, 1.5])
      lamp(V(x, oy + 1.4, z - 0.55), new THREE.Color(1.0, 0.72, 0.42), 1.4, 6, 0.5)
      discs.push({ x, z, r: 0.75, y0: oy - 1, y1: oy + 0.85 })
      const [sx, sz] = at(Math.PI * 0.75, orr - 1.65)
      kit.add(new THREE.CylinderGeometry(0.22, 0.2, 0.05, 14), M(sx, oy + 0.5, sz), S.wood + IN, WOOD)
      kit.add(new THREE.CylinderGeometry(0.03, 0.04, 0.5, 6), M(sx, oy + 0.25, sz), S.wood + IN, WOOD)
    }
    {
      const [x, z] = at(-Math.PI * 0.62, orr - 0.9)
      kit.add(new THREE.CylinderGeometry(0.04, 0.12, 1.0, 8), M(x, oy + 0.5, z), S.wood + IN, WOOD)
      kit.add(new THREE.TorusGeometry(0.42, 0.025, 6, 32), M(x, oy + 1.4, z, 0.4, 1, 1, 1, 0, 0.4), S.plaster + IN, BRASS)
      kit.add(new THREE.SphereGeometry(0.38, 24, 16), M(x, oy + 1.4, z, 0, 1, 1, 1, 0, 0.4), S.plaster + IN, [0.75, 0.6, 0.85])
      kit.add(new THREE.TorusGeometry(0.62, 0.05, 4, 32), M(x, oy + 1.4, z, 0, 1, 1, 0.12, Math.PI / 2 - 0.3, 0.3), S.plaster + IN, [0.85, 0.75, 0.7])
      discs.push({ x, z, r: 0.5, y0: oy - 1, y1: oy + 1.9 })
    }
    {
      const a = -Math.PI * 0.92, ry = -(door + a)
      const [x, z] = at(a, orr - 0.45)
      kit.add(box, M(x, oy + 1.1, z, ry, 0.4, 2.2, 1.7), S.wood + IN, WOOD)
      for (let shelf = 0; shelf < 4; shelf++)
        for (let b = 0; b < 11; b++) {
          const off = -0.7 + b * 0.13 + rnd() * 0.02, h = 0.26 + rnd() * 0.1
          kit.add(box, M(x - Math.cos(-ry) * 0.22 - Math.sin(-ry) * off, oy + 0.32 + shelf * 0.5 + h / 2, z - Math.sin(-ry) * 0.22 + Math.cos(-ry) * off, ry, 0.22, h, 0.1), S.wood + IN, BOOKS[Math.floor(rnd() * BOOKS.length)])
        }
      discs.push({ x, z, r: 0.6, y0: oy - 1, y1: oy + 2.3 })
    }
    // its lamp: hung over the room
    lamp(V(ox, oy + 3.4, oz), new THREE.Color(1.0, 0.7, 0.42), 1.2, 7, 0)
    // the door, open (swung in on its hinge), in a stone arch
    kit.add(new THREE.ExtrudeGeometry(arch(dw, dh, new THREE.Shape()), { depth: 0.08, bevelEnabled: false, curveSegments: 10 }).translate(dw / 2, 0, 0), L(M(orr - 0.2, 0.02, dw / 2, Math.PI / 2 + 1.75)), S.wood, DOOR)
    const frame = arch(dw + 0.46, dh + 0.26, new THREE.Shape())
    frame.holes.push(arch(dw, dh, new THREE.Path()))
    kit.add(new THREE.ExtrudeGeometry(frame, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1, curveSegments: 12 }), L(M(orr + 0.05, -0.05, 0, Math.PI / 2)), S.stone, STONE2)
    for (let k = 0; k < 8; k++) {
      const a = door + 0.6 + (k / 8) * Math.PI * 1.7, y = 2.6
      kit.add(new THREE.CircleGeometry(0.32, 18), M(ox + Math.cos(a) * (orr + 0.1), oy + y, oz + Math.sin(a) * (orr + 0.1), Math.PI / 2 - a), S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
      kit.add(new THREE.CircleGeometry(0.32, 18), M(ox + Math.cos(a) * (orr - 0.17), oy + y, oz + Math.sin(a) * (orr - 0.17), Math.PI / 2 - a + Math.PI), S.pane + IN)
      glows.push({ p: V(ox + Math.cos(a) * (orr + 0.25), oy + y, oz + Math.sin(a) * (orr + 0.25)), color: WARM, size: 0.6 })
    }
    post(ox + Math.cos(door + 0.35) * (orr + 1.2), oz + Math.sin(door + 0.35) * (orr + 1.2), -door)
    rings.push({ x: ox, z: oz, r: orr - 0.08, w: 0.22, gaps: [door], gap: dw / 2 - 0.08, y0: oy - 0.5, top: oy + 4.2 })
    ceils.push(disc(ox, oz, orr - 0.2, oy + 7.2))
    // the sphere
    const { x: px, z: pz } = ORRERY, py = groundY(px, 0, pz)
    kit.add(new THREE.CylinderGeometry(2.4, 2.65, 0.3, 36), M(px, py + 0.1, pz), S.stone, STONE2)
    kit.add(block, M(px, py + 0.85, pz, 0.4, 1.1, 1.3, 1.1), S.stone, STONE)
    kit.add(new THREE.CylinderGeometry(0.06, 0.08, 1.6, 8), M(px, py + 2.2, pz), S.iron)
    orreryAt.set(px, py + 3.4, pz)
    kit.add(new THREE.SphereGeometry(0.42, 20, 14), M(px, py + 3.4, pz), S.glow, [4.6, 3.3, 1.5])
    lamp(orreryAt.clone(), new THREE.Color(1.0, 0.75, 0.42), 1.8, 9, 1.8)
    orrery[0].add(new THREE.TorusGeometry(2.0, 0.07, 8, 72), null, S.plaster, BRASS)
    orrery[1].add(new THREE.TorusGeometry(1.65, 0.06, 8, 64), M(0, 0, 0, 0, 1, 1, 1, Math.PI / 2), S.plaster, BRASS)
    orrery[2].add(new THREE.TorusGeometry(1.3, 0.05, 8, 64), M(0, 0, 0, 0, 1, 1, 1, Math.PI / 2, 0.5), S.plaster, BRASS)
    orrery[0].add(new THREE.SphereGeometry(0.2, 14, 10), M(2.0, 0, 0), S.plaster, [0.4, 0.55, 0.95])
    orrery[1].add(new THREE.SphereGeometry(0.15, 14, 10), M(0, 1.65, 0), S.plaster, [0.9, 0.45, 0.3])
    orrery[2].add(new THREE.SphereGeometry(0.24, 14, 10), M(1.3, 0, 0), S.plaster, [0.85, 0.75, 0.55])
    orrery[2].add(new THREE.TorusGeometry(0.38, 0.03, 4, 24), M(1.3, 0, 0, 0, 1, 1, 1, 1.2), S.plaster, BRASS)
    discs.push({ x: px, z: pz, r: 1.0, y0: py - 1, y1: py + 5.5 })
    // benches round it, tipped back to look up
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.6, x = px + Math.cos(a) * 4.6, z = pz + Math.sin(a) * 4.6, y = groundY(x, 0, z)
      kit.add(box, M(x, y + 0.42, z, -a, 0.5, 0.08, 1.7, 0, -0.12), S.wood, WOOD)
      kit.add(box, M(x + Math.cos(a) * 0.32, y + 0.8, z + Math.sin(a) * 0.32, -a, 0.08, 0.62, 1.7, 0, -0.5), S.wood, WOOD)
      for (const e of [-0.65, 0.65]) kit.add(block, M(x - Math.sin(a) * e, y + 0.2, z + Math.cos(a) * e, -a, 0.42, 0.42, 0.16), S.stone, STONE2)
      discs.push({ x, z, r: 0.6, y0: y - 1, y1: y + 0.5 })
    }
    // crystals, growing out of the edge
    const R = rng(77), CRYSTAL = new THREE.Color(0.75, 0.45, 1.0)
    for (const [cx, cz] of [[-14, -6], [12, 12]]) {
      const x0 = STARS.x + cx, z0 = STARS.z + cz, y0 = groundY(x0, 0, z0)
      for (let i = 0; i < 9; i++) {
        const hh = 0.8 + R() * 2.4, x = x0 + (R() - 0.5) * 1.8, z = z0 + (R() - 0.5) * 1.8
        kit.add(new THREE.OctahedronGeometry(1, 0), M(x, y0 + hh * 0.35, z, R() * 3, 0.22 + hh * 0.08, hh * 0.6, 0.22 + hh * 0.08, (R() - 0.5) * 0.7, (R() - 0.5) * 0.7), S.crystal, [CRYSTAL.r * 1.6, CRYSTAL.g * 1.6, CRYSTAL.b * 1.6])
      }
      glows.push({ p: V(x0, y0 + 1.2, z0), color: CRYSTAL, size: 2.2 })
      discs.push({ x: x0, z: z0, r: 1.3, y0: y0 - 1, y1: y0 + 3 })
    }
  }

  // ---- the ruins on the far isles: an arch on one; on the highest, a ring of columns round a gate, a light over it (walk
  // through the gate and it takes you somewhere: isles.ts); its stones solid, its round floor stood on
  const beams: THREE.Vector3[] = []
  for (const s of FAR) {
    if (!s.ruin) continue
    const y = s.y + 0.5
    if (s.ruin === 'arch') {
      kit.add(block, M(s.x - 6, y + 6, s.z, 0.3, 2.4, 13, 2.4), S.stone, STONE)
      kit.add(block, M(s.x + 6, y + 4.5, s.z, 0.3, 2.4, 9.5, 2.4), S.stone, STONE2)
      kit.add(new THREE.TorusGeometry(6, 1.2, 8, 20, Math.PI * 0.62), M(s.x, y + 12, s.z, 0.3, 1, 1, 1, 0, 0.55), S.stone, STONE)
      for (let i = 0; i < 5; i++) kit.add(block, M(s.x + 3 + i * 1.7, y + 0.6, s.z + 4 - i, rnd() * 3, 2, 1.4, 1.6), S.stone, STONE2)
    } else {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, h = i % 3 === 1 ? 7 + rnd() * 3 : 15 + rnd() * 3
        kit.add(new THREE.CylinderGeometry(1.1, 1.3, h, 12), M(s.x + Math.cos(a) * 16, y + h / 2, s.z + Math.sin(a) * 16), S.stone, STONE)
        discs.push({ x: s.x + Math.cos(a) * 16, z: s.z + Math.sin(a) * 16, r: 1.3, y0: y - 1, y1: y + h })
      }
      for (const sd of [-1, 1]) discs.push({ x: s.x + sd * 4.5, z: s.z, r: 1.4, y0: y - 1, y1: y + 18 })
      levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: s.x, cz: s.z, r: 7, y: y + 0.9, gx: 0, gz: 0 })
      kit.add(block, M(s.x - 4.5, y + 9, s.z, 0, 2.6, 18, 2.6), S.stone, STONE)
      kit.add(block, M(s.x + 4.5, y + 9, s.z, 0, 2.6, 18, 2.6), S.stone, STONE)
      kit.add(new THREE.TorusGeometry(4.5, 1.3, 8, 20, Math.PI), M(s.x, y + 18, s.z), S.stone, STONE)
      kit.add(new THREE.CylinderGeometry(7, 7.5, 1.2, 32), M(s.x, y + 0.3, s.z), S.stone, STONE2)
      kit.add(new THREE.OctahedronGeometry(1.4, 0), M(s.x, y + 20.2, s.z, 0.5, 0.6, 1.0, 0.6), S.glow, [9, 7, 4.4])
      beams.push(V(s.x, y + 20.2, s.z))
    }
  }

  // ---- Frostpeak and Haven (regions.ts), with the same tools
  const far = buildRegions({ into, kit: () => kit, cloth: () => cloth, lamp, glows, levels, rings, ceils, crown, bushes, chimneys, boxBeds, padFlowers, post, stoneLantern, hangLantern, bunting, wall, fence, pebbles, rnd })

  return { kits, cloths, sails, boat, boatAt, koi, fireAt, scopeEye, orrery, orreryAt, hub, hubYaw, beacon, tower, rings, ceils, lamps, glows, levels, roofSpots, roofMoss, vines, bushes, boxBeds, crown, beams, padFlowers, chimneys, ...far }
}
export type Tools = {
  into: (x: number, z: number) => void
  kit: () => Kit
  cloth: () => Kit
  lamp: (p: THREE.Vector3, color: THREE.Color, intensity: number, reach: number, halo?: number) => void
  glows: Glow[]
  levels: Level[]
  rings: Ring[]
  ceils: Level[]
  crown: { c: THREE.Vector3; r: number; kind?: number; share?: number }[]
  bushes: THREE.Vector3[]
  chimneys: THREE.Vector3[]
  boxBeds: THREE.Vector3[]
  padFlowers: THREE.Vector3[]
  post: (x: number, z: number, ry: number) => THREE.Vector3
  stoneLantern: (x: number, z: number, ry: number) => void
  hangLantern: (x: number, y: number, z: number) => void
  bunting: (a: THREE.Vector3, b: THREE.Vector3, k: number, n?: number) => void
  wall: (pts: [number, number][], h?: number) => void
  fence: (pts: [number, number][], h?: number) => void
  pebbles: THREE.BufferGeometry[]
  rnd: () => number
}
