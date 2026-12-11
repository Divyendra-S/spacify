import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Kit, S } from './land'
import { PURSES, BARGE, BELL, BOARDWALKS, CAIRN, CAMP, CAMPI, CLOCK, DOCK, FAR, FARMI, KEEP, KEEPI, ORCHI, PADDOCK, FOUNTAIN, FROST, FROST2, FROST3, FROST_SQ, HAVEN, HAVEN2, HAVEN_SQ, HALO, HIGH_BOARD, HOUSEBOATS, HOUSES, HUB, ICE, ISLETS, LAKE, LAKE_W, LEDGE, OUTFLOW, RING, SKIES, SPOUT, SPRING, BOAT_Y, WALK_HALF, WALK_Y, boxes, discs, groundY, inIsle, regionOf, noise, pathDist, rimAt, rng, skyLip, smooth } from './shape'
import { M, hullGeometry, type Tools } from './village'

// The far regions' things (AGENTS.md "The Isles"), built with the village's tools (village.ts hands them over), each
// into its own region's kits. Frostpeak: the lodge village's square and its fire, the hot spring in its ring of stones,
// the frozen pond, pines in clumps up the mountain (thinning toward the top), the ledge, the cairn on the summit, the
// bell on the high isle, snowmen, the woodcutter's logs. Haven: the plaza's flagstones and fountain, the clock tower,
// stalls, benches, lantern posts and bunting, trees, the docks and their piers with two airships tied up, and a third
// airship (its own mesh) that goes round the regions. The outer isles round the village: the sheep farm (a paddock
// and its flock, haystacks, a scarecrow), the travellers' camp (tents, a wagon, a fire), the orchard (fruit trees,
// beehives), the keep (a tower, a curtain wall, banners), lanterns at the old temple.

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const UP = new THREE.Vector3(0, 1, 0)
const STONE = new THREE.Color('#b6aebf'), STONE2 = new THREE.Color('#a49bb0'), WOOD = new THREE.Color('#7a4c30'), BARK = new THREE.Color('#5a4030')
const LANTERN = new THREE.Color(1.0, 0.68, 0.36), WARM = new THREE.Color(1.0, 0.6, 0.28)
const NEEDLES = ['#2c4a30', '#244234', '#33502c', '#2a4038'].map(c => new THREE.Color(c))
const AWNINGS = ['#c8504a', '#4a72b8', '#d8a03a', '#6a9a52'].map(c => new THREE.Color(c))
const GOODS = ['#e0703a', '#d8c04a', '#b83a3a', '#7aa84a', '#e8d8b8', '#8a5ab8'].map(c => new THREE.Color(c))
const ENVELOPES = ['#d8c8a8', '#c86a4a', '#5a7ab8'].map(c => new THREE.Color(c))

