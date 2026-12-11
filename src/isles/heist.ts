// Haven's heist (assasins-plan.md step 5). The village's skystone was stolen and broken in three; Haven keeps one shard
// in its clock tower's belfry, locked, and Brandt, captain of its watch, carries the key. E at the shrine tells you.
// Lift the key (from behind him, unseen, or off him once he's down), climb to the belfry, take the shard (the bell, and
// the whole watch after you), lose them and bring it home to the shrine. It's too heavy to fly with, and the map won't
// take you while they're after you; beaten, or fallen into the clouds, and it's back in the belfry.
// Purses lie about Haven (its stalls' counters, its houses' tables): taken where a guard sees, the alarm. What you carry
// is lost if you're beaten, and banked as you come home (the purses are back then); coins build the village up: E at a
// plot (a watchtower by the square, gates at the bridges). Everything here is the isles' material: no new programs.
// The other two shards (step 6), in any order: Frostpeak's on its summit, Mirrormere's on the west islet under the
// Halo, each over its town's champion's shoulder (put them down first) and round with three ward lanterns that stop
// fliers near (E puts one out; they're lit again if you're beaten). One shard at a time. All three home, the stone's
// whole: the shards come together over the shrine, and the sky's lit up.
// Your isle under attack (step 7): at dusk, with a shard home, the town it came from sends three raiders for it, over
// one of the village's bridges (the watch's machinery runs them: watch.ts, `Watch.raid`). They go for the shrine; one
// takes the shard and runs back over the bridge with it, and if they make it, it's theirs again. Put them all down
// (30 coins), or the runner (the shard's back). The watchtower's lookout sees them come and marks them; the gates
// hold them a while at the bridge's end; a snare on each way in catches the first over it; two wardens, taken on at
// the guard post, stand by the shrine and fight them (watch.ts). With no shard home, Haven's raiders come now and
// then for the village's coffer by the shrine instead: the runner takes a third of it.
import * as THREE from 'three'
import type { Box } from '../base/cistern'
import type { Person } from '../city/folk'
import { sound } from '../audio/sound'
import type { Walker } from '../people/walker'
import { folkGround, type IsleFolk } from './folk'
import { Kit, S } from './land'
import { BRIDGES, CAIRN, CLOCK, FROST, HUB, ISLETS, LEDGE, MAIN, PATHS, PLAZA, PURSES, SHRINE, WALK_Y, groundY, mainTop, rng, type Bridge } from './shape'
import { M } from './village'
import type { Watch } from './watch'

const SAVE = 'll-isle-heist'
const KEY = 0, SHARD = 1, HOME = 2, DONE = 3 // (the stages; -1: not begun)
const TOWER = { x: 14.5, z: 4.5 } // where the watchtower goes
const POST = { x: -11.8, z: 5.2 } // the guard post, west of the square
const COFFER = { x: SHRINE.x - 2.12, z: SHRINE.z + 2.12 } // the village's coins, at the shrine's foot
const SNARES = 4, WARDENS = 8 // (the builds' bits: the watchtower 1, the gates 2, these)
const _v = new THREE.Vector3()
// the other two: where each shard stands (on the ground there), its champion, its wards (x, z, and y if not the
// ground's), how near them you can't fly, and where it is, told
const RIVALS = [
  { id: 'frost', name: 'Frostpeak', champ: 'Ingrid', at: [CAIRN.x - 1.4, CAIRN.z - 1.4], r: 70, where: 'Frostpeak\'s is on its summit',
    wards: [[FROST.x + 4.4, FROST.z - 8], [LEDGE.x - 6, LEDGE.z - 9.5], [CAIRN.x + 2.4, CAIRN.z - 1.6]] },
  { id: 'lake', name: 'Mirrormere', champ: 'Corvin', at: [ISLETS[1].x - 2.6, ISLETS[1].z + 3.1], r: 55, where: 'Mirrormere\'s is on the west islet, under the Halo',
    wards: [[ISLETS[1].x + 1.6, ISLETS[1].z + 4], [HUB.x - 62, HUB.z + 2.4, WALK_Y], [HUB.x - 0.85, HUB.z + 47.5, WALK_Y]] },
]
// whose shard (0 Haven, 1 Frostpeak, 2 Mirrormere), their raiders in their watch's colours; the village's bridges' far
// ends, in BRIDGES' order
const TOWN = ['Haven', 'Frostpeak', 'Mirrormere'], HUE = [0.7, 3.6, 5.0], HAMLET = ['the Market', 'the Mill', 'the Lookout']
const AWAY = -500 // (raiders out of sight, under the clouds, till they come)
const near = (P: THREE.Vector3, q: THREE.Vector3) => Math.hypot(P.x - q.x, P.z - q.z) < 1.6 && Math.abs(P.y - q.y) < 2
type Rival = { name: string; where: string; r: number; at: THREE.Vector3; champ: Person | undefined; shard: THREE.Mesh; wards: THREE.Mesh[]; lit: number; state: number }

