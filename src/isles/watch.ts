// Haven's watch (assasins-plan.md, step 3): its guards keep posts and walk beats (folk.ts: the 'guard' and 'patrol'
// jobs in Haven) and look out for you. Over each head a meter fills while they can see you: faster the nearer you are
// and the more in front of them, and the more you stand out (running, climbing and flying more; going carefully with
// C, or standing still, less); slower at night and in rain, not at all through a wall, and hardly among two or more
// villagers (you're one of the crowd), or at a market stall with its keeper. Half full, they come to look where they saw you; full, they run at you, the
// guards in sight of them join in and the bell rings; close, they strike. Lost long enough, they search where they
// lost you, then go back. Each alarm raises Haven's notoriety (they see you sooner), which wears off unseen. Z: a
// moment's sense of where every guard is, through walls.
// The fights are combat.ts's: here is only who's after you. The guards a fight puts down lie where they fell (whoever
// finds one raises the alarm); knocked out, they get up after a while and search where they lay. Loud spells in Haven
// (a giant, the lance, the nova, a storm, falling stars, a black hole) bring the whole watch at three stars; the quiet
// ones help: time stopped stops them, a pixie is hard to see, and nobody sees into a smoke bomb's cloud.
// Frostpeak and Mirrormere have watches of their own (step 6), each with its champion by its shard (heist.ts). The
// town you're in has its watch, the others stand down: notoriety is kept a town each. Frostpeak's frozen pond is loud
// underfoot; in Mirrormere's water, swimming, you're hard to make out.
// Raiders on your own isle (step 7, heist.ts) are a watch too, while they're there: they see you as guards do, but the
// one with a shard runs (`flee`), and with the watchtower built they're marked (`marked`). The village's wardens
// (combat.ts) go for them; a snare holds one, reeling.
import * as THREE from 'three'
import type { Box } from '../base/cistern'
import type { Person } from '../city/folk'
import { sound } from '../audio/sound'
import type { Ring, Walker } from '../people/walker'
import type { Combat, Eyes } from './combat'
import type { IsleFolk } from './folk'
import { ICE, LAKE, LAKE_W, groundY, inIsle, regionOf } from './shape'

const CALM = 0, LOOK = 1, CHASE = 2, SEARCH = 3
type Guard = {
  p: Person; k: number; state: number; rate: number; vis: boolean; x: number; z: number; t: number
  el: HTMLDivElement; fill: HTMLDivElement; on: boolean; sx: number; sy: number; shown: number; found: boolean
}
const HUH = ['Hm? Who goes there?', 'Did you see that?', 'Something moved…', 'Hold on. You there?']
const STOP = ['Thief! Stop!', 'There! Get them!', 'Ring the bell!', 'Stop right there!']
const DOWN = ['Man down! Find them!', 'Wake up! Who did this?', 'Someone’s been here. Search!']
const SEEN = ['We’re seen! Get them!', 'It’s them! Cut them down!', 'Keep them off us!']
const WOKE = ['Ugh… my head. Where are they?', 'Who hit me? Find them!', 'I’m up… I’m up. Search!']
const TOWNS: Record<string, string> = { haven: 'Haven', frost: 'Frostpeak', lake: 'Mirrormere', home: 'the village' }
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)]
const LOUD = new Set([0, 3, 4, 5, 6, 8]) // (spells.ts: Titan, Sky Lance, Supernova, Thunderstorm, Starfall, Black Hole)
const _e = new THREE.Vector3()

// (a line's span inside a slab, a..a+d against lo..hi, narrowing T0..T1)
let T0 = 0, T1 = 1
const slab = (a: number, d: number, lo: number, hi: number) => {
  if (Math.abs(d) < 1e-9) {
    if (a < lo || a > hi) T0 = 2
    return
  }
  const u = (lo - a) / d, w = (hi - a) / d
  T0 = Math.max(T0, Math.min(u, w))
  T1 = Math.min(T1, Math.max(u, w))
}

export class Watch implements Eyes {
  notoriety = 0
  /** raiders on your isle: theirs is the watch there, while it's on */
  raid = false
  /** (the watchtower's) all of them shown, through walls */
  marked = false
  /** one who runs and won't stop to fight (a raider with a shard) */
  flee: Person | null = null
  /** the fights (isles.ts sets it): who's down, who it's moving, the smoke */
  combat: Combat | null = null
  private you: Walker | null = null
  private guards: Guard[] = [] // (the town's you're in)
  private readonly byTown: Record<string, Guard[]> = {}
  private readonly fame: Record<string, number> = {} // (each town's notoriety, while you're elsewhere)
  private town = ''
  private readonly isGuard = new Set<Person>()
  private readonly keeps = new Set<Person>() // (the stallholders: at their stall, you're a customer)
  private blind = 0 // s before they'll see you again, having woken
  private here = false
  private scanT = 0
  private calmT = 0
  private senseT = 0
  private senseWait = 0
  private time = 0
  private readonly wanted: HTMLDivElement
  private wantedShown = -1
  private readonly people: Person[] = []

