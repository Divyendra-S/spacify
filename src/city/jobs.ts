import * as THREE from 'three'
import type { Play } from './play'
import type { Folk, FolkSpec, Person } from './folk'
import type { Fireworks } from '../fx/fireworks'
import { sound } from '../audio/sound'
import { GATES, HILL, POND } from './relief'

// Jobs in the old town (AGENTS.md "Jobs"). Five townsfolk each have one, marked by a gold diamond over their head, and
// the mayor in the square has the festival for when they're all done. Each job uses something you can do:
//   Pip's loop (rings): fly through twelve rings round the dome, against the clock.
//   Old Bram's wisps: eight glowing wisps loose in the dome (one under the glass's top); touch them. They shy away.
//   Sable's targets: ten over the pond in 45 s, with bolts.
//   Coach Dunn's hat-trick: three goals on the pitch.
//   Mara's crates: three crates or barrels back to her stall in the square (carried, or lifted with G).
// Talking to the one who has a job starts it (one at a time: starting another drops the last). Rings and targets can be
// run again for a better time or score. What's done, and the bests, are kept in localStorage. The rings, the wisps,
// the targets and the stall's ring are three instanced draws, made at load (warm()) and shown only while in use; the
// diamonds a fourth. All in the town's frame.

export type JobId = 'rings' | 'wisps' | 'targets' | 'goals' | 'crates'
const JOBS: JobId[] = ['rings', 'wisps', 'targets', 'goals', 'crates']
type Giver = { id: string; job: JobId | null; spec: FolkSpec; person: Person | null }
type Saved = { done: JobId[]; met: boolean; fest: boolean; best: { rings?: number; targets?: number } }

const KEY = 'll-jobs'
const RINGS = 12, WISPS = 8, TARGETS = 10, TARGET_T = 45, GOALS = 3, CRATES = 3
const RING_R = 4.5, STALL = { x: 0, z: 35, r: 2.6 }
// Pip's loop: [x, height over the ground, z], from the west avenue round the dome and back by the hill
const COURSE: [number, number, number][] = [
  [-140, 7, 35], [-95, 12, 35], [-52, 18, 8], [0, 26, -12], [45, 16, -60], [100, 9, -104],
  [128, 4, -126], [160, 18, -40], [120, 32, 60], [40, 44, 118], [-50, 28, 148], [-120, 20, 118],
]

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4()
const _c = new THREE.Color(), _z = new THREE.Vector3(0, 0, 1), _up = new THREE.Vector3(0, 1, 0)
const GOLD = new THREE.Color(1, 0.72, 0.25), CYAN = new THREE.Color(0.35, 0.9, 1), WISP = new THREE.Color(0.7, 1, 0.55), RED = new THREE.Color(1, 0.3, 0.15)

export class Jobs {
  readonly group = new THREE.Group()
  readonly givers: Giver[]
  /** the job under way */
  active: JobId | null = null
  /** where its marker goes (town frame), when `marked` */
  readonly target = new THREE.Vector3()
  marked = false
  markName = ''
  /** someone talks: who, what, for how long (game.ts: the subtitles) */
  onSay: (who: string, text: string, s: number) => void = () => {}
  /** credits for a job */
  onPay: (n: number, why: string) => void = () => {}
  private folk: Folk | null = null
  private saved: Saved = { done: [], met: false, fest: false, best: {} }
  private readonly rings: THREE.InstancedMesh // the loop's, the targets' and the stall's
  private readonly orbs: THREE.InstancedMesh // the wisps and the targets' hearts
  private readonly gems: THREE.InstancedMesh // the diamonds over heads
  private readonly course: { p: THREE.Vector3; n: THREE.Vector3 }[]
  private readonly wispAt: THREE.Vector3[]
  private readonly wisp = Array.from({ length: WISPS }, () => ({ p: new THREE.Vector3(), off: new THREE.Vector3(), caught: true }))
  private readonly tg = Array.from({ length: 2 }, () => ({ p: new THREE.Vector3(), at: new THREE.Vector3(), live: false, t: 0, sway: 0 }))
  private time = 0
  private ring = 0 // next ring
  private side = 1 // which side of it you were on
  private t0 = -1 // the loop's clock
  private caught = 0
  private score = 0
  private spawned = 0
  private count = 0 // targets: the count-in; then the time left
  private wait = 0 // till the next target
  private goals = 0
  private inStall = 0
  private checkT = 0
  private emitT = 0
  private nTg = 0 // targets drawn this frame
  private readonly ground: (x: number, z: number) => number