export class Heist {
  /** a line to show for a while */
  onSay: (s: string, secs: number) => void = () => {}
  /** what's built and shown in the village, and in Haven (isles.ts shows each in its region only) */
  readonly home = new THREE.Group()
  readonly haven = new THREE.Group()
  readonly frost = new THREE.Group()
  readonly lake = new THREE.Group()
  /** all three shards home: the sky lit up */
  onWhole = () => {}
  stage = -1
  coins = 0 // at home
  carried = 0 // on you
  private built = 0 // (a bit a build)
  private readonly purses: THREE.Mesh[] = []
  private gone = false // (any purse taken: they're back once you're home)
  private readonly worth: number[] = []
  private readonly shard: THREE.Mesh
  private readonly homeShards: THREE.Mesh[] = [] // (Haven's, Frostpeak's, Mirrormere's)
  private readonly rivals: Rival[] = [] // (0: in place, 1: on you, 2: home)
  private readonly builds: { name: string; cost: number; x: number; z: number; mesh: THREE.Mesh; sign: THREE.Mesh }[] = []
  private readonly brandt: Person | undefined
  private readonly belfry: THREE.Vector3
  private readonly shrine: THREE.Vector3
  private obj = document.getElementById('objective')!
  private objShown = ''
  private heavyT = 0
  private saved: number[] = []
  private readonly raiders: Person[]
  private readonly ways: { b: Bridge; gx: number; gz: number }[] = [] // (the village's bridges, and where their gates are)
  private raidT = -1 // (s into a raid; -1, none)
  private from = 0 // (whose raiders)
  private way = 0 // (over which bridge)
  private carrier: Person | null = null
  private readonly holdT = [0, 0, 0] // (s each's been held at the gates; -1, through)
  private armed = false // (by day: raiders at the next dusk)
  private forCoins = false // (this raid's for the coffer, not a shard)
  private loot = 0 // (coins the runner has)
  private readonly snares: { x: number; z: number; loop: THREE.Mesh; armed: boolean }[] = []
  private readonly wardens: Person[]
  private readonly coffer: THREE.Mesh
  private readonly sack: THREE.Mesh
  prompt = ''
  /** missions.ts: a goal of its own, shown in place of the heist's (the lessons, before the story); and a line under
   * it (a contract) */
  lead = ''
  also = ''