  constructor(private readonly folk: IsleFolk, private readonly rings: Ring[], private readonly boxes: Box[]) {
    for (const p of folk.people) {
      const job = folk.job(p)
      if (job === 'stall') this.keeps.add(p)
      const town = folk.place(p)
      if (!TOWNS[town] || (town === 'home' ? job !== 'raider' : job !== 'guard' && job !== 'patrol' && job !== 'champion')) continue
      const el = document.createElement('div'), fill = document.createElement('div')
      el.className = 'hud alert'
      el.appendChild(fill)
      document.body.appendChild(el)
      ;(this.byTown[town] ??= []).push({ p, k: 0, state: CALM, rate: 0, vis: false, x: 0, z: 0, t: 0, el, fill, on: false, sx: -1, sy: -1, shown: -1, found: false })
      this.isGuard.add(p)
    }
    this.wanted = document.createElement('div')
    this.wanted.id = 'wanted'
    this.wanted.className = 'hud'
    document.body.appendChild(this.wanted)
  }

  private down(g: Guard) {
    return !!this.combat?.isDown(g.p)
  }

  /** Everyone back to what they were doing (you woke elsewhere), and not looking for you for a while. */
  reset() {
    this.blind = 8
    // (beaten in a raid, you wake in the village with the raid still on: who's down there stays down)
    const raid = this.raid && this.town === 'home'
    this.combat?.reset(raid)
    for (const g of this.guards) {
      if (raid && this.down(g)) continue
      ;(g.k = 0), (g.state = CALM), (g.found = false)
      this.folk.steer(g.p, false)
    }
  }

  /** One of the village's wardens, taken on (heist.ts): in a raid, after the raiders (combat.ts). */
  enlist(p: Person) {
    this.combat?.enlist(p)
    this.isGuard.add(p)
  }
  /** A raider caught in a snare: held where they are for `secs`, reeling (one blow, or a takedown, puts them down). */
  snare(p: Person, secs: number) {
    this.combat?.snare(p, secs)
  }

  // ---- what the fights ask (combat.ts's Eyes)
  foes() {
    this.people.length = 0
    if (this.here) for (const g of this.guards) this.people.push(g.p)
    return this.people
  }
  chasing(p: Person) {
    for (const g of this.guards) if (g.p === p) return g.state === CHASE
    return false
  }
  alarm(p: Person) {
    for (const g of this.guards) if (g.p === p && g.state !== CHASE && !this.down(g)) this.alarmed(g)
  }
  witness() {
    this.theft()
  }
  woke(p: Person) {
    for (const g of this.guards)
      if (g.p === p) {
        ;(g.state = SEARCH), (g.t = 10), (g.k = 0.9), (g.x = p.pos.x), (g.z = p.pos.z), (g.found = false)
        this.folk.shout(p, pick(WOKE))
      }
  }

  /** A spell cast (its number in spells.ts's bar): the loud ones bring the whole watch. With none, the whole watch. */
  uproar(i = -1) {
    if (!this.here || (i >= 0 && !LOUD.has(i)) || !this.you) return
    const P = this.you.pos
    if (this.notoriety < 3) sound.bell()
    this.notoriety = 3
    for (const g of this.guards) if (!this.down(g)) (g.state = CHASE), (g.k = 1), (g.t = 0), (g.x = P.x), (g.z = P.z)
  }

  /** You took something (or hit someone): whoever sees you raises the alarm. */
  theft() {
    for (const g of this.guards) if (g.vis && g.state !== CHASE) this.alarmed(g)
  }
  /** Whether you can lift what p carries: he's down, or unaware with his back to you, within reach. */
  canLift(p: Person, P: THREE.Vector3) {
    for (const g of this.guards)
      if (g.p === p) return this.dist(g, P) < 1.8 && Math.abs(p.pos.y - P.y) < 1.5 && (this.down(g) || (g.state !== CHASE && this.front(g, P) < -0.2))
    return false
  }
  /** Is p (one of the watch) down? */
  isDown(p: Person) {
    return !!this.combat?.isDown(p)
  }
  /** Is any of them after you? */
  get chased() {
    for (const g of this.guards) if (g.state === CHASE && !this.down(g)) return true // (not one you've put down)
    return false
  }

