// Haven's watch (assasins-plan.md, step 3): its guards keep posts and walk beats (folk.ts: the 'guard' and 'patrol'
// jobs in Haven) and look out for you. Over each head a meter fills while they can see you: faster the nearer you are
// and the more in front of them, and the more you stand out (running, climbing and flying more; going carefully with
// C, or standing still, less); slower at night and in rain, not at all through a wall, and hardly among two or more
// villagers (you're one of the crowd), or at a market stall with its keeper. Half full, they come to look where they saw you; full, they run at you, the
// guards in sight of them join in and the bell rings; close, they strike. Lost long enough, they search where they
// lost you, then go back. Each alarm raises Haven's notoriety (they see you sooner), which wears off unseen. Z: a
// moment's sense of where every guard is, through walls.
// The fights (step 4): a click by a guard who hasn't seen you (or has their back to you) takes them down silently with
// the hidden blade, two side by side at once, and from above as you land on them; otherwise it's a blow of your sword.
// A guard in a fight squares up and swings, one at a time (two at three stars): their meter flashes white as a blow
// comes (a right-click then parries it, and they reel: one blow and they're down) or orange for a heavy one (Space
// dodges back from it). Three blows put a guard down. Whoever finds one down raises the alarm. Loud spells in Haven
// (a giant, the lance, the nova, a storm, falling stars, a black hole) bring the whole watch at three stars; the quiet
// ones help: time stopped stops them, and a pixie is hard to see.
// Frostpeak and Mirrormere have watches of their own (step 6), each with its champion by its shard (heist.ts): six
// blows to put down, and they block more. The town you're in has its watch, the others stand down: notoriety is kept
// a town each. Frostpeak's frozen pond is loud underfoot; in Mirrormere's water, swimming, you're hard to make out.
// Raiders on your own isle (step 7, heist.ts) are a watch too, while they're there: they see you, fight and go down as
// guards do, but the one with a shard runs (`flee`), and with the watchtower built they're marked (`marked`). The
// village's wardens (`enlist`) go for them, the runner first, with the same blows; a raider with a warden at hand
// fights the warden. A snare (`snare`) holds one where they are, reeling: one blow puts them down.
import * as THREE from 'three'
import type { Box } from '../base/cistern'
import type { Person } from '../city/folk'
import { sound } from '../audio/sound'
import { Suit } from '../people/suit'
import type { Ring, Walker } from '../people/walker'
import type { IsleFolk } from './folk'
import { ICE, LAKE, LAKE_W, groundY, inIsle, regionOf } from './shape'

const CALM = 0, LOOK = 1, CHASE = 2, SEARCH = 3
type Guard = {
  p: Person; k: number; state: number; rate: number; vis: boolean; x: number; z: number; t: number; hitT: number
  el: HTMLDivElement; fill: HTMLDivElement; on: boolean; sx: number; sy: number; shown: number
  champ: boolean; hp: number; play: string; playT: number; stun: number; down: boolean; found: boolean; combo: boolean; sword: THREE.Object3D | null
  foe: Ally | null; held: boolean; snare: number // (a raider's: the warden their blow is for; stood still by the watch; s left in a snare)
}
// one of the village's wardens: in a raid, after the raiders
type Ally = { p: Person; hp: number; play: string; playT: number; hitT: number; down: boolean; combo: boolean; on: boolean; foe: Guard | null; sword: THREE.Object3D | null }
const HUH = ['Hm? Who goes there?', 'Did you see that?', 'Something moved…', 'Hold on. You there?']
const STOP = ['Thief! Stop!', 'There! Get them!', 'Ring the bell!', 'Stop right there!']
const HIT = ['Got you!', 'Down you go!', 'Stay down!']
const DOWN = ['Man down! Find them!', 'Wake up! Who did this?', 'Someone’s been here. Search!']
const SEEN = ['We’re seen! Get them!', 'It’s them! Cut them down!', 'Keep them off us!']
const WARD = ['Not in our village!', 'Drop it, thief!', 'For the village!', 'Get back over your bridge!']
const WARD_DOWN = ['I’m down… stop them!', 'Ugh… they’re getting away!']
const TOWNS: Record<string, string> = { haven: 'Haven', frost: 'Frostpeak', lake: 'Mirrormere', home: 'the village' }
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)]
// a guard's blows: when in the clip the blade lands (s), how hard, how far it reaches (a heavy one can't be parried)
const BLOW: Record<string, { at: number; dmg: number; reach: number }> = {
  slash_in: { at: 0.7, dmg: 18, reach: 2.4 },
  slash_out: { at: 0.52, dmg: 18, reach: 2.4 },
  heavy: { at: 1.33, dmg: 35, reach: 3.1 },
}
// yours (played faster): when the blade lands, in the clip
const MINE: Record<string, number> = { slash_in: 0.7, slash_out: 0.52, stab: 0.45 }
const LOUD = new Set([0, 3, 4, 5, 6, 8]) // (spells.ts: Titan, Sky Lance, Supernova, Thunderstorm, Starfall, Black Hole)
const dur = (n: string) => Suit.moves?.clips[n]?.dur ?? 1
const _e = new THREE.Vector3()
const _h = new THREE.Vector3(), _i = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Vector3(), _t = new THREE.Vector3()
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3()
const _inv = new THREE.Matrix4(), _g = new THREE.Matrix4()

