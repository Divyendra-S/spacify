import * as THREE from 'three'
import { Magic, type MagicFrame } from '../fx/magic'
import type { Lamps } from '../render/lamps'
import type { WalkWorld, Walker } from '../people/walker'
import { sound } from '../audio/sound'
import { Kit, S } from './land'
import { LAKE, LAKE_W, POND, boxes, discs, groundY, inIsle } from './shape'
import type { IsleFolk } from './folk'

// Your magic on the Isles (AGENTS.md "The Isles"): a bar of nine spells (1–9, or the wheel), cast with a click where
// the middle of the view falls; and Q blinks, X slams (dives, from the air). The light of it is the town's (fx/magic.ts:
// the beam, the shockwave, the sparks); what it does is here:
//
// - Titan: you grow ten times as tall for half a minute and wade through the village as through a toy town; each
//   stride shakes the ground and throws whoever's near your feet. Pixie: a tenth as tall, the grass a forest over you.
//   (Cast either again to be yourself.) The walker scales everything about you (walker.ts' `size`).
// - Time Stop: for seven seconds the world stands still (the people, the water, the falls, the fire, the sparks; even
//   the rain hangs) and its colour drains; you don't. What you do to it then all happens when it goes on.
// - Sky Lance: a beam out of the sky onto where you aim, following your aim, blasting all it touches, for four seconds.
// - Supernova: you rise and hang, light drawn into you, and go off: a white flash, a ball of fire, a ring of light
//   racing out over the isle, and everyone within 70 m thrown into the sky.
// - Thunderstorm: six bolts of lightning (a jagged path of sparks out of the sky, struck again) round where you aim.
// - Starfall: a shower of meteors round where you aim, each one bursting where it lands.
// - Skyhook: the beam to what you aim at, and you're hauled along it (swinging under it as you go): isle to isle.
// - Black Hole: it drags everyone round and in (you too, if you're near), then bursts.
//
// No new programs: the beam, the ball and the rings are the isles' own material (glowing), the rest the town's magic's
// (warmed at load). No allocation per frame.

export const SPELLS = [
  { name: 'Titan', icon: '▲', tip: 'grow ten times as tall: wade through the village (again: back)', wait: 1 },
  { name: 'Pixie', icon: '▴', tip: 'shrink to a tenth: the grass is a forest (again: back)', wait: 1 },
  { name: 'Time Stop', icon: '‖', tip: 'the world stands still for seven seconds; you don’t', wait: 9 },
  { name: 'Sky Lance', icon: '↓', tip: 'a beam out of the sky: steer it with your aim', wait: 6 },
  { name: 'Supernova', icon: '✺', tip: 'rise, charge and go off: everyone near is thrown sky-high', wait: 6 },
  { name: 'Thunderstorm', icon: 'ϟ', tip: 'six bolts of lightning round where you aim', wait: 2.5 },
  { name: 'Starfall', icon: '☄', tip: 'a shower of meteors', wait: 3 },
  { name: 'Skyhook', icon: '⚓', tip: 'haul yourself to anything: isle to isle', wait: 0.25 },
  { name: 'Black Hole', icon: '◎', tip: 'it drags everyone in, you too, then bursts', wait: 6 },
]
const HOOK = 7

const BOLT = new THREE.Color(0.7, 0.82, 1.0), FIRE = new THREE.Color(1.0, 0.42, 0.1), GOLD = new THREE.Color(1.0, 0.78, 0.3)
const VOID = new THREE.Color(0.75, 0.3, 1.0), PINK = new THREE.Color(1.0, 0.45, 0.85), WHITE = new THREE.Color(1.0, 0.95, 0.9)
const rnd = () => Math.random() * 2 - 1
const ss = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3()
const _e = new THREE.Euler()

type Meteor = { p: THREE.Vector3; v: THREE.Vector3; live: boolean; wait: number }

