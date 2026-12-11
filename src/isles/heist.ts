// Haven's heist (assasins-plan.md step 5). The village's skystone was stolen and broken in three; Haven keeps one shard
// in its clock tower's belfry, locked, and Brandt, captain of its watch, carries the key. E at the shrine tells you.
// Lift the key (from behind him, unseen, or off him once he's down), climb to the belfry, take the shard (the bell, and
// the whole watch after you), lose them and bring it home to the shrine. It's too heavy to fly with, and the map won't
// take you while they're after you; beaten, or fallen into the clouds, and it's back in the belfry.
// Purses lie about Haven (its stalls' counters, its houses' tables): taken where a guard sees, the alarm. What you carry
// is lost if you're beaten, and banked as you come home (the purses are back then); coins build the village up: E at a
// plot (a watchtower by the square, gates at the bridges). Everything here is the isles' material: no new programs.
import * as THREE from 'three'
import type { Box } from '../base/cistern'
import type { Person } from '../city/folk'
import { sound } from '../audio/sound'
import type { Walker } from '../people/walker'
import type { IsleFolk } from './folk'
import { Kit, S } from './land'
import { BRIDGES, CLOCK, MAIN, PLAZA, PURSES, SHRINE, groundY, mainTop, rng } from './shape'
import { M } from './village'
import type { Watch } from './watch'

const SAVE = 'll-isle-heist'
const KEY = 0, SHARD = 1, HOME = 2, DONE = 3 // (the stages; -1: not begun)
const TOWER = { x: 14.5, z: 4.5 } // where the watchtower goes
const _v = new THREE.Vector3()

export class Heist {
  /** a line to show for a while */
  onSay: (s: string, secs: number) => void = () => {}
  /** what's built and shown in the village, and in Haven (isles.ts shows each in its region only) */
  readonly home = new THREE.Group()
  readonly haven = new THREE.Group()
  stage = -1
  coins = 0 // at home
  carried = 0 // on you
  private built = 0 // (a bit a build)
  private readonly purses: THREE.Mesh[] = []
  private gone = false // (any purse taken: they're back once you're home)
  private readonly worth: number[] = []
  private readonly shard: THREE.Mesh
  private readonly homeShard: THREE.Mesh
  private readonly builds: { name: string; cost: number; x: number; z: number; mesh: THREE.Mesh; sign: THREE.Mesh }[] = []
  private readonly brandt: Person | undefined
  private readonly belfry: THREE.Vector3
  private readonly shrine: THREE.Vector3
  private obj = document.getElementById('objective')!
  private objShown = ''
  private heavyT = 0
  prompt = ''