  /** Z: where they all are, for a few seconds (then a wait). */
  sense() {
    if (this.here && this.senseWait <= 0) (this.senseT = 5), (this.senseWait = 15)
  }

  /** Each frame: you, whether you're going carefully (C), the night and the rain (0..1), and the camera to put the
   * meters on the screen (its place in the world). */
  update(dt: number, you: Walker, careful: boolean, night: number, rain: number, camera: THREE.Camera, camWorld: THREE.Vector3) {
    const P = you.pos, id = regionOf(P.x, P.z).id, town = TOWNS[id] && (id !== 'home' || this.raid) ? id : ''
    this.you = you
    this.time += dt
    this.senseT -= dt
    this.senseWait -= dt
    if (town !== this.town) {
      // (another town's watch: this one stands down, its meters hidden, its notoriety kept)
      this.reset()
      this.blind = 0
      for (const g of this.guards) (g.on = false), (g.el.style.display = 'none')
      this.fame[this.town] = this.notoriety
      this.notoriety = this.fame[town] ?? 0
      this.guards = this.byTown[town] ?? []
      this.town = town
    }
    const here = (this.here = !!town)
    if ((this.blind -= dt) > 0) for (const g of this.guards) (g.vis = false), (g.rate = 0)
    else if (here) this.watch(dt, you, careful, night, rain)
    this.show(camera, camWorld)
  }

  private dist(g: Guard, P: THREE.Vector3) {
    return Math.hypot(g.p.pos.x - P.x, g.p.pos.z - P.z)
  }
  // how much P is in front of g (-1 behind .. 1 ahead)
  private front(g: Guard, P: THREE.Vector3) {
    const dx = P.x - g.p.pos.x, dz = P.z - g.p.pos.z
    return (-Math.sin(g.p.yaw) * dx - Math.cos(g.p.yaw) * dz) / Math.max(Math.hypot(dx, dz), 1e-3)
  }