// a blade into a figure's right hand (once a figure): its grip across the palm, by the knuckles, the blade out on the
// thumb's side
function grip(s: Suit, o: THREE.Object3D) {
  if (!s.mesh || o.userData.mesh === s.mesh) return
  const k = s.mesh.skeleton, b = (n: string) => k.getBoneByName(n)
  const hand = b('RightHand'), ix = b('index_01_r'), px = b('pinky_01_r'), md = b('middle_01_r'), th = b('thumb_01_r')
  if (!hand || !ix || !px || !md || !th) return
  o.userData.mesh = s.mesh
  s.group.updateWorldMatrix(true, true)
  _inv.copy(s.group.matrixWorld).invert()
  const at = (o: THREE.Object3D, v: THREE.Vector3) => v.setFromMatrixPosition(o.matrixWorld).applyMatrix4(_inv)
  at(hand, _h), at(ix, _i), at(px, _p), at(md, _m), at(th, _t)
  _y.subVectors(_i, _p).normalize()
  _z.subVectors(_m, _h)
  const c = _h.addScaledVector(_z, 0.8)
  _z.addScaledVector(_y, -_z.dot(_y)).normalize()
  _x.crossVectors(_y, _z)
  if (_x.dot(_t.sub(_h)) < 0) _x.negate() // (to the palm's side)
  c.addScaledVector(_x, 0.025)
  _z.crossVectors(_x, _y)
  _g.makeBasis(_x, _y, _z).setPosition(c)
  o.matrix.copy(_inv.multiply(hand.matrixWorld).invert().multiply(_g))
  o.matrixAutoUpdate = false
  hand.add(o)
}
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