  constructor(folk: IsleFolk, private readonly watch: Watch, boxes: Box[], material: THREE.Material) {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? '{}')
      this.stage = s.stage ?? -1
      this.coins = s.coins ?? 0
      this.built = s.built ?? 0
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
    // the shard come home: over the shrine's hands, beside its star
    this.shrine = new THREE.Vector3(SHRINE.x, mainTop(PLAZA.x, PLAZA.z), SHRINE.z)
    this.homeShard = crystal().mesh(material)
    this.homeShard.matrixAutoUpdate = true
    this.homeShard.position.set(SHRINE.x + 0.5, this.shrine.y + 2.3, SHRINE.z)
    this.home.add(this.homeShard)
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
      }
      add('gates at the bridges', 60, sx, sz, k, cols)
    }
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
      this.stage = HOME
      this.watch.uproar()
      sound.bell()
      this.onSay('The shard! And there goes the bell: get it home. It\'s too heavy to fly with.', 6)
      return this.show()
    }
    if (this.stage < SHARD && P.distanceTo(this.belfry) < 1.6) return this.onSay('The case is locked. Brandt, captain of the watch, has its key.', 4), true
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
      if (this.stage === HOME) {
        this.stage = DONE
        this.coins += 50
        sound.bell()
        this.onSay('One shard of three is home, and the village has 50 coins for you. Coins build the village up: see the plots by the square and the bridges.', 9)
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
      return this.save()
    }
    return false
  }

  /** Beaten, or into the clouds: what you carried is gone, and the shard's back in its belfry. */
  lose() {
    if (!this.carried && this.stage !== HOME) return
    this.carried = 0
    if (this.stage === HOME) (this.stage = SHARD), this.onSay('The shard is back in Haven\'s belfry.', 5)
    this.show()
  }

  /** Whether the shard's on you. */
  get carrying() {
    return this.stage === HOME
  }

  /** Each frame: you, and whether you're home (the village's region). */
  update(dt: number, you: Walker, home: boolean, time: number) {
    // (too heavy to fly with)
    if (this.carrying && you.flying) {
      you.toggleFly()
      if (this.heavyT <= 0) this.onSay('The shard\'s too heavy to fly with.', 3)
      this.heavyT = 3
    }
    this.heavyT -= dt
    if (home && this.carried) (this.coins += this.carried), this.onSay(`${this.carried} coins home.`, 4), (this.carried = 0), this.save()
    if (home && this.gone) for (const p of this.purses) (p.visible = true), (this.gone = false)
    this.homeShard.rotation.y = time * 0.6
    // what E does here
    const P = you.pos
    let s = ''
    if (this.stage === KEY && this.brandt && this.watch.canLift(this.brandt, P)) s = 'lift his key'
    else if (P.distanceTo(this.belfry) < 1.6) s = this.stage === SHARD ? 'take the shard' : this.stage < SHARD ? 'the case' : ''
    else if (Math.hypot(P.x - SHRINE.x, P.z - SHRINE.z) < 3.2 && (this.stage < 0 || this.stage === HOME)) s = this.stage < 0 ? 'the skystone' : 'set the shard in the shrine'
    else {
      for (let i = 0; i < this.purses.length && !s; i++) if (this.purses[i].visible && P.distanceToSquared(_v.copy(this.purses[i].position).setY(this.purses[i].position.y - 0.8)) < 1.4) s = `take the purse (${this.worth[i]} coins)`
      for (let i = 0; i < this.builds.length && !s; i++) if (!(this.built & (1 << i)) && Math.hypot(P.x - this.builds[i].x, P.z - this.builds[i].z) < 2.2) s = `build ${this.builds[i].name} (${this.builds[i].cost} coins)`
    }
    this.prompt = s && `<kbd>E</kbd> ${s}`
    // the objective, at the top
    const goal = this.stage === KEY ? 'Lift the belfry\'s key from Brandt, captain of Haven\'s watch (on the ring road): from behind him, unseen, or off him once he\'s down'
      : this.stage === SHARD ? 'Climb Haven\'s clock tower to its belfry and take the shard'
      : this.stage === HOME ? 'Bring the shard home to the shrine: too heavy to fly with, and no map while the watch is after you'
      : this.stage === DONE && this.built !== (1 << this.builds.length) - 1 ? 'Build the village up with Haven\'s coins: E at a plot by the square or the bridges'
      : ''
    const coins = this.carried || this.coins ? `<span>${this.carried ? `${this.carried} coins on you · ` : ''}${this.coins} at home</span>` : ''
    const text = goal ? `<b>${this.stage === DONE ? 'HOME' : 'HAVEN'}</b>${goal}${coins}` : ''
    if (text !== this.objShown) (this.objShown = text), (this.obj.innerHTML = text)
  }

  private show() {
    this.shard.visible = this.stage !== HOME && this.stage !== DONE
    this.homeShard.visible = this.stage === DONE
    for (let i = 0; i < this.builds.length; i++) {
      const on = (this.built & (1 << i)) !== 0
      this.builds[i].mesh.visible = on
      this.builds[i].sign.visible = !on
    }
    return true
  }
  private save() {
    localStorage.setItem(SAVE, JSON.stringify({ stage: this.stage === HOME ? SHARD : this.stage, coins: this.coins, built: this.built }))
    return this.show()
  }
}
