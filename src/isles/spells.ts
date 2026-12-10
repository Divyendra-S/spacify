import * as THREE from 'three'
import { Magic, type MagicFrame } from '../fx/magic'
import type { Lamps } from '../render/lamps'
import type { Level, WalkWorld, Walker } from '../people/walker'
import type { Disc } from '../base/cistern'
import { sound } from '../audio/sound'
import { Kit, S } from './land'
import { LAKE, LAKE_W, POND, boxes, discs, groundY, inIsle } from './shape'
import type { IsleFolk } from './folk'

// Your magic on the Isles (AGENTS.md "The Isles"): a bar of eight spells (1–8, or the wheel), cast with a click where
// the middle of the view falls; and Q blinks, X slams (dives, from the air). The light of it is the town's (fx/magic.ts:
// the bolts, the beam, the shockwave, the sparks); what it does is here:
//
// - Starbolt: bolts of light; they burst on what they meet and throw people.
// - Thunder: lightning out of the sky onto where you aim (a jagged path of sparks, struck twice), a shockwave.
// - Starfall: a shower of meteors round where you aim, each one bursting where it lands.
// - Skyhook: the beam to what you aim at, and you're hauled along it (swinging under it as you go): isle to isle.
// - Levitate: everyone where you aim floats up and hangs there a while, turning over; you, near it, go light.
// - Frost: a pillar of ice rises where you aim, on land or water, and takes you up with it; climb them, build stairs.
// - Bounceshroom: a great glowing mushroom out of the ground; land on its cap and it throws you high.
// - Vortex: a black hole: it drags everyone near round and in, then bursts.
//
// Pillars and mushrooms are a pool of meshes (two shared geometries, the isles' own program), each with a level to stand
// on and a disc to bump into; they go after a minute. No new programs but the town's magic's (warmed at load), no
// allocation per frame.

export const SPELLS = [
  { name: 'Starbolt', icon: '✦', tip: 'bolts of light: they throw people', wait: 0.15 },
  { name: 'Thunder', icon: 'ϟ', tip: 'lightning out of the sky', wait: 0.7 },
  { name: 'Starfall', icon: '☄', tip: 'a shower of meteors', wait: 3 },
  { name: 'Skyhook', icon: '⚓', tip: 'haul yourself to anything: isle to isle', wait: 0.25 },
  { name: 'Levitate', icon: '⇡', tip: 'everyone there floats up (you go light)', wait: 0.8 },
  { name: 'Frost', icon: '❄', tip: 'a pillar of ice, even on water: ride it up', wait: 0.3 },
  { name: 'Bounceshroom', icon: '✿', tip: 'a giant mushroom: land on it', wait: 0.3 },
  { name: 'Vortex', icon: '◎', tip: 'a black hole: it drags them in, then bursts', wait: 4 },
]

const BOLT = new THREE.Color(0.7, 0.82, 1.0), FIRE = new THREE.Color(1.0, 0.42, 0.1), GOLD = new THREE.Color(1.0, 0.78, 0.3)
const ICE = new THREE.Color(0.6, 0.88, 1.0), VOID = new THREE.Color(0.75, 0.3, 1.0), PINK = new THREE.Color(1.0, 0.45, 0.85)
const rnd = () => Math.random() * 2 - 1
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0), _e = new THREE.Euler()

type Grown = { mesh: THREE.Mesh; ice: boolean; x: number; z: number; y: number; h: number; t: number; yaw: number; level: Level; disc: Disc }
type Meteor = { p: THREE.Vector3; v: THREE.Vector3; live: boolean; wait: number }