export class Watch {
  notoriety = 0
  /** raiders on your isle: theirs is the watch there, while it's on */
  raid = false
  /** (the watchtower's) all of them shown, through walls */
  marked = false
  /** one who runs and won't stop to fight (a raider with a shard) */
  flee: Person | null = null
  /** a guard's blow: how hard, and from where */
  onStrike: (dmg: number, x: number, z: number) => void = () => {}
  /** a hint, the first time it's of use */
  onTip: (s: string) => void = () => {}
  private tips = new Set<string>()
  private you: Walker | null = null
  private make: (() => THREE.Object3D) | null = null
  private mine: THREE.Object3D | null = null // (your sword, out in a fight)
  private target: Guard | null = null // (whom your blow is for)
  private second: Guard | null = null // (and a takedown's second, beside them)
  private landed = true
  private queued = false
  private combo = false
  private parryT = 0 // s left of your parry's window
  private parryCool = 0
  private dodgeT = 0 // s left of a dodge (no blow lands)
  private pounce = 0 // s left of a takedown from above, armed in the air
  private guards: Guard[] = [] // (the town's you're in)
  private readonly byTown: Record<string, Guard[]> = {}
  private readonly fame: Record<string, number> = {} // (each town's notoriety, while you're elsewhere)
  private town = ''
  private readonly isGuard = new Set<Person>()
  private readonly allies: Ally[] = []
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
      const champ = job === 'champion'
      ;(this.byTown[town] ??= []).push({ p, k: 0, state: CALM, rate: 0, vis: false, x: 0, z: 0, t: 0, hitT: 0, el, fill, on: false, sx: -1, sy: -1, shown: -1, champ, hp: champ ? 6 : 3, play: '', playT: 0, stun: 0, down: false, found: false, combo: false, sword: null, foe: null, held: false, snare: 0 })
      this.isGuard.add(p)
    }
    this.wanted = document.createElement('div')
    this.wanted.id = 'wanted'
    this.wanted.className = 'hud'
    document.body.appendChild(this.wanted)
  }

  /** Everyone back to what they were doing (you woke elsewhere), and not looking for you for a while. */
  reset() {
    this.blind = 8
    this.mineOut(false)
    // (beaten in a raid, you wake in the village with the raid still on: who's down there stays down)
    const raid = this.raid && this.town === 'home'
    for (const g of this.guards) {
      if (raid && g.down) continue
      ;(g.k = 0), (g.state = CALM), (g.hp = g.champ ? 6 : 3), (g.play = ''), (g.stun = 0), (g.found = false), (g.foe = null), (g.held = false), (g.snare = 0)
      this.folk.steer(g.p, false)
      if (g.down) (g.down = false), this.folk.knock(g.p, false)
      g.p.drive.act = ''
    }
    // (the wardens up again, back to their posts)
    if (!raid) for (const a of this.allies) {
      ;(a.hp = 5), (a.play = ''), (a.on = false), (a.foe = null)
      this.folk.steer(a.p, false)
      if (a.down) (a.down = false), this.folk.knock(a.p, false)
      a.p.drive.act = ''
    }
  }

  /** One of the village's wardens, taken on (heist.ts): in a raid, after the raiders. */
  enlist(p: Person) {
    if (this.allies.some(a => a.p === p)) return
    this.allies.push({ p, hp: 5, play: '', playT: 0, hitT: 0, down: false, combo: false, on: false, foe: null, sword: null })
    this.isGuard.add(p)
  }
  /** A raider caught in a snare: held where they are for `secs`, reeling (one blow, or a takedown, puts them down). */
  snare(p: Person, secs: number) {
    for (const g of this.guards)
      if (g.p === p && !g.down) {
        ;(g.snare = g.stun = secs), (g.play = '')
        this.folk.shout(p, pick(['A snare! Cut me loose!', 'My foot! A snare!', 'Trapped! Go on without me!']))
        sound.thud(5)
      }
  }

  /** Swords for the guards, and yours (made by `make`). */
  arm(make: () => THREE.Object3D) {
    this.make = make
  }

  /** A click: a takedown or a blow, if there's a guard to take down or a fight on. False if neither (cast a spell). */
  strike(you: Walker) {
    if (!this.here || you.mode !== 'walk' || you.flying) return false
    const P = you.pos
    if (!you.grounded) {
      // (over a guard who hasn't seen you: down on them as you land)
      for (const g of this.guards)
        if (!g.down && g.state !== CHASE && Math.hypot(g.p.pos.x - P.x, g.p.pos.z - P.z) < 3 && P.y - g.p.pos.y > 0.8 && P.y - g.p.pos.y < 12) return (this.pounce = 1.2), true
      return false
    }
    const cur = you.playing
    if (MINE[cur] !== undefined) return (this.queued = cur !== 'stab'), true
    if (cur) return true
    let best: Guard | null = null, bd = 2.8
    for (const g of this.guards) {
      const d = this.dist(g, P)
      if (!g.down && d < bd && Math.abs(g.p.pos.y - P.y) < 1.5) (best = g), (bd = d)
    }
    if (best && best.state !== CHASE && (best.k < 0.5 || this.front(best, P) < 0)) return this.takedown(best, you)
    if (!best && !this.near(P, 10)) return false
    const clip = (this.combo = !this.combo) ? 'slash_in' : 'slash_out'
    const yaw = best ? Math.atan2(-(best.p.pos.x - P.x), -(best.p.pos.z - P.z)) : you.yaw
    const t = MINE[clip] / 1.4
    if (!you.perform(clip, yaw, 1.4, best ? Math.min(5, Math.max(0, bd - 1.5) / t) : 0, t)) return false
    this.mineOut(true)
    this.target = best
    this.landed = false
    return true
  }

  /** A right-click: a parry, in a fight. */
  parry(you: Walker) {
    const g = this.here && this.parryCool <= 0 && !you.playing ? this.near(you.pos, 4) : null
    if (g && you.perform('parry', Math.atan2(-(g.p.pos.x - you.pos.x), -(g.p.pos.z - you.pos.z)), 1.5)) (this.parryT = 0.4), (this.parryCool = 0.7), this.mineOut(true)
  }

  /** Space in a fight: a jump back, out of reach. False if there's no fight (so it's a jump). */
  dodge(you: Walker) {
    const g = this.here && (!you.playing || you.playing === 'parry') ? this.near(you.pos, 6) : null
    if (!g || !you.perform('dodge', Math.atan2(-(g.p.pos.x - you.pos.x), -(g.p.pos.z - you.pos.z)), 1.3, -1.7)) return false
    this.dodgeT = 0.75
    return true
  }

  /** A spell cast (its number in spells.ts's bar): the loud ones bring the whole watch. With none, the whole watch. */
  uproar(i = -1) {
    if (!this.here || (i >= 0 && !LOUD.has(i)) || !this.you) return
    const P = this.you.pos
    if (this.notoriety < 3) sound.bell()
    this.notoriety = 3
    for (const g of this.guards) if (!g.down) (g.state = CHASE), (g.k = 1), (g.t = 0), (g.x = P.x), (g.z = P.z)
  }

  /** You took something: whoever sees you raises the alarm. */
  theft() {
    for (const g of this.guards) if (g.vis && g.state !== CHASE) this.alarm(g)
  }
  /** Whether you can lift what p carries: he's down, or unaware with his back to you, within reach. */
  canLift(p: Person, P: THREE.Vector3) {
    for (const g of this.guards)
      if (g.p === p) return this.dist(g, P) < 1.8 && Math.abs(p.pos.y - P.y) < 1.5 && (g.down || (g.state !== CHASE && this.front(g, P) < -0.2))
    return false
  }
  /** Is p (one of the watch) down? */
  isDown(p: Person) {
    for (const g of this.guards) if (g.p === p) return g.down
    return false
  }
  /** Is any of them after you? */
  get chased() {
    for (const g of this.guards) if (g.state === CHASE) return true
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
    this.parryT -= dt
    this.parryCool -= dt
    this.dodgeT -= dt
    this.pounce -= dt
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
    if (here) this.fight(dt, you)
    this.arms(you)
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
  // the nearest guard after you within r (a fight on)
  private near(P: THREE.Vector3, r: number) {
    let best: Guard | null = null
    for (const g of this.guards) {
      const d = this.dist(g, P)
      if (!g.down && g.state === CHASE && d < r) (best = g), (r = d)
    }
    return best
  }
  private takedown(g: Guard, you: Walker) {
    const P = you.pos, d = this.dist(g, P)
    const t = MINE.stab / 1.3 // (closing in as the blade goes in)
    if (!you.perform('stab', Math.atan2(-(g.p.pos.x - P.x), -(g.p.pos.z - P.z)), 1.3, Math.max(0, d - 0.8) / t, t)) return false
    this.target = g
    this.second = null
    for (const o of this.guards) if (o !== g && !o.down && o.state !== CHASE && this.dist(o, P) < 2.4) this.second = o
    this.landed = false
    return true
  }
  private mineOut(on: boolean) {
    if (this.mine) this.mine.visible = on
  }
  // down: their fall (away from where the blow came from), held; they lie there till the watch is reset
  private fell(g: Guard, from: THREE.Vector3) {
    g.down = true
    g.play = this.front(g, from) < 0 ? 'fall_f' : 'fall_b'
    g.playT = 0
    g.state = CALM
    g.k = 0
    g.found = false
    this.folk.steer(g.p, false)
    this.folk.knock(g.p, true)
    sound.thud(9, true)
  }

  // the fight, each frame: your blade landing, the guards squaring up and swinging, their blades landing
  private fight(dt: number, you: Walker) {
    const P = you.pos, my = you.playing, at = MINE[my]
    if (at !== undefined && !this.landed && you.playedT >= at) {
      this.landed = true
      const g = this.target, o = this.second
      if (my === 'stab') {
        if (g && !g.down) this.fell(g, P)
        if (o && !o.down) this.fell(o, P)
        this.target = this.second = null
      } else {
        sound.swish()
        if (g && !g.down && this.dist(g, P) < 2.7 && Math.abs(g.p.pos.y - P.y) < 1.5) this.cut(g, P)
      }
    }
    if (this.queued && at !== undefined && you.playedT > at + 0.15) (this.queued = false), (this.landed = true), this.strike(you)
    if (this.pounce > 0 && you.grounded) {
      this.pounce = 0
      let best: Guard | null = null, bd = 2
      for (const g of this.guards) if (!g.down && g.state !== CHASE && this.dist(g, P) < bd) (best = g), (bd = this.dist(g, P))
      if (best) this.takedown(best, you)
    }
    let busy = 0, fighting = false
    for (const g of this.guards) if (BLOW[g.play]) busy++
    for (const g of this.guards) {
      const d = g.p.drive, q = g.p.pos
      if (g.down) {
        g.playT += dt
        ;(d.act = g.play), (d.actT = g.playT)
        continue
      }
      g.stun -= dt
      if (g.play) {
        const was = g.playT, b = BLOW[g.play]
        g.playT += dt
        if (g.play === 'heavy') q.addScaledVector(_e.set(-Math.sin(g.p.yaw), 0, -Math.cos(g.p.yaw)), (0.95 / dur('heavy')) * dt)
        if (b && was < b.at && g.playT >= b.at) g.foe ? this.blowAlly(g, g.foe, b) : this.blow(g, b, P)
        if (g.playT >= dur(g.play)) g.play = ''
      } else if (g.state === CHASE && g.vis && !g.p.air && this.dist(g, P) < 2.4 && Math.abs(q.y - P.y) < 1.5 && g.hitT <= 0 && g.stun <= 0 && busy < (this.notoriety >= 3 ? 2 : 1) && you.grounded) {
        g.play = Math.random() < 0.25 ? 'heavy' : (g.combo = !g.combo) ? 'slash_in' : 'slash_out'
        g.playT = 0
        g.hitT = 1.6 + Math.random() * 1.4
        g.foe = null
        busy++
      }
      // (a raider: in a snare, held there; a warden at hand, nearer than you, fought; a blow taken, stood still)
      let foe: Ally | null = null
      if (g.snare > 0) g.snare -= dt
      else if (this.town === 'home' && g.p !== this.flee)
        for (const a of this.allies) {
          const k = this.dist(g, a.p.pos)
          if (!a.down && k < 2.3 && Math.abs(a.p.pos.y - q.y) < 1.5 && (g.state !== CHASE || k < this.dist(g, P)) && (!foe || k < this.dist(g, foe.p.pos))) foe = a
        }
      if (foe && !g.play && g.hitT <= 0 && g.stun <= 0) {
        g.play = Math.random() < 0.25 ? 'heavy' : (g.combo = !g.combo) ? 'slash_in' : 'slash_out'
        ;(g.playT = 0), (g.hitT = 1.5 + Math.random() * 1.4), (g.foe = foe)
      }
      const hold = g.snare > 0 || !!foe || (!!g.play && g.state === CALM)
      if (hold) this.folk.steer(g.p, true, foe ? foe.p.pos.x : q.x, foe ? foe.p.pos.z : q.z, 0)
      else if (g.held && g.state === CALM) this.folk.steer(g.p, false)
      g.held = hold
      const close = (g.state === CHASE && this.dist(g, P) < 4) || !!foe
      fighting ||= g.state === CHASE && this.dist(g, P) < 4
      ;(d.act = g.play || (g.snare > 0 ? 'hit' : close && Math.hypot(g.p.vel.x, g.p.vel.z) < 0.6 ? 'fight' : '')), (d.actT = g.play ? g.playT : g.snare > 0 ? this.time % dur('hit') : this.time)
      d.anchor = null
    }
    if (this.town === 'home') this.defend(dt)
    if (fighting) this.tip('fight', '<b>Click</b> strikes · <b>right-click</b> parries as their marker flashes white · <b>Space</b> jumps back from an orange one')
    else for (const g of this.guards) if (!g.down && g.state !== CHASE && this.dist(g, P) < 2.8 && (g.k < 0.5 || this.front(g, P) < 0)) this.tip('down', '<b>Click</b> by a guard who hasn’t seen you: a silent takedown')
    if (!my && !fighting) this.mineOut(false)
  }

  // the wardens, in a raid: each at the raider running with the loot, else the nearest still up; their blows land as
  // yours do (a reeling raider goes down at once; else they may block it); none left, back to their posts
  private defend(dt: number) {
    for (const a of this.allies) {
      const d = a.p.drive, q = a.p.pos
      if (a.down) {
        a.playT += dt
        ;(d.act = a.play), (d.actT = a.playT)
        continue
      }
      a.hitT -= dt
      if (a.play) {
        const was = a.playT, b = BLOW[a.play]
        a.playT += dt
        if (b && was < b.at && a.playT >= b.at && a.foe) this.cutBy(a, a.foe, b)
        if (a.playT >= dur(a.play)) a.play = ''
      }
      // (they keep to the shrine: a raider within 30 m of their post, or 45 once the other's gone out (they go
      // together), or the runner wherever they go)
      let foe: Guard | null = null, fd = Infinity
      const home = a.p.spec.home!, reach = this.allies.some(o => o !== a && o.on && !o.down) ? 45 : 30
      for (const g of this.guards) {
        const r = g.p.pos, run = g.p === this.flee, k = Math.hypot(r.x - q.x, r.z - q.z) - (run ? 1e3 : 0)
        if (!g.down && (run || Math.hypot(r.x - home.x, r.z - home.z) < reach) && k < fd) (fd = k), (foe = g)
      }
      if (!foe) {
        if (a.on) (a.on = false), this.folk.steer(a.p, false), this.folk.shout(a.p, 'All clear.')
        ;(d.act = a.play), (d.actT = a.playT), (d.anchor = null)
        continue
      }
      if (!a.on) (a.on = true), this.folk.shout(a.p, pick(WARD))
      const k = Math.hypot(foe.p.pos.x - q.x, foe.p.pos.z - q.z)
      this.folk.steer(a.p, true, foe.p.pos.x, foe.p.pos.z, k > 1.7 && !a.play ? (foe.p === this.flee ? 4.4 : 3.8) : 0)
      if (!a.play && k < 2.3 && a.hitT <= 0 && Math.abs(foe.p.pos.y - q.y) < 1.5) {
        a.play = (a.combo = !a.combo) ? 'slash_in' : 'slash_out'
        ;(a.playT = 0), (a.hitT = 1.2 + Math.random() * 1.1), (a.foe = foe)
        if (Math.random() < 0.15) this.folk.shout(a.p, pick(WARD))
      }
      ;(d.act = a.play || (k < 4 && Math.hypot(a.p.vel.x, a.p.vel.z) < 0.6 ? 'fight' : '')), (d.actT = a.play ? a.playT : this.time)
      d.anchor = null
    }
  }
  // a warden's blade on a raider
  private cutBy(a: Ally, g: Guard, b: { reach: number }) {
    sound.swish()
    const q = a.p.pos
    if (g.down || this.dist(g, q) > b.reach || Math.abs(g.p.pos.y - q.y) > 1.5) return
    if (g.stun > 0) return this.fell(g, q)
    if (!g.play && g.p !== this.flee && Math.random() < 0.25) {
      ;(g.play = 'parry'), (g.playT = 0)
      return sound.clang()
    }
    sound.thud(7)
    if (--g.hp <= 0) return this.fell(g, q)
    if (g.play !== 'heavy') (g.play = 'hit'), (g.playT = 0), (g.hitT = Math.max(g.hitT, 0.8))
  }
  // a raider's blade on a warden: out of reach, or behind; parried; else it lands, and after five they're down (up
  // again when the raid's over)
  private blowAlly(g: Guard, a: Ally, b: { reach: number }) {
    sound.swish()
    const q = g.p.pos, P = a.p.pos
    if (a.down || this.dist(g, P) > b.reach || this.front(g, P) < 0.3 || Math.abs(P.y - q.y) > 1.5) return
    if (!a.play && Math.random() < 0.35) {
      ;(a.play = 'parry'), (a.playT = 0)
      return sound.clang()
    }
    sound.thud(7)
    if (--a.hp > 0) {
      if (!a.play) (a.play = 'hit'), (a.playT = 0), (a.hitT = Math.max(a.hitT, 0.8))
      return
    }
    const dx = q.x - P.x, dz = q.z - P.z
    a.down = true
    a.play = -Math.sin(a.p.yaw) * dx - Math.cos(a.p.yaw) * dz > 0 ? 'fall_b' : 'fall_f' // (away from the blow)
    a.playT = 0
    this.folk.steer(a.p, false)
    this.folk.knock(a.p, true)
    this.folk.shout(a.p, pick(WARD_DOWN))
    sound.thud(9, true)
  }

  private tip(key: string, s: string) {
    if (!this.tips.has(key)) this.tips.add(key), this.onTip(s)
  }

  // your blade on g: a counter while they reel (down at once); else they may block it, or it tells
  private cut(g: Guard, P: THREE.Vector3) {
    if (g.stun > 0) return this.fell(g, P)
    if (g.state !== CHASE) this.alarm(g)
    if (!g.play && Math.random() < (g.champ ? 0.5 : 0.35)) {
      ;(g.play = 'parry'), (g.playT = 0)
      return sound.clang()
    }
    sound.thud(7)
    if (--g.hp <= 0) return this.fell(g, P)
    if (g.play !== 'heavy') (g.play = 'hit'), (g.playT = 0), (g.hitT = Math.max(g.hitT, 0.8))
  }

  // g's blade comes down: out of reach, or dodged; parried (not a heavy one), and they reel; else it lands
  private blow(g: Guard, b: { dmg: number; reach: number }, P: THREE.Vector3) {
    const q = g.p.pos
    sound.swish()
    if (this.dist(g, P) > b.reach || this.front(g, P) < 0.3 || Math.abs(P.y - q.y) > 1.5 || this.dodgeT > 0) return
    if (this.parryT > 0 && g.play !== 'heavy') {
      sound.clang()
      ;(g.play = 'hit'), (g.playT = 0), (g.stun = 1.5)
      return
    }
    if (Math.random() < 0.4) this.folk.shout(g.p, pick(HIT))
    this.onStrike(b.dmg, q.x, q.z)
  }

  // the swords: each guard's in hand, yours out in a fight
  private arms(you: Walker) {
    if (!this.make) return
    for (const g of this.guards) grip(g.p.suit, (g.sword ??= this.make()))
    for (const a of this.allies) grip(a.p.suit, (a.sword ??= this.make()))
    if (!this.mine) (this.mine = this.make()), (this.mine.visible = false)
    grip(you.suit, this.mine)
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
      for (const g of this.guards) {
        if (g.down) continue
        const q = g.p.pos, dx = P.x - q.x, dz = P.z - q.z, dh = Math.hypot(dx, dz), d = Math.hypot(dh, P.y + chest - q.y - 1.6)
        g.vis = false
        g.rate = 0
        if (d > range || (near >= 2 && d > 3.5 && loud < 0.1) || g.p === this.flee) continue
        // in front of them (a chaser keeps you in view); out of the corner of the eye, near; or heard, nearer
        const c = (-Math.sin(g.p.yaw) * dx - Math.cos(g.p.yaw) * dz) / Math.max(dh, 1e-3)
        const look = g.state === CHASE || c > 0.55 ? 1 : c > -0.1 && d < 9 ? 0.35 : loud >= 1.6 && d < 3 * loud ? 0.5 : 0
        if (look === 0 || this.blocked(q.x, q.y + 1.6, q.z, P.x, P.y + chest, P.z)) continue
        g.vis = true
        g.rate = 1.3 * look * (1 - d / range) ** 1.5 * loud * (1 + 0.3 * this.notoriety)
      }
      // (one of them down, seen by another: the alarm, and a search round them)
      for (const b of this.guards) {
        if (!b.down || b.found) continue
        const B = b.p.pos
        for (const g of this.guards) {
          const q = g.p.pos, d = this.dist(g, B)
          if (g.down || g.state === CHASE || d > range * 0.8 || (this.front(g, B) < 0.3 && d > 3) || this.blocked(q.x, q.y + 1.6, q.z, B.x, B.y + 0.3, B.z)) continue
          b.found = true
          this.folk.shout(g.p, pick(DOWN))
          ;(g.state = SEARCH), (g.t = 10), (g.k = Math.max(g.k, 0.9)), (g.x = B.x), (g.z = B.z)
          if (!this.guards.some(o => o.state === CHASE)) this.raise()
          break
        }
      }
    }
    // (the nearest one after you comes in to fight, two at three stars; the rest hold off a little)
    let l1: Guard | null = null, l2: Guard | null = null
    for (const g of this.guards)
      if (!g.down && g.state === CHASE && (!l1 || this.dist(g, P) < this.dist(l1, P))) (l2 = l1), (l1 = g)
      else if (!g.down && g.state === CHASE && (!l2 || this.dist(g, P) < this.dist(l2, P))) l2 = g
    if (this.notoriety < 3) l2 = null
    let chasing = false
    for (const g of this.guards) {
      const q = g.p.pos
      if (g.down) continue
      g.hitT -= dt
      if (g.vis) (g.x = P.x), (g.z = P.z)
      if (g.p === this.flee && g.state !== CALM) (g.state = CALM), (g.k = 0), this.folk.steer(g.p, false)
      g.k = Math.min(1, Math.max(0, g.k + (g.rate > 0.02 ? g.rate : g.state === CHASE ? 0 : -0.12) * dt))
      const tx = g.x - q.x, tz = g.z - q.z, to = Math.hypot(tx, tz)
      if (g.state === CALM) {
        if (g.k >= 0.5) (g.state = LOOK), this.folk.shout(g.p, pick(HUH))
      } else if (g.state === LOOK) {
        if (g.k >= 1) this.alarm(g)
        else if (g.k < 0.15) (g.state = CALM), this.folk.steer(g.p, false)
        else this.folk.steer(g.p, true, g.x, g.z, to > 1.5 ? 1.4 : 0)
      } else if (g.state === CHASE) {
        chasing = true
        g.t = g.vis ? 0 : g.t + dt
        this.folk.steer(g.p, true, g.x, g.z, to > (g === l1 || g === l2 ? 1.8 : 3.2) && !g.play ? 4.2 : 0)
        if ((g.t > 3 && to < 1.5) || g.t > 12) (g.state = SEARCH), (g.t = 6), (g.k = 0.9)
      } else {
        // searching: to where they lost you (or found someone down), looking about there
        g.t -= dt
        const a = this.time * 0.8 + g.p.index
        if (to > 2.5) this.folk.steer(g.p, true, g.x, g.z, 1.8)
        else this.folk.steer(g.p, true, q.x + Math.sin(a) * 3, q.z + Math.cos(a) * 3, 0)
        if (g.vis && g.rate > 0.1) this.alarm(g)
        else if (g.t <= 0) (g.state = CALM), (g.k = Math.min(g.k, 0.3)), this.folk.steer(g.p, false)
      }
      // (run at you, they don't go through a house's wall: out of it to its side)
      if (g.state !== CALM) {
        // (and not into each other)
        for (const o of this.guards) {
          const dx = q.x - o.p.pos.x, dz = q.z - o.p.pos.z, d = Math.hypot(dx, dz)
          if (o !== g && !o.down && d < 1.1 && d > 1e-3) (q.x += (dx / d) * (1.1 - d) * 0.5), (q.z += (dz / d) * (1.1 - d) * 0.5)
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
  private alarm(g: Guard) {
    let first = true
    for (const o of this.guards) if (o.state === CHASE) first = false
    g.state = CHASE
    g.k = 1
    g.t = 0
    this.folk.shout(g.p, pick(this.town === 'home' ? SEEN : STOP))
    const q = g.p.pos
    for (const o of this.guards) {
      const p = o.p.pos
      if (o === g || o.down || o.state === CHASE || Math.hypot(p.x - q.x, p.z - q.z) > 30 || this.blocked(p.x, p.y + 1.6, p.z, q.x, q.y + 1.6, q.z)) continue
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
      if (this.here && !g.down && (g.k > 0.02 || g.state !== CALM || this.senseT > 0 || this.marked)) {
        g.p.head(_e).setY(_e.y + 0.6).sub(camWorld)
        const dist = _e.length()
        _e.project(camera)
        on = _e.z < 1 && dist < 70 && Math.abs(_e.x) < 1 && Math.abs(_e.y) < 1
        if (on) {
          const rx = Math.round(((_e.x + 1) / 2) * innerWidth), ry = Math.round(((1 - _e.y) / 2) * innerHeight)
          if (rx !== g.sx || ry !== g.sy) (g.sx = rx), (g.sy = ry), (g.el.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -50%) rotate(45deg)`)
          // (a blow coming: white, to parry; orange, a heavy one, to dodge)
          const b = BLOW[g.play], tell = b && g.playT > b.at - 0.5 && g.playT < b.at ? (g.play === 'heavy' ? 4 : 3) : 0
          const s = Math.round(g.k * 25) + 100 * (tell || (g.state === CHASE ? 2 : g.state === CALM ? 0 : 1))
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