  private watch(dt: number, you: Walker, careful: boolean, night: number, rain: number) {
    const P = you.pos
    if ((this.scanT -= dt) <= 0) {
      // (ten times a second) how much you stand out, and in a crowd, how hidden
      this.scanT = 0.1
      const v = Math.hypot(you.vel.x, you.vel.z)
      let loud = you.flying ? 2.5 : you.mode !== 'walk' || !you.grounded ? 1.6 : v < 0.3 ? 0.45 : careful || v < 2 ? 0.6 : v > 5 ? 1.8 : 1
      if (you.size < 1) loud *= 0.15 // (a pixie)
      if (this.town === 'frost' && v > 0.3 && Math.hypot(P.x - ICE.x, P.z - ICE.z) < ICE.r) loud *= 2 // (the ice cracks and rings)
      if (this.town === 'lake' && P.y < LAKE_W + 0.2 && inIsle(LAKE, P.x, P.z) && LAKE_W - groundY(P.x, P.y, P.z) > 0.9) loud *= 0.25 // (swimming)
      let near = 0
      if (loud <= 1)
        for (const q of this.folk.people)
          if (!this.isGuard.has(q) && Math.abs(q.pos.x - P.x) < 2.2 && Math.abs(q.pos.z - P.z) < 2.2 && Math.abs(q.pos.y - P.y) < 1.5 && Math.hypot(q.pos.x - P.x, q.pos.z - P.z) < 2.2) near += this.keeps.has(q) ? 2 : 1
      loud *= near >= 2 ? 0.08 : near === 1 ? 0.45 : 1
      const range = (26 - 15 * night) * (1 - 0.35 * rain) * (1 + 0.1 * this.notoriety), chest = (you.mode === 'walk' ? 1.1 : 1.5) * Math.min(1, you.size)
      const smoke = !!this.combat?.hidden(P)
      for (const g of this.guards) {
        if (this.down(g)) continue
        const q = g.p.pos, dx = P.x - q.x, dz = P.z - q.z, dh = Math.hypot(dx, dz), d = Math.hypot(dh, P.y + chest - q.y - 1.6)
        g.vis = false
        g.rate = 0
        if (d > range || (near >= 2 && d > 3.5 && loud < 0.1 && g.state !== CHASE) || g.p === this.flee || (smoke && d > 1.5)) continue
        // in front of them (a chaser keeps you in view); out of the corner of the eye, near; or heard, nearer
        const c = (-Math.sin(g.p.yaw) * dx - Math.cos(g.p.yaw) * dz) / Math.max(dh, 1e-3)
        const look = g.state === CHASE || c > 0.55 ? 1 : c > -0.1 && d < 9 ? 0.35 : loud >= 1.6 && d < 3 * loud ? 0.5 : 0
        if (look === 0 || this.blocked(q.x, q.y + 1.6, q.z, P.x, P.y + chest, P.z)) continue
        g.vis = true
        g.rate = 1.3 * look * (1 - d / range) ** 1.5 * loud * (1 + 0.3 * this.notoriety)
      }
      // (one of them down, seen by another: the alarm, and a search round them)
      for (const b of this.guards) {
        if (!this.down(b) || b.found) continue
        const B = b.p.pos
        for (const g of this.guards) {
          const q = g.p.pos, d = this.dist(g, B)
          if (this.down(g) || g.state === CHASE || d > range * 0.8 || (this.front(g, B) < 0.3 && d > 3) || this.blocked(q.x, q.y + 1.6, q.z, B.x, B.y + 0.3, B.z)) continue
          b.found = true
          this.folk.shout(g.p, pick(DOWN))
          ;(g.state = SEARCH), (g.t = 10), (g.k = Math.max(g.k, 0.9)), (g.x = B.x), (g.z = B.z)
          if (!this.guards.some(o => o.state === CHASE)) this.raise()
          break
        }
      }
    }
    // (close in, the fight has them: combat.ts; till then, they run at you, keep looking, search)
    let chasing = false
    for (const g of this.guards) {
      const q = g.p.pos
      if (this.down(g)) continue
      if (g.vis) (g.x = P.x), (g.z = P.z)
      if (g.p === this.flee && g.state !== CALM) (g.state = CALM), (g.k = 0), this.folk.steer(g.p, false)
      g.k = Math.min(1, Math.max(0, g.k + (g.rate > 0.02 ? g.rate : g.state === CHASE ? 0 : -0.12) * dt))
      const tx = g.x - q.x, tz = g.z - q.z, to = Math.hypot(tx, tz), held = !!this.combat?.holds(g.p)
      if (g.state === CALM) {
        if (g.k >= 0.5) (g.state = LOOK), this.folk.shout(g.p, pick(HUH))
      } else if (g.state === LOOK) {
        if (g.k >= 1) this.alarmed(g)
        else if (g.k < 0.15) (g.state = CALM), held || this.folk.steer(g.p, false)
        else if (!held) this.folk.steer(g.p, true, g.x, g.z, to > 1.5 ? 1.4 : 0)
      } else if (g.state === CHASE) {
        chasing = true
        g.t = g.vis || held ? 0 : g.t + dt // (in the fight, they don't lose you)
        if (!held) this.folk.steer(g.p, true, g.x, g.z, to > 14 ? 5.4 : to > 2.2 ? 4.2 : 0) // (from afar, a sprint)
        if ((g.t > 3 && to < 1.5) || g.t > 12) (g.state = SEARCH), (g.t = 6), (g.k = 0.9)
      } else {
        // searching: to where they lost you (or found someone down), looking about there
        g.t -= dt
        const a = this.time * 0.8 + g.p.index
        if (held) {}
        else if (to > 2.5) this.folk.steer(g.p, true, g.x, g.z, 1.8)
        else this.folk.steer(g.p, true, q.x + Math.sin(a) * 3, q.z + Math.cos(a) * 3, 0)
        if (g.vis && g.rate > 0.1) this.alarmed(g)
        else if (g.t <= 0) (g.state = CALM), (g.k = Math.min(g.k, 0.3)), held || this.folk.steer(g.p, false)
      }
      // (run at you, they don't go through a house's wall: out of it to its side)
      if (g.state !== CALM) {
        // (and not into each other)
        for (const o of this.guards) {
          const dx = q.x - o.p.pos.x, dz = q.z - o.p.pos.z, d = Math.hypot(dx, dz)
          if (o !== g && !this.down(o) && d < 1.1 && d > 1e-3) (q.x += (dx / d) * (1.1 - d) * 0.5), (q.z += (dz / d) * (1.1 - d) * 0.5)
        }
        for (const r of this.rings) {
          const ex = q.x - r.x, ez = q.z - r.z, e = Math.hypot(ex, ez)
          if (e > r.r + r.w + 0.35 || e < r.r - 0.35 || q.y > (r.top ?? 1e9) || q.y + 1.7 < (r.y0 ?? -1e9) || e < 1e-3) continue
          const out = e > r.r + r.w / 2 ? r.r + r.w + 0.35 : r.r - 0.35
          q.x = r.x + (ex / e) * out
          q.z = r.z + (ez / e) * out
        }
      }
    }
    // (the notoriety wears off, a star every minute and a half unseen)
    this.calmT = chasing ? 0 : this.calmT + dt
    if (this.calmT > 90 && this.notoriety > 0) (this.notoriety--), (this.calmT = 0)
  }

