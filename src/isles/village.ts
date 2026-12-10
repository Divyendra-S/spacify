import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Level } from '../people/walker'
import { Kit, S } from './land'
import { FAR, HOUSES, PATHS, PLAZA, POND, SHRINE, TREE, discs, groundY, mainTop, noise, rng, type House } from './shape'

// The village on the main isle (AGENTS.md "The Isles"): round houses of cream plaster, dug into the hillsides, under
// domes of turf with a lip of moss, their doors arched in stone and their round windows lamplit; stepping stones
// between them; a shrine in the square with a star in it; lantern posts with bunting strung between; low walls of
// big rounded stones; the old tree's trunk (its leaves are flora.ts's); and the ruins on the far isles. All of it is
// merged into two meshes (solid, and cloth seen from both sides) built once at load.

export type LampSpot = { p: THREE.Vector3; color: THREE.Color; intensity: number; reach: number }
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const M = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(V(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), V(sx, sy, sz))

const WARM = new THREE.Color(1.0, 0.6, 0.28)
const LANTERN = new THREE.Color(1.0, 0.68, 0.36)
const STONE = new THREE.Color('#b6aebf')
const STONE2 = new THREE.Color('#a49bb0')
const WOOD = new THREE.Color('#7a4c30')
const DOOR = new THREE.Color('#6a3a26')
const PLASTERS = ['#f1e4ce', '#ecdcc2', '#f3e8da', '#efdcc8'].map(c => new THREE.Color(c))
const BANNERS = ['#3e4fa0', '#5b4aa6', '#7a4aa0', '#3d6aa8'].map(c => new THREE.Color(c))
const FLAGS = ['#f4ead2', '#9b88d8', '#e59ab4', '#e8c069', '#8fb4e6'].map(c => new THREE.Color(c))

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