  constructor(private readonly folk: IsleFolk, private readonly watch: Watch, boxes: Box[], material: THREE.Material) {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? '{}')
      this.stage = s.stage ?? -1
      this.coins = s.coins ?? 0
      this.built = s.built ?? 0
      this.saved = s.rivals ?? []
    } catch {}
    this.brandt = folk.people.find(p => p.name === 'Brandt')
    // the shard on its stand in the belfry, beside the bell
    this.belfry = new THREE.Vector3(CLOCK.x, groundY(CLOCK.x, 0, CLOCK.z) + CLOCK.h - 2.35, CLOCK.z - 1.45)
    const crystal = () => {
      const k = new Kit()
      k.add(new THREE.OctahedronGeometry(0.16, 0), M(0, 0, 0, 0.4, 0.8, 2.1, 0.7), S.crystal, [0.55, 0.8, 1.0])
      k.add(new THREE.OctahedronGeometry(0.07, 0), M(0, 0, 0, 0.4, 0.8, 2.6, 0.7), S.glow, [1.4, 2.4, 3.6])
      return k
    }
    const stand = crystal()
    stand.add(new THREE.CylinderGeometry(0.05, 0.12, 0.9, 8), M(0, -0.88, 0), S.iron, 0x3a3a40)
    stand.add(new THREE.CylinderGeometry(0.2, 0.06, 0.08, 10), M(0, -0.42, 0), S.iron, 0x3a3a40)
    this.shard = stand.mesh(material)
    this.shard.matrixAutoUpdate = true // (Kit's meshes are still; these two are placed)
    this.shard.position.set(this.belfry.x, this.belfry.y + 0.9, this.belfry.z)
    this.haven.add(this.shard)
    // the shards come home: over the shrine's hands, round its star
    this.shrine = new THREE.Vector3(SHRINE.x, mainTop(PLAZA.x, PLAZA.z), SHRINE.z)
    const cg = crystal().mesh(material).geometry
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(cg, material)
      m.position.set(SHRINE.x + Math.cos(i * 2.09) * 0.5, this.shrine.y + 2.3, SHRINE.z + Math.sin(i * 2.09) * 0.5)
      this.homeShards.push(m)
      this.home.add(m)
    }
    // the other two: each shard on its stand, its ward lanterns (a stone post, an iron cap; the light, a mesh each, out
    // when put out)
    const post = new Kit(), light = new Kit()
    post.add(new THREE.BoxGeometry(0.26, 1.5, 0.26), M(0, 0.75, 0), S.stone, 0x8a8a94)
    post.add(new THREE.BoxGeometry(0.4, 0.08, 0.4), M(0, 1.52, 0), S.iron, 0x3a3a40)
    post.add(new THREE.ConeGeometry(0.26, 0.24, 4), M(0, 2.05, 0, Math.PI / 4), S.iron, 0x3a3a40)
    light.add(new THREE.OctahedronGeometry(0.17, 0), M(0, 1.75, 0, 0, 1, 1.5, 1), S.glow, [0.9, 1.6, 2.6])
    const lg = light.mesh(material).geometry, wg = post.mesh(material).geometry
    for (const [i, R] of RIVALS.entries()) {
      const g = this[R.id as 'frost' | 'lake'], y = groundY(R.at[0], 999, R.at[1])
      const r: Rival = { name: R.name, where: R.where, r: R.r, at: new THREE.Vector3(R.at[0], y, R.at[1]), champ: folk.people.find(p => p.name === R.champ), shard: new THREE.Mesh(this.shard.geometry, material), wards: [], lit: 7, state: this.saved[i] ?? 0 }
      r.shard.position.set(r.at.x, y + 1.33, r.at.z)
      g.add(r.shard)
      const posts = new Kit()
      for (const [x, z, wy] of R.wards) {
        const h = wy ?? groundY(x, 999, z), m = new THREE.Mesh(lg, material)
        posts.parts.push(wg.clone().applyMatrix4(M(x, h, z)))
        m.position.set(x, h, z)
        boxes.push({ x0: x - 0.15, x1: x + 0.15, z0: z - 0.15, z1: z + 0.15, y0: h - 0.5, y1: h + 2.2 })
        r.wards.push(m)
        g.add(m)
      }
      g.add(posts.mesh(material))
      this.rivals.push(r)
    }
    // Haven's purses: a sack and a few coins
    const purse = new Kit()
    purse.add(new THREE.SphereGeometry(0.085, 10, 8), M(0, 0.07, 0, 0, 1, 0.85, 1), S.cloth, 0x7a5434)
    purse.add(new THREE.CylinderGeometry(0.03, 0.045, 0.06, 8), M(0, 0.15, 0), S.cloth, 0x6a4628)
    for (const [x, z] of [[0.12, 0.03], [0.1, -0.07], [0.15, -0.02]]) purse.add(new THREE.CylinderGeometry(0.028, 0.028, 0.008, 10), M(x, 0.004 + z * 0.02, z), S.iron, 0xd8a838)
    const pg = purse.mesh(material).geometry, r = rng(5)
    for (const p of PURSES) {
      const m = new THREE.Mesh(pg, material)
      m.position.copy(p)
      m.rotation.y = r() * 6.28
      this.purses.push(m)
      this.worth.push(3 + Math.floor(r() * 6))
      this.haven.add(m)
    }
    // the village's coffer at the shrine's foot (shown while there are coins in it), and a sack of them, a runner's
    {
      const k = new Kit(), y = groundY(COFFER.x, 99, COFFER.z), ry = Math.atan2(COFFER.x - SHRINE.x, COFFER.z - SHRINE.z)
      k.add(new THREE.BoxGeometry(0.86, 0.42, 0.54), M(0, 0.21, 0), S.wood, 0x7a5232)
      k.add(new THREE.CylinderGeometry(0.27, 0.27, 0.86, 12, 1, false, 0, Math.PI), M(0, 0.42, 0, 0, 1, 1, 1, 0, Math.PI / 2), S.wood, 0x8a6040)
      for (const x of [-0.3, 0.3]) {
        k.add(new THREE.BoxGeometry(0.06, 0.44, 0.56), M(x, 0.22, 0), S.iron, 0x3a3a40)
        k.add(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 12, 1, false, 0, Math.PI), M(x, 0.42, 0, 0, 1, 1, 1, 0, Math.PI / 2), S.iron, 0x3a3a40)
      }
      k.add(new THREE.BoxGeometry(0.12, 0.14, 0.04), M(0, 0.42, 0.28), S.iron, 0xd8a838)
      this.coffer = k.mesh(material)
      this.coffer.matrixAutoUpdate = true
      this.coffer.position.set(COFFER.x, y, COFFER.z)
      this.coffer.rotation.y = ry
      boxes.push({ x0: COFFER.x - 0.42, x1: COFFER.x + 0.42, z0: COFFER.z - 0.42, z1: COFFER.z + 0.42, y0: y - 0.5, y1: y + 0.66, on: () => this.coffer.visible })
      this.sack = new THREE.Mesh(pg, material)
      this.sack.scale.setScalar(2.4)
      this.sack.visible = false
      this.home.add(this.coffer, this.sack)
    }
    // the builds: a sign at each plot till it's built
    const sign = new Kit()
    sign.add(new THREE.BoxGeometry(0.1, 1.3, 0.1), M(0, 0.65, 0), S.wood, 0x6a4a30)
    sign.add(new THREE.BoxGeometry(0.7, 0.4, 0.05), M(0, 1.1, 0.06), S.wood, 0xb08a5a)
    const signGeo = sign.mesh(material).geometry
    const add = (name: string, cost: number, x: number, z: number, k: Kit, colliders: Box[]) => {
      const b = { name, cost, x, z, mesh: k.mesh(material), sign: new THREE.Mesh(signGeo, material) }
      const i = this.builds.length, on = () => (this.built & (1 << i)) !== 0
      b.sign.position.set(x, groundY(x, 99, z), z)
      b.sign.lookAt(_v.set(PLAZA.x, b.sign.position.y, PLAZA.z))
      for (const c of colliders) boxes.push({ ...c, on })
      this.home.add(b.mesh, b.sign)
      this.builds.push(b)
    }
    {
      // a watchtower of timber by the square, a platform with a parapet up top, a roof of thatch over it
      const { x, z } = TOWER, y = mainTop(x, z), k = new Kit(), H = 7
      k.add(new THREE.BoxGeometry(2.4, H, 2.4), M(x, y + H / 2 - 0.3, z), S.wood, 0x8a6440)
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        k.add(new THREE.BoxGeometry(0.32, H + 0.6, 0.32), M(x + dx * 1.25, y + H / 2, z + dz * 1.25), S.wood, 0x5a3e26)
        k.add(new THREE.BoxGeometry(0.16, 2.2, 0.16), M(x + dx * 1.35, y + H + 1.1, z + dz * 1.35), S.wood, 0x5a3e26)
      }
      k.add(new THREE.BoxGeometry(3.1, 0.25, 3.1), M(x, y + H, z), S.wood, 0x6a4a30)
      for (const [dx, dz, sx, sz] of [[0, -1, 3.1, 0.12], [0, 1, 3.1, 0.12], [-1, 0, 0.12, 3.1], [1, 0, 0.12, 3.1]]) k.add(new THREE.BoxGeometry(sx, 0.9, sz), M(x + dx * 1.49, y + H + 0.57, z + dz * 1.49), S.wood, 0x7a5636)
      k.add(new THREE.ConeGeometry(2.5, 1.7, 4), M(x, y + H + 3.0, z, Math.PI / 4), S.thatch, 0xc8a060)
      add('a watchtower', 40, x - 2.6, z - 1.2, k, [
        { x0: x - 1.4, x1: x + 1.4, z0: z - 1.4, z1: z + 1.4, y0: y - 1, y1: y + H + 0.12 },
        ...[[0, -1, 1.55, 0.06], [0, 1, 1.55, 0.06], [-1, 0, 0.06, 1.55], [1, 0, 0.06, 1.55]].map(([dx, dz, hx, hz]) => ({ x0: x + dx * 1.49 - hx, x1: x + dx * 1.49 + hx, z0: z + dz * 1.49 - hz, z1: z + dz * 1.49 + hz, y0: y + H + 0.12, y1: y + H + 1.02 })),
      ])
    }
    {
      // gates at the village's ends of its bridges: two stone posts, a beam and a little roof over the way
      const k = new Kit(), cols: Box[] = []
      let sx = 0, sz = 0
      for (const b of BRIDGES) {
        if (Math.hypot(b.ax - MAIN.x, b.az - MAIN.z) > 90) continue // (the village's own)
        const L = Math.hypot(b.bx - b.ax, b.bz - b.az), dx = (b.bx - b.ax) / L, dz = (b.bz - b.az) / L, gx = b.ax - dx * 1.4, gz = b.az - dz * 1.4
        const y = groundY(gx, b.ay + 2, gz), ry = Math.atan2(dx, dz), w = b.half + 0.55
        for (const s of [-1, 1]) {
          const px = gx + dz * w * s, pz = gz - dx * w * s
          k.add(new THREE.BoxGeometry(0.5, 3.4, 0.5), M(px, y + 1.6, pz, ry), S.stone, 0xb8b0a0)
          k.add(new THREE.BoxGeometry(0.62, 0.2, 0.62), M(px, y + 3.35, pz, ry), S.stone, 0x9a9284)
          cols.push({ x0: px - 0.3, x1: px + 0.3, z0: pz - 0.3, z1: pz + 0.3, y0: y - 1, y1: y + 3.45 })
        }
        k.add(new THREE.BoxGeometry(2 * w + 0.7, 0.3, 0.4), M(gx, y + 3.6, gz, ry), S.wood, 0x5a3e26)
        k.add(new THREE.BoxGeometry(2 * w + 1.1, 0.12, 1.1), M(gx, y + 3.81, gz, ry), S.tile, [0.66, 0.3, 0.2])
        ;(sx = gx - dx * 1.5 + dz * (w + 1.2)), (sz = gz - dz * 1.5 - dx * (w + 1.2))
        this.ways.push({ b, gx, gz })
      }
      add('gates at the bridges', 60, sx, sz, k, cols)
    }
    {
      // snares: one on each way in, a few metres past its gate (a stake, and a noose of rope laid in the grass)
      const k = new Kit(), loop = new Kit()
      loop.add(new THREE.TorusGeometry(0.3, 0.022, 4, 18), M(0, 0.03, 0, 0, 1, 1, 1, Math.PI / 2), S.wood, 0xa08050)
      const lg = loop.mesh(material).geometry
      for (const { b } of this.ways) {
        const way = PATHS.find(p => p[0][0] === b.ax && p[0][1] === b.az)!, [nx, nz] = way[1], L = Math.hypot(nx - b.ax, nz - b.az)
        const x = b.ax + ((nx - b.ax) / L) * 4.5, z = b.az + ((nz - b.az) / L) * 4.5, y = groundY(x, 99, z)
        k.add(new THREE.CylinderGeometry(0.025, 0.04, 0.55, 5), M(x + 0.34, y + 0.16, z, 0, 1, 1, 1, 0, 0.35), S.wood, 0x5a3e26)
        k.add(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 3), M(x + 0.22, y + 0.2, z, 0, 1, 1, 1, 0, 1.2), S.wood, 0xa08050)
        const m = new THREE.Mesh(lg, material)
        m.position.set(x, y, z)
        this.home.add(m)
        this.snares.push({ x, z, loop: m, armed: true })
      }
      add('snares on the ways in', 30, -8.2, 0.5, k, [])
    }
    {
      // a guard post west of the square: a lean-to of timber under thatch, a rack of spears, a bench; two wardens
      const { x, z } = POST, y = Math.max(...[[-1.4, -1.2], [1.4, -1.2], [-1.4, 1.2], [1.4, 1.2]].map(([a, b]) => groundY(x + a, 99, z + b))), k = new Kit()
      k.add(new THREE.BoxGeometry(2.9, 0.7, 2.5), M(x, y - 0.25, z), S.wood, 0x6a4a30)
      for (const [dx, dz, h] of [[-1.35, -1.15, 2.65], [-1.35, 1.15, 2.65], [1.35, -1.15, 2.2], [1.35, 1.15, 2.2]]) k.add(new THREE.BoxGeometry(0.16, h, 0.16), M(x + dx, y + 0.1 + h / 2, z + dz), S.wood, 0x5a3e26)
      k.add(new THREE.BoxGeometry(0.1, 2.3, 2.4), M(x - 1.4, y + 1.33, z), S.wood, 0x7a5636)
      k.add(new THREE.BoxGeometry(3.4, 0.14, 3.0), M(x - 0.05, y + 2.5, z, 0, 1, 1, 1, 0, -0.16), S.thatch, 0xc8a060)
      k.add(new THREE.BoxGeometry(0.08, 0.08, 1.8), M(x - 1.25, y + 1.5, z), S.wood, 0x5a3e26)
      for (let i = 0; i < 4; i++) {
        k.add(new THREE.CylinderGeometry(0.02, 0.02, 2.0, 5), M(x - 1.18, y + 1.2, z - 0.7 + i * 0.46, 0, 1, 1, 1, 0, 0.08), S.wood, 0x8a6a44)
        k.add(new THREE.ConeGeometry(0.04, 0.18, 4), M(x - 1.1, y + 2.28, z - 0.7 + i * 0.46), S.iron, 0x9a9aa4)
      }
      k.add(new THREE.BoxGeometry(0.4, 0.08, 1.6), M(x + 0.4, y + 0.62, z - 0.95), S.wood, 0x8a6440)
      for (const dz of [-0.6, 0.6]) k.add(new THREE.BoxGeometry(0.3, 0.44, 0.08), M(x + 0.4, y + 0.4, z - 0.95 + dz), S.wood, 0x6a4a30)
      add('a guard post, and two wardens to keep it', 80, x + 2.3, z + 1.7, k, [
        { x0: x - 1.45, x1: x + 1.45, z0: z - 1.25, z1: z + 1.25, y0: y - 1, y1: y + 0.1 }, // (its floor, to stand on)
        { x0: x - 1.5, x1: x - 1.3, z0: z - 1.25, z1: z + 1.25, y0: y - 1, y1: y + 2.45 },
        ...[[1.35, -1.15], [1.35, 1.15]].map(([dx, dz]) => ({ x0: x + dx - 0.1, x1: x + dx + 0.1, z0: z + dz - 0.1, z1: z + dz + 0.1, y0: y - 1, y1: y + 2.3 })),
      ])
    }
    this.raiders = ['Vesper', 'Sloane', 'Rook'].flatMap(n => folk.people.filter(p => p.name === n))
    for (const p of this.raiders) p.pos.y = AWAY
    this.wardens = ['Garth', 'Tilda'].flatMap(n => folk.people.filter(p => p.name === n))
    for (const p of this.wardens) p.pos.y = AWAY
    if (this.built & WARDENS) this.muster()
    this.show()
  }

  /** E: whatever there is to do here. False if nothing (then E talks). */
  use(you: Walker) {
    const P = you.pos
    if (this.stage === KEY && this.brandt && this.watch.canLift(this.brandt, P)) {
      this.stage = SHARD
      this.watch.theft()
      sound.clang()
      this.onSay('You have the belfry\'s key. Now up the clock tower.', 5)
      return this.save()
    }
    if (this.stage === SHARD && P.distanceTo(this.belfry) < 1.6) {
      if (this.carrying) return this.onSay('One shard at a time: they\'re heavy.', 4), true
      this.stage = HOME
      this.watch.uproar()
      sound.bell()
      this.onSay('The shard! And there goes the bell: get it home. It\'s too heavy to fly with.', 6)
      return this.show()
    }
    if (this.stage < SHARD && P.distanceTo(this.belfry) < 1.6) return this.onSay('The case is locked. Brandt, captain of the watch, has its key.', 4), true
    for (const r of this.rivals) {
      for (let i = 0; i < 3; i++)
        if (r.lit & (1 << i) && near(P, r.wards[i].position)) {
          r.lit &= ~(1 << i)
          this.watch.theft()
          sound.thud(3)
          this.onSay(r.lit ? 'The ward lantern is out.' : `${r.name}'s wards are out: you can fly there now.`, 4)
          return this.show()
        }
      if (r.state || !near(P, r.at)) continue
      if (r.champ && !this.watch.isDown(r.champ)) return this.onSay(`${r.champ.name}, ${r.name}'s champion, stands over it: put them down first.`, 5), true
      if (this.carrying) return this.onSay('One shard at a time: they\'re heavy.', 4), true
      r.state = 1
      this.watch.uproar()
      sound.bell()
      this.onSay(`${r.name}'s shard! The whole watch is coming: get it home.`, 6)
      return this.show()
    }
    for (let i = 0; i < this.purses.length; i++)
      if (this.purses[i].visible && P.distanceToSquared(_v.copy(this.purses[i].position).setY(this.purses[i].position.y - 0.8)) < 1.4) {
        this.purses[i].visible = false
        this.gone = true
        this.carried += this.worth[i]
        this.watch.theft()
        sound.clang()
        return this.show()
      }
    if (Math.hypot(P.x - SHRINE.x, P.z - SHRINE.z) < 3.2) {
      if (this.stage < 0) {
        this.stage = KEY
        this.onSay('The village\'s skystone was stolen and broken in three: Haven, Frostpeak and Mirrormere keep a shard each. Haven first: its shard is in the clock tower\'s belfry, locked, and Brandt, captain of its watch, has the key.', 12)
        return this.save()
      }
      if (this.carrying) {
        const r = this.rivals.find(r => r.state === 1)
        if (r) r.state = 2
        else this.stage = DONE
        this.coins += 50
        sound.bell()
        if (this.whole) (this.coins += 100), this.onWhole(), this.onSay('The skystone is whole again! The village gives you 150 coins, and lights up the sky.', 10)
        else this.onSay(`${(this.stage === DONE ? 1 : 0) + this.rivals.filter(r => r.state === 2).length === 1 ? 'One shard' : 'Two shards'} of three home, and 50 coins for you. Its town will send raiders for it at dusk: coins build the village's defences (the plots by the square and the bridges).`, 10)
        return this.save()
      }
    }
    for (let i = 0; i < this.builds.length; i++) {
      const b = this.builds[i]
      if (this.built & (1 << i) || Math.hypot(P.x - b.x, P.z - b.z) > 2.2) continue
      if (this.coins < b.cost) return this.onSay(`${b.cost} coins for ${b.name}: you have ${this.coins} at home. Haven's purses…`, 4), true
      this.coins -= b.cost
      this.built |= 1 << i
      sound.thud(4, true)
      if (1 << i === WARDENS) this.muster(), this.onSay('Garth and Tilda will keep the shrine, and see raiders off with you.', 6)
      if (1 << i === SNARES) this.onSay('A snare on each way in from the bridges: each catches the first raider over it.', 6)
      return this.save()
    }
    return false
  }

  /** How far the story's come (missions.ts's journal): each town's shard home, the stone whole, everything built. */
  get story() {
    return { haven: this.stage === DONE, frost: this.rivals[0]?.state === 2, lake: this.rivals[1]?.state === 2, whole: this.whole, built: this.built === (1 << this.builds.length) - 1 }
  }
  /** Coins paid (a contract, the lessons): home at once. */
  pay(n: number) {
    this.coins += n
    this.save()
  }
  /** Where the story's next step is (missions.ts's marker): the shrine, Brandt, the belfry, a champion or a shard, the
   * runner in a raid, a plot to build. False if there's nowhere. */
  aim(P: THREE.Vector3, out: THREE.Vector3) {
    if (this.raidT >= 0) {
      const c = this.carrier
      return c ? (out.set(c.pos.x, c.pos.y + 2.4, c.pos.z), true) : (out.copy(this.shrine).setY(this.shrine.y + 1.5), true)
    }
    if (this.stage === -1 || this.stage === HOME || this.rivals.some(r => r.state === 1)) return out.copy(this.shrine).setY(this.shrine.y + 1.5), true
    if (this.stage === KEY && this.brandt) return out.set(this.brandt.pos.x, this.brandt.pos.y + 2.4, this.brandt.pos.z), true
    if (this.stage === SHARD) return out.copy(this.belfry).setY(this.belfry.y + 0.5), true
    let best = Infinity
    for (const r of this.rivals) {
      if (r.state) continue
      const c = r.champ && !this.watch.isDown(r.champ) ? r.champ.pos : r.at, d = Math.hypot(c.x - P.x, c.z - P.z)
      if (d < best) (best = d), out.set(c.x, c.y + 2.4, c.z)
    }
    if (best < Infinity) return true
    for (let i = 0; i < this.builds.length; i++) {
      const b = this.builds[i], d = Math.hypot(b.x - P.x, b.z - P.z)
      if (!(this.built & (1 << i)) && d < best) (best = d), out.set(b.x, b.sign.position.y + 1.5, b.z)
    }
    return best < Infinity
  }

  /** Beaten, or into the clouds: what you carried is gone, the shard's back where it was, and the wards are lit. */
  lose() {
    this.carried = 0
    if (this.stage === HOME) (this.stage = SHARD), this.onSay('The shard is back in Haven\'s belfry.', 5)
    for (const r of this.rivals) {
      if (r.state === 1) (r.state = 0), this.onSay(`${r.name}'s shard is back where it was.`, 5)
      r.lit = 7
    }
    this.show()
  }

  /** Whether a shard's on you. */
  get carrying() {
    if (this.stage === HOME) return true
    for (const r of this.rivals) if (r.state === 1) return true
    return false
  }
  /** All three home. */
  get whole() {
    return this.stage === DONE && this.rivals.every(r => r.state === 2)
  }

  /** Raiders from a town whose shard is home come for it, over one of the village's bridges (at dusk; or now); with no
   * shard home, Haven's, for the coffer (if there's anything in it). */
  raid() {
    const towns = this.homeTowns()
    if (this.raidT >= 0 || (!towns.length && this.coins < 10) || this.raiders.length < 3) return
    this.forCoins = !towns.length
    this.loot = 0
    this.from = this.forCoins ? 0 : towns[Math.floor(Math.random() * towns.length)]
    this.way = Math.floor(Math.random() * this.ways.length)
    const { b } = this.ways[this.way], L = Math.hypot(b.bx - b.ax, b.bz - b.az), dx = (b.bx - b.ax) / L, dz = (b.bz - b.az) / L
    const sa = Math.atan2(b.az - SHRINE.z, b.ax - SHRINE.x)
    this.raiders.forEach((p, i) => {
      // (in a file on the bridge's far end, then by the ways to the shrine, round it a little apart)
      const x = b.bx - dx * (0.6 + i * 1.4), z = b.bz - dz * (0.6 + i * 1.4), a = sa + (i - 1) * 0.6
      p.pos.set(x, folkGround(x, 99, z), z)
      p.vel.set(0, 0, 0)
      p.air = false
      p.yaw = Math.atan2(dx, dz)
      p.suit.material.uniforms.uHue.value = HUE[this.from]
      this.folk.send(p, SHRINE.x + Math.cos(a) * 2.9, SHRINE.z + Math.sin(a) * 2.9, SHRINE.x, SHRINE.z, 2.1) // (at a jog)
      this.holdT[i] = 0
    })
    this.raidT = 0
    this.watch.raid = true
    this.watch.marked = (this.built & 1) !== 0
    for (const s of this.snares) s.armed = true
    this.show()
    if (this.watch.marked) sound.bell()
    const what = this.forCoins ? 'the village\'s coffer' : 'its shard'
    this.onSay(this.watch.marked ? `The lookout's seen raiders from ${TOWN[this.from]} crossing from ${HAMLET[this.way]}, after ${what}: keep them from the shrine.` : `It's dusk, and ${TOWN[this.from]}'s raiders are on the isle, after ${what}: keep them from the shrine. (A watchtower would have seen them come.)`, 8)
  }
  // (whose shards are home: 0 Haven, 1 Frostpeak, 2 Mirrormere)
  private homeTowns() {
    return [0, 1, 2].filter(i => (i ? this.rivals[i - 1].state === 2 : this.stage === DONE))
  }
  // (what a runner takes from the coffer: a third of it, at least 10 coins, or all there is)
  private share() {
    return Math.min(this.coins, Math.max(10, Math.round(this.coins / 3)))
  }
  // (the guard post's wardens, at their posts by the shrine)
  private muster() {
    for (const p of this.wardens) {
      const h = p.spec.home!
      p.pos.set(h.x, folkGround(h.x, 99, h.z), h.z)
      p.yaw = h.yaw
      this.watch.enlist(p)
    }
  }

  // a raid, each frame: held at the gates, caught in snares; one takes the shard (or a sack of coins) and runs; all
  // down, the runner down, away with it; you gone from the isle, it's theirs
  private raiding(dt: number, home: boolean) {
    const { b, gx, gz } = this.ways[this.way], t = this.from, c = this.carrier
    this.raidT += dt
    if (!home) return this.raidEnd(`You left the village to its raiders. ${this.taken()}`, 0)
    if (this.raidT > 300) return this.raidEnd(c ? this.taken() : `${TOWN[t]}'s raiders have gone.`, 0)
    let up = 0
    for (const [i, p] of this.raiders.entries()) {
      if (this.watch.isDown(p)) continue
      up++
      if (this.built & 2 && this.holdT[i] >= 0 && Math.hypot(p.pos.x - b.ax, p.pos.z - b.az) < 1.5 + i * 1.2) { // (in a file, back over the bridge)
        if (!this.holdT[i]) this.folk.steer(p, true, gx, gz, 0), this.folk.shout(p, 'Gates! Force them!')
        if ((this.holdT[i] += dt) > 12) (this.holdT[i] = -1), this.folk.steer(p, false)
      }
      if (this.built & SNARES)
        for (const s of this.snares)
          if (s.armed && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < 1.1) {
            ;(s.armed = false), (s.loop.visible = false)
            this.watch.snare(p, 10)
          }
      if (!this.carrier && Math.hypot(p.pos.x - SHRINE.x, p.pos.z - SHRINE.z) < 3.4) {
        this.carrier = this.watch.flee = p
        this.folk.send(p, b.bx, b.bz, 2 * b.bx - b.ax, 2 * b.bz - b.az, 3.6)
        this.folk.shout(p, 'Got it! Away!')
        sound.bell()
        if (this.forCoins) (this.loot = this.share()), (this.coins -= this.loot), (this.sack.visible = true)
        this.onSay(this.forCoins ? `They've taken ${this.loot} coins from the coffer: stop the one running with them before they're back over the bridge!` : `They've taken ${TOWN[t]}'s shard off the shrine: stop the one running with it before they're back over the bridge!`, 6)
      }
    }
    if (!up) return this.raidEnd(`You've seen off ${TOWN[t]}'s raiders: the village gives you 30 coins.`, 30)
    if (c && this.watch.isDown(c)) {
      this.carrier = this.watch.flee = null
      if (this.forCoins) (this.coins += this.loot), (this.loot = 0), (this.sack.visible = false)
      this.onSay(this.forCoins ? 'The coins are back in the coffer.' : 'The shard\'s back on the shrine.', 4)
      this.show()
    } else if (c) {
      const m = this.forCoins ? this.sack : this.homeShards[t]
      m.position.set(c.pos.x + Math.sin(c.yaw) * 0.3, c.pos.y + (this.forCoins ? 0.95 : 1.45), c.pos.z + Math.cos(c.yaw) * 0.3)
      m.rotation.y = c.yaw
      if (Math.hypot(c.pos.x - b.bx, c.pos.z - b.bz) < 2) this.raidEnd(this.taken(), 0)
    }
  }
  // (away with it: the shard's back where it was taken from; the coins are gone)
  private taken() {
    const t = this.from
    if (this.forCoins) {
      if (!this.carrier) (this.loot = this.share()), (this.coins -= this.loot)
      const n = this.loot
      this.loot = 0
      return `${TOWN[t]}'s raiders got away with ${n} coins from the coffer.`
    }
    if (t) (this.rivals[t - 1].state = 0), (this.rivals[t - 1].lit = 7)
    else this.stage = SHARD
    return `${TOWN[t]}'s raiders got away with its shard: it's back ${t ? this.rivals[t - 1].where.replace(/^.*'s is /, '') : 'in Haven\'s belfry'}.`
  }
  private raidEnd(s: string, coins: number) {
    for (const p of this.raiders) this.folk.steer(p, false), (p.pos.y = AWAY)
    this.raidT = -1
    this.carrier = this.watch.flee = null
    this.watch.raid = this.watch.marked = false
    this.sack.visible = false
    for (const s of this.snares) s.armed = true // (set again)
    this.coins += coins
    this.onSay(s, 7)
    this.save()
  }

  /** Each frame: you, whether you're home (the village's region), and the hour (0 day .. 1 night). */
  update(dt: number, you: Walker, home: boolean, time: number, night: number) {
    const P = you.pos
    if (night < 0.1) this.armed = true
    else if (night > 0.3 && this.armed && home && !this.carrying) {
      this.armed = false
      if (this.homeTowns().length || (this.coins >= 30 && Math.random() < 0.5)) this.raid()
    }
    this.coffer.visible = this.coins > 0
    if (this.raidT >= 0) this.raiding(dt, home)
    // (too heavy to fly with; near a shard, its wards hold you down)
    let ward = '', r1: Rival | null = null, left = 0
    for (const r of this.rivals) {
      if (r.lit && !r.state && Math.hypot(P.x - r.at.x, P.z - r.at.z) < r.r) ward = r.name
      if (r.state === 1) r1 = r
      if (!r.state) left++
    }
    if (you.flying && (this.carrying || ward)) {
      you.toggleFly()
      if (this.heavyT <= 0) this.onSay(this.carrying ? 'The shard\'s too heavy to fly with.' : `${ward}'s ward lanterns hold you down here: put them out (E) to fly near its shard.`, 5)
      this.heavyT = 3
    }
    this.heavyT -= dt
    if (home && this.carried) (this.coins += this.carried), this.onSay(`${this.carried} coins home.`, 4), (this.carried = 0), this.save()
    if (home && this.gone) for (const p of this.purses) (p.visible = true), (this.gone = false)
    for (let i = 0; i < 3; i++) this.homeShards[i].rotation.y = time * 0.6 + i * 2.09
    // what E does here
    let s = ''
    if (this.stage === KEY && this.brandt && this.watch.canLift(this.brandt, P)) s = 'lift his key'
    else if (P.distanceTo(this.belfry) < 1.6) s = this.stage === SHARD ? 'take the shard' : this.stage < SHARD ? 'the case' : ''
    else if (Math.hypot(P.x - SHRINE.x, P.z - SHRINE.z) < 3.2 && (this.stage < 0 || this.carrying)) s = this.stage < 0 ? 'the skystone' : 'set the shard in the shrine'
    else {
      for (const r of this.rivals) {
        if (!s && !r.state && near(P, r.at)) s = r.champ && !this.watch.isDown(r.champ) ? 'the shard' : 'take the shard'
        for (let i = 0; i < 3 && !s; i++) if (r.lit & (1 << i) && near(P, r.wards[i].position)) s = 'put out the ward lantern'
      }
      for (let i = 0; i < this.purses.length && !s; i++) if (this.purses[i].visible && P.distanceToSquared(_v.copy(this.purses[i].position).setY(this.purses[i].position.y - 0.8)) < 1.4) s = `take the purse (${this.worth[i]} coins)`
      for (let i = 0; i < this.builds.length && !s; i++) if (!(this.built & (1 << i)) && Math.hypot(P.x - this.builds[i].x, P.z - this.builds[i].z) < 2.2) s = `build ${this.builds[i].name} (${this.builds[i].cost} coins)`
    }
    this.prompt = s ? `<kbd>E</kbd> ${s}` : this.carrying && !home && !this.watch.chased ? '<kbd>M</kbd> travel home with the shard (pick the village)' : ''
    // the objective, at the top (carrying a shard away from home: whether the watch is still after you, and what to do)
    const run = this.watch.chased
      ? '<i class="hot">The watch is after you: get out of their sight (round a corner, into a house, up high, or smoke) and they give up in a few seconds</i>'
      : '<i class="ok">Nobody’s after you now: <kbd>M</kbd> and travel to the village</i>'
    const goal = this.raidT >= 0 ? (this.carrier ? (this.forCoins ? `${TOWN[this.from]}'s raiders have ${this.loot} coins from the coffer: stop the one running with them before they're back over the bridge` : `${TOWN[this.from]}'s raiders have its shard: stop the one running with it before they're back over the bridge`) : `Raiders from ${TOWN[this.from]} are after ${this.forCoins ? 'the village\'s coffer' : 'its shard'}: keep them from the shrine`)
      : r1 ? (home ? `Set ${r1.name}'s shard in the shrine in the square: <kbd>E</kbd> there` : `Bring ${r1.name}'s shard home to the shrine (too heavy to fly with). ${run}`)
      : this.stage === KEY ? 'Lift the belfry\'s key from Brandt, captain of Haven\'s watch (on the ring road): from behind him, unseen, or off him once he\'s down'
      : this.stage === SHARD ? 'Climb Haven\'s clock tower to its belfry and take the shard'
      : this.stage === HOME ? (home ? 'Set the shard in the shrine in the square: <kbd>E</kbd> there' : `Bring the shard home to the shrine (too heavy to fly with). ${run}`)
      : this.stage === DONE && left ? `${left === 1 ? 'One shard' : 'Two shards'} to go. ${this.rivals.filter(r => !r.state).map(r => r.where).join('; ')}: a champion stands guard, and ward lanterns stop fliers near (E puts one out)`
      : this.stage === DONE && this.built !== (1 << this.builds.length) - 1 ? 'Build the village up with Haven\'s coins: E at a plot round the square or by the bridges'
      : ''
    const coins = this.carried || this.coins ? `<span>${this.carried ? `${this.carried} coins on you · ` : ''}${this.coins} at home</span>` : ''
    const head = this.lead && this.raidT < 0 ? this.lead : goal ? `<b>${this.raidT >= 0 ? 'RAID' : r1 ? r1.name.toUpperCase() : this.stage < DONE ? 'HAVEN' : left ? 'THE SKYSTONE' : 'HOME'}</b>${goal}` : ''
    const text = head || this.also ? `${head}${this.also ? `<em>${this.also}</em>` : ''}${coins}` : ''
    if (text !== this.objShown) (this.objShown = text), (this.obj.innerHTML = text)
  }

  private show() {
    this.shard.visible = this.stage !== HOME && this.stage !== DONE
    // (home: round the shrine's star; all three, together over it)
    const whole = this.whole
    for (let i = 0; i < 3; i++) {
      const m = this.homeShards[i], a = i * 2.09, k = whole ? 0 : 0.5
      m.visible = i ? this.rivals[i - 1].state === 2 : this.stage === DONE
      m.position.set(SHRINE.x + Math.cos(a) * k, this.shrine.y + (whole ? 2.7 : 2.3), SHRINE.z + Math.sin(a) * k)
      m.scale.setScalar(whole ? 1.6 : 1)
    }
    for (const r of this.rivals) {
      r.shard.visible = !r.state
      for (let i = 0; i < 3; i++) r.wards[i].visible = (r.lit & (1 << i)) !== 0
    }
    for (let i = 0; i < this.builds.length; i++) {
      const on = (this.built & (1 << i)) !== 0
      this.builds[i].mesh.visible = on
      this.builds[i].sign.visible = !on
    }
    for (const s of this.snares) s.loop.visible = (this.built & SNARES) !== 0 && s.armed
    return true
  }
  private save() {
    localStorage.setItem(SAVE, JSON.stringify({ stage: this.stage === HOME ? SHARD : this.stage, coins: this.coins, built: this.built, rivals: this.rivals.map(r => (r.state === 1 ? 0 : r.state)) }))
    return this.show()
  }
}