  constructor(parent: THREE.Object3D, ground: (x: number, z: number) => number, private readonly play: Play, private readonly fireworks: Fireworks, pitch: number[], houses: { x0: number; z0: number; x1: number; z1: number }[]) {
    this.ground = ground
    parent.add(this.group)
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      if (s && Array.isArray(s.done)) this.saved = { done: s.done.filter((j: JobId) => JOBS.includes(j)), met: !!s.met, fest: !!s.fest, best: s.best ?? {} }
    } catch {
      /* a save it can't read is left alone */
    }
    const pcx = (pitch[0] + pitch[2]) / 2
    const giver = (id: string, job: JobId | null, name: string, look: FolkSpec['look'], hue: number, x: number, z: number, yaw: number): Giver => ({ id, job, spec: { name, look, hue, home: { x, z, yaw } }, person: null })
    this.givers = [
      giver('odette', null, 'Mayor Odette', 'wizard', 2.9, 3.2, 7, Math.PI / 2),
      giver('pip', 'rings', 'Pip', 'cyborg', 0, -160, 33, Math.PI / 2),
      giver('bram', 'wisps', 'Old Bram', 'wizard', 0, HILL.x, HILL.z - 4, -Math.PI / 4),
      giver('sable', 'targets', 'Sable', 'ninja', 0, POND.x - 20, POND.z + 22, -0.74),
      giver('dunn', 'goals', 'Coach Dunn', 'knight', 0, pcx, pitch[1] - 2, Math.PI),
      giver('mara', 'crates', 'Mara', 'astronaut', 0, STALL.x + 4.2, STALL.z, Math.PI / 2),
    ]
    // the loop: each ring faces along the course
    this.course = COURSE.map(([x, h, z]) => ({ p: new THREE.Vector3(x, ground(x, z) + h, z), n: new THREE.Vector3() }))
    this.course.forEach((c, i) => {
      const a = this.course[Math.max(0, i - 1)].p, b = this.course[Math.min(RINGS - 1, i + 1)].p
      c.n.subVectors(b, a).normalize()
    })
    // where the wisps hide: on the hill by Bram, over the pond, up under the glass, in the north woods, on a goal's
    // bar, over a house's roof, in the east gate's mouth, high over the south meadow
    const goal = play.goals[0] ?? { x: pcx, z: pitch[1], dir: 1 }
    const roof = houses.reduce((b, h) => (Math.hypot((h.x0 + h.x1) / 2 + 70, (h.z0 + h.z1) / 2 + 70) < Math.hypot((b.x0 + b.x1) / 2 + 70, (b.z0 + b.z1) / 2 + 70) ? h : b), houses[0])
    const rx = (roof.x0 + roof.x1) / 2, rz = (roof.z0 + roof.z1) / 2
    const east = GATES[1]
    this.wispAt = [
      [HILL.x + 6, 2.2, HILL.z + 6], [POND.x, 0, POND.z], [0, 70, 0], [25, 1.6, -188],
      [goal.x - goal.dir * 2.5, 3.6, goal.z], [rx, 14, rz], [east.x - 14, 5, east.z], [70, 24, 150],
    ].map(([x, h, z]) => new THREE.Vector3(x, ground(x, z) + h, z))
    // (over the pond: high enough to reach flying over its water, which you can't wade into)
    this.wispAt[1].y = ground(POND.x + 20, POND.z) + 5