  // g's seen you: after you, and the guards who can see g with them (the bell, if none were yet)
  private alarmed(g: Guard) {
    let first = true
    for (const o of this.guards) if (o.state === CHASE) first = false
    g.state = CHASE
    g.k = 1
    g.t = 0
    this.folk.shout(g.p, pick(this.town === 'home' ? SEEN : STOP))
    const q = g.p.pos
    for (const o of this.guards) {
      const p = o.p.pos
      if (o === g || this.down(o) || o.state === CHASE || Math.hypot(p.x - q.x, p.z - q.z) > 30 || this.blocked(p.x, p.y + 1.6, p.z, q.x, q.y + 1.6, q.z)) continue
      ;(o.state = CHASE), (o.k = 1), (o.t = 0), (o.x = q.x), (o.z = q.z)
    }
    if (first) this.raise()
  }
  private raise() {
    sound.bell()
    this.notoriety = Math.min(3, this.notoriety + 1)
  }

  // is there a wall between a and b? (a house's, round, its doorways and all; a box)
  private blocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz
    for (const r of this.rings) {
      // (where the line crosses the wall's outside, at the height it's at there)
      const R = r.r + r.w, fx = ax - r.x, fz = az - r.z, b = fx * dx + fz * dz, c = fx * fx + fz * fz - R * R, disc = b * b - L2 * c
      if (disc <= 0 || L2 < 1e-6) continue
      const s = Math.sqrt(disc)
      for (let k = -1; k <= 1; k += 2) {
        const t = (-b + k * s) / L2
        if (t <= 0 || t >= 1) continue
        const y = ay + (by - ay) * t
        if (y > (r.y0 ?? -1e9) && y < (r.top ?? 1e9)) return true
      }
    }
    for (const x of this.boxes) {
      if (x.on && !x.on()) continue
      // (the line's part inside the box's plan, slab by slab, then its heights there)
      T0 = 0
      T1 = 1
      slab(ax, dx, x.x0, x.x1)
      slab(az, dz, x.z0, x.z1)
      if (T0 < T1 && Math.min(ay + (by - ay) * T0, ay + (by - ay) * T1) < x.y1 && Math.max(ay + (by - ay) * T0, ay + (by - ay) * T1) > x.y0) return true
    }
    return false
  }

  // the meters over their heads (all of them, through walls, while you sense them), and the notoriety
  private show(camera: THREE.Camera, camWorld: THREE.Vector3) {
    for (const g of this.guards) {
      let on = false
      // (in a fight their bar shows instead: combat.ts)
      if (this.here && !this.down(g) && !(g.state === CHASE && this.combat?.holds(g.p)) && (g.k > 0.02 || g.state !== CALM || this.senseT > 0 || this.marked)) {
        g.p.head(_e).setY(_e.y + 0.6).sub(camWorld)
        const dist = _e.length()
        _e.project(camera)
        on = _e.z < 1 && dist < 70 && Math.abs(_e.x) < 1 && Math.abs(_e.y) < 1
        if (on) {
          const rx = Math.round(((_e.x + 1) / 2) * innerWidth), ry = Math.round(((1 - _e.y) / 2) * innerHeight)
          if (rx !== g.sx || ry !== g.sy) (g.sx = rx), (g.sy = ry), (g.el.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -50%) rotate(45deg)`)
          const s = Math.round(g.k * 25) + 100 * (g.state === CHASE ? 2 : g.state === CALM ? 0 : 1)
          if (s !== g.shown) (g.shown = s), (g.fill.style.height = `${Math.round(g.k * 100)}%`), (g.el.dataset.s = String(Math.floor(s / 100)))
        }
      }
      if (on !== g.on) (g.on = on), (g.el.style.display = on ? 'block' : 'none')
    }
    const w = this.here && this.town !== 'home' ? this.notoriety : 0
    if (w !== this.wantedShown) {
      this.wantedShown = w
      this.wanted.textContent = w ? `${TOWNS[this.town]}'s watch knows you ${'★'.repeat(w)}${'☆'.repeat(3 - w)}` : ''
      this.wanted.style.display = w ? 'block' : 'none'
    }
  }
}