export class Spells {
  readonly magic: Magic
  sel = 0
  /** s the world has left to stand still (Time Stop), and how still it looks (0..1, eased: the colour drains) */
  still = 0
  stillK = 0
  /** a flash of the whole screen (lightning, a supernova) */
  onFlash: (k: number) => void = () => {}
  private readonly wait = SPELLS.map(() => 0)
  private readonly frame: MagicFrame
  private readonly hand = new THREE.Vector3()
  private readonly eye = new THREE.Vector3()
  private readonly look = new THREE.Vector3(0, 0, -1)
  private armT = 0
  private readonly hook = { on: false, p: new THREE.Vector3(), len: 0, t: 0 }
  private readonly grow = { to: 1, t: 0 } // the size you're going to, and for how long
  private readonly stride = new THREE.Vector3() // where a giant last put a foot down
  private readonly meteors: Meteor[] = Array.from({ length: 16 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), live: false, wait: 0 }))
  private readonly path = Array.from({ length: 65 }, () => new THREE.Vector3())
  private strike = -1 // s since the last lightning (it strikes again a moment after)
  private readonly storm = { n: 0, t: 0, p: new THREE.Vector3() }
  private readonly vortex = { t: -1, p: new THREE.Vector3() }
  private readonly lance = { t: -1, p: new THREE.Vector3(), to: new THREE.Vector3(), beat: 0 }
  private readonly nova = { t: -1, y: 0 }
  private readonly core: THREE.Mesh
  private readonly ring: THREE.Mesh
  private readonly beam: THREE.Mesh
  private readonly ball: THREE.Mesh
  private readonly wave: THREE.Mesh
  private readonly anchor = new THREE.Object3D()
  private readonly lampCol: THREE.Vector3
  private lit = 0
  private readonly bar: HTMLElement
  private readonly label: HTMLElement
  private labelT = 0

  constructor(root: THREE.Object3D, lamps: Lamps, material: THREE.Material, private readonly walker: Walker, private readonly world: WalkWorld, private readonly folk: IsleFolk, private readonly W: number, private readonly ripple: (x: number, z: number, s: number) => void) {
    this.magic = new Magic(root, lamps)
    this.frame = { hand: this.hand, aim: 0, held: null, look: this.look, fly: 0, feet: walker.pos, vel: walker.vel, hits: p => this.solid(p) || this.wet(p) }
    this.magic.onHit = p => this.boom(p, 4.5, 9, 5, 0)
    root.add(this.anchor)
    this.lampCol = lamps.add(this.anchor, new THREE.Vector3(), new THREE.Color(1, 1, 1), 1, 40, () => this.lit, 1)
    // the black hole's heart: black (unlit, unhazed), a ring of light round it
    this.core = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }))
    const glow = (g: THREE.BufferGeometry, c: [number, number, number]) => {
      const k = new Kit()
      k.add(g, null, S.glow, c)
      return k.mesh(material)
    }
    const k = new Kit()
    k.add(new THREE.TorusGeometry(1.9, 0.09, 6, 48).rotateX(Math.PI / 2), null, S.glow, [4, 1.4, 5])
    k.add(new THREE.TorusGeometry(2.6, 0.04, 4, 48).rotateX(Math.PI / 2), null, S.glow, [2.5, 1.2, 4])
    this.ring = k.mesh(material)
    // the lance: a column of light a unit across and a unit high (scaled); the supernova's ball, and its ring
    this.beam = glow(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0), [5, 4.5, 8])
    this.ball = glow(new THREE.IcosahedronGeometry(1, 3), [14, 10, 6])
    this.wave = glow(new THREE.TorusGeometry(1, 0.02, 6, 128).rotateX(Math.PI / 2), [8, 6, 12])
    for (const m of [this.core, this.ring, this.beam, this.ball, this.wave]) (m.matrixAutoUpdate = false), (m.visible = false), (m.frustumCulled = false), root.add(m)
    // the bar
    this.bar = document.createElement('div')
    this.bar.id = 'spells'
    this.bar.className = 'hud'
    this.bar.innerHTML = SPELLS.map((s, i) => `<button title="${s.name}: ${s.tip}"><kbd>${i + 1}</kbd>${s.icon}</button>`).join('') + '<div></div>'
    this.label = this.bar.lastElementChild as HTMLElement
    ;[...this.bar.querySelectorAll('button')].forEach((b, i) => b.addEventListener('click', e => (e.stopPropagation(), this.pick(i))))
    document.body.appendChild(this.bar)
    document.body.classList.add('spells')
    this.pick(0)
  }

  pick(i: number) {
    this.sel = (i + SPELLS.length) % SPELLS.length
    ;[...this.bar.children].forEach((b, k) => b.classList.toggle('on', k === this.sel))
    this.label.innerHTML = `<b>${SPELLS[this.sel].name}</b> ${SPELLS[this.sel].tip}`
    this.labelT = 2.5
    this.label.style.opacity = '1'
    if (this.hook.on && this.sel !== HOOK) this.unhook()
  }

  // ---- what's where: solid (the ground, a wall, a post, someone), water (the lake or the pond)
  private solid(p: THREE.Vector3) {
    if (p.y < groundY(p.x, p.y, p.z)) return true
    for (const b of boxes) if (p.y > b.y0 && p.y < b.y1 && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1) return true
    for (const c of discs) if (p.y > c.y0 && p.y < c.y1 && (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < c.r * c.r) return true
    return !!this.folk.hit(p)
  }
  private wet(p: THREE.Vector3) {
    return (inIsle(LAKE, p.x, p.z) && p.y < LAKE_W) || ((p.x - POND.x) ** 2 + (p.z - POND.z) ** 2 < POND.r * POND.r && p.y < this.W)
  }
  // the first thing along the view, out to `max` m: 1 solid, 2 water, 0 nothing (out: `max` m along it)
  private aim(out: THREE.Vector3, max: number) {
    for (let t = 1.5; t < max; t += t < 30 ? 0.4 : 1) {
      out.copy(this.eye).addScaledVector(this.look, t)
      if (this.wet(out)) return 2
      if (this.solid(out)) return 1
    }
    out.copy(this.eye).addScaledVector(this.look, max)
    return 0
  }
  // the ground (or water) under p, or p if there's none (over the clouds)
  private floor(p: THREE.Vector3) {
    const g = groundY(p.x, p.y + 0.5, p.z)
    if (inIsle(LAKE, p.x, p.z)) return p.setY(Math.max(g, LAKE_W))
    if ((p.x - POND.x) ** 2 + (p.z - POND.z) ** 2 < POND.r * POND.r) return p.setY(Math.max(g, this.W))
    return g > -50 ? p.setY(g) : p
  }

  /** Each spell cast (its number in the bar): Haven's watch hears the loud ones. */
  onCast: (i: number) => void = () => {}

  /** A click: the spell picked, at the middle of the view. */
  cast() {
    const i = this.sel, w = this.walker
    if (this.wait[i] > 0) return
    this.wait[i] = SPELLS[i].wait
    this.onCast(i)
    this.armT = 0.5
    const T = _c
    if (i === 0 || i === 1) {
      const to = i === 0 ? 10 : 0.1
      this.grow.to = this.grow.to === to ? 1 : to
      this.grow.t = this.grow.to === 1 ? 0 : i === 0 ? 30 : 60
      if (this.hook.on) this.unhook()
      for (let k = 0; k < 300; k++) {
        _b.set(rnd(), Math.random(), rnd()).normalize().multiplyScalar((2 + Math.random() * 6) * Math.max(1, this.grow.to))
        this.magic.sparks.spark(w.pos.x, w.pos.y + w.size, w.pos.z, _b.x, _b.y, _b.z, 0.6 + Math.random() * 0.5, 0.1 * Math.max(1, this.grow.to * 0.4), 4, k & 1 ? this.magic.aura : GOLD, 8)
      }
      this.onFlash(0.25)
      if (this.grow.to > 1) sound.slam(34), sound.boom(0.03, 1, true)
      else sound.chime(this.grow.to < 1 ? 9 : 3), sound.blink()
    } else if (i === 2) {
      this.still = 7
      this.onFlash(0.6)
      sound.boom(0.06, 1, true)
      sound.chime(1)
      this.say('<b>The world stands still.</b> You have seven seconds.', 3)
    } else if (i === 3) {
      if (this.lance.t >= 0) return
      this.aim(T, 200)
      this.floor(T)
      this.lance.t = this.lance.beat = 0
      this.lance.p.copy(T)
      this.lance.to.copy(T)
      this.onFlash(0.15)
      sound.boom(0.02, 1, true)
      sound.slam(30)
    } else if (i === 4) {
      if (this.nova.t >= 0) return
      this.nova.t = 0
      this.nova.y = w.pos.y
      sound.summon()
      sound.whoosh(1)
    } else if (i === 5) {
      this.aim(T, 200)
      this.floor(T)
      this.storm.n = 6
      this.storm.t = 0
      this.storm.p.copy(T)
    } else if (i === 6) {
      this.aim(T, 160)
      this.floor(T)
      // fourteen of them over two seconds, from high up beyond the mark (so you see them come), onto a ring round it
      const from = Math.atan2(this.look.z, this.look.x) + rnd() * 0.6
      for (let k = 0; k < 14; k++) {
        const m = this.meteors.find(m => !m.live)
        if (!m) break
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 11
        _a.set(T.x + Math.cos(a) * d, T.y, T.z + Math.sin(a) * d)
        this.floor(_a)
        m.p.set(_a.x + Math.cos(from) * 55 + rnd() * 10, _a.y + 75 + Math.random() * 20, _a.z + Math.sin(from) * 55 + rnd() * 10)
        m.v.subVectors(_a, m.p).setLength(55 + Math.random() * 15)
        m.live = true
        m.wait = k * 0.14 + Math.random() * 0.1
      }
      sound.whoosh(1)
    } else if (i === HOOK) {
      if (this.hook.on) return this.unhook()
      if (this.aim(T, 110 * Math.max(1, w.size)) !== 1) return this.say('Nothing to hook onto there (aim at the ground, a wall, a tree).')
      if (w.flying) w.toggleFly()
      this.hook.on = true
      this.hook.p.copy(T)
      this.hook.len = T.distanceTo(w.pos)
      this.hook.t = 0
      w.vel.y = Math.max(w.vel.y, 4)
      w.grounded = false
      sound.lift()
    } else if (i === 8) {
      if (this.vortex.t >= 0) return
      if (this.aim(T, 120)) this.floor(T).y += 5
      this.vortex.t = 0
      this.vortex.p.copy(T)
      sound.summon()
      sound.whoosh(0.8)
    }
  }

  /** A line over the bar for `t` s. */
  say(s: string, t = 2.5) {
    this.label.innerHTML = s
    this.label.style.opacity = '1'
    this.labelT = t
  }

  private unhook() {
    this.hook.on = false
    sound.fling()
  }

  /** Q: on along where you look, up to 24 m (a giant's stride more), short of anything solid. */
  blink() {
    if (this.walker.blink(24 * Math.sqrt(this.walker.size), _a, _b) < 0.8) return this.say('No room to blink that way.')
    this.magic.blinked(_a, _b)
    sound.blink()
  }

  /** X: from the air a dive into the ground; on it, a blast now. */
  slam() {
    if (this.hook.on) this.unhook()
    if (!this.walker.slam()) this.slammed(0.5)
  }
  slammed(power: number) {
    const s = Math.max(1, this.walker.size * 0.5)
    this.magic.slam(this.walker.pos, power)
    sound.slam(8 + power * 24)
    this.folk.throwAt(_a.copy(this.walker.pos).setY(this.walker.pos.y - 0.5), (8 + 6 * power) * s, 8 + 8 * power, 5 + 5 * power)
    if (this.wet(_a.setY(this.walker.pos.y - 0.2))) this.ripple(_a.x, _a.z, 2 + power * 2)
  }
  /** You came down at v m/s (a giant's landing shakes the isle). */
  landed(v: number) {
    if (this.walker.size > 3 && v > 5) this.stomp(Math.min(1, v / 25))
  }
  // a giant's foot coming down: a ring along the ground, people near it thrown, the ground shaking
  private stomp(k: number) {
    const p = this.walker.pos
    this.magic.slam(p, k)
    this.magic.shake = Math.max(this.magic.shake, 0.15 + 0.4 * k)
    this.folk.throwAt(_a.copy(p).setY(p.y + 0.5), 7 + 14 * k, 7 + 10 * k, 5 + 9 * k)
    if (this.wet(_a.setY(p.y - 0.2))) this.ripple(p.x, p.z, 3 + 4 * k)
    sound.slam(12 + 26 * k)
  }

  // a burst at p: within r, people thrown out at `power` m/s and `up`; the water rings; a light flashes
  private boom(p: THREE.Vector3, r: number, power: number, up: number, flash: number) {
    const d = p.distanceTo(this.walker.pos)
    sound.pop(Math.min(1, 12 / (6 + d)))
    this.magic.shake = Math.max(this.magic.shake, (0.06 + flash * 0.25) / (1 + d * 0.12))
    this.folk.throwAt(p, r, power, up)
    if (this.wet(_s.copy(p).setY(p.y - 0.3)) || Math.abs(p.y - (inIsle(LAKE, p.x, p.z) ? LAKE_W : this.W)) < 0.5) this.ripple(p.x, p.z, 1 + r * 0.25)
    if (flash > 0) {
      this.anchor.position.copy(p).setY(p.y + 2)
      this.lit = Math.max(this.lit, flash)
    }
  }

  // lightning onto T: a jagged path down from the sky, a few forks, struck again a moment later
  private lightning(T: THREE.Vector3) {
    // (each half's middle pushed aside by a third of its length, and each half of that: a fractal zigzag)
    const P = this.path, n = P.length - 1
    P[0].set(T.x + rnd() * 25, T.y + 110, T.z + rnd() * 25)
    P[n].copy(T)
    for (let step = n; step > 1; step /= 2)
      for (let i = step / 2; i < n; i += step) {
        const a = P[i - step / 2], b = P[i + step / 2], j = a.distanceTo(b) * 0.3
        P[i].lerpVectors(a, b, 0.5).add(_a.set(rnd() * j, rnd() * j * 0.3, rnd() * j))
      }
    this.strike = 0
    this.lampCol.set(BOLT.r, BOLT.g, BOLT.b).multiplyScalar(10)
    this.boom(T, 7, 13, 8, 1)
    this.magic.slam(T, 0.8)
    this.bolt(1) // (after: it uses T's vector)
    this.onFlash(0.22)
    sound.boom(0.02, 1, true)
    sound.slam(26)
  }
  private bolt(k: number) {
    const P = this.path, sp = this.magic.sparks
    const line = (a: THREE.Vector3, b: THREE.Vector3, size: number, bright: number) => {
      const len = a.distanceTo(b), m = Math.ceil(len / (size * 0.6))
      for (let s = 0; s < m; s++) {
        _a.lerpVectors(a, b, s / m)
        sp.spark(_a.x, _a.y, _a.z, 0, 0, 0, 0.16 + Math.random() * 0.08, size, 1, BOLT, bright * k)
        if (s % 4 === 0) sp.spark(_a.x, _a.y, _a.z, 0, 0, 0, 0.2, size * 6, 1, VOID, 0.5 * k)
      }
    }
    for (let i = 1; i < P.length; i++) line(P[i - 1], P[i], 0.2, 14)
    // forks: off a few of its joints, down and out
    for (let f = 0; f < 3; f++) {
      const i = 8 + Math.floor(Math.random() * (P.length - 20))
      _b.copy(P[i])
      for (let s = 0; s < 9; s++) {
        _c.copy(_b).add(_s.set(rnd() * 2.5, -1.5 - Math.random() * 2, rnd() * 2.5))
        line(_b, _c, 0.12, 8)
        _b.copy(_c)
      }
    }
  }

  /** Each frame, after you've moved: `dt` the frame's, `eye` and `look` the camera's (last frame's is fine). */
  update(dt: number, eye: THREE.Vector3, look: THREE.Vector3) {
    this.eye.copy(eye)
    this.look.copy(look)
    for (let i = 0; i < this.wait.length; i++) this.wait[i] = Math.max(0, this.wait[i] - dt)
    this.armT = Math.max(0, this.armT - dt)
    if ((this.labelT -= dt) < 0 && this.label.style.opacity !== '0') this.label.style.opacity = '0'
    const w = this.walker, p = w.pos
    // time stopped: the world's clock (wdt) stands; yours (dt) doesn't
    if (this.still > 0 && (this.still -= dt) <= 0) (this.still = 0), sound.boom(0.03, 1, true), this.say('Time goes on.', 2)
    this.stillK += ((this.still > 0 ? 1 : 0) - this.stillK) * (1 - Math.exp(-dt * (this.still > 0 ? 9 : 3)))
    if (this.stillK < 0.001) this.stillK = 0
    const wdt = this.still > 0 ? 0 : dt

    // grown or shrunk: eased there (in proportion) over most of a second, standing afresh as it goes; back when it
    // wears off. A giant's strides shake the ground.
    const g = this.grow
    if (g.t > 0 && (g.t -= dt) <= 0) (g.t = 0), (g.to = 1), sound.blink(), this.say('You’re yourself again.', 2)
    if (w.size !== g.to) {
      let s = Math.exp(Math.log(w.size) + (Math.log(g.to) - Math.log(w.size)) * (1 - Math.exp(-dt * 4)))
      if (Math.abs(Math.log(s / g.to)) < 0.01) s = g.to
      w.size = s
      w.suit.reset()
    }
    if (w.size > 3 && w.grounded && !w.flying) {
      if (Math.hypot(p.x - this.stride.x, p.z - this.stride.z) > 0.8 * w.size) this.stride.copy(p), this.stomp(0.3)
    } else this.stride.copy(p)

    // the skyhook: hauled toward the point (and up a little against falling), never farther than the line's length
    // (so you swing under it); let go when you're there, or after five seconds
    const h = this.hook
    if (h.on) {
      h.t += dt
      _a.copy(h.p).sub(p)
      _a.y -= 1.2
      const d = _a.length()
      if (d < 2.2 * w.size || h.t > 5) {
        this.unhook()
        w.vel.y = Math.max(w.vel.y, 5)
      } else {
        _a.divideScalar(d)
        w.vel.addScaledVector(_a, 34 * dt)
        w.vel.y += this.world.g * 0.5 * dt
        h.len = Math.min(h.len, d)
        const out = -w.vel.dot(_a)
        if (d >= h.len && out > 0) w.vel.addScaledVector(_a, out)
        if (w.vel.length() > 32) w.vel.setLength(32)
        w.grounded = false
      }
    }

    // meteors: falling, trailing fire, bursting where they land
    for (const m of this.meteors) {
      if (!m.live || wdt === 0) continue
      if ((m.wait -= wdt) > 0) continue
      let hit = false
      for (let k = 0; k < 3 && !hit; k++) {
        m.p.addScaledVector(m.v, wdt / 3)
        hit = this.solid(m.p) || this.wet(m.p)
      }
      if (hit || m.p.y < -60) {
        m.live = false
        if (!hit) continue
        for (let k = 0; k < 120; k++) {
          _b.set(rnd(), Math.random() * 1.2, rnd()).normalize().multiplyScalar(4 + Math.random() * 10)
          this.magic.sparks.spark(m.p.x, m.p.y + 0.3, m.p.z, _b.x, _b.y, _b.z, 0.6 + Math.random() * 0.8, 0.13, k % 3 ? 0 : 3, k & 1 ? FIRE : GOLD, 8)
        }
        this.lampCol.set(FIRE.r, FIRE.g, FIRE.b).multiplyScalar(8)
        this.boom(m.p, 6, 12, 7, 0.8)
        this.magic.slam(m.p, 0.4)
        sound.slam(14)
        continue
      }
      const sp = this.magic.sparks
      sp.spark(m.p.x, m.p.y, m.p.z, m.v.x, m.v.y, m.v.z, 0.05, 2.2, 4, GOLD, 6)
      for (let k = 0; k < 10; k++) {
        _a.copy(m.p).addScaledVector(m.v, -wdt * Math.random())
        sp.spark(_a.x + rnd() * 0.3, _a.y + rnd() * 0.3, _a.z + rnd() * 0.3, rnd() * 1.5, rnd() * 1.5, rnd() * 1.5, 0.4 + Math.random() * 0.6, 0.3 + Math.random() * 0.3, 1, k % 3 ? FIRE : GOLD, 5)
      }
    }

    // the storm: a bolt every third of a second, the first on the mark, the rest round it
    const st = this.storm
    if (st.n > 0 && (st.t -= wdt) <= 0) {
      const a = Math.random() * Math.PI * 2, d = st.n === 6 ? 0 : 3 + Math.random() * 10
      st.n--
      st.t = 0.3 + Math.random() * 0.15
      this.lightning(this.floor(_b.set(st.p.x + Math.cos(a) * d, st.p.y + 2, st.p.z + Math.sin(a) * d)))
    }
    // lightning strikes again (and once more, fainter)
    if (this.strike >= 0 && wdt > 0) {
      const t0 = this.strike
      this.strike += wdt
      if (t0 < 0.09 && this.strike >= 0.09) this.bolt(0.8), (this.lit = 1), this.onFlash(0.12)
      if (t0 < 0.22 && this.strike >= 0.22) this.bolt(0.45), (this.lit = 0.6), (this.strike = -1)
    }

    // the lance: out of the sky onto the mark, following your aim at up to 18 m/s, blasting all it touches
    const L = this.lance
    this.beam.visible = L.t >= 0
    if (L.t >= 0) {
      L.t += wdt
      if (this.aim(_a, 200)) L.to.copy(this.floor(_a))
      _b.subVectors(L.to, L.p).setY(0)
      const d = _b.length()
      if (d > 18 * wdt) _b.multiplyScalar((18 * wdt) / d)
      L.p.add(_b)
      const top = Math.max(L.p.y, L.to.y) + 25
      this.floor(_s.set(L.p.x, top, L.p.z))
      L.p.y = _s.y < top - 1 ? _s.y : L.to.y
      const on = ss(0, 0.3, L.t) * (1 - ss(4, 4.4, L.t)), wd = (0.25 + 1.6 * on) * (1 + 0.15 * Math.sin(L.t * 47))
      this.beam.matrix.compose(L.p, _q.identity(), _s.set(wd, 500, wd))
      if (wdt > 0 && (L.beat -= wdt) <= 0) {
        L.beat = 0.1
        this.boom(L.p, 5, 14, 12, 0)
        if (Math.random() < 0.3) this.magic.slam(L.p, 0.25)
      }
      for (let k = 0; k < (wdt > 0 ? 24 : 0); k++) {
        _b.set(rnd(), 0.4 + Math.random(), rnd()).normalize().multiplyScalar(5 + Math.random() * 14)
        this.magic.sparks.spark(L.p.x + rnd() * wd, L.p.y + 0.2, L.p.z + rnd() * wd, _b.x, _b.y, _b.z, 0.5 + Math.random() * 0.5, 0.12, 4, k % 3 ? WHITE : this.magic.aura, 9)
      }
      this.anchor.position.copy(L.p).setY(L.p.y + 3)
      this.lampCol.set(0.9, 0.85, 1.4).multiplyScalar(12)
      this.lit = Math.max(this.lit, on)
      this.magic.shake = Math.max(this.magic.shake, 0.07 * on)
      if (L.t > 4.4) L.t = -1
    }

    // the supernova: up a few metres and hanging, light drawn in to you, the ground shaking more and more; then it goes
    // off: a ball of fire, a ring of light racing out, everyone near thrown into the sky
    const N = this.nova
    if (N.t >= 0) {
      const was = N.t
      N.t += wdt
      if (N.t < 1.4) {
        if (!w.flying) (w.vel.y = Math.max(w.vel.y, (N.y + 4 * w.size - p.y) * 2.5)), (w.grounded = false)
        this.armT = 0.3
        for (let k = 0; k < (wdt > 0 ? 30 : 0); k++) {
          const r = (6 + Math.random() * 10) * Math.max(1, w.size * 0.5), life = 0.45 + Math.random() * 0.3
          _a.set(rnd(), rnd() * 0.7, rnd()).normalize().multiplyScalar(r)
          this.magic.sparks.spark(this.hand.x + _a.x, this.hand.y + _a.y, this.hand.z + _a.z, -_a.x / life, -_a.y / life, -_a.z / life, life, 0.1, 4, k & 1 ? GOLD : this.magic.aura, 8)
        }
        this.anchor.position.copy(this.hand)
        this.lampCol.set(GOLD.r, GOLD.g, GOLD.b).multiplyScalar(3 + 8 * N.t)
        this.lit = 1
        this.magic.shake = Math.max(this.magic.shake, 0.04 + N.t * 0.12)
      } else if (was < 1.4) {
        const c = _a.copy(p).setY(p.y + w.size)
        this.onFlash(0.95)
        this.folk.throwAt(c, 70 * Math.max(1, w.size * 0.5), 30, 22)
        for (let k = 0; k < 900; k++) {
          _b.set(rnd(), rnd() * 0.6, rnd()).normalize().multiplyScalar(14 + Math.random() * 36)
          this.magic.sparks.spark(c.x, c.y, c.z, _b.x, _b.y, _b.z, 0.8 + Math.random() * 1.2, 0.2 + Math.random() * 0.2, k % 4 ? 2 : 4, k % 3 ? FIRE : k & 1 ? GOLD : WHITE, 9)
        }
        this.magic.slam(_b.copy(p), 1)
        this.magic.shake = 0.8
        this.lampCol.set(1.0, 0.7, 0.4).multiplyScalar(30)
        this.lit = 1
        if (this.wet(_b.copy(p).setY(p.y - 6))) this.ripple(p.x, p.z, 8)
        sound.boom(0.08, 1, true)
        sound.slam(44)
      }
      const e = N.t - 1.4
      this.ball.visible = e > 0 && e < 0.9
      this.wave.visible = e > 0 && e < 1.8
      if (e > 0) {
        this.ball.matrix.compose(p, _q.identity(), _s.setScalar(Math.max(0.01, 26 * Math.max(1, w.size * 0.5) * ss(0, 0.2, e) * (1 - ss(0.2, 0.9, e)))))
        this.floor(_b.copy(p))
        this.wave.matrix.compose(_b.setY(_b.y + 0.6), _q.identity(), _s.set(3 + 130 * e, 1 + 4 * (1 - e / 1.8), 3 + 130 * e))
        if (e > 1.8) N.t = -1
      }
    }

    // the black hole: five seconds of dragging everyone in (you too, near it), motes spiralling down into it; then it
    // bursts
    const vx = this.vortex
    this.core.visible = this.ring.visible = vx.t >= 0
    if (vx.t >= 0) {
      vx.t += wdt
      const c = vx.p, grow = Math.min(1, vx.t / 0.6)
      this.folk.pull(c, 30, wdt)
      _a.copy(c).sub(p).setY(c.y - p.y - 1)
      const d = _a.length()
      if (d < 26 && d > 2.5 && !h.on && wdt > 0) w.vel.addScaledVector(_a, (14 * wdt) / d), (w.grounded = w.grounded && d > 12)
      this.core.matrix.compose(c, _q.identity(), _s.setScalar(2.4 * grow + 0.15 * Math.sin(vx.t * 30)))
      this.ring.matrix.compose(c, _q.setFromEuler(_e.set(0.5 + 0.2 * Math.sin(vx.t), vx.t * 4, 0.3)), _s.setScalar(1.8 * grow))
      for (let k = 0; k < (wdt > 0 ? 34 : 0); k++) {
        // (in from a ring, round and down: thrown at -2.7× its offset it ends at the heart; sideways, it spirals)
        const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 16, y = rnd() * 4
        _a.set(Math.cos(a) * r, y, Math.sin(a) * r)
        _b.copy(_a).multiplyScalar(-2.7).add(_s.set(-Math.sin(a) * r * 1.6, 0, Math.cos(a) * r * 1.6))
        this.magic.sparks.spark(c.x + _a.x, c.y + _a.y, c.z + _a.z, _b.x, _b.y, _b.z, 0.5 + Math.random() * 0.3, 0.13, 4, k % 3 ? VOID : PINK, 8)
      }
      this.anchor.position.copy(c)
      this.lampCol.set(VOID.r, VOID.g, VOID.b).multiplyScalar(6)
      this.lit = Math.max(this.lit, 0.6 * grow)
      this.magic.shake = Math.max(this.magic.shake, 0.05 * grow)
      if (vx.t > 5) {
        vx.t = -1
        for (let k = 0; k < 600; k++) {
          _b.set(rnd(), rnd(), rnd()).normalize().multiplyScalar(8 + Math.random() * 24)
          this.magic.sparks.spark(c.x, c.y, c.z, _b.x, _b.y, _b.z, 0.7 + Math.random() * 0.9, 0.16, k % 4 ? 4 : 2, k % 3 ? VOID : PINK, 9)
        }
        this.boom(c, 26, 22, 12, 1)
        this.magic.slam(_a.copy(c).setY(this.floor(_b.copy(c)).y), 1)
        this.magic.shake = Math.max(this.magic.shake, 0.45)
        this.onFlash(0.35)
        sound.slam(36)
        sound.boom(0.05, 1, true)
      }
    }
    this.lit *= Math.exp(-dt * 5)

    // the magic's light: your hand, the beam to the hook, a trail as you fly
    w.aim += ((this.armT > 0 || h.on ? 1 : 0) - w.aim) * (1 - Math.exp(-dt * 12))
    w.suit.hand(this.hand)
    this.frame.aim = w.aim
    this.frame.held = h.on ? h.p : null
    this.frame.fly = w.flying ? 1 : 0
    this.magic.update(wdt, dt, this.frame)
  }

  /** At load, for their programs. */
  warm(on: boolean) {
    this.magic.warm(on)
    for (const m of [this.core, this.ring, this.beam, this.ball, this.wave]) m.visible = on
  }
}