    const basic = () => new THREE.MeshBasicMaterial({ color: 0xffffff })
    this.rings = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.05, 8, 48), basic(), RINGS + 3)
    this.orbs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), basic(), WISPS + 2)
    this.gems = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), basic(), this.givers.length)
    for (const m of [this.rings, this.orbs, this.gems]) {
      m.frustumCulled = false
      m.userData.noShadow = true
      m.setColorAt(0, GOLD)
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, _m.makeScale(0, 0, 0))
      m.visible = false
      this.group.add(m)
    }
  }

  /** The givers' people (folk.ts makes them from `givers`' specs). */
  attach(folk: Folk) {
    this.folk = folk
    for (const g of this.givers) g.person = folk.people.find(p => p.spec === g.spec) ?? null
  }

  /** Everything shown for the warm-up's compile (main.ts). */
  warm(on: boolean) {
    for (const m of [this.rings, this.orbs, this.gems]) m.visible = on
  }

  get done() {
    return this.saved.done.length
  }

  private store() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved))
    } catch {
      /* private mode: kept for this visit only */
    }
  }

  private say(g: Giver | string, text: string, s = 6) {
    this.onSay(typeof g === 'string' ? g : g.spec.name.toUpperCase(), text, s)
  }

  private giverOf(p: Person) {
    return this.givers.find(g => g.person === p) ?? null
  }

  /** You talk to someone (E). False: they have no job (just small talk: folk.ts). */
  talk(p: Person) {
    const g = this.giverOf(p)
    if (!g) return false
    this.folk?.listen(p)
    sound.blip()
    if (g.id === 'odette') {
      const left = JOBS.length - this.done
      if (!this.saved.met) {
        this.saved.met = true
        this.store()
        this.say(g, "Welcome to Vesk Station! I'm Odette, the mayor, and half the town's in a muddle today.", 7)
        this.say(g, 'Anyone with a gold diamond over their head could use a hand: Pip at the west gate, Coach Dunn at the pitch, Mara here on the square, Sable at the pond, and Old Bram up on the hill.', 10)
        this.say(g, 'Help them all and I\'ll throw you a festival.', 5)
      } else if (left > 0) this.say(g, `${left} still need you. Look for the gold diamonds.`, 5)
      else if (!this.saved.fest) this.festival(g)
      else {
        this.say(g, 'Our hero! Another show? Of course.', 4)
        this.show()
      }
      return true
    }
    const job = g.job!
    if (this.active === job) {
      this.say(g, this.reminder(job), 5)
      return true
    }
    if (this.active) this.stop()
    this.start(job, g)
    return true
  }

  private reminder(job: JobId) {
    return {
      rings: 'Through the glowing ring, then the next. Follow the marker.',
      wisps: 'They glow and hum. Look high as well as low.',
      targets: 'Aim at the middle of the view and cast: R, or a click.',
      goals: 'Get it in the net! Click when it\'s at your feet, or lift it with G and click to fling it.',
      crates: 'Into the ring by my stall. E picks one up, or G lifts it from afar.',
    }[job]
  }

  private start(job: JobId, g: Giver) {
    this.active = job
    const again = this.saved.done.includes(job)
    sound.chime(2)
    if (job === 'rings') {
      this.ring = 0
      this.t0 = -1
      this.side = 1
      const best = this.saved.best.rings
      this.say(g, again && best ? `Again? Your best is ${best.toFixed(1)} seconds. Clock starts at the first ring.` : "The post goes by air in here, and I'm late. Fly my loop for me? Twelve rings round the dome: F to fly, Shift for speed. The clock starts at the first ring.", 9)
    } else if (job === 'wisps') {
      this.caught = 0
      this.wisp.forEach((w, i) => ((w.caught = false), w.off.set(0, 0, 0), w.p.copy(this.wispAt[i])))
      this.say(g, again ? 'Out again, all eight. They do love the open.' : "My wisps got out. Eight of them, hiding high and low all over the dome: one's up under the glass. Touch one to catch it. They're shy, so come at them quick.", 9)
    } else if (job === 'targets') {
      this.score = this.spawned = 0
      this.count = 3.5
      this.wait = 0
      for (const t of this.tg) t.live = false
      const best = this.saved.best.targets
      this.say(g, again && best !== undefined ? `Beat ${best} of ten. Ready…` : 'Show me your aim. Ten targets over the pond, forty-five seconds. R or a click casts. Ready…', 4)
    } else if (job === 'goals') {
      this.goals = 0
      this.say(g, again ? 'Another hat-trick? Off you go.' : "Three goals and you're on the team. Click when the ball's at your feet to kick it, or lift it with G and click to fling it.", 8)
    } else {
      this.inStall = 0
      this.say(g, again ? 'They\'ve wandered off again. Three more, please.' : 'My crates are all over town. Bring three crates or barrels back into the ring by my stall: E picks one up, or lift it from afar with G.', 8)
    }
  }

  /** Drop the job under way. */
  stop() {
    this.active = null
    for (const t of this.tg) t.live = false
  }

  private finish(job: JobId, pay: number, why: string, line: string) {
    const g = this.givers.find(x => x.job === job)!
    const first = !this.saved.done.includes(job)
    if (first) this.saved.done.push(job)
    this.store()
    this.active = null
    for (const t of this.tg) t.live = false
    this.say(g, line, 6)
    this.onPay(first ? pay : Math.round(pay / 2), why)
    sound.cheer()
    if (first && this.done === JOBS.length) this.say('MAYOR ODETTE', "That's everyone! Come and see me in the square.", 6)
  }

  private festival(g: Giver) {
    this.saved.fest = true
    this.store()
    this.say(g, 'You did it! Everyone, to the square!', 5)
    this.say(g, 'People of Vesk Station: our hero!', 5)
    this.folk?.gatherAt(0, 0, 70)
    this.show()
    this.onPay(1000, 'the festival: hero of Vesk Station')
  }

  private show() {
    const l = this.play.launcher
    if (this.fireworks.showing <= 0) this.fireworks.show(l.x, l.y + 0.4, l.z)
    sound.cheer()
  }

  /** Is a point (town frame) in a target? (a bolt bursts on it) */
  solid(p: THREE.Vector3) {
    if (this.active !== 'targets') return false
    for (const t of this.tg) if (t.live && t.p.distanceToSquared(p) < 1.3 * 1.3) return true
    return false
  }

  /** A bolt burst at p (town frame). */
  hit(p: THREE.Vector3) {
    if (this.active !== 'targets') return
    for (const t of this.tg) {
      if (!t.live || t.p.distanceToSquared(p) > 2 * 2) continue
      t.live = false
      this.score++
      this.wait = 0.4
      this.burst(t.p, RED, 60)
      sound.chime(Math.min(7, this.score - 3))
    }
  }

  /** A goal on the pitch. */
  goal() {
    if (this.active !== 'goals') return
    this.goals++
    const g = this.givers.find(x => x.job === 'goals')!
    if (this.goals >= GOALS) this.finish('goals', 450, 'a hat-trick for the Vesk Vacuums', "That's three! Welcome to the Vesk Vacuums.")
    else this.say(g, this.goals === 1 ? 'One!' : 'Two! One more!', 3)
  }

  private burst(p: THREE.Vector3, c: THREE.Color, n: number) {
    const s = this.fireworks.sparks
    for (let i = 0; i < n; i++) {
      _a.randomDirection().multiplyScalar(2 + Math.random() * 5)
      s.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 0.7 + Math.random() * 0.8, 0.09, 4, c, 6)
    }
  }

  // the objective's line, for the HUD (when you're in town)
  objective(): string {
    const best = this.saved.best
    switch (this.active) {
      case 'rings':
        return this.t0 < 0 ? `Pip's loop · fly through the rings (F to fly, ⇧ fast) · 0/${RINGS}` : `Pip's loop · ring ${this.ring + 1}/${RINGS} · ${(this.time - this.t0).toFixed(1)} s`
      case 'wisps':
        return `Bram's wisps · catch them · ${this.caught}/${WISPS}`
      case 'targets':
        return this.count > 0 && this.spawned === 0 ? `Sable's targets · ready… ${Math.ceil(this.count)}` : `Sable's targets · ${this.score}/${TARGETS} · ${Math.max(0, Math.ceil(this.count))} s left`
      case 'goals':
        return `Coach Dunn · score on the pitch · ${this.goals}/${GOALS} goals`
      case 'crates':
        return `Mara's crates · bring them to her stall · ${this.inStall}/${CRATES}`
    }
    const left = JOBS.length - this.done
    if (!this.saved.met) return 'find Mayor Odette in the square'
    if (left > 0) return `help the townsfolk with a ◆ over their heads · ${this.done}/${JOBS.length} jobs done`
    if (!this.saved.fest) return 'every job done: see Mayor Odette in the square'
    return `hero of the town${best.rings ? ` · loop best ${best.rings.toFixed(1)} s` : ''}${best.targets !== undefined ? ` · targets best ${best.targets}/10` : ''}`
  }

  /** Each frame (town frame): you (feet), how you move (for the ring you fly through), the loose thing you carry or lift. */
  update(dt: number, you: THREE.Vector3, carried: unknown) {
    this.time += dt
    const body = _b.copy(you).setY(you.y + 1)
    this.marked = false
    this.markName = ''
    // the diamonds: over whoever has something for you
    let gems = 0, nearest = Infinity
    for (let i = 0; i < this.givers.length; i++) {
      const g = this.givers[i], p = g.person
      const on = !!p && (g.job ? !this.saved.done.includes(g.job) && this.active !== g.job : !this.saved.met || (this.done === JOBS.length && !this.saved.fest))
      if (p) p.beckon = on
      if (!on || !p) {
        this.gems.setMatrixAt(i, _m.makeScale(0, 0, 0))
        continue
      }
      gems++
      _a.copy(p.pos).setY(p.pos.y + 2.6 + 0.08 * Math.sin(this.time * 2.5 + i))
      _q.setFromAxisAngle(_up, this.time * 1.6 + i)
      this.gems.setMatrixAt(i, _m.compose(_a, _q, _s.set(0.2, 0.34, 0.2)))
      this.gems.setColorAt(i, _c.copy(g.job ? GOLD : CYAN).multiplyScalar(4.5))
      // (with no job under way, the marker points to the nearest of them)
      const d = _a.distanceTo(you)
      if (!this.active && d < nearest) (nearest = d), this.target.copy(_a), (this.marked = true), (this.markName = g.spec.name.toUpperCase())
    }
    this.gems.visible = gems > 0
    this.gems.instanceMatrix.needsUpdate = true
    if (this.gems.instanceColor) this.gems.instanceColor.needsUpdate = true

    let rings = 0, orbs = 0
    const job = this.active
    if (job === 'rings') rings = this.loop(body)
    if (job === 'wisps') orbs = this.wisps(dt, body)
    if (job === 'targets') this.targets(dt, you), (rings = this.nTg), (orbs = this.nTg)
    if (job === 'goals' && this.play.ball) this.target.copy(this.play.ball.p), (this.marked = true), (this.markName = 'BALL')
    if (job === 'crates') rings = this.crates(dt, you, carried)
    for (let i = rings; i < this.rings.count; i++) this.rings.setMatrixAt(i, _m.makeScale(0, 0, 0))
    for (let i = orbs; i < this.orbs.count; i++) this.orbs.setMatrixAt(i, _m.makeScale(0, 0, 0))
    this.rings.visible = rings > 0
    this.orbs.visible = orbs > 0
    for (const m of [this.rings, this.orbs]) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  }

  // Pip's loop: through each ring in turn (the plane crossed within its radius, going the right way)
  private loop(body: THREE.Vector3) {
    const c = this.course[this.ring]
    const side = _a.subVectors(body, c.p).dot(c.n)
    const radial = _a.addScaledVector(c.n, -side).length()
    if (this.side < 0 && side >= 0 && radial < RING_R) {
      sound.gate()
      this.burst(c.p, CYAN, 50)
      if (this.ring === 0) this.t0 = this.time
      this.ring++
      if (this.ring === RINGS) {
        const t = this.time - this.t0, best = this.saved.best.rings
        if (!best || t < best) this.saved.best.rings = t
        this.finish('rings', Math.max(150, Math.round(1000 - t * 10)), `Pip's loop in ${t.toFixed(1)} s`, `${t.toFixed(1)} seconds!${!best || t < best ? ' A new record!' : ` Your best is ${best.toFixed(1)}.`} The post's on time for once.`)
        return 0
      }
      this.side = 1
    } else this.side = side
    // drawn: the next ring bright, the one after it less, the rest faint
    let n = 0
    for (let i = this.ring; i < RINGS; i++, n++) {
      const r = this.course[i]
      _q.setFromUnitVectors(_z, r.n)
      const k = i === this.ring ? 1 + 0.05 * Math.sin(this.time * 6) : 1
      this.rings.setMatrixAt(n, _m.compose(r.p, _q, _s.setScalar(RING_R * k)))
      this.rings.setColorAt(n, _c.copy(CYAN).multiplyScalar(i === this.ring ? 9 : i === this.ring + 1 ? 2.2 : 0.7))
    }
    this.target.copy(this.course[this.ring].p)
    this.marked = true
    this.markName = `RING ${this.ring + 1}`
    return n
  }

  // Bram's wisps: each wanders round its spot and shies from you; caught when you touch it
  private wisps(dt: number, body: THREE.Vector3) {
    let n = 0, nearest = Infinity
    this.emitT += dt
    const emit = this.emitT > 0.05
    if (emit) this.emitT = 0
    for (let i = 0; i < WISPS; i++) {
      const w = this.wisp[i]
      if (w.caught) continue
      const home = this.wispAt[i], t = this.time * 0.8 + i * 1.7
      // (shy: drifting up to 5 m from you while you're near)
      _a.subVectors(home, body)
      const d = _a.length()
      if (d < 7) _a.multiplyScalar((5 * (1 - d / 7)) / Math.max(d, 0.1))
      else _a.set(0, 0, 0)
      w.off.lerp(_a, 1 - Math.exp(-dt * 1.5))
      w.p.set(home.x + Math.cos(t) * 0.8, home.y + Math.sin(t * 1.3) * 0.35, home.z + Math.sin(t) * 0.8).add(w.off)
      if (w.p.distanceTo(body) < 1.7) {
        w.caught = true
        this.caught++
        this.burst(w.p, WISP, 70)
        sound.chime(this.caught - 1)
        if (this.caught === WISPS) {
          this.finish('wisps', 700, "all eight of Bram's wisps", 'All eight, home safe. You\'ve a knack for this.')
          return 0
        }
        this.say('', `Wisp caught · ${this.caught}/${WISPS}`, 2)
        continue
      }
      this.orbs.setMatrixAt(n, _m.compose(w.p, _q.identity(), _s.setScalar(0.22 + 0.04 * Math.sin(this.time * 7 + i))))
      this.orbs.setColorAt(n, _c.copy(WISP).multiplyScalar(10))
      n++
      if (emit) this.fireworks.sparks.spark(w.p.x, w.p.y, w.p.z, (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6, 1.2, 0.07, 4, WISP, 5)
      const dd = w.p.distanceTo(body)
      if (dd < nearest) (nearest = dd), this.target.copy(w.p), (this.marked = true), (this.markName = 'WISP')
    }
    return n
  }

  // Sable's targets: a count-in, then two at a time over the pond, drifting, till ten are hit or the time's up
  private targets(dt: number, you: THREE.Vector3) {
    this.nTg = 0
    this.count -= dt
    if (this.spawned === 0 && this.count > 0) {
      if (Math.ceil(this.count) !== Math.ceil(this.count + dt)) sound.blip()
      return
    }
    if (this.spawned === 0 && this.count <= 0) this.count = TARGET_T
    this.wait -= dt
    let live = false
    for (const t of this.tg) live ||= t.live
    if (this.count <= 0 || (this.score >= TARGETS && !live)) {
      const best = this.saved.best.targets, s = this.score
      if (best === undefined || s > best) this.saved.best.targets = s
      if (s >= 6) this.finish('targets', 60 * s + (s === TARGETS ? 200 : 0), `${s} of Sable's targets`, s === TARGETS ? 'Ten of ten. Not bad, for someone who glows.' : `${s} of ten. Respectable.`)
      else {
        const g = this.givers.find(x => x.job === 'targets')!
        this.say(g, `${s} of ten. Talk to me when you want another go.`, 5)
        this.store()
        this.stop()
      }
      return
    }
    let n = 0
    for (const t of this.tg) {
      if (!t.live && this.wait <= 0 && this.spawned < TARGETS) {
        // (over the water, on the far side from Sable's shore)
        const a = -0.74 + (Math.random() - 0.5) * 2.4, r = 6 + Math.random() * 14
        t.at.set(POND.x + Math.sin(a) * r * 0.9 + 6, 0, POND.z - Math.cos(a) * r * 0.9 - 6)
        t.at.y = this.ground(POND.x + 20, POND.z) + 2.5 + Math.random() * 9
        t.sway = this.spawned > 3 ? 1.5 + Math.random() * 2 : 0
        t.t = Math.random() * 6
        t.live = true
        this.spawned++
        this.wait = 0.5
      }
      if (!t.live) continue
      t.t += dt
      t.p.copy(t.at).x += Math.sin(t.t * 1.1) * t.sway
      t.p.y += Math.sin(t.t * 1.7) * t.sway * 0.4
      // (facing you)
      _q.setFromAxisAngle(_up, Math.atan2(you.x - t.p.x, you.z - t.p.z))
      this.rings.setMatrixAt(n, _m.compose(t.p, _q, _s.setScalar(1.15)))
      this.rings.setColorAt(n, _c.copy(RED).multiplyScalar(8))
      this.orbs.setMatrixAt(n, _m.compose(t.p, _q, _s.setScalar(0.42)))
      this.orbs.setColorAt(n++, _c.set(1, 0.85, 0.6).multiplyScalar(9))
      this.target.copy(t.p)
      this.marked = true
      this.markName = 'TARGET'
    }
    this.nTg = n
  }

  // Mara's crates: how many crates and barrels stand in the stall's ring (they count once they're down and still)
  private crates(dt: number, you: THREE.Vector3, carried: unknown) {
    this.checkT -= dt
    let nearest = Infinity
    if (this.checkT <= 0) {
      this.checkT = 0.25
      let n = 0
      for (const b of this.play.bodies) {
        const k = this.play.kindOf(b)
        if ((k !== 'crate' && k !== 'barrel') || b.held || b === this.play.lifted) continue
        if (Math.hypot(b.p.x - STALL.x, b.p.z - STALL.z) < STALL.r && b.v.lengthSq() < 0.5) n++
      }
      if (n > this.inStall) sound.chime(n)
      this.inStall = n
      if (n >= CRATES) {
        this.finish('crates', 400, "Mara's crates", 'Three! The market\'s open. Here, for your trouble.')
        return 0
      }
    }
    // the marker: the stall, with one in hand; else the nearest one out
    const y = this.ground(STALL.x, STALL.z)
    if (carried) this.target.set(STALL.x, y + 1, STALL.z), (this.markName = 'STALL')
    else {
      for (const b of this.play.bodies) {
        const k = this.play.kindOf(b)
        if ((k !== 'crate' && k !== 'barrel') || Math.hypot(b.p.x - STALL.x, b.p.z - STALL.z) < STALL.r) continue
        const d = b.p.distanceToSquared(you)
        if (d < nearest) (nearest = d), this.target.copy(b.p)
      }
      this.markName = 'CRATE'
    }
    this.marked = true
    // the stall's ring on the ground
    _q.setFromAxisAngle(_a.set(1, 0, 0), Math.PI / 2)
    this.rings.setMatrixAt(0, _m.compose(_b.set(STALL.x, y + 0.08, STALL.z), _q, _s.set(STALL.r, STALL.r, 2)))
    this.rings.setColorAt(0, _c.copy(GOLD).multiplyScalar(3 + 2 * Math.sin(this.time * 4)))
    return 1
  }
}