export function buildVillage() {
  const kit = new Kit(), cloth = new Kit()
  const lamps: LampSpot[] = []
  const levels: Level[] = []
  const rnd = rng(42)
  const roofSpots: { p: THREE.Vector3; n: THREE.Vector3 }[] = [] // for flowers on the roofs
  const vines: { p: THREE.Vector3; out: THREE.Vector3; len: number }[] = [] // where ivy hangs from
  const bushes: THREE.Vector3[] = []
  const boxBeds: THREE.Vector3[] = [] // window boxes, for flowers
  const lamp = (p: THREE.Vector3, color: THREE.Color, intensity: number, reach: number) => lamps.push({ p, color, intensity, reach })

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
    kit.add(box, M(x, y - 0.53, z, 0, 0.17, 0.36, 0.17), S.glow, [LANTERN.r * 9, LANTERN.g * 9, LANTERN.b * 9])
    lamp(V(x, y - 0.53, z), LANTERN, 3.2, 9)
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
      kit.add(new THREE.OctahedronGeometry(0.12, 0), M(x + c * 0.2, y + 0.62, z - s * 0.2, a, 0.18, 1.25, 0.9), S.glow, [9, 6.4, 3.4])
    }
    lamp(V(x, y + 0.62, z), LANTERN, 1.6, 5)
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

  // ---- the houses
  for (const h of HOUSES) houseAt(h)
  function houseAt(h: House) {
    const r = rng(h.seed * 977)
    const base = new THREE.Matrix4().compose(V(h.x, h.y, h.z), _q.setFromAxisAngle(V(0, 1, 0), -h.face), V(1, 1, 1))
    const L = (m: THREE.Matrix4) => base.clone().multiply(m)
    const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(base)
    // on the wall at angle a from the door (local +x), height y, out off it by `off`: a part facing out
    const onWall = (a: number, y: number, off = 0) => M(Math.cos(a) * (h.r + off), y, Math.sin(a) * (h.r + off), Math.PI / 2 - a)
    const W = h.wall, R = h.r, rr = R + 0.45, roofH = R * 0.62
    kit.add(new THREE.CylinderGeometry(R, R * 1.03, W + 0.6, 48, 3, true), L(M(0, W / 2 - 0.3, 0)), S.plaster, PLASTERS[h.seed % PLASTERS.length])
    kit.add(new THREE.CylinderGeometry(R + 0.07, R + 0.12, 0.55, 48, 1, true), L(M(0, 0.0, 0)), S.stone, STONE2)
    // the roof: a lumpy dome of turf, a thick lip of moss round its foot
    const dome = new THREE.SphereGeometry(rr, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2)
    const dp = dome.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < dp.count; i++) {
      const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i)
      const k = 1 + 0.07 * (noise(x * 0.9 + h.seed * 7, z * 0.9 + y * 1.3) - 0.5)
      dp.setXYZ(i, x * k, y * k, z * k)
    }
    dome.computeVertexNormals()
    kit.add(dome, L(M(0, W - 0.1, 0, 0, 1, roofH / rr, 1)), S.moss)
    kit.add(new THREE.TorusGeometry(R + 0.22, 0.3, 8, 48), L(M(0, W, 0, 0, 1, 0.75, 1, Math.PI / 2)), S.moss)
    for (let i = 0; i < 26; i++) {
      // (flowers on it: points on the dome, and which way is out there)
      const a = r() * Math.PI * 2, e = Math.acos(1 - r() * 0.95)
      const lp = V(Math.cos(a) * Math.sin(e) * rr, Math.cos(e) * roofH + W - 0.1, Math.sin(a) * Math.sin(e) * rr)
      const ln = V(Math.cos(a) * Math.sin(e) / rr, Math.cos(e) / roofH, Math.sin(a) * Math.sin(e) / rr).normalize()
      roofSpots.push({ p: lp.applyMatrix4(base), n: ln.transformDirection(base) })
    }
    // the door, in its stone arch, a step before it
    const dw = 1.12, dh = Math.min(2.05, W - 0.15)
    kit.add(new THREE.ExtrudeGeometry(arch(dw, dh, new THREE.Shape()), { depth: 0.1, bevelEnabled: false, curveSegments: 10 }), L(onWall(0, 0, -0.07)), S.wood, DOOR)
    const frame = arch(dw + 0.46, dh + 0.26, new THREE.Shape())
    frame.holes.push(arch(dw, dh, new THREE.Path()))
    kit.add(new THREE.ExtrudeGeometry(frame, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1, curveSegments: 12 }), L(onWall(0, -0.05, -0.08)), S.stone, STONE)
    for (const hy of [0.45, 1.35]) kit.add(box, L(onWall(0, hy, 0.06).multiply(M(-0.18, 0, 0, 0, 0.6, 0.06, 0.02))), S.iron)
    kit.add(new THREE.OctahedronGeometry(0.1, 0), L(onWall(0, dh - 0.48, 0.06).multiply(M(0, 0, 0, 0, 1.2, 1.8, 0.4))), S.glow, [10, 7, 3.6])
    kit.add(block, L(M(R + 0.55, -0.08, 0, 0, 0.9, 0.24, 1.5)), S.stone, STONE)
    // the windows: round, lamplit, in stone rings, a box of flowers under one
    const wins = R > 3 ? [-1.0, 0.95, 2.4] : [-0.95, 1.0]
    for (const [i, a] of wins.entries()) {
      const wy = 1.35 + 0.1 * r()
      kit.add(new THREE.CircleGeometry(0.4, 24), L(onWall(a, wy, 0.03)), S.window, [WARM.r * 7, WARM.g * 7, WARM.b * 7])
      kit.add(new THREE.TorusGeometry(0.44, 0.075, 6, 24), L(onWall(a, wy, 0.04)), S.stone, STONE)
      if (i === 0) {
        kit.add(box, L(onWall(a, wy - 0.62, 0.2).multiply(M(0, 0, 0, 0, 0.95, 0.24, 0.34))), S.wood, WOOD)
        boxBeds.push(P(Math.cos(a) * (R + 0.2), wy - 0.5, Math.sin(a) * (R + 0.2)))
      }
    }
    // a round window high in the dome of the big ones
    if (R > 3.2) {
      const e = 0.55, lp = V(rr * Math.cos(e), W - 0.1 + roofH * Math.sin(e), 0), ln = V(Math.cos(e) / rr, Math.sin(e) / roofH, 0).normalize()
      const m = new THREE.Matrix4().compose(lp.addScaledVector(ln, 0.02), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), ln), V(0.75, 0.75, 0.75))
      kit.add(new THREE.CircleGeometry(0.4, 24), L(m), S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
      kit.add(new THREE.TorusGeometry(0.44, 0.08, 6, 24), L(m), S.stone, STONE)
    }
    // the chimney, at the back
    const cx = -R * 0.45, cz = R * 0.3, cd = Math.hypot(cx, cz), cy = W - 0.1 + roofH * Math.sqrt(Math.max(0, 1 - (cd / rr) ** 2))
    kit.add(new THREE.CylinderGeometry(0.3, 0.38, 1.6, 10), L(M(cx, cy + 0.45, cz)), S.stone, STONE2)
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
    for (let i = 0; i < 9; i++) {
      const a = (r() - 0.5) * 2.2, out = V(Math.cos(a), 0, Math.sin(a)).transformDirection(base)
      vines.push({ p: P(Math.cos(a) * (R + 0.35), W - 0.1, Math.sin(a) * (R + 0.35)), out, len: 0.6 + r() * 1.4 })
    }
    for (let i = 0; i < 3; i++) {
      const a = Math.PI + (r() - 0.5) * 2.6
      bushes.push(P(Math.cos(a) * (R + 0.6), 0.2, Math.sin(a) * (R + 0.6)))
    }
  }

  // ---- the ways: stepping stones, or steps where they climb
  for (const path of PATHS) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len
      for (let s = 0.4; s < len; s += 0.95 + rnd() * 0.15) {
        const x = ax + dx * s, z = az + dz * s
        if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 0.5) continue
        if (Math.hypot(x - POND.x, z - POND.z) < POND.r - 0.5) continue
        const y = groundY(x, 0, z), slope = (groundY(x + dx * 0.5, 0, z + dz * 0.5) - groundY(x - dx * 0.5, 0, z - dz * 0.5))
        if (Math.abs(slope) > 0.22) {
          kit.add(block, M(x, y - 0.06, z, -Math.atan2(dx, dz), 2.0, 0.36, 0.6), S.stone, rnd() < 0.5 ? STONE : STONE2)
          continue
        }
        const two = rnd() < 0.55
        for (let k = 0; k < (two ? 2 : 1); k++) {
          const off = two ? (k ? 0.42 : -0.42) + (rnd() - 0.5) * 0.15 : (rnd() - 0.5) * 0.3
          const px = x - dz * off, pz = z + dx * off, py = groundY(px, 0, pz)
          const rx = (two ? 0.36 : 0.52) + rnd() * 0.12, rz = rx * (0.75 + rnd() * 0.3)
          kit.add(unitCyl, M(px, py - 0.02, pz, rnd() * 6.28, rx, 0.13, rz), S.flag, rnd() < 0.5 ? STONE : STONE2)
        }
      }
    }
  }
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
  kit.add(new THREE.OctahedronGeometry(0.4, 0), M(SHRINE.x, sy, SHRINE.z, 0.6, 0.55, 1.3, 0.25), S.glow, [16, 13, 8])
  kit.add(new THREE.OctahedronGeometry(0.4, 0), M(SHRINE.x, sy, SHRINE.z, 0.6, 1.3, 0.55, 0.25), S.glow, [16, 13, 8])
  lamp(V(SHRINE.x, sy, SHRINE.z), new THREE.Color(1.0, 0.85, 0.6), 4.5, 11)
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
  for (let k = 0; k < tops.length; k++) {
    const a = tops[k], b = tops[(k + 1) % tops.length], n = 13
    let prev = a
    for (let i = 1; i <= n; i++) {
      const t = i / n, p = a.clone().lerp(b, t)
      p.y -= 0.75 * 4 * t * (1 - t)
      const mid = prev.clone().add(p).multiplyScalar(0.5), L = prev.distanceTo(p)
      const m = new THREE.Matrix4().lookAt(prev, p, V(0, 1, 0)).setPosition(mid)
      kit.add(box, m.multiply(M(0, 0, 0, 0, 0.02, 0.02, L)), S.iron)
      if (i < n) {
        const f = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.15, 0, 0, 0.15, 0, 0, 0, -0.36, 0], 3))
        f.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0], 2))
        f.computeVertexNormals()
        const along = Math.atan2(b.z - a.z, b.x - a.x)
        cloth.add(f, M(p.x, p.y - 0.02, p.z, -along), S.cloth, FLAGS[(k * 3 + i) % FLAGS.length], q => (p.y - q.y) * 1.6)
      }
      prev = p
    }
  }
  // stone lanterns: by the square, the pond, the north steps, the way in
  for (const [x, z] of [[-8.5, -5], [8.6, -4.5], [-6, 9.5], [25.5, 15], [39, 15], [-3.2, -14], [4.6, -15.5], [-27, 36], [-14, 18], [12, -27], [-25, -16]] as const) stoneLantern(x, z, rnd() * 6)
  // walls of big stones: along the way up to the terrace, round the square's north, along the way in
  wall([[-3, -6], [-3.4, -12], [-2.4, -19]])
  wall([[3, -6], [3.6, -12], [4.6, -18]])
  wall([[-6.5, -6.6], [-9.6, -3.6]])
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

  // ---- the old tree: a trunk that flares into roots and splits into boughs; the ends of its boughs, for its crown
  const crown: { c: THREE.Vector3; r: number }[] = []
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
  for (let i = 0; i < 40; i++) {
    const path = PATHS[i % PATHS.length], k = 1 + Math.floor(rnd() * (path.length - 1)), t = rnd()
    const [ax, az] = path[k - 1], [bx, bz] = path[k], len = Math.hypot(bx - ax, bz - az) || 1, side = rnd() < 0.5 ? -1 : 1
    const x = ax + (bx - ax) * t + ((bz - az) / len) * side * (2.6 + rnd() * 1.5), z = az + (bz - az) * t - ((bx - ax) / len) * side * (2.6 + rnd() * 1.5)
    if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 1.5 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 1) continue
    if (HOUSES.some(h => Math.hypot(x - h.x, z - h.z) < h.r + 1.2)) continue
    bushes.push(V(x, 0, z))
  }
  for (const b of bushes) b.y = groundY(b.x, 0, b.z)

  // ---- the ruins on the far isles: an arch on one; on the highest, a ring of columns round a gate with a light in it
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
      }
      kit.add(block, M(s.x - 4.5, y + 9, s.z, 0, 2.6, 18, 2.6), S.stone, STONE)
      kit.add(block, M(s.x + 4.5, y + 9, s.z, 0, 2.6, 18, 2.6), S.stone, STONE)
      kit.add(new THREE.TorusGeometry(4.5, 1.3, 8, 20, Math.PI), M(s.x, y + 18, s.z), S.stone, STONE)
      kit.add(new THREE.CylinderGeometry(7, 7.5, 1.2, 32), M(s.x, y + 0.3, s.z), S.stone, STONE2)
      kit.add(new THREE.OctahedronGeometry(1.4, 0), M(s.x, y + 9, s.z, 0.5, 1, 1.8, 1), S.glow, [20, 16, 10])
      beams.push(V(s.x, y + 9, s.z))
    }
  }

  return { kit, cloth, lamps, levels, roofSpots, vines, bushes, boxBeds, crown, beams }
}