export function buildRegions(t: Tools) {
  const r = rng(1717)
  const box = new THREE.BoxGeometry(1, 1, 1), block = new RoundedBoxGeometry(1, 1, 1, 2, 0.16)
  const cone = new THREE.ConeGeometry(1, 1, 9, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 8)
  const fires: THREE.Vector3[] = [] // fire pits (their light and embers: isles.ts)
  const steam: THREE.Vector3[] = [] // the hot spring, steaming
  const sprays: THREE.Vector3[] = [] // the fountain's jet
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4, surf: number, col?: THREE.ColorRepresentation | [number, number, number]) => t.kit().add(g, m, surf, col)
  const bench = (x: number, z: number, ry: number, y = groundY(x, 0, z)) => {
    add(box, M(x, y + 0.45, z, ry, 1.6, 0.08, 0.42), S.wood, WOOD)
    add(box, M(x - Math.sin(ry) * 0.2, y + 0.75, z - Math.cos(ry) * 0.2, ry, 1.6, 0.36, 0.06), S.wood, WOOD)
    for (const e of [-0.65, 0.65]) add(block, M(x + Math.cos(ry) * e, y + 0.2, z - Math.sin(ry) * e, ry, 0.16, 0.45, 0.4), S.stone, STONE2)
    discs.push({ x, z, r: 0.55, y0: y - 1, y1: y + 0.5 })
  }
  // rings of flagstones, as the village's square has
  const flags = (cx: number, cz: number, r0: number, r1: number) => {
    for (let ring = r0; ring < r1 + 0.6; ring += 1.05) {
      const n = Math.round((2 * Math.PI * ring) / 1.1), a0 = r() * 6
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n) * Math.PI * 2, x = cx + Math.cos(a) * ring, z = cz + Math.sin(a) * ring
        add(t.pebbles[k % 4], M(x, groundY(x, 0, z) - 0.03, z, r() * 6.28, 0.5 + r() * 0.06, 0.1, 0.44 + r() * 0.06), S.flag, r() < 0.5 ? STONE : STONE2)
      }
    }
  }
  // a fire pit: a ring of stones, logs stacked in a cone, embers; seat logs round it
  const firePit = (x: number, z: number, seats: number[]) => {
    const y = groundY(x, 0, z)
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2
      add(block, M(x + Math.cos(a) * 1.1, y + 0.12, z + Math.sin(a) * 1.1, -a, 0.5, 0.3, 0.42), S.stone, k % 2 ? STONE : STONE2)
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2
      add(cyl, M(x + Math.cos(a) * 0.32, y + 0.42, z + Math.sin(a) * 0.32, -a, 0.08, 0.95, 0.08, 0, 0.55), S.bark, BARK)
    }
    add(new THREE.OctahedronGeometry(0.35, 0), M(x, y + 0.18, z, 0, 1.6, 0.5, 1.6), S.glow, [7, 2.6, 0.6])
    fires.push(V(x, y + 0.3, z))
    discs.push({ x, z, r: 1.3, y0: y - 1, y1: y + 0.8 })
    for (const a of seats) {
      const sx = x + Math.cos(a) * 3.3, sz = z + Math.sin(a) * 3.3, sy = groundY(sx, 0, sz)
      add(cyl, M(sx, sy + 0.25, sz, -a + Math.PI / 2, 0.26, 2.0, 0.26, 0, Math.PI / 2), S.bark, BARK)
      discs.push({ x: sx, z: sz, r: 0.5, y0: sy - 1, y1: sy + 0.45 })
    }
  }
  const pine = (x: number, z: number, h: number, i: number) => {
    const y = groundY(x, 0, z), w = h / 6.5
    add(cyl, M(x, y + h * 0.17, z, 0, 0.18 * w, h * 0.36, 0.18 * w), S.bark, BARK)
    for (let k = 0; k < 4; k++) {
      const f = k / 4, rad = (1.55 - f * 1.15) * w, th = h * 0.34
      add(cone, M(x, y + h * 0.2 + f * h * 0.6 + th / 2, z, r() * 6, rad, th, rad), S.pine, NEEDLES[(i + k) % NEEDLES.length])
    }
    discs.push({ x, z, r: 0.3, y0: y - 1, y1: y + h })
  }
  const stall = (x: number, z: number, ry: number, i: number, y = groundY(x, 0, z)) => {
    const P = (lx: number, ly: number, lz: number) => V(lx, ly, lz).applyAxisAngle(UP, ry).add(V(x, y, z))
    for (const [lx, lz, h] of [[-1.1, -0.8, 2.3], [1.1, -0.8, 2.3], [-1.1, 0.8, 1.8], [1.1, 0.8, 1.8]]) {
      const q = P(lx, h / 2, lz)
      add(box, M(q.x, q.y, q.z, ry, 0.1, h, 0.1), S.wood, WOOD)
    }
    const c = P(0, 0.45, -0.55)
    add(box, M(c.x, c.y, c.z, ry, 2.2, 0.9, 0.7), S.wood, WOOD)
    if (regionOf(x, z).id === 'haven') PURSES.push(P(0.75, 0.9, -0.45)) // (the day's takings, on its counter)
    for (let g = 0; g < 9; g++) {
      const q = P(-0.85 + (g % 5) * 0.42, 0.98, -0.55 + (g < 5 ? -0.12 : 0.15))
      if (r() < 0.5) add(new THREE.SphereGeometry(0.11, 8, 6), M(q.x, q.y, q.z), S.plaster, GOODS[(i * 3 + g) % GOODS.length])
      else add(new THREE.CylinderGeometry(0.1, 0.13, 0.22, 8), M(q.x, q.y + 0.02, q.z), S.plaster, GOODS[(i * 5 + g) % GOODS.length])
    }
    const aw = new THREE.PlaneGeometry(2.6, 2.0, 6, 4).rotateX(-Math.PI / 2 + 0.28), ac = P(0, 2.1, 0)
    t.cloth().add(aw, M(ac.x, ac.y, ac.z, ry), S.awning, AWNINGS[i % AWNINGS.length], q => Math.max(0, ac.y + 0.1 - q.y) * 0.8)
    const lq = P(0, 1.95, -0.9)
    add(box, M(lq.x, lq.y, lq.z, ry, 0.16, 0.22, 0.16), S.glow, [LANTERN.r * 4, LANTERN.g * 4, LANTERN.b * 4])
    t.lamp(lq, LANTERN, 1.4, 5, 0.45)
    discs.push({ x, z, r: 1.25, y0: y - 1, y1: y + 2.4 })
  }
  const tree = (x: number, z: number, h: number, y = groundY(x, 0, z)) => {
    add(new THREE.CylinderGeometry(0.16, 0.3, h, 8), M(x, y + h / 2 - 0.1, z), S.bark, [0.42, 0.3, 0.22])
    t.crown.push({ c: V(x, y + h + 0.9, z), r: 2.1 + r() * 0.5 }, { c: V(x + 1.1, y + h + 0.2, z + 0.4), r: 1.4 }, { c: V(x - 0.9, y + h + 0.4, z - 0.7), r: 1.5 })
    discs.push({ x, z, r: 0.35, y0: y - 1, y1: y + h })
  }
  // an airship: a gored envelope, a long gondola under it on ropes, fins, a propeller; (x, y, z: the gondola's rail,
  // the bow to +x turned by yaw); returns where you'd stand in it
  const airship = (k: Kit, x: number, y: number, z: number, yaw: number, col: THREE.Color) => {
    const at = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), V(1, 1, 1))
    const L = (m: THREE.Matrix4) => at.clone().multiply(m)
    k.add(hullGeometry(), L(M(0, 0, 0, 0, 3, 2.2, 2.3)), S.wood, [0.5, 0.33, 0.21])
    k.add(box, L(M(0, -0.62, 0, 0, 7.2, 0.08, 2.0)), S.wood, [0.62, 0.45, 0.3])
    k.add(new THREE.SphereGeometry(1, 32, 14).rotateZ(Math.PI / 2), L(M(0.4, 7.2, 0, 0, 9.5, 3.7, 3.7)), S.awning, col)
    k.add(new THREE.TorusGeometry(3.75, 0.08, 6, 40), L(M(0.4, 7.2, 0, Math.PI / 2, 1, 1, 1)), S.iron)
    for (const sd of [-1, 1]) {
      k.add(box, L(M(-8.4, 7.2 + sd * 1.6, 0, 0, 2.4, 1.6, 0.08, 0, sd * 0.3)), S.cloth, [0.85, 0.8, 0.7])
      k.add(box, L(M(-8.4, 7.2, sd * 1.6, 0, 2.4, 0.08, 1.6, sd * 0.3)), S.cloth, [0.85, 0.8, 0.7])
    }
    for (const [lx, sd] of [[-3, -1], [-3, 1], [3, -1], [3, 1], [0, -1], [0, 1]]) {
      const a = V(lx, 0.05, sd * 1.25).applyMatrix4(at), b = V(lx * 1.25 + 0.4, 4.0, sd * 2.6).applyMatrix4(at)
      k.add(box, new THREE.Matrix4().lookAt(a, b, UP).setPosition(a.clone().add(b).multiplyScalar(0.5)).multiply(M(0, 0, 0, 0, 0.04, 0.04, a.distanceTo(b))), S.iron)
    }
    k.add(new THREE.SphereGeometry(0.22, 8, 6), L(M(-4.8, -0.2, 0)), S.iron)
    for (let b = 0; b < 3; b++) k.add(box, L(M(-5.0, -0.2, 0, 0, 0.06, 1.7, 0.22, (b / 3) * Math.PI)), S.wood, [0.62, 0.45, 0.3])
    k.add(box, L(M(4.3, 0.55, 0, 0, 0.12, 0.2, 0.12)), S.glow, [LANTERN.r * 4, LANTERN.g * 4, LANTERN.b * 4])
    return V(0, -0.58, 0).applyMatrix4(at)
  }

  // ======== Frostpeak
  t.into(FROST.x, FROST.z)
  // the square, its fire, lantern posts round it with bunting
  flags(FROST_SQ.x, FROST_SQ.z, 2.4, FROST_SQ.r)
  firePit(FROST_SQ.x, FROST_SQ.z, [0.6, 2.2, 3.8, 5.3])
  {
    const tops: THREE.Vector3[] = []
    for (let k = 0; k < 4; k++) {
      const a = 0.25 + (k / 4) * Math.PI * 2, x = FROST_SQ.x + Math.cos(a) * (FROST_SQ.r + 0.9), z = FROST_SQ.z + Math.sin(a) * (FROST_SQ.r + 0.9)
      tops.push(t.post(x, z, -a))
    }
    for (let k = 0; k < 4; k++) t.bunting(tops[k], tops[(k + 1) % 4], k)
  }
  // the hot spring: its water, a ring of stones with gaps to step in by, lanterns, a bench
  add(new THREE.CircleGeometry(SPRING.r + 0.35, 40).rotateX(-Math.PI / 2), M(SPRING.x, SPRING.y, SPRING.z), S.spring)
  steam.push(V(SPRING.x, SPRING.y, SPRING.z))
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2
    if (k % 7 === 3) continue
    const x = SPRING.x + Math.cos(a) * (SPRING.r + 0.75), z = SPRING.z + Math.sin(a) * (SPRING.r + 0.75), y = groundY(x, 0, z)
    add(block, M(x, y + 0.15, z, -a + (r() - 0.5) * 0.3, 0.9 + r() * 0.3, 0.45 + r() * 0.2, 0.7), S.stone, r() < 0.5 ? STONE : STONE2)
  }
  t.stoneLantern(SPRING.x + SPRING.r + 2.2, SPRING.z - 1.5, 0.4)
  t.stoneLantern(SPRING.x - SPRING.r - 2.0, SPRING.z + 1.2, 1.2)
  bench(SPRING.x + 1.5, SPRING.z - SPRING.r - 2.4, 0.2)
  // the frozen pond: ice, rocks round its edge, a bench and a post
  add(new THREE.CircleGeometry(ICE.r, 48).rotateX(-Math.PI / 2), M(ICE.x, ICE.y + 0.04, ICE.z), S.ice)
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2 + r() * 0.1
    if (k % 6 === 0) continue
    const x = ICE.x + Math.cos(a) * (ICE.r + 0.6), z = ICE.z + Math.sin(a) * (ICE.r + 0.6), y = groundY(x, 0, z)
    add(block, M(x, y + 0.1, z, r() * 6, 0.7 + r() * 0.5, 0.35 + r() * 0.25, 0.6 + r() * 0.3), S.stone, r() < 0.5 ? STONE : STONE2)
  }
  bench(ICE.x - ICE.r - 2.3, ICE.z - 2, Math.PI / 2 + 0.3)
  t.post(ICE.x - ICE.r - 2.0, ICE.z + 3.5, 0.3)
  // the ledge part way up: a low wall at its edge, a bench, a lantern
  bench(LEDGE.x - 0.8, LEDGE.z - 0.6, 0.8)
  t.stoneLantern(LEDGE.x + 1.8, LEDGE.z - 1.8, 0.2)
  t.wall([[LEDGE.x - 3.2, LEDGE.z + 1.2], [LEDGE.x - 1.6, LEDGE.z + 3.0], [LEDGE.x + 0.8, LEDGE.z + 3.3]], 0.55)
  // the summit: a cairn, a pole with a flag streaming from it
  {
    const y = groundY(CAIRN.x, 0, CAIRN.z)
    for (let k = 0; k < 6; k++) add(block, M(CAIRN.x + (r() - 0.5) * 0.3, y + 0.25 + k * 0.42, CAIRN.z + (r() - 0.5) * 0.3, r() * 6, 1.3 - k * 0.16, 0.45, 1.1 - k * 0.12), S.stone, k % 2 ? STONE : STONE2)
    add(cyl, M(CAIRN.x, y + 3.6, CAIRN.z, 0, 0.05, 3.2, 0.05), S.wood, WOOD)
    const flag = new THREE.PlaneGeometry(1.4, 0.8, 6, 2).translate(0.7, 0, 0)
    t.cloth().add(flag, M(CAIRN.x, y + 4.75, CAIRN.z, 0.6), S.banner, '#3d6aa8', q => Math.abs(q.x - CAIRN.x) + Math.abs(q.z - CAIRN.z))
    discs.push({ x: CAIRN.x, z: CAIRN.z, r: 0.8, y0: y - 1, y1: y + 2.8 })
  }
  // the bell, in a little tower of four posts on the high isle
  {
    const y = groundY(BELL.x, 0, BELL.z)
    add(new THREE.CylinderGeometry(2.4, 2.6, 0.5, 24), M(BELL.x, y + 0.05, BELL.z), S.stone, STONE2)
    t.levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: BELL.x, cz: BELL.z, r: 2.4, y: y + 0.3, gx: 0, gz: 0 })
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
      add(box, M(BELL.x + dx, y + 2.0, BELL.z + dz, 0, 0.22, 3.4, 0.22), S.wood, WOOD)
      discs.push({ x: BELL.x + dx, z: BELL.z + dz, r: 0.18, y0: y - 1, y1: y + 3.7 })
    }
    add(cone, M(BELL.x, y + 4.4, BELL.z, Math.PI / 4, 2.4, 1.6, 2.4), S.snow)
    add(box, M(BELL.x, y + 3.6, BELL.z, 0, 2.8, 0.18, 0.18), S.wood, WOOD)
    const bell = new THREE.LatheGeometry([V(0, 0, 0), V(0.62, 0, 0), V(0.56, 0.15, 0), V(0.4, 0.55, 0), V(0.34, 0.95, 0), V(0.18, 1.08, 0), V(0, 1.1, 0)].map(p => new THREE.Vector2(p.x, p.y)), 20)
    add(bell, M(BELL.x, y + 2.35, BELL.z), S.plaster, [0.8, 0.6, 0.26])
    t.hangLantern(BELL.x + 1.3, y + 3.3, BELL.z + 0.3)
  }
  // snowmen, by the square and the houses
  for (const [x, z, a] of [[FROST_SQ.x + 2.8, FROST_SQ.z - 9.6, -1.3], [FROST_SQ.x - 6, FROST_SQ.z + 11, -0.6], [ICE.x - 4, ICE.z - ICE.r - 3, 1.9]] as const) {
    const y = groundY(x, 0, z)
    add(new THREE.SphereGeometry(0.55, 14, 10), M(x, y + 0.42, z), S.snow)
    add(new THREE.SphereGeometry(0.4, 14, 10), M(x, y + 1.08, z), S.snow)
    add(new THREE.SphereGeometry(0.28, 12, 8), M(x, y + 1.6, z), S.snow)
    const fx = Math.cos(a), fz = Math.sin(a)
    add(cone, M(x + fx * 0.36, y + 1.6, z + fz * 0.36, -a, 0.05, 0.3, 0.05, 0, -Math.PI / 2), S.plaster, [0.95, 0.45, 0.12])
    for (const sd of [-1, 1]) add(new THREE.SphereGeometry(0.035, 6, 4), M(x + fx * 0.25 - fz * 0.1 * sd, y + 1.7, z + fz * 0.25 + fx * 0.1 * sd), S.iron)
    for (const sd of [-1, 1]) add(cyl, M(x - fz * 0.55 * sd, y + 1.25, z + fx * 0.55 * sd, -a, 0.025, 0.7, 0.025, 0, sd * 1.0), S.bark, BARK)
    discs.push({ x, z, r: 0.55, y0: y - 1, y1: y + 1.8 })
  }
  // the woodcutter's: a chopping block, a pile of logs, firewood stacked by the door
  {
    const wx = FROST2.x - 4, wz = FROST2.z + 3, y = groundY(wx, 0, wz)
    add(new THREE.CylinderGeometry(0.38, 0.42, 0.6, 12), M(wx, y + 0.3, wz), S.bark, BARK)
    discs.push({ x: wx, z: wz, r: 0.45, y0: y - 1, y1: y + 0.6 })
    for (let k = 0; k < 9; k++) {
      const row = k < 4 ? 0 : k < 7 ? 1 : 2, i = k < 4 ? k : k < 7 ? k - 4 : k - 7
      add(new THREE.CylinderGeometry(0.22, 0.22, 2.6, 10), M(wx + 3 + (i - 1.5 + row * 0.5) * 0.46, y + 0.22 + row * 0.4, wz - 2, 0.4, 1, 1, 1, 0, Math.PI / 2), S.bark, BARK)
    }
    discs.push({ x: wx + 3, z: wz - 2, r: 1.3, y0: y - 1, y1: y + 1.2 })
  }
  // pines: in clumps over Frostpeak's isles, not on the ways, the squares or by the houses; fewer toward the top
  {
    const R = rng(777), clear: [number, number, number][] = [[FROST_SQ.x, FROST_SQ.z, FROST_SQ.r + 5], [SPRING.x, SPRING.z, SPRING.r + 5], [ICE.x, ICE.z, ICE.r + 4], [LEDGE.x, LEDGE.z, LEDGE.r + 3], [CAIRN.x, CAIRN.z, 8], [BELL.x, BELL.z, 4]]
    let n = 0
    for (let tries = 0; tries < 9000 && n < 190; tries++) {
      const s = R() < 0.8 ? FROST : R() < 0.7 ? FROST2 : FROST3, a = R() * Math.PI * 2, d = Math.sqrt(R()) * s.r * 1.15
      const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d
      if (!inIsle(s, x, z, 3.5) || noise(x * 0.045 + 3, z * 0.045) < 0.42) continue
      if (pathDist(x, z) < 2.6 || clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr) || HOUSES.some(h => Math.hypot(x - h.x, z - h.z) < h.r + 3.5)) continue
      const y = groundY(x, 0, z), slope = Math.abs(groundY(x + 1, 0, z) - groundY(x - 1, 0, z)) + Math.abs(groundY(x, 0, z + 1) - groundY(x, 0, z - 1))
      if (slope > 2.4 || (y - s.y > 46 && R() < 0.85)) continue
      pine(x, z, (4.2 + R() * 5.5) * (1 - 0.35 * smooth(15, 55, y - s.y)), n++)
    }
  }

  // ======== Haven
  t.into(HAVEN.x, HAVEN.z)
  flags(HAVEN_SQ.x, HAVEN_SQ.z, FOUNTAIN.r + 1.2, HAVEN_SQ.r)
  // the fountain: a round basin, water in it, a column and a bowl over it; the jet's sparkle is isles.ts's
  {
    const { x, z, r: fr } = FOUNTAIN, y = groundY(x, 0, z)
    add(new THREE.CylinderGeometry(fr, fr + 0.1, 0.75, 44, 1, true), M(x, y + 0.3, z), S.stone, STONE)
    add(new THREE.CylinderGeometry(fr - 0.25, fr - 0.25, 0.75, 44, 1, true), M(x, y + 0.3, z), S.stone, STONE2)
    add(new THREE.TorusGeometry(fr - 0.12, 0.17, 8, 44), M(x, y + 0.68, z, 0, 1, 1, 1, Math.PI / 2), S.stone, STONE)
    add(new THREE.CircleGeometry(fr - 0.2, 40).rotateX(-Math.PI / 2), M(x, y + 0.52, z), S.spring)
    add(new THREE.CylinderGeometry(0.32, 0.45, 1.9, 16), M(x, y + 1.2, z), S.stone, STONE)
    add(new THREE.SphereGeometry(1.1, 24, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M(x, y + 2.3, z, 0, 1, 0.45, 1), S.stone, STONE2)
    add(new THREE.CircleGeometry(1.0, 24).rotateX(-Math.PI / 2), M(x, y + 2.28, z), S.spring)
    add(new THREE.CylinderGeometry(0.12, 0.18, 0.6, 10), M(x, y + 2.55, z), S.stone, STONE)
    sprays.push(V(x, y + 2.85, z))
    discs.push({ x, z, r: fr + 0.1, y0: y - 1, y1: y + 0.75 })
    t.glows.push({ p: V(x, y + 0.6, z), color: new THREE.Color(0.6, 0.85, 1.0), size: 0.01 })
  }
  // the clock tower: a stone foot, a plaster shaft, a clock on each face, a belfry and its bell, a roof of tiles
  {
    const { x, z, w, h } = CLOCK, y = groundY(x, 0, z)
    add(block, M(x, y + 1.5, z, 0, w + 0.3, 3.2, w + 0.3), S.stone, STONE2)
    add(box, M(x, y + 3 + (h - 6) / 2, z, 0, w, h - 6, w), S.plaster, [0.94, 0.88, 0.78])
    add(block, M(x, y + h - 2.6, z, 0, w + 0.35, 0.5, w + 0.35), S.stone, STONE)
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, fx = Math.sin(a), fz = Math.cos(a)
      add(new THREE.CircleGeometry(1.25, 32), M(x + fx * (w / 2 + 0.03), y + h - 5, z + fz * (w / 2 + 0.03), a), S.clock)
      add(new THREE.TorusGeometry(1.3, 0.1, 6, 32), M(x + fx * (w / 2 + 0.04), y + h - 5, z + fz * (w / 2 + 0.04), a), S.stone, STONE)
    }
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(box, M(x + (dx * w) / 2.4, y + h - 0.8, z + (dz * w) / 2.4, 0, 0.5, 3.2, 0.5), S.stone, STONE)
    add(block, M(x, y + h + 0.85, z, 0, w + 0.4, 0.4, w + 0.4), S.stone, STONE2)
    add(cone, M(x, y + h + 3.2, z, Math.PI / 4, w * 0.82, 4.4, w * 0.82), S.tile, [0.66, 0.3, 0.2])
    const bell = new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.62, 0.18], [0.45, 0.6], [0.38, 1.05], [0.2, 1.2], [0, 1.22]].map(([a, b]) => new THREE.Vector2(a, b)), 20)
    add(bell, M(x, y + h - 1.6, z), S.plaster, [0.8, 0.6, 0.26])
    // its door, toward the plaza, lit over it
    add(box, M(x, y + 1.1, z + w / 2 + 0.16, 0, 1.2, 2.2, 0.1), S.wood, [0.42, 0.24, 0.16])
    add(new THREE.OctahedronGeometry(0.1, 0), M(x, y + 2.55, z + w / 2 + 0.3, 0, 1.2, 1.8, 0.4), S.glow, [4.6, 3.2, 1.65])
    t.lamp(V(x, y + 2.5, z + w / 2 + 0.6), LANTERN, 1.6, 6, 0.6)
    // (its colliders: the shaft up to the belfry's floor, its four posts, the bell, the roof over them (from above a
    // jump's reach in there): the belfry can be climbed into, where Haven keeps its shard (heist.ts))
    const e = w / 2 + 0.2, bx = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => boxes.push({ x0, x1, y0, y1, z0, z1 })
    bx(x - e, x + e, z - e, z + e, y - 1, y + h - 2.35)
    bx(x - e, x + e, z - e, z + e, y + h + 1.2, y + h + 5.4)
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bx(x + (dx * w) / 2.4 - 0.25, x + (dx * w) / 2.4 + 0.25, z + (dz * w) / 2.4 - 0.25, z + (dz * w) / 2.4 + 0.25, y + h - 2.4, y + h + 1.2)
    discs.push({ x, z, r: 0.72, y0: y + h - 1.65, y1: y + h - 0.35 })
  }
  // stalls on the plaza's south side, benches round it, lantern posts round its edge with bunting between
  stall(HAVEN_SQ.x + Math.cos(1.2) * 10, HAVEN_SQ.z + Math.sin(1.2) * 10, Math.PI / 2 - 1.2 + Math.PI, 0)
  stall(HAVEN_SQ.x + Math.cos(1.95) * 10, HAVEN_SQ.z + Math.sin(1.95) * 10, Math.PI / 2 - 1.95 + Math.PI, 1)
  stall(HAVEN_SQ.x + Math.cos(2.95) * 10, HAVEN_SQ.z + Math.sin(2.95) * 10, Math.PI / 2 - 2.95 + Math.PI, 2)
  for (const a of [0.45, 3.65, 5.25, 2.45]) bench(HAVEN_SQ.x + Math.cos(a) * 9.6, HAVEN_SQ.z + Math.sin(a) * 9.6, Math.PI / 2 - a)
  {
    const tops: THREE.Vector3[] = []
    for (const a of [0.25, 1.55, 2.6, 3.4, 4.35, 5.05, 6.0]) tops.push(t.post(HAVEN_SQ.x + Math.cos(a) * (HAVEN_SQ.r + 0.9), HAVEN_SQ.z + Math.sin(a) * (HAVEN_SQ.r + 0.9), -a))
    for (let k = 0; k < tops.length; k++) t.bunting(tops[k], tops[(k + 1) % tops.length], k)
    // and along the ring road, on its outside, between the streets
    for (let a = 0.15; a < Math.PI * 2; a += 0.52) {
      if ([0.785, 2.356, 3.927, 5.498, -0.2 + Math.PI * 2].some(s => Math.abs(a - s) < 0.2)) continue
      t.post(HAVEN.x + Math.cos(a) * (RING + 2.4), HAVEN.z + Math.sin(a) * (RING + 2.4), -a + Math.PI)
    }
  }
  // trees: round ones, out past the houses, on the hills
  for (const [a, d] of [[0.8, 60], [1.55, 57], [2.35, 63], [3.1, 58], [3.9, 64], [4.75, 58], [5.5, 63], [1.2, 70], [2.75, 72], [4.3, 70], [5.15, 52], [0.35, 66]]) {
    const x = HAVEN.x + Math.cos(a) * d, z = HAVEN.z + Math.sin(a) * d
    if (!inIsle(HAVEN, x, z, 6) || pathDist(x, z) < 3 || HOUSES.some(h => Math.hypot(x - h.x, z - h.z) < h.r + 4)) continue
    tree(x, z, 3.2 + r() * 1.4)
  }
  // the docks: a deck at the isle's east edge, two piers out over the clouds, an airship tied up at each; crates
  const docks: THREE.Vector3[] = []
  {
    const y = groundY(DOCK.x - 8, 0, DOCK.z) + 0.25
    for (const sd of [-1, 1]) {
      const z = DOCK.z + sd * 5, x0 = DOCK.x - 7, x1 = DOCK.x + 20
      add(box, M((x0 + x1) / 2, y - 0.08, z, 0, x1 - x0, 0.16, 2.6), S.wood, [0.55, 0.38, 0.25])
      for (const e of [-1.3, 1.3]) add(box, M((x0 + x1) / 2, y + 0.55, z + e, 0, x1 - x0, 0.08, 0.08), S.wood, WOOD)
      for (let x = x0 + 1; x <= x1; x += 3.4)
        for (const e of [-1.3, 1.3]) {
          add(box, M(x, y + 0.25, z + e, 0, 0.12, 0.65, 0.12), S.wood, WOOD)
          add(cyl, M(x, y - 3.2, z + e, 0, 0.14, 6.2, 0.14), S.wood, WOOD)
        }
      t.levels.push({ x0, x1, z0: z - 1.25, z1: z + 1.25, cx: 0, cz: 0, y, gx: 0, gz: 0 })
      for (const e of [-1.3, 1.3]) boxes.push({ x0, x1: x1 - 2, y0: y - 1, y1: y + 0.6, z0: z + e - 0.05, z1: z + e + 0.05 })
      t.hangLantern(x1 - 0.5, y + 2.4, z + sd * 1.3)
      add(box, M(x1 - 0.5, y + 1.25, z + sd * 1.3, 0, 0.14, 2.5, 0.14), S.wood, WOOD)
      const deck = airship(t.kit(), x1 + 5.6, y + 0.62, z + sd * 0.0, 0, ENVELOPES[sd > 0 ? 1 : 0])
      t.levels.push({ x0: deck.x - 3.4, x1: deck.x + 3.4, z0: deck.z - 0.9, z1: deck.z + 0.9, cx: 0, cz: 0, y: deck.y, gx: 0, gz: 0 })
      docks.push(deck)
    }
    for (let k = 0; k < 7; k++) {
      const x = DOCK.x - 9 + (r() - 0.5) * 6, z = DOCK.z + (r() - 0.5) * 5, cy = groundY(x, 0, z)
      if (k % 3) add(block, M(x, cy + 0.3, z, r(), 0.6, 0.6, 0.6), S.wood, [0.55, 0.38, 0.24])
      else add(new THREE.CylinderGeometry(0.3, 0.27, 0.84, 12), M(x, cy + 0.42, z), S.wood, [0.5, 0.33, 0.2])
      discs.push({ x, z, r: 0.45, y0: cy - 1, y1: cy + 0.8 })
    }
    t.post(DOCK.x - 4, DOCK.z, 0)
  }
  t.stoneLantern(HAVEN2.x - 8, HAVEN2.z + 6, 0.5)

  // ======== the outer isles
  const pts = (c: { x: number; z: number }, r: number, from: number, to: number, n: number): [number, number][] =>
    Array.from({ length: n + 1 }, (_, k) => [c.x + Math.cos(from + ((to - from) * k) / n) * r, c.z + Math.sin(from + ((to - from) * k) / n) * r])
  // the sheep farm: a paddock fenced round (its gate to the west, toward the yard), the flock in it, haystacks by the
  // barn, a trough, a scarecrow, a lantern post in the yard
  t.into(FARMI.x, FARMI.z)
  t.fence(pts(PADDOCK, PADDOCK.r, Math.PI + 0.22, Math.PI * 3 - 0.22, 22))
  for (let k = 0; k < 9; k++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * (PADDOCK.r - 1.6), x = PADDOCK.x + Math.cos(a) * d, z = PADDOCK.z + Math.sin(a) * d
    const y = groundY(x, 0, z), ry = r() * 6.28, c = Math.cos(ry), sn = Math.sin(ry), wool = k % 4 ? [0.94, 0.91, 0.85] as const : [0.32, 0.27, 0.24] as const
    add(new THREE.SphereGeometry(0.5, 12, 8), M(x, y + 0.78, z, ry, 1.25, 0.85, 0.85), S.plaster, [...wool])
    add(new THREE.SphereGeometry(0.19, 10, 6), M(x + c * 0.66, y + 0.92, z - sn * 0.66, ry, 1.3, 0.9, 0.85), S.plaster, [0.18, 0.16, 0.15])
    for (const [lx, lz] of [[0.32, 0.2], [0.32, -0.2], [-0.32, 0.2], [-0.32, -0.2]]) add(cyl, M(x + c * lx + sn * lz, y + 0.22, z - sn * lx + c * lz, 0, 0.05, 0.45, 0.05), S.plaster, [0.18, 0.16, 0.15])
    discs.push({ x, z, r: 0.6, y0: y - 1, y1: y + 1.1 })
  }
  for (const [dx, dz] of [[-4, 12], [-6.5, 13.5], [-2, 14.5]]) {
    const x = FARMI.x + dx, z = FARMI.z + dz, y = groundY(x, 0, z)
    add(cyl, M(x, y + 0.6, z, r(), 0.95, 1.2, 0.95), S.thatch, [0.86, 0.7, 0.36])
    add(cone, M(x, y + 1.55, z, r(), 1.0, 0.7, 1.0), S.thatch, [0.82, 0.66, 0.33])
    discs.push({ x, z, r: 1.0, y0: y - 1, y1: y + 1.9 })
  }
  {
    const x = PADDOCK.x - 3, z = PADDOCK.z + 4.5, y = groundY(x, 0, z)
    add(box, M(x, y + 0.3, z, 0.4, 1.8, 0.5, 0.6), S.wood, WOOD)
    add(box, M(x, y + 0.52, z, 0.4, 1.6, 0.04, 0.45), S.spring)
    const sx = PADDOCK.x + 3, sz = PADDOCK.z - 2, sy = groundY(sx, 0, sz)
    add(cyl, M(sx, sy + 1.0, sz, 0, 0.06, 2.0, 0.06), S.wood, WOOD)
    add(box, M(sx, sy + 1.45, sz, 0.3, 1.5, 0.07, 0.07), S.wood, WOOD)
    add(box, M(sx, sy + 1.25, sz, 0.3, 0.5, 0.6, 0.3), S.cloth, [0.55, 0.32, 0.25])
    add(new THREE.SphereGeometry(0.2, 10, 8), M(sx, sy + 1.75, sz), S.thatch, [0.85, 0.72, 0.42])
    add(cone, M(sx, sy + 2.0, sz, 0, 0.32, 0.3, 0.32), S.thatch, [0.6, 0.45, 0.25])
  }
  t.post(FARMI.x - 2, FARMI.z - 3, 0.4)
  t.post(PADDOCK.x - PADDOCK.r - 1.2, PADDOCK.z + 1.8, Math.PI)
  // the travellers' camp: a fire, tents round it, a covered wagon, a banner on a pole
  t.into(CAMPI.x, CAMPI.z)
  firePit(CAMP.x, CAMP.z, [0.3, 1.9, 3.5, 5.0])
  for (const [k, a] of [0.95, 2.6, 4.2, 5.6].entries()) {
    const x = CAMP.x + Math.cos(a) * (CAMP.r + 3), z = CAMP.z + Math.sin(a) * (CAMP.r + 3), y = groundY(x, 0, z)
    t.cloth().add(new THREE.ConeGeometry(1.8, 2.4, 6, 1, true), M(x, y + 1.15, z, a), S.awning, AWNINGS[k], () => 0)
    add(cyl, M(x, y + 1.4, z, 0, 0.05, 2.8, 0.05), S.wood, WOOD)
    discs.push({ x, z, r: 1.7, y0: y - 1, y1: y + 2.4 })
  }
  {
    const a = 3.0, x = CAMP.x + Math.cos(a) * (CAMP.r + 6), z = CAMP.z + Math.sin(a) * (CAMP.r + 6), y = groundY(x, 0, z), ry = -a + Math.PI / 2
    const c = Math.cos(ry), sn = Math.sin(ry)
    add(box, M(x, y + 0.85, z, ry, 3.0, 0.7, 1.5), S.wood, [0.5, 0.33, 0.21])
    add(new THREE.CylinderGeometry(0.9, 0.9, 3.0, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), M(x, y + 1.2, z, ry), S.awning, [0.9, 0.86, 0.74])
    for (const [lx, lz] of [[1.0, 0.8], [1.0, -0.8], [-1.0, 0.8], [-1.0, -0.8]]) add(new THREE.TorusGeometry(0.42, 0.06, 6, 16), M(x + c * lx + sn * lz, y + 0.45, z - sn * lx + c * lz, ry), S.wood, [0.4, 0.26, 0.16])
    discs.push({ x, z, r: 1.6, y0: y - 1, y1: y + 2.2 })
    const bx = CAMP.x + 3.5, bz = CAMP.z - CAMP.r - 2, by = groundY(bx, 0, bz)
    add(cyl, M(bx, by + 2.2, bz, 0, 0.05, 4.4, 0.05), S.wood, WOOD)
    t.cloth().add(new THREE.PlaneGeometry(1.2, 0.8, 6, 2).translate(0.6, 0, 0), M(bx, by + 3.9, bz, 0.4), S.banner, '#b8483a', q => Math.abs(q.x - bx) + Math.abs(q.z - bz))
    t.hangLantern(CAMP.x + Math.cos(0.95) * (CAMP.r + 1.2), groundY(CAMP.x, 0, CAMP.z) + 2.2, CAMP.z + Math.sin(0.95) * (CAMP.r + 1.2))
  }
  // the orchard: fruit trees in rows, beehives along its edge, a bench under them
  t.into(ORCHI.x, ORCHI.z)
  for (let i = -1; i <= 2; i++)
    for (let j = -1; j <= 1; j++) {
      const x = ORCHI.x + 3 + i * 6 + (r() - 0.5), z = ORCHI.z + 4 + j * 6 + (r() - 0.5)
      if (Math.hypot(x - (ORCHI.x - 8), z - (ORCHI.z - 8)) < 6) continue
      tree(x, z, 2.4 + r() * 0.6)
      const top = t.crown[t.crown.length - 3]
      for (let f = 0; f < 12; f++) {
        const d = V(r() - 0.5, r() - 0.2, r() - 0.5).normalize().multiplyScalar(top.r * 0.95)
        add(new THREE.SphereGeometry(0.11, 8, 6), M(top.c.x + d.x, top.c.y + d.y, top.c.z + d.z), S.plaster, f % 3 ? [0.86, 0.2, 0.14] : [0.95, 0.62, 0.15])
      }
    }
  for (const [dx, dz] of [[-12, 6], [-12, 9], [-12, 12]]) {
    const x = ORCHI.x + dx, z = ORCHI.z + dz, y = groundY(x, 0, z)
    for (let k = 0; k < 3; k++) add(box, M(x, y + 0.45 + k * 0.27, z, 0.2, 0.55, 0.25, 0.55), S.wood, k % 2 ? [0.88, 0.78, 0.55] : [0.82, 0.7, 0.48])
    add(cone, M(x, y + 1.42, z, 0.2 + Math.PI / 4, 0.5, 0.3, 0.5), S.wood, [0.5, 0.33, 0.21])
    discs.push({ x, z, r: 0.45, y0: y - 1, y1: y + 1.6 })
  }
  bench(ORCHI.x - 2, ORCHI.z - 4, 0.3)
  t.post(ORCHI.x - 4, ORCHI.z - 3, 0.6)
  // the keep: a round tower with battlements, a banner on its top, a door to the courtyard; a curtain wall round the
  // courtyard, banners and lanterns at its gate
  t.into(KEEPI.x, KEEPI.z)
  {
    const { x, z, r: kr, h } = KEEP, y = groundY(x, 0, z)
    add(new THREE.CylinderGeometry(kr, kr + 0.4, h, 28), M(x, y + h / 2 - 0.3, z), S.stone, STONE)
    add(new THREE.CylinderGeometry(kr + 0.35, kr + 0.35, 0.6, 28), M(x, y + h - 0.2, z), S.stone, STONE2)
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2
      add(block, M(x + Math.cos(a) * (kr + 0.1), y + h + 0.45, z + Math.sin(a) * (kr + 0.1), -a, 0.5, 0.75, 0.9), S.stone, STONE2)
    }
    for (let k = 0; k < 6; k++) {
      const a = 0.4 + k * 1.05, wy = y + 4 + (k % 3) * 3.5
      add(box, M(x + Math.cos(a) * (kr + 0.05), wy, z + Math.sin(a) * (kr + 0.05), -a, 0.12, 0.9, 0.3), S.iron)
    }
    // (its door, toward the courtyard: south-east)
    const da = Math.atan2(KEEPI.z + 3 - z, KEEPI.x - x)
    add(box, M(x + Math.cos(da) * (kr + 0.12), y + 1.1, z + Math.sin(da) * (kr + 0.12), -da, 0.12, 2.2, 1.2), S.wood, [0.42, 0.24, 0.16])
    t.hangLantern(x + Math.cos(da + 0.4) * (kr + 0.5), y + 2.6, z + Math.sin(da + 0.4) * (kr + 0.5))
    add(cyl, M(x, y + h + 2.2, z, 0, 0.06, 4.0, 0.06), S.wood, WOOD)
    t.cloth().add(new THREE.PlaneGeometry(1.8, 1.1, 8, 3).translate(0.9, 0, 0), M(x, y + h + 3.6, z, 0.2), S.banner, '#3d5aa8', q => Math.abs(q.x - x) + Math.abs(q.z - z))
    discs.push({ x, z, r: kr + 0.45, y0: y - 1, y1: y + h + 1 })
    t.levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: x, cz: z, r: kr + 0.2, y: y + h - 0.1, gx: 0, gz: 0 })
    // the curtain wall: round the courtyard but for its gate (south), banners hung either side of the gate
    t.wall(pts({ x: KEEPI.x, z: KEEPI.z + 3 }, 13, Math.PI / 2 + 0.32, Math.PI * 2.5 - 0.32, 20), 1.9)
    for (const sd of [-1, 1]) {
      const a = Math.PI / 2 + sd * 0.42, gx = KEEPI.x + Math.cos(a) * 13, gz = KEEPI.z + 3 + Math.sin(a) * 13, gy = groundY(gx, 0, gz)
      add(block, M(gx, gy + 1.6, gz, 0, 1.1, 3.2, 1.1), S.stone, STONE2)
      t.cloth().add(new THREE.PlaneGeometry(0.7, 1.6, 2, 6).translate(0, -0.8, 0), M(gx, gy + 3.0, gz + 0.58), S.banner, '#3d5aa8', q => (gy + 3.0 - q.y) * 0.4)
      t.hangLantern(gx, gy + 3.5, gz + 0.75)
      discs.push({ x: gx, z: gz, r: 0.7, y0: gy - 1, y1: gy + 3.2 })
    }
  }
  // the old temple: lanterns lit round its ruin (a hermit keeps them: folk.ts)
  t.into(FAR[0].x, FAR[0].z)
  for (const a of [0.4, 2.5, 4.4]) t.stoneLantern(FAR[0].x + Math.cos(a) * 13, FAR[0].z + Math.sin(a) * 13, a)

  // ======== Mirrormere: a crater of black glass. Columns of basalt round its shore and out of its water (one a stair up
  // out of it), stalks of light where palms would be; the boat folk's town of salvage on the water (houseboats of rust
  // and old paint under neon, aerials, dishes, lights strung along the boardwalks), the market barge, the hub's
  // pavilion of iron under a dome of glass, its fire; the Halo over the west islet, and the monolith under it; orbs of
  // light afloat round the hub; the isles afloat over it (a spring at each one's lip, a crystal on the highest, a high
  // board on the lowest); columns round the spout
  t.into(LAKE.x, LAKE.z)
  const W = LAKE_W
  const PAINTS = ['#7a3d26', '#1f5054', '#3c434c', '#4f5a3a', '#4a2c48', '#8a6a30', '#2c3e5e', '#8e2a26'].map(c => new THREE.Color(c))
  const HULLS = ['#2a2f36', '#3b2620', '#1f2b2e', '#4a3a2e', '#26222e'].map(c => new THREE.Color(c))
  const METAL = new THREE.Color('#5a5f66'), DARK = new THREE.Color('#25282e'), PLANK = new THREE.Color('#5e5048'), FLOATS = new THREE.Color('#2a2624')
  const WASH = ['#b8b0a0', '#6a7078', '#8a5a48', '#4a5a6a', '#a08a5a'].map(c => new THREE.Color(c))
  const NEON = [new THREE.Color(0.15, 0.85, 1.0), new THREE.Color(1.0, 0.22, 0.75), new THREE.Color(1.0, 0.62, 0.18)]
  const neon = (k: number, b = 3.2): [number, number, number] => [NEON[k % 3].r * b, NEON[k % 3].g * b, NEON[k % 3].b * b]
  const prism = new THREE.CylinderGeometry(1, 1, 1, 3).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2) // (along x, ridge up: base 1.73 wide at y -0.5, ridge at 1)
  const barrel = new THREE.CylinderGeometry(1, 1, 1, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2) // (along x, round side up)
  const cylZ = new THREE.CylinderGeometry(1, 1, 1, 8).rotateX(Math.PI / 2) // (along z: for a stick from a to b)
  const deckDisc = new THREE.CylinderGeometry(1, 1, 1, 28)
  const hex = new THREE.CylinderGeometry(1, 1, 1, 6), bead = new THREE.OctahedronGeometry(0.07, 0)
  const stick = (a: THREE.Vector3, b: THREE.Vector3, rad: number, surf: number, col: THREE.ColorRepresentation | [number, number, number], up = UP) =>
    add(cylZ, new THREE.Matrix4().lookAt(a, b, up).setPosition(a.clone().add(b).multiplyScalar(0.5)).multiply(M(0, 0, 0, 0, rad, rad, a.distanceTo(b))), surf, col)
  // a column of basalt from below the ground (or the water) to h over y: solid, and stood on if it's low enough to
  // reach (lean: tipped outward from (cx, cz), a little)
  const column = (x: number, z: number, y: number, h: number, rad: number, lean = 0, cx = x, cz = z) => {
    const a = Math.atan2(z - cz, x - cx), base = Math.min(y, W) - 3, len = y + h - base
    add(hex, M(x, base + len / 2, z, r() * 1.05, rad, len, rad, Math.sin(a) * lean, -Math.cos(a) * lean), S.basalt, [r(), 0, 0])
    discs.push({ x, z, r: rad * 0.9, y0: base, y1: y + h })
    if (lean < 0.05) t.levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: x, cz: z, r: rad * 0.86, y: y + h, gx: 0, gz: 0 })
  }
  // a stalk of light: a dark stem curving up, a bulb alight at its top, two or three smaller off it
  const stalk = (x: number, z: number, h: number, y = groundY(x, 0, z), k = 0) => {
    const a = r() * 6.28, lean = 0.25 + r() * 0.35, dx = Math.cos(a), dz = Math.sin(a), side = V(dz, 0, -dx)
    let p = V(x, y - 0.2, z)
    for (let i = 0; i < 5; i++) {
      const f = (i + 1) / 5, tilt = lean * f * f, q = p.clone().add(V(dx * Math.sin(tilt), Math.cos(tilt), dz * Math.sin(tilt)).multiplyScalar(h / 5))
      stick(p, q, 0.13 - 0.08 * f, S.bark, [0.16, 0.12, 0.2], side)
      if (i === 2 || i === 3) {
        const tip = q.clone().add(V(-dz * 0.7 * (i === 2 ? 1 : -1), 0.5, dx * 0.7 * (i === 2 ? 1 : -1)))
        stick(q, tip, 0.03, S.bark, [0.16, 0.12, 0.2], side)
        add(new THREE.SphereGeometry(0.12, 8, 6), M(tip.x, tip.y, tip.z), S.glow, neon(k + 1, 2.4))
      }
      p = q
    }
    add(new THREE.SphereGeometry(0.32, 12, 8), M(p.x, p.y + 0.2, p.z, 0, 1, 1.35, 1), S.glow, neon(k, 3))
    t.glows.push({ p: V(p.x, p.y + 0.2, p.z), color: NEON[k % 3], size: 1.6 })
    discs.push({ x, z, r: 0.18, y0: y - 1, y1: y + h })
  }
  // a cluster of crystals, alight
  const crystals = (x: number, z: number, y: number, n: number, k: number) => {
    const c = NEON[k % 3]
    for (let i = 0; i < n; i++) {
      const hh = 0.6 + r() * 1.8
      add(new THREE.OctahedronGeometry(1, 0), M(x + (r() - 0.5) * 1.2, y + hh * 0.3, z + (r() - 0.5) * 1.2, r() * 3, 0.18 + hh * 0.08, hh * 0.6, 0.18 + hh * 0.08, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7), S.crystal, [c.r * 1.4, c.g * 1.4, c.b * 1.4])
    }
    t.glows.push({ p: V(x, y + 0.8, z), color: c, size: 1.8 })
    discs.push({ x, z, r: 0.8, y0: y - 1, y1: y + 2 })
  }

  // ---- the boardwalks: planks on a row of floats; posts of iron with a tube of light; lights strung between them
  // (ax, az: which way its arm reaches; returns the arm's end)
  const pole = (x: number, z: number, y: number, ax: number, az: number, k = 0) => {
    add(box, M(x, (W - 0.6 + y + 2.8) / 2, z, 0, 0.12, y + 2.8 - W + 0.6, 0.12), S.iron, DARK)
    add(box, M(x + ax * 0.3, y + 2.75, z + az * 0.3, Math.atan2(-az, ax), 0.7, 0.07, 0.07), S.iron, DARK)
    add(box, M(x + ax * 0.6, y + 2.3, z + az * 0.6, 0, 0.07, 0.85, 0.07), S.glow, neon(k))
    t.lamp(V(x + ax * 0.6, y + 2.3, z + az * 0.6), NEON[k % 3], 1.5, 8, 0.7)
    discs.push({ x, z, r: 0.12, y0: y - 3, y1: y + 2.8 })
    return V(x + ax * 0.6, y + 2.8, z + az * 0.6)
  }
  // lights on a sagging wire from a to b
  const string = (a: THREE.Vector3, b: THREE.Vector3, k: number) => {
    const n = Math.max(2, Math.round(a.distanceTo(b) / 0.9)), at = (f: number) => a.clone().lerp(b, f).setY(a.y + (b.y - a.y) * f - 0.6 * 4 * f * (1 - f))
    for (let i = 0; i < 6; i++) stick(at(i / 6), at((i + 1) / 6), 0.008, S.iron, DARK)
    for (let i = 1; i < n; i++) {
      const q = at(i / n)
      add(bead, M(q.x, q.y - 0.08, q.z, 0, 1, 1.4, 1), S.glow, neon(k + i, 2.6))
    }
  }
  for (const [k, b] of BOARDWALKS.entries()) {
    const alongX = b.az === b.bz, L = Math.abs(alongX ? b.bx - b.ax : b.bz - b.az), sg = Math.sign(alongX ? b.bx - b.ax : b.bz - b.az)
    const at = (d: number, s: number) => (alongX ? V(b.ax + sg * d, 0, b.az + s) : V(b.ax + s, 0, b.az + sg * d))
    const mid = at(L / 2, 0)
    add(box, M(mid.x, WALK_Y - 0.07, mid.z, 0, alongX ? L : WALK_HALF * 2, 0.14, alongX ? WALK_HALF * 2 : L), S.floor, PLANK)
    for (const s of [-1, 1]) add(box, M(mid.x + (alongX ? 0 : s * (WALK_HALF - 0.06)), WALK_Y - 0.2, mid.z + (alongX ? s * (WALK_HALF - 0.06) : 0), 0, alongX ? L : 0.12, 0.16, alongX ? 0.12 : L), S.iron, DARK)
    for (let d = 1.2; d < L; d += 2.6) {
      const q = at(d, 0)
      add(new THREE.CylinderGeometry(0.34, 0.34, WALK_HALF * 1.9, 12), M(q.x, W + 0.05, q.z, alongX ? Math.PI / 2 : 0, 1, 1, 1, Math.PI / 2), S.iron, FLOATS)
    }
    let last: THREE.Vector3 | null = null
    for (let d = 6, i = 0; d < L - 2; d += 13, i++) {
      const s = i % 2 ? 1 : -1, q = at(d, s * (WALK_HALF + 0.12))
      const top = pole(q.x, q.z, WALK_Y, alongX ? 0 : -s, alongX ? -s : 0, k + i)
      if (last) string(last, top, i)
      last = top
    }
    if (k === 1 || k === 2) {
      // (the far ends: a platform, a bench on it, a pole each corner)
      const e = at(L + 2.5, 0)
      add(box, M(e.x, WALK_Y - 0.07, e.z, 0, 6, 0.14, 6), S.floor, PLANK)
      for (const [dx, dz] of [[-2.7, -2.7], [2.7, 2.7]]) pole(e.x + dx, e.z + dz, WALK_Y, -Math.sign(dx), 0, k)
      bench(e.x, e.z + 2.2, 0, WALK_Y)
      for (const [dx, dz] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) add(new THREE.CylinderGeometry(0.4, 0.4, 2.2, 12), M(e.x + dx, W + 0.05, e.z + dz, 0, 1, 1, 1, Math.PI / 2), S.iron, FLOATS)
    }
  }
  // the diving board off the west platform: a plank on a frame, a ladder up
  {
    const x0 = HUB.x - 65, z = HUB.z, y = WALK_Y + 1.2
    add(box, M(x0 - 2.25, y - 0.06, z, 0, 4.5, 0.1, 0.7), S.wood, [0.62, 0.6, 0.56])
    add(box, M(x0 - 2.25, y - 0.12, z, 0, 4.5, 0.03, 0.04), S.glow, neon(0, 2.4))
    for (const sd of [-1, 1]) {
      add(box, M(x0 + 0.1, (WALK_Y + y) / 2, z + sd * 0.35, 0, 0.12, y - WALK_Y, 0.12), S.iron, DARK)
      add(box, M(x0 - 1.2, (WALK_Y + y) / 2 - 0.1, z + sd * 0.35, 0, 0.1, y - WALK_Y - 0.2, 0.1), S.iron, DARK)
    }
    for (let k = 1; k < 4; k++) add(box, M(x0 + 0.1, WALK_Y + k * 0.3, z, 0, 0.06, 0.05, 0.75), S.iron, DARK)
  }

  // ---- the houseboats: a hull of patched steel, a deck, a cabin of old paint under a roof of sheet metal (gabled, a
  // half-barrel, or flat with a garden and a dish on it), round windows lamplit, neon along its eaves and a sign by its
  // door, an aerial with a red light, pipes, a rail; washing out on some, a dinghy tied up to others
  for (const hb of HOUSEBOATS) {
    const R = rng(900 + hb.seed), L = hb.len, B = hb.beam, y = BOAT_Y
    const ry = hb.ax ? (hb.dir > 0 ? 0 : Math.PI) : hb.dir > 0 ? -Math.PI / 2 : Math.PI / 2, c = Math.cos(ry), sn = Math.sin(ry)
    const P = (lx: number, ly: number, lz: number) => V(hb.x + c * lx + sn * lz, ly, hb.z - sn * lx + c * lz)
    const put = (g: THREE.BufferGeometry, lx: number, ly: number, lz: number, lry: number, sx: number, sy: number, sz: number, surf: number, col?: THREE.ColorRepresentation | [number, number, number], rx = 0, rz = 0) => {
      const q = P(lx, ly, lz)
      return add(g, M(q.x, q.y, q.z, ry + lry, sx, sy, sz, rx, rz), surf, col)
    }
    // (which side, in its own frame, the boardwalk is on)
    const wx = hb.ax ? 0 : -hb.side, wz = hb.ax ? -hb.side : 0, gz = Math.sign(wx * sn + wz * c)
    const paint = PAINTS[(hb.seed * 3 + 1) % PAINTS.length], hull = HULLS[hb.seed % HULLS.length], style = hb.seed % 3, nk = hb.seed % 3
    put(hullGeometry(), 0, y - 0.04, 0, 0, L / 3, 2.3, B / 1.24, S.iron, hull)
    put(deckDisc, 0, y - 0.07, 0, 0, L / 2 * 0.9, 0.12, B / 2 * 0.9, S.floor, PLANK)
    const cl = L * 0.46, cw = B * 0.7, ch = 2.25, cx = -L * 0.1, top = y + ch
    put(box, cx, y + ch / 2, 0, 0, cl, ch, cw, S.plaster, paint)
    put(box, cx, y + 0.12, 0, 0, cl + 0.06, 0.24, cw + 0.06, S.iron, DARK)
    if (style === 0) {
      put(prism, cx, top + 0.42, 0, 0, cl + 0.5, 0.85, (cw + 0.7) / 1.73, S.iron, METAL)
      put(new THREE.CylinderGeometry(0.16, 0.18, 0.9, 8), cx - cl * 0.3, top + 0.8, cw * 0.22, 0, 1, 1, 1, S.iron)
      t.chimneys.push(P(cx - cl * 0.3, top + 1.25, cw * 0.22))
    } else if (style === 1) {
      put(barrel, cx, top - 0.05, 0, 0, cl + 0.4, 0.95, cw / 2 + 0.25, S.iron, METAL)
    } else {
      // a flat roof, a garden on it (turf, a bed, bushes) and a dish turned to the sky
      put(box, cx, top + 0.06, 0, 0, cl + 0.3, 0.12, cw + 0.3, S.iron, DARK)
      put(box, cx - cl * 0.15, top + 0.22, 0, 0, cl * 0.55, 0.22, cw * 0.7, S.moss)
      t.boxBeds.push(P(cx - cl * 0.15, top + 0.33, 0))
      put(cyl, cx + cl * 0.3, top + 0.6, -cw * 0.2, 0, 0.05, 1.0, 0.05, S.iron, DARK)
      const dq = P(cx + cl * 0.3, top + 1.25, -cw * 0.2)
      t.cloth().add(new THREE.SphereGeometry(0.75, 14, 5, 0, Math.PI * 2, 0, 0.75), M(dq.x, dq.y, dq.z, r() * 6, 1, 1, 1, Math.PI + 0.6, 0), S.iron, [0.72, 0.74, 0.76], () => 0)
      for (const [dx, dz] of [[0.3, 0.35], [-0.3, -0.32]]) t.bushes.push(P(cx + cl * dx, top + 0.15, cw * dz))
    }
    // neon along the eaves on the walk's side and up the corner by the door; a sign by the door
    put(box, cx, top + 0.04, gz * (cw / 2 + 0.05), 0, cl, 0.05, 0.05, S.glow, neon(nk))
    put(box, cx + cl / 2 + 0.05, y + 1.1, gz * (cw / 2 + 0.05), 0, 0.05, 2.2, 0.05, S.glow, neon(nk))
    if (R() < 0.7) {
      put(box, cx + cl * 0.05, y + 1.95, gz * (cw / 2 + 0.06), 0, 1.1, 0.42, 0.04, S.iron, DARK)
      put(box, cx + cl * 0.05, y + 1.95, gz * (cw / 2 + 0.085), 0, 0.95, 0.3, 0.02, S.glow, neon(nk + 1, 2.2))
    }
    // an aerial with a red light at its top
    const ah = 2.5 + R() * 2.5
    put(cyl, cx - cl * 0.35, top + ah / 2, -gz * cw * 0.3, 0, 0.03, ah, 0.03, S.iron, DARK)
    put(cyl, cx - cl * 0.35, top + ah * 0.7, -gz * cw * 0.3, 0, 0.5, 0.02, 0.02, S.iron, DARK, 0, Math.PI / 2)
    put(new THREE.OctahedronGeometry(0.08, 0), cx - cl * 0.35, top + ah + 0.05, -gz * cw * 0.3, 0, 1, 1, 1, S.glow, [3.4, 0.25, 0.15])
    // windows: two down each side, one astern; a pipe down the side toward the water
    for (const sd of [-1, 1])
      for (const k of [-0.22, 0.2]) put(new THREE.CircleGeometry(0.3, 20), cx + cl * k, y + 1.35, sd * (cw / 2 + 0.02), sd > 0 ? 0 : Math.PI, 1, 1, 1, S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
    put(cyl, cx, y + 0.7, -gz * (cw / 2 + 0.1), 0, 0.08, cl * 0.9, 0.08, S.iron, [0.42, 0.3, 0.24], 0, Math.PI / 2)
    put(new THREE.CircleGeometry(0.32, 20), cx - cl / 2 - 0.02, y + 1.4, 0, -Math.PI / 2, 1, 1, 1, S.window, [WARM.r * 6, WARM.g * 6, WARM.b * 6])
    put(box, cx + cl / 2 + 0.03, y + 0.95, 0, 0, 0.08, 1.85, 0.85, S.iron, [0.3, 0.32, 0.34])
    const lq = P(cx + cl / 2 + 0.35, 0, gz * 0.62)
    t.hangLantern(lq.x, y + 2.3, lq.z)
    // the rail down the far side, posts and a top rail
    for (let k = 0; k < 6; k++) put(box, -L * 0.36 + k * L * 0.144, y + 0.45, -gz * (B / 2 * 0.86), 0, 0.06, 0.9, 0.06, S.iron, DARK)
    put(box, 0, y + 0.9, -gz * (B / 2 * 0.86), 0, L * 0.74, 0.06, 0.06, S.iron, DARK)
    // on its bow: a drum, a coil of rope, a plant
    put(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 12), L * 0.36, y + 0.4, -gz * 0.9, 0, 1, 1, 1, S.iron, [0.5, 0.28, 0.18])
    put(new THREE.TorusGeometry(0.22, 0.07, 6, 14), L * 0.25, y + 0.07, -gz * 1.2, 0, 1, 1, 1, S.thatch, [0.6, 0.52, 0.38], Math.PI / 2)
    if (R() < 0.6) t.bushes.push(P(L * 0.12, y, -gz * 1.3))
    // washing on a line, from the cabin to a pole at the stern
    if (R() < 0.55) {
      const a = P(cx - cl / 2, y + 2.0, -gz * cw * 0.3), b = P(-L * 0.46, y + 2.0, -gz * cw * 0.3)
      put(cyl, -L * 0.46, y + 1.0, -gz * cw * 0.3, 0, 0.04, 2.0, 0.04, S.iron, DARK)
      stick(a, b, 0.008, S.iron, [0.1, 0.1, 0.1])
      for (let k = 0; k < 3; k++) {
        const f = (k + 0.6) / 3.4, q = a.clone().lerp(b, f), top = q.y
        t.cloth().add(new THREE.PlaneGeometry(0.42, 0.55, 2, 3), M(q.x, q.y - 0.29, q.z, ry), S.cloth, WASH[(hb.seed + k) % WASH.length], p => (top - p.y) * 1.4)
      }
    }
    // a dinghy tied up on the far side
    if (R() < 0.45) put(hullGeometry(), L * 0.05, W + 0.32, -gz * (B / 2 + 0.95), 0.08, 0.85, 0.85, 0.85, S.iron, [0.42, 0.36, 0.3])
    // (solid: its cabin, its rail, and its hull below the deck)
    const aabb = (lx0: number, lx1: number, lz0: number, lz1: number, y0: number, y1: number) => {
      const a = P(lx0, 0, lz0), b = P(lx1, 0, lz1)
      boxes.push({ x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0, y1, z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) })
    }
    aabb(cx - cl / 2 - 0.05, cx + cl / 2 + 0.05, -cw / 2 - 0.05, cw / 2 + 0.05, y - 0.5, top + 1.2)
    aabb(-L * 0.38, L * 0.38, -gz * (B / 2 * 0.86) - 0.06, -gz * (B / 2 * 0.86) + 0.06, y - 0.5, y + 0.95)
    aabb(-L / 2 + 0.6, L / 2 - 0.6, -B / 2 + 0.3, B / 2 - 0.3, W - 2, W + 0.3)
  }

  // ---- the market barge: a raft of plates on floats, three stalls, the band's awning, lights strung round it
  {
    const { x0, x1, z0, z1 } = BARGE, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, y = W + 0.55
    add(box, M(mx, W + 0.2, mz, 0, x1 - x0 + 0.2, 0.55, z1 - z0 + 0.2), S.iron, FLOATS)
    add(box, M(mx, y - 0.06, mz, 0, x1 - x0, 0.12, z1 - z0), S.floor, PLANK)
    stall(mx - 5.5, z0 + 2.2, Math.PI, 0, y)
    stall(mx, z0 + 2.2, Math.PI, 1, y)
    stall(mx + 5.5, z0 + 2.2, Math.PI, 2, y)
    const aw = new THREE.PlaneGeometry(4.2, 3.2, 6, 4).rotateX(-Math.PI / 2 + 0.2)
    t.cloth().add(aw, M(x0 + 3, y + 2.5, z1 - 3, Math.PI / 2), S.awning, '#3a2a4a', q => Math.max(0, y + 2.6 - q.y) * 0.8)
    for (const [dx, dz] of [[-1.8, -1.4], [1.8, -1.4], [-1.8, 1.4], [1.8, 1.4]]) add(box, M(x0 + 3 + dx, y + 1.2, z1 - 3 + dz, 0, 0.1, 2.5, 0.1), S.iron, DARK)
    const tops = [V(x0 + 0.4, 0, z0 + 0.4), V(x1 - 0.4, 0, z0 + 0.4), V(x1 - 0.4, 0, z1 - 0.4), V(x0 + 0.4, 0, z1 - 0.4)].map((p, k) => pole(p.x, p.z, y, Math.sign(mx - p.x), 0, k))
    for (let k = 0; k < 4; k++) string(tops[k], tops[(k + 1) % 4], k)
    for (let k = 0; k < 6; k++) {
      const x = x1 - 1.5 - r() * 3, z = z1 - 1.2 - r() * 4
      if (k % 2) add(block, M(x, y + 0.3, z, r(), 0.6, 0.6, 0.6), S.iron, [0.35, 0.4, 0.36])
      else add(new THREE.CylinderGeometry(0.3, 0.3, 0.84, 12), M(x, y + 0.42, z), S.iron, [0.5, 0.28, 0.18])
      discs.push({ x, z, r: 0.45, y0: y - 1, y1: y + 0.8 })
    }
    boxes.push({ x0: x0 - 0.1, x1: x1 + 0.1, y0: W - 2, y1: W + 0.4, z0: z0 - 0.1, z1: z1 + 0.1 })
  }

  // ---- the hub: a pavilion of iron columns under a dome of glass, a ring of light round its eave; the fire, stalks of
  // light, posts round its edge
  {
    const px = HUB.x, pz = HUB.z - 4, y = groundY(px, 0, pz), rr = 4.2
    add(hex, M(px, y + 0.1, pz, 0, rr + 0.7, 0.6, rr + 0.7), S.basalt, [0.9, 0, 0])
    t.levels.push({ x0: 0, x1: 0, z0: 0, z1: 0, cx: px, cz: pz, r: rr + 0.5, y: y + 0.4, gx: 0, gz: 0 })
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8, cx = px + Math.cos(a) * rr, cz = pz + Math.sin(a) * rr
      add(new THREE.CylinderGeometry(0.16, 0.2, 3.2, 8), M(cx, y + 2.0, cz), S.iron, DARK)
      add(box, M(cx, y + 2.0, cz, -a, 0.04, 3.0, 0.04), S.glow, neon(0, 2))
      discs.push({ x: cx, z: cz, r: 0.25, y0: y - 1, y1: y + 3.8 })
    }
    // (the ring under the dome and the dome itself are seen from inside too: in the cloth, drawn both sides)
    t.cloth().add(new THREE.CylinderGeometry(rr + 0.45, rr + 0.45, 0.5, 40, 1, true), M(px, y + 4.0, pz), S.iron, DARK)
    add(new THREE.TorusGeometry(rr + 0.5, 0.05, 4, 48).rotateX(Math.PI / 2), M(px, y + 3.75, pz), S.glow, neon(0))
    t.cloth().add(new THREE.SphereGeometry(rr + 0.5, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2), M(px, y + 4.2, pz, 0, 1, 0.72, 1), S.crystal, [0.1, 0.4, 0.5])
    add(new THREE.OctahedronGeometry(1, 0), M(px, y + 8.0, pz, 0, 0.35, 1.1, 0.35), S.crystal, [0.3, 1.2, 1.5])
    t.glows.push({ p: V(px, y + 8.0, pz), color: NEON[0], size: 2.2 })
    t.hangLantern(px, y + 6.2, pz)
    for (const a of [0.9, 2.4, 3.9, 5.4]) bench(px + Math.cos(a) * 2.4, pz + Math.sin(a) * 2.4, Math.PI / 2 - a, y + 0.4)
    firePit(HUB.x, HUB.z + 5, [0.2, 1.4, 2.6, 3.8, 5.0])
    for (const [i, a] of [0.5, 1.2, 2.7, 3.5, 4.7, 5.6].entries()) stalk(HUB.x + Math.cos(a) * (HUB.r - 5.5 + r() * 2), HUB.z + Math.sin(a) * (HUB.r - 5.5 + r() * 2), 4.5 + r() * 2.5, undefined, i)
    for (const [i, a] of [0.78, 2.36, 3.93, 5.5].entries()) pole(HUB.x + Math.cos(a) * 11, HUB.z + Math.sin(a) * 11, groundY(HUB.x + Math.cos(a) * 11, 0, HUB.z + Math.sin(a) * 11), -Math.cos(a), -Math.sin(a), i)
  }

  // ---- out in the water: clusters of columns (a crystal or a stalk on the tallest), and the stair: columns rising
  // round and round out of the water to a top with a view
  for (const [dx, dz, h] of [[-18, 70, 11], [-74, -30, 9], [30, -62, 7], [-58, 2, 6]]) {
    const x = LAKE.x + dx, z = LAKE.z + dz
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI * 2 + r(), d = i ? 1.9 + r() * 0.8 : 0, hh = i ? h * (0.25 + 0.55 * r()) : h
      column(x + Math.cos(a) * d, z + Math.sin(a) * d, W, hh, i ? 0.9 + r() * 0.4 : 1.3)
    }
    if (h > 8) crystals(x, z, W + h, 5, 1)
    else stalk(x, z, 3.5, W + h, 2)
  }
  {
    const cx = LAKE.x + 74, cz = LAKE.z - 48
    // (spiralling in as it climbs, so a turn up never stands on a turn below; each step a jump up from the last, the
    // first one from the water)
    for (let i = 0, a = 0, d = 7.8; i < 16; i++, a += 2.2 / d, d -= 0.32) column(cx + Math.cos(a) * d, cz + Math.sin(a) * d, W, 0.2 + i * 0.95, 0.95)
    column(cx, cz, W, 15.8, 1.6)
    stalk(cx, cz, 4, W + 15.8, 1)
  }
  for (const [i, s] of ISLETS.slice(2).entries()) stalk(s.x + 1, s.z - 1, 5.5, undefined, i)

  // ---- round the shore: the crater's wall of columns (gaps where the walk comes ashore and where the lake spills),
  // a few giants; stalks of light and crystals by the water
  {
    for (let k = 0; k < 44; k++) {
      const a = (k / 44) * Math.PI * 2 + (r() - 0.5) * 0.06
      if (Math.abs(Math.atan2(Math.sin(a - OUTFLOW.a), Math.cos(a - OUTFLOW.a))) < 0.22 || Math.abs(a - Math.PI / 2) < 0.12) continue
      const rim = rimAt(LAKE, a), giant = k % 9 === 4
      for (let i = 0; i < (giant ? 4 : 6); i++) {
        const d = rim - 1.5 - r() * 6, aa = a + (r() - 0.5) * 0.06, x = LAKE.x + Math.cos(aa) * d, z = LAKE.z + Math.sin(aa) * d
        if (pathDist(x, z) < 2.5) continue
        const back = (rim - d) / 7
        column(x, z, groundY(x, 0, z), giant && !i ? 22 + r() * 12 : (2 + r() * 9) * (1.4 - back * 0.6), giant && !i ? 3 + r() : 0.9 + r() * 1.1, r() < 0.35 ? r() * 0.18 : 0, LAKE.x, LAKE.z)
      }
    }
    for (let k = 0, n = 0; k < 80 && n < 26; k++) {
      const a = r() * Math.PI * 2, d = rimAt(LAKE, a) - 9 - r() * 5, x = LAKE.x + Math.cos(a) * d, z = LAKE.z + Math.sin(a) * d
      if (Math.abs(a - OUTFLOW.a) < 0.2 || pathDist(x, z) < 2.5) continue
      if (n % 3 === 2) crystals(x, z, groundY(x, 0, z), 4 + Math.floor(r() * 4), n)
      else stalk(x, z, 4 + r() * 4, undefined, n)
      n++
    }
    // the lip it spills over: columns either side of the notch
    for (const sd of [-1, 1])
      for (let k = 0; k < 5; k++) {
        const a = OUTFLOW.a + Math.PI / 2, off = sd * (OUTFLOW.half + 0.9 + k * 1.5), back = -k * 1.4 - 1
        const x = OUTFLOW.x + Math.cos(a) * off + Math.cos(OUTFLOW.a) * back, z = OUTFLOW.z + Math.sin(a) * off + Math.sin(OUTFLOW.a) * back
        column(x, z, groundY(x, 0, z), 1.5 + k * 1.8 + r() * 2, 1.0 + r() * 0.4, 0.1, OUTFLOW.x, OUTFLOW.z)
      }
  }

  // ---- orbs of light afloat round the hub
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2 + r() * 0.2, d = HUB.r + 2 + r() * 9, x = HUB.x + Math.cos(a) * d, z = HUB.z + Math.sin(a) * d
    if (pathDist(x, z) < 2.2 || (x > BARGE.x0 - 1 && x < BARGE.x1 + 1 && z > BARGE.z0 - 1 && z < BARGE.z1 + 1)) continue
    add(new THREE.SphereGeometry(0.2, 10, 8), M(x, W + 0.16, z), S.glow, neon(k, 2.6))
    t.glows.push({ p: V(x, W + 0.2, z), color: NEON[k % 3], size: 0.6 })
  }

  // ---- the Halo: a ring of dark metal 34 m across, hung over the west islet with nothing holding it; a second ring
  // over it, a band of light under it where its water leaves, nodes round it with lights; under it, on the islet, the
  // monolith (columns, a crystal on the tallest), and a thread of light from it up to the ring
  {
    const { x, y, z, R: HR } = HALO, flat = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2)
    add(flat(new THREE.TorusGeometry(HR, 1.2, 10, 120)), M(x, y, z), S.iron, [0.16, 0.17, 0.2])
    add(flat(new THREE.TorusGeometry(HR + 1.9, 0.4, 6, 120)), M(x, y + 1.5, z), S.iron, [0.26, 0.27, 0.3])
    add(flat(new THREE.TorusGeometry(HR - 0.2, 0.16, 6, 120)), M(x, y - 1.12, z), S.glow, neon(0, 3.4))
    add(flat(new THREE.TorusGeometry(HR + 1.22, 0.1, 6, 120)), M(x, y + 0.2, z), S.glow, neon(1, 3))
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
      add(box, M(x + c * (HR + 0.6), y + 0.4, z + s * (HR + 0.6), -a, 3.2, 3.8, 2.0), S.iron, [0.2, 0.21, 0.24])
      add(box, M(x + c * (HR + 2.22), y + 0.4, z + s * (HR + 2.22), -a, 0.06, 2.4, 0.5), S.glow, neon(k % 2 ? 1 : 0, 3.2))
      t.glows.push({ p: V(x + c * (HR + 2.4), y + 0.4, z + s * (HR + 2.4)), color: NEON[k % 2 ? 1 : 0], size: 3.0 })
    }
    const g = groundY(x, 0, z), MH = 9
    column(x, z, g, MH, 1.1)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3
      column(x + Math.cos(a) * 2.4, z + Math.sin(a) * 2.4, g, 0.5 + (i % 3) * 0.9 + r() * 0.4, 0.8)
    }
    add(new THREE.OctahedronGeometry(1, 0), M(x, g + MH + 1.3, z, 0.3, 0.6, 1.4, 0.6), S.crystal, [0.3, 1.3, 1.7])
    add(new THREE.CylinderGeometry(0.06, 0.06, y - 1.2 - (g + MH + 2.6), 6), M(x, (y - 1.2 + g + MH + 2.6) / 2, z), S.glow, neon(0, 2.2))
    t.glows.push({ p: V(x, g + MH + 1.3, z), color: NEON[0], size: 4 })
    t.lamp(V(x, g + MH + 1.3, z), NEON[0], 2.2, 14, 0)
  }

  // ---- the isles afloat over it: stalks of light, a spring at the lip each fall leaves by (a pool, its run to the edge)
  for (const [k, s] of SKIES.entries()) {
    const top = (x: number, z: number) => groundY(x, 999, z), lip = skyLip(s)
    for (let i = 0; i < 2 + k; i++) {
      const a = lip.a + Math.PI + (i - 0.5 * (1 + k)) * 0.9, d = s.r * (0.35 + 0.3 * r()), x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d
      if (i % 2) tree(x, z, 2.6 + r() * 1.2, top(x, z))
      else stalk(x, z, 4 + r() * 2.5, top(x, z), i + k)
    }
    const ix = lip.x - Math.cos(lip.a) * 3.2, iz = lip.z - Math.sin(lip.a) * 3.2, py = top(ix, iz) - 0.05
    add(new THREE.CircleGeometry(1.9, 28).rotateX(-Math.PI / 2), M(ix, py, iz), S.spring)
    add(box, M((ix + lip.x) / 2, py - 0.02, (iz + lip.z) / 2, -lip.a, 3.4, 0.04, 1.6), S.spring)
    for (let j = 0; j < 9; j++) {
      const a = lip.a + 0.7 + (j / 8) * (Math.PI * 2 - 1.4), x = ix + Math.cos(a) * 2.2, z = iz + Math.sin(a) * 2.2
      add(hex, M(x, top(x, z) + 0.15, z, r(), 0.45, 0.5, 0.45), S.basalt, [r(), 0, 0])
    }
  }
  // (the highest: a crystal the spring wells up round, alight; the lowest: a bench, a flag, the high board)
  {
    const s = SKIES[1], lip = skyLip(s), ix = lip.x - Math.cos(lip.a) * 3.2, iz = lip.z - Math.sin(lip.a) * 3.2, y = groundY(ix, 999, iz)
    const CRYSTAL = new THREE.Color(0.45, 0.85, 1.0)
    for (let i = 0; i < 7; i++) {
      const hh = 0.8 + r() * 2.2, x = ix + (r() - 0.5) * 0.9, z = iz + (r() - 0.5) * 0.9
      add(new THREE.OctahedronGeometry(1, 0), M(x, y + hh * 0.3, z, r() * 3, 0.2 + hh * 0.08, hh * 0.6, 0.2 + hh * 0.08, (r() - 0.5) * 0.6, (r() - 0.5) * 0.6), S.crystal, [CRYSTAL.r * 1.6, CRYSTAL.g * 1.6, CRYSTAL.b * 1.6])
    }
    t.glows.push({ p: V(ix, y + 1.2, iz), color: CRYSTAL, size: 2.4 })
    discs.push({ x: ix, z: iz, r: 1.0, y0: y - 1, y1: y + 2.5 })
    const c = SPOUT.to, by = HIGH_BOARD.y
    bench(c.x + 2, c.z + 2.5, 0.6, groundY(c.x + 2, 999, c.z + 2.5))
    add(box, M(c.x, by - 0.06, HIGH_BOARD.z - 1, 0, 0.7, 0.1, 6), S.wood, [0.62, 0.6, 0.56])
    add(box, M(c.x, by - 0.12, HIGH_BOARD.z - 1, 0, 0.04, 0.03, 6), S.glow, neon(1, 2.4))
    for (const sd of [-1, 1]) add(box, M(c.x + sd * 0.3, by - 0.5, HIGH_BOARD.z + 1.2, 0, 0.12, 1.0, 0.12), S.iron, DARK)
    const fy = groundY(c.x - 2, 999, c.z - 1)
    add(cyl, M(c.x - 2, fy + 2.2, c.z - 1, 0, 0.05, 4.4, 0.05), S.iron, DARK)
    t.cloth().add(new THREE.PlaneGeometry(1.3, 0.8, 6, 2).translate(0.65, 0, 0), M(c.x - 2, fy + 3.9, c.z - 1, 0.4), S.banner, '#b0307a', q => Math.abs(q.x - c.x + 2) + Math.abs(q.z - c.z + 1))
  }
  // the spout: a ring of columns awash round it, their tops alight (its water is isles.ts's)
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, x = SPOUT.x + Math.cos(a) * 2.7, z = SPOUT.z + Math.sin(a) * 2.7
    column(x, z, W, 0.15 + (k % 3) * 0.25, 0.75)
  }
  t.glows.push({ p: V(SPOUT.x, W + 0.3, SPOUT.z), color: NEON[0], size: 1.6 })

  // ---- the airship that goes round: its own mesh, at its own origin (isles.ts flies it)
  const ship = new Kit()
  airship(ship, 0, 0, 0, 0, ENVELOPES[2])

  t.into(0, 0)
  return { fires, steam, sprays, ship, docks }
}