export class Spells {
  readonly magic: Magic
  sel = 0
  /** s of light gravity left for you (levitate) */
  lowG = 0
  /** a flash of the whole screen (lightning) */
  onFlash: (k: number) => void = () => {}
  private readonly wait = SPELLS.map(() => 0)
  private readonly frame: MagicFrame
  private readonly hand = new THREE.Vector3()
  private readonly eye = new THREE.Vector3()
  private readonly look = new THREE.Vector3(0, 0, -1)
  private armT = 0
  private readonly hook = { on: false, p: new THREE.Vector3(), len: 0, t: 0 }
  private readonly grown: Grown[] = []
  private next = 0
  private readonly meteors: Meteor[] = Array.from({ length: 16 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), live: false, wait: 0 }))
  private readonly path = Array.from({ length: 65 }, () => new THREE.Vector3())
  private strike = -1 // s since the last lightning (it strikes again a moment after)
  private readonly vortex = { t: -1, p: new THREE.Vector3() }
  private readonly core: THREE.Mesh
  private readonly ring: THREE.Mesh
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
    // the pool: six pillars of ice, six mushrooms
    const ice = new Kit(), shroom = new Kit(), M = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => new THREE.Matrix4().compose(_a.set(x, y, z), _q.setFromEuler(new THREE.Euler(rx, ry, rz)), _s.set(sx, sy, sz))
    const ICEC: [number, number, number] = [0.42, 0.85, 1.35]
    const facets = (g: THREE.BufferGeometry) => ((g = g.toNonIndexed()), g.computeVertexNormals(), g) // (flat: cut ice)
    ice.add(facets(new THREE.CylinderGeometry(1.2, 1.5, 5.6, 6, 3).translate(0, 2.8, 0)), null, S.crystal, ICEC)
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2, h = 1.2 + (i % 3) * 0.9
      ice.add(new THREE.OctahedronGeometry(1, 0), M(Math.cos(a) * 1.5, h * 0.4, Math.sin(a) * 1.5, a, 0.35, h * 0.55, 0.35, Math.sin(a) * 0.5, -Math.cos(a) * 0.5), S.crystal, ICEC)
    }
    for (let i = 0; i < 3; i++) ice.add(new THREE.OctahedronGeometry(1, 0), M(Math.cos(i * 2.1) * 0.7, 5.6, Math.sin(i * 2.1) * 0.7, i, 0.22, 0.6 + i * 0.25, 0.22), S.crystal, [0.75, 0.92, 1.0])
    shroom.add(new THREE.CylinderGeometry(0.42, 0.7, 0.7, 12).translate(0, 0.35, 0), null, S.plaster, [0.92, 0.88, 0.8])
    shroom.add(new THREE.SphereGeometry(2.6, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0, 0.6, 0, 0, 1, 0.3, 1), S.crystal, [1.0, 0.32, 0.8])
    shroom.add(new THREE.CircleGeometry(2.5, 28).rotateX(Math.PI / 2), M(0, 0.6, 0), S.glow, [1.6, 0.7, 1.4])
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, d = i ? 0.7 + (i % 3) * 0.55 : 0
      shroom.add(new THREE.SphereGeometry(0.22, 8, 5), M(Math.cos(a) * d, 0.6 + 0.78 * Math.sqrt(1 - (d / 2.6) ** 2), Math.sin(a) * d, 0, 1, 0.45, 1), S.glow, [3, 2.6, 3])
    }
    const meshes = [ice.mesh(material), shroom.mesh(material)]
    for (let i = 0; i < 12; i++) {
      const isIce = i < 6, m = new THREE.Mesh(meshes[isIce ? 0 : 1].geometry, material)
      m.matrixAutoUpdate = false
      m.visible = false
      root.add(m)
      const level: Level = { x0: 0, x1: 0, z0: 0, z1: 0, cx: 0, cz: 0, r: isIce ? 1.25 : 1.8, y: NaN, gx: 0, gz: 0, bounce: isIce ? undefined : 1 }
      const disc: Disc = { x: 0, z: 0, r: isIce ? 1.45 : 2.3, y0: 0, y1: -1e9 }
      world.levels!.push(level)
      discs.push(disc)
      this.grown.push({ mesh: m, ice: isIce, x: 0, z: 0, y: 0, h: isIce ? 5.6 : 1.38, t: -1, yaw: 0, level, disc })
    }
    // a mushroom's cap throws you up 13 m (more with Space held)
    walker.onBounce = (_v, k) => {
      if (k < 1) return
      walker.vel.y = Math.sqrt(2 * world.g * 13)
      sound.boing(10, false)
    }
    // the vortex's heart: black (unlit, unhazed), a ring of light round it
    this.core = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }))
    const k = new Kit()
    k.add(new THREE.TorusGeometry(1.9, 0.09, 6, 48).rotateX(Math.PI / 2), null, S.glow, [4, 1.4, 5])
    k.add(new THREE.TorusGeometry(2.6, 0.04, 4, 48).rotateX(Math.PI / 2), null, S.glow, [2.5, 1.2, 4])
    this.ring = k.mesh(material)
    for (const m of [this.core, this.ring]) (m.matrixAutoUpdate = false), (m.visible = false), root.add(m)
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
    if (this.hook.on && this.sel !== 3) this.unhook()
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

  /** A click: the spell picked, at the middle of the view. */
  cast() {
    const i = this.sel
    if (this.wait[i] > 0) return
    this.wait[i] = SPELLS[i].wait
    this.armT = 0.5
    const T = _c
    if (i === 0) {
      // a bolt from your hand to what's in the middle of the view
      this.walker.suit.hand(this.hand)
      this.aim(T, 90)
      _b.copy(T).sub(this.hand).normalize()
      if (_b.dot(this.look) < 0.3) _b.copy(this.look)
      if (this.magic.cast(this.hand, _b, this.walker.vel)) sound.zap()
    } else if (i === 1) {
      this.aim(T, 160)
      this.floor(T)
      this.lightning(T)
    } else if (i === 2) {
      this.aim(T, 140)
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
    } else if (i === 3) {
      if (this.hook.on) return this.unhook()
      if (this.aim(T, 110) !== 1) return this.say('Nothing to hook onto there (aim at the ground, a wall, a tree).')
      if (this.walker.flying) this.walker.toggleFly()
      this.hook.on = true
      this.hook.p.copy(T)
      this.hook.len = T.distanceTo(this.walker.pos)
      this.hook.t = 0
      this.walker.vel.y = Math.max(this.walker.vel.y, 4)
      this.walker.grounded = false
      sound.lift()
    } else if (i === 4) {
      if (!this.aim(T, 60)) T.copy(this.eye).addScaledVector(this.look, 25)
      const n = this.folk.throwAt(T, 9, 0.8, 3.2, 6 + Math.random() * 2)
      for (let k = 0; k < 160; k++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 8
        this.magic.sparks.spark(T.x + Math.cos(a) * d, T.y + 0.1, T.z + Math.sin(a) * d, rnd() * 0.3, 2 + Math.random() * 3, rnd() * 0.3, 1.4 + Math.random(), 0.08, 4, k & 1 ? this.magic.aura : this.magic.aura2, 7)
      }
      if (this.walker.pos.distanceTo(T) < 9) (this.lowG = 8), (this.walker.vel.y += 3), (this.walker.grounded = false)
      sound.summon()
      if (!n && this.lowG < 7.9) this.say('Nobody there to lift: aim at people.')
    } else if (i === 5 || i === 6) {
      if (!this.aim(T, 90)) return this.say('Aim at the ground or the water, nearer.')
      this.floor(T)
      this.grow(T, i === 5)
    } else if (i === 7) {
      if (this.vortex.t >= 0) return
      if (this.aim(T, 90)) this.floor(T).y += 3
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

  /** Q: on along where you look, up to 24 m, short of anything solid. */
  blink() {
    if (this.walker.blink(24, _a, _b) < 0.8) return this.say('No room to blink that way.')
    this.magic.blinked(_a, _b)
    sound.blink()
  }

  /** X: from the air a dive into the ground; on it, a blast now. */
  slam() {
    if (this.hook.on) this.unhook()
    if (!this.walker.slam()) this.slammed(0.5)
  }
  slammed(power: number) {
    this.magic.slam(this.walker.pos, power)
    sound.slam(8 + power * 24)
    this.folk.throwAt(_a.copy(this.walker.pos).setY(this.walker.pos.y - 0.5), 8 + 6 * power, 8 + 8 * power, 5 + 5 * power)
    if (this.wet(_a.setY(this.walker.pos.y - 0.2))) this.ripple(_a.x, _a.z, 2 + power * 2)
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

  // a pillar of ice (or a mushroom) up out of the ground at T: the oldest of its kind goes, if they're all up
  private grow(T: THREE.Vector3, ice: boolean) {
    let g: Grown | undefined
    for (let k = 0; k < this.grown.length && !g; k++) {
      const c = this.grown[(this.next + k) % this.grown.length]
      if (c.ice === ice && c.t < 0) g = c
    }
    if (!g) g = this.grown.filter(c => c.ice === ice).reduce((a, b) => (b.t > a.t ? b : a))
    g.x = T.x
    g.z = T.z
    g.y = T.y - (ice ? 0.6 : 0.05)
    g.t = 0
    g.yaw = Math.random() * Math.PI * 2
    g.mesh.visible = true
    this.next++
    const c = ice ? ICE : PINK
    for (let k = 0; k < 140; k++) {
      const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 6
      this.magic.sparks.spark(T.x + Math.cos(a) * 1.2, T.y + 0.2, T.z + Math.sin(a) * 1.2, Math.cos(a) * v, 1 + Math.random() * (ice ? 9 : 4), Math.sin(a) * v, 0.7 + Math.random() * 0.6, 0.09, 4, k & 1 ? c : GOLD, 7)
    }
    this.folk.throwAt(T, ice ? 2.6 : 3.4, 3, ice ? 9 : 12)
    if (this.wet(_a.copy(T).setY(T.y - 0.2))) this.ripple(T.x, T.z, 2.5)
    ice ? (sound.slam(10), sound.chime(5)) : (sound.boing(9, false), sound.chime(2))
  }

  /** Each frame, after you've moved: `dt` the frame's, `eye` and `look` the camera's (last frame's is fine). */
  update(dt: number, eye: THREE.Vector3, look: THREE.Vector3) {
    this.eye.copy(eye)
    this.look.copy(look)
    for (let i = 0; i < this.wait.length; i++) this.wait[i] = Math.max(0, this.wait[i] - dt)
    this.armT = Math.max(0, this.armT - dt)
    if ((this.labelT -= dt) < 0 && this.label.style.opacity !== '0') this.label.style.opacity = '0'
    const w = this.walker, p = w.pos
    this.lowG = Math.max(0, this.lowG - dt)
    this.world.g = this.lowG > 0 ? 1.6 : 7

    // the skyhook: hauled toward the point (and up a little against falling), never farther than the line's length
    // (so you swing under it); let go when you're there, or after five seconds
    const h = this.hook
    if (h.on) {
      h.t += dt
      _a.copy(h.p).sub(p)
      _a.y -= 1.2
      const d = _a.length()
      if (d < 2.2 || h.t > 5) {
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

    // pillars and mushrooms: up with a bounce, and you on them; down again after a minute
    for (const g of this.grown) {
      if (g.t < 0) continue
      const was = g.t
      g.t += dt
      const T = g.ice ? 0.45 : 0.6, u = Math.min(g.t / T, 1)
      let s = u >= 1 ? 1 : 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2
      if (g.t > 60) s = Math.max(0, 1 - (g.t - 60) / 1.5)
      if (s <= 0 && g.t > 60) {
        g.t = -1
        g.mesh.visible = false
        g.level.y = NaN
        g.disc.y1 = -1e9
        continue
      }
      const sw = 0.55 + 0.45 * Math.min(s, 1.1), top = g.y + g.h * s
      g.mesh.matrix.compose(_a.set(g.x, g.y, g.z), _q.setFromAxisAngle(UP, g.yaw), _s.set(sw, s, sw))
      g.mesh.matrixWorldNeedsUpdate = true
      g.level.cx = g.disc.x = g.x
      g.level.cz = g.disc.z = g.z
      g.level.y = top
      g.disc.y0 = g.y
      g.disc.y1 = g.ice ? top - 0.05 : g.y + 0.9 * s
      // (growing under you: it takes you up; a mushroom, off it)
      if (was < T * 1.3 && Math.hypot(p.x - g.x, p.z - g.z) < g.level.r! + 0.3 && p.y > g.y - 2 && p.y < top + 0.2) {
        p.y = top
        w.vel.y = Math.max(w.vel.y, g.ice ? Math.min(14, (g.h / T) * 0.8) : 14)
        w.grounded = false
      }
    }

    // meteors: falling, trailing fire, bursting where they land
    for (const m of this.meteors) {
      if (!m.live) continue
      if ((m.wait -= dt) > 0) continue
      let hit = false
      for (let k = 0; k < 3 && !hit; k++) {
        m.p.addScaledVector(m.v, dt / 3)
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
        _a.copy(m.p).addScaledVector(m.v, -dt * Math.random())
        sp.spark(_a.x + rnd() * 0.3, _a.y + rnd() * 0.3, _a.z + rnd() * 0.3, rnd() * 1.5, rnd() * 1.5, rnd() * 1.5, 0.4 + Math.random() * 0.6, 0.3 + Math.random() * 0.3, 1, k % 3 ? FIRE : GOLD, 5)
      }
    }

    // lightning strikes again (and once more, fainter)
    if (this.strike >= 0) {
      const t0 = this.strike
      this.strike += dt
      if (t0 < 0.09 && this.strike >= 0.09) this.bolt(0.8), (this.lit = 1), this.onFlash(0.12)
      if (t0 < 0.22 && this.strike >= 0.22) this.bolt(0.45), (this.lit = 0.6), (this.strike = -1)
    }

    // the vortex: three and a half seconds of dragging everyone in, motes spiralling down into it; then it bursts
    const vx = this.vortex
    this.core.visible = this.ring.visible = vx.t >= 0
    if (vx.t >= 0) {
      vx.t += dt
      const c = vx.p, grow = Math.min(1, vx.t / 0.6)
      this.folk.pull(c, 16, dt)
      _a.copy(c).sub(p).setY(c.y - p.y - 1)
      const d = _a.length()
      if (d < 14 && d > 1.5 && !h.on) w.vel.addScaledVector(_a, (9 * dt) / d), (w.grounded = w.grounded && d > 8)
      this.core.matrix.compose(c, _q.identity(), _s.setScalar(1.3 * grow + 0.12 * Math.sin(vx.t * 30)))
      this.ring.matrix.compose(c, _q.setFromEuler(_e.set(0.5 + 0.2 * Math.sin(vx.t), vx.t * 4, 0.3)), _s.setScalar(grow))
      for (let k = 0; k < 22; k++) {
        // (in from a ring, round and down: thrown at -2.7× its offset it ends at the heart; sideways, it spirals)
        const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 9, y = rnd() * 2.5
        _a.set(Math.cos(a) * r, y, Math.sin(a) * r)
        _b.copy(_a).multiplyScalar(-2.7).add(_s.set(-Math.sin(a) * r * 1.6, 0, Math.cos(a) * r * 1.6))
        this.magic.sparks.spark(c.x + _a.x, c.y + _a.y, c.z + _a.z, _b.x, _b.y, _b.z, 0.5 + Math.random() * 0.3, 0.1, 4, k % 3 ? VOID : PINK, 8)
      }
      this.anchor.position.copy(c)
      this.lampCol.set(VOID.r, VOID.g, VOID.b).multiplyScalar(5)
      this.lit = Math.max(this.lit, 0.5 * grow)
      if (vx.t > 3.5) {
        vx.t = -1
        for (let k = 0; k < 400; k++) {
          _b.set(rnd(), rnd(), rnd()).normalize().multiplyScalar(6 + Math.random() * 16)
          this.magic.sparks.spark(c.x, c.y, c.z, _b.x, _b.y, _b.z, 0.7 + Math.random() * 0.8, 0.14, k % 4 ? 4 : 2, k % 3 ? VOID : PINK, 9)
        }
        this.boom(c, 16, 16, 9, 1)
        this.magic.slam(_a.copy(c).setY(this.floor(_b.copy(c)).y), 1)
        this.magic.shake = Math.max(this.magic.shake, 0.3)
        sound.slam(32)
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
    this.magic.update(dt, dt, this.frame)
  }

  /** At load, for their programs. */
  warm(on: boolean) {
    this.magic.warm(on)
    this.core.visible = this.ring.visible = on
    for (const g of this.grown) g.mesh.visible = on
  }
}
