import * as THREE from 'three'
import type { Box, Cistern, Disc } from '../base/cistern'
import { Suit, type Drive } from './suit'

// You, on foot, in the base's frame (x east, y up, z south; feet at `pos`).
//
// It plays like an FPP game (Outlier's controller): the body goes where you push it, now, and stops when you let go.
// Speed comes on and goes off fast but smoothly (a first-order approach, about a tenth of a second), so a tap is a
// step and a hold is a run. Space is forgiving: pressed a moment before you land it still jumps, and a moment after
// you've stepped off an edge too; let go early and you don't go so high. Vesk shows in the jump and the gait, not in
// sluggish controls: a full jump takes you two metres up for three seconds, and running outside the stride is long and
// floating (suit.ts).
//
// What you see is smoothed where the body isn't: stepping up a kerb snaps the feet but eases the eye and the figure
// up after them. The third-person camera rides a spring arm over your right shoulder and pulls in rather than go
// through a wall.
//
// And you can fly (F; fx/magic.ts has the rest of your powers): where you look, Space up, C down, ⇧ fast, the body
// tipping over into a flier's line as you speed up and banking into turns. A blink (Q) puts you up to 24 m on along
// where you look, short of anything solid; a slam (X) from the air dives you into the ground.

export const LEG = 0.9
const R = 0.33 // body radius for collisions
const STEP = 0.7 // highest step you take without a hop
const EYE = 1.62
const COYOTE = 0.13 // s after leaving the ground that Space still jumps
const BUFFER = 0.16 // s before landing that a press of Space is kept for

export type WalkInput = { fwd: number; right: number; fast: boolean; slow: boolean; jump: boolean; hold: boolean; look: THREE.Vector2 } // look: radians

export type WalkWorld = {
  g: number
  groundY: (x: number, y: number, z: number) => number // the terrain under (x, z), in the base frame
  cistern: Cistern
  extra: Disc[] // things that come and go (a parked ship)
  boxes: Box[] // the town's buildings
  more: Disc[] // the town's domes, tanks and towers
  rocks: { discs: Disc[]; count: number } // boulders near you
  pressurised: boolean
  ring?: Ring // the dome's wall
  rings?: Ring[] // more ring walls: a house's, a tower's (the Isles)
  house?: Box[] // the walls and furniture of the house you're at (city/homes.ts)
  levels?: Level[] // floors and things to stand on that aren't the ground: a house's floor, a bed, a trampoline
  ceils?: Level[] // and ceilings over you
  jump?: number // m/s a jump leaves the ground at, outside (default 2.7: on Vesk, 2.2 m up)
}

// A level surface: a rectangle in plan (or a disc, radius r, round (cx, cz)) on a plane through (cx, y, cz) with slope
// (gx, gz) (the old town's floors are tilted 1° in the Cistern's frame), and how much it throws you back up if you land
// on it (a bed, a trampoline).
/** A ring wall (r, w half its thickness), open at its gates (angles; gap: half a gate's width, m), from `y0` up to
 * `top` (y). */
export type Ring = { x: number; z: number; r: number; w: number; gaps: number[]; gap: number; top?: number; y0?: number }
// is a point (with room m round it) in the ring's wall, not in a gate?
const inWall = (ring: Ring, x: number, y: number, z: number, m: number) => {
  if ((ring.top !== undefined && y > ring.top) || (ring.y0 !== undefined && y + 1.8 < ring.y0)) return false
  const d = Math.hypot(x - ring.x, z - ring.z)
  if (Math.abs(d - ring.r) >= ring.w + m) return false
  const a = Math.atan2(z - ring.z, x - ring.x)
  for (const g of ring.gaps) if (Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) * ring.r < ring.gap - (m === R ? 0 : m)) return false
  return true
}
export type Level = { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; y: number; gx: number; gz: number; bounce?: number; r?: number }
export const levelAt = (l: Level, x: number, z: number) =>
  (l.r ? (x - l.cx) ** 2 + (z - l.cz) ** 2 < l.r * l.r : x >= l.x0 && x <= l.x1 && z >= l.z0 && z <= l.z1) ? l.y + l.gx * (x - l.cx) + l.gz * (z - l.cz) : NaN

const _f = new THREE.Vector3()
const _r = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _p = new THREE.Vector3()
const _t = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const AX = new THREE.Vector3(1, 0, 0)
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()
const _d = new THREE.Vector3()
const FLY = 10 // m/s flying, and flat out (⇧)
const FLY_FAST = 30
const FLY_TOP = 600 // m over the ground at most
const NEAR_MAX = 64
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
// one step of a critically damped spring pulling x to `to` (its speed kept in v[axis]), exact for a constant target
function spring(x: number, to: number, v: THREE.Vector3, axis: 'x' | 'y' | 'z', k: number, h: number) {
  const e = x - to, u = v[axis] + k * e, f = Math.exp(-k * h)
  v[axis] = (v[axis] - k * u * h) * f
  return to + (e + u * h) * f
}

export class Walker {
  readonly suit = new Suit()
  readonly pos = new THREE.Vector3()
  readonly vel = new THREE.Vector3()
  yaw = 0 // body facing; 0 faces -z
  camYaw = 0
  camPitch = -0.05
  grounded = true
  gait: 'stand' | 'walk' | 'lope' | 'sprint' = 'stand'
  froude = 0
  exertion = 0 // 0..1, for breathing
  /** 0..1: how much of a sprint you're in (the camera widens with it) */
  kick = 0
  private dip = 0 // m the body sinks on landing, easing back
  private ground = 0
  private lagY = 0 // the shown height's lag behind the feet's, after a step up or down
  private lastY = 0
  private air = 0 // s since you were last on the ground
  private on: Level | null = null // the level you're standing on, if it's one
  /** how far round a flip you are (radians), off a big bounce */
  flip = 0
  private flipRate = 0
  private flipEnd = 0
  /** flying (F): see the top */
  flying = false
  private flyT = 0 // 0..1, eased in and out
  private flyFast = 0 // 0 hovering .. 1 flat out
  private tilt = 0 // rad the body's tipped forward, flying
  private bankF = 0 // and rolled into a turn
  private lastYawF = 0
  /** 0..1: the right arm out to where you look (game.ts: casting, telekinesis) */
  aim = 0
  /** how big you are: 1 as you are; the Isles' spells make you a giant (who walks through walls, as over a toy town)
   * or tiny. Your body, speed, jump and camera scale with it, and the gait runs in a frame shrunk by it (its time by
   * its root, as a giant's strides come slower), its group under a parent scaled by it (isles.ts). */
  size = 1
  private readonly dvel = new THREE.Vector3()
  /** diving at the ground from a slam (X) in the air */
  slamming = false
  onSlam: (speed: number) => void = () => {}
  private buffered = 0 // s left on a press of Space
  private rising = false // going up from a jump, Space still held
  private world?: WalkWorld
  // the third-person camera's pivot (base frame), its offset from you on a spring, and how far out the arm is
  private readonly pivot = new THREE.Vector3()
  private readonly pivotOff = new THREE.Vector3()
  private readonly pivotV = new THREE.Vector3()
  private arm = 3.6
  private pivotSet = false
  // colliders near you, for the camera (filled once a frame, no allocation)
  private readonly nearBoxes: Box[] = []
  private readonly nearDiscs: Disc[] = []
  private nb = 0
  private nd = 0
  private readonly drive: Drive = {
    dt: 0,
    pos: new THREE.Vector3(),
    yaw: 0,
    vel: this.vel,
    grounded: true,
    air: 0,
    dip: 0,
    lowG: true,
    sprint: false,
    look: 0,
    pitch: 0,
    fly: 0,
    flyFast: 0,
    aim: 0,
    ground: (x, y, z) => (this.world ? this.groundAt(x * this.size, y * this.size, z * this.size, this.world) : this.pos.y) / this.size,
  }
  firstPerson = localStorage.getItem('ll-view') === 'first'
  onStep: (strength: number) => void = () => {}
  onLand: (speed: number) => void = () => {}
  onJump: () => void = () => {}
  onBounce: (speed: number, k: number) => void = () => {}

  constructor() {
    this.suit.onPlant = s => this.onStep(s)
  }

  place(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p)
    this.vel.set(0, 0, 0)
    this.yaw = this.camYaw = yaw
    this.grounded = false
    this.lagY = 0
    this.lastY = p.y
    this.pivotSet = false
    this.flying = this.slamming = false
    this.flyT = this.tilt = this.bankF = 0
    this.suit.reset()
  }

  /** F: take off, or come down (you fall the rest of the way). */
  toggleFly() {
    this.flying = !this.flying
    this.slamming = false
    if (this.flying) {
      this.grounded = false
      this.flip = this.flipRate = 0
      if (this.vel.y < 2.5) this.vel.y = 2.5 // (up off the ground)
    }
    return this.flying
  }

  /** X: from the air, a dive at the ground (`onSlam` when you hit it); on the ground, false (the blast is now). */
  slam() {
    if (this.grounded && !this.flying) return false
    this.flying = false
    this.slamming = true
    this.vel.set(this.vel.x * 0.15, -24, this.vel.z * 0.15)
    return true
  }

  /** Q: on along where you look, up to `max` m, short of anything solid (on foot it follows the ground, and stops at a
   * drop or a rise over a metre and a half). `from`, `to`: where you were and are (base frame). Returns how far. */
  blink(max: number, from: THREE.Vector3, to: THREE.Vector3) {
    const w = this.world
    from.copy(this.pos)
    to.copy(this.pos)
    if (!w) return 0
    const cp = Math.cos(this.camPitch)
    const dir = this.flying ? _d.set(-Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), -Math.cos(this.camYaw) * cp) : _d.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw))
    let went = 0
    for (let s = 0.4; s <= max; s += 0.4) {
      _t.copy(to).addScaledVector(dir, 0.4)
      if (this.flying) {
        const gy = w.groundY(_t.x, _t.y, _t.z)
        if (_t.y < gy) _t.y = gy
      } else {
        const gy = this.groundAt(_t.x, to.y + this.size, _t.z, w)
        if (!Number.isFinite(gy) || gy > to.y + 1.5 * this.size || gy < to.y - 1.5 * this.size) break
        _t.y = gy
      }
      if (this.blocked(_t, w)) break
      to.copy(_t)
      went = s
    }
    this.pos.copy(to)
    this.vel.copy(dir).multiplyScalar(this.flying ? 6 : 3)
    if (!this.flying) this.vel.y = 0
    this.lastY = to.y
    this.lagY = 0
    return went
  }

  // is the body at feet p in something solid? (the blink)
  private blocked(p: THREE.Vector3, w: WalkWorld) {
    if (this.size > 2) return false // (a giant goes through it all)
    const inBox = (b: Box) => !(b.on && !b.on()) && p.y + 1.8 > b.y0 && p.y < b.y1 && p.x > b.x0 - R && p.x < b.x1 + R && p.z > b.z0 - R && p.z < b.z1 + R
    const inDisc = (c: Disc) => p.y + 1.8 > c.y0 && p.y < c.y1 && Math.hypot(p.x - c.x, p.z - c.z) < c.r + R
    for (const b of w.cistern.walls) if (inBox(b)) return true
    for (const b of w.boxes) if (inBox(b)) return true
    if (w.house) for (const b of w.house) if (inBox(b)) return true
    for (const c of w.cistern.discs) if (inDisc(c)) return true
    for (const c of w.extra) if (inDisc(c)) return true
    for (const c of w.more) if (inDisc(c)) return true
    for (let i = 0; i < w.rocks.count; i++) if (inDisc(w.rocks.discs[i])) return true
    if (w.ring && inWall(w.ring, p.x, p.y, p.z, R)) return true
    if (w.rings) for (const r of w.rings) if (inWall(r, p.x, p.y, p.z, R)) return true
    if (w.ceils) for (const c of w.ceils) if (p.y + 1.85 > levelAt(c, p.x, p.z) && p.y < levelAt(c, p.x, p.z)) return true
    return false
  }

  toggleView() {
    this.firstPerson = !this.firstPerson
    localStorage.setItem('ll-view', this.firstPerson ? 'first' : 'third')
  }

  groundAt(x: number, y: number, z: number, w: WalkWorld) {
    let best = -Infinity
    this.under = null
    for (const f of w.cistern.floors) {
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue
      const fy = f.y()
      if (fy <= y + STEP * this.size && fy > best) best = fy
    }
    if (w.levels)
      for (const l of w.levels) {
        const fy = levelAt(l, x, z)
        if (fy <= y + STEP * this.size && fy > best) (best = fy), (this.under = l)
      }
    let open = y > -20
    for (const h of w.cistern.holes) if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1) open = false
    if (open) {
      const t = w.groundY(x, y, z)
      if (t <= y + STEP * this.size && t > best) (best = t), (this.under = null)
    }
    return best
  }
  private under: Level | null = null

  update(input: WalkInput, dt: number, w: WalkWorld) {
    this.world = w
    const g = w.g
    this.camYaw -= input.look.x
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - input.look.y, -1.45, 1.45)
    input.look.set(0, 0)

    // where you want to go, relative to where you look
    const fwd = _f.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw))
    const right = _r.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw))
    let ix = input.fwd, iz = input.right
    const len = Math.hypot(ix, iz)
    if (len > 1) (ix /= len), (iz /= len)
    const inside = w.pressurised
    const fly = this.flying
    let vh: number
    if (fly) {
      // flying: along where you look (its pitch too), sideways level, Space straight up and C down; it comes on over
      // a third of a second (flat out, over half a second) and nothing pulls you down
      const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch)
      const spd = (input.fast ? FLY_FAST : FLY) * Math.sqrt(this.size), up = (input.hold ? 1 : 0) - (input.slow ? 1 : 0)
      const k = ease(dt, input.fast ? 1.8 : 3)
      this.vel.x += ((fwd.x * cp * ix + right.x * iz) * spd - this.vel.x) * k
      this.vel.y += ((sp * ix + up * 0.75) * spd - this.vel.y) * k
      this.vel.z += ((fwd.z * cp * ix + right.z * iz) * spd - this.vel.z) * k
      vh = Math.hypot(this.vel.x, this.vel.z)
      this.froude = 0
      input.jump = false
      this.buffered = 0
      this.rising = false
      this.air = COYOTE
    } else {
      const speed = (input.slow ? (inside ? 1.2 : 1.6) : input.fast ? (inside ? 4.2 : 7.2) : inside ? 2.6 : 4.4) * Math.sqrt(this.size)
      const wx = (fwd.x * ix + right.x * iz) * speed, wz = (fwd.z * ix + right.z * iz) * speed
      // boots grip: speed comes on in about a tenth of a second and goes off a little faster (never more than 40 m/s²);
      // in the air you can still steer a little (the suit's thrusters, say)
      const rate = this.grounded ? (len > 0 ? 9 : 12) : 1.4
      let dx = (wx - this.vel.x) * ease(dt, rate), dz = (wz - this.vel.z) * ease(dt, rate)
      const dl = Math.hypot(dx, dz), lim = 40 * dt * Math.sqrt(this.size)
      if (dl > lim) (dx *= lim / dl), (dz *= lim / dl)
      this.vel.x += dx
      this.vel.z += dz
      vh = Math.hypot(this.vel.x, this.vel.z)
      this.froude = (vh * vh) / (g * LEG * this.size)

      // the jump: kept a moment if pressed early, allowed a moment after stepping off an edge, cut short if let go
      if (input.jump) this.buffered = BUFFER
      input.jump = false
      this.buffered = Math.max(0, this.buffered - dt)
      this.air = this.grounded ? 0 : this.air + dt
      if (this.buffered > 0 && this.air < COYOTE && this.vel.y <= 0.5) {
        this.vel.y = (inside ? 2.0 : (w.jump ?? 2.7)) * Math.sqrt(this.size) // inside: 1.2 m (the hab's ceiling); on Vesk outside: 2.2 m up, 3.3 s in the air
        this.grounded = false
        this.air = COYOTE
        this.buffered = 0
        this.rising = true
        this.onJump()
      }
      if (this.rising && (!input.hold || this.vel.y <= 0)) {
        if (this.vel.y > 0) this.vel.y *= 0.5
        this.rising = false
      }
      this.vel.y -= g * dt
    }
    this.pos.addScaledVector(this.vel, dt)

    // walls and discs (in plan view, if they overlap you vertically)
    const p = this.pos, z = this.size, ghost = z > 2 // (a giant wades through it all)
    if (!ghost) {
      for (const b of w.cistern.walls) this.push(b)
      for (const c of w.cistern.discs) this.disc(c)
      for (const c of w.extra) this.disc(c)
      for (const b of w.boxes) this.push(b)
      if (w.house) for (const b of w.house) this.push(b)
      for (const c of w.more) this.disc(c)
      for (let i = 0; i < w.rocks.count; i++) this.disc(w.rocks.discs[i])
      if (w.ring) this.wall(w.ring)
      if (w.rings) for (const r of w.rings) this.wall(r)
    }

    // the ground: stick to it walking downhill, land on it falling
    // a ceiling over you stops your head
    if (w.ceils && !ghost)
      for (const c of w.ceils) {
        const cy = levelAt(c, p.x, p.z)
        if (cy > p.y + z && p.y + 1.85 * z > cy) (p.y = cy - 1.85 * z), (this.vel.y = Math.min(this.vel.y, 0))
      }
    let gy = this.groundAt(p.x, p.y, p.z, w)
    // (flying fast into a hillside: the ground's wherever it is, not only a step up)
    if (fly && p.y > -20) gy = Math.max(gy, w.groundY(p.x, p.y, p.z))
    const under = this.under
    this.ground = gy
    const wasAir = !this.grounded
    if (fly) {
      if (p.y < gy) (p.y = gy), (this.vel.y = Math.max(this.vel.y, 0))
      if (p.y > gy + FLY_TOP) (p.y = gy + FLY_TOP), (this.vel.y = Math.min(this.vel.y, 0))
      // down on the ground and still pushing down: you land
      if (p.y - gy < 0.05 && input.slow) this.flying = false
      this.grounded = false
    } else if (p.y <= gy || (this.grounded && p.y - gy < 0.35 * z && this.vel.y <= 0)) {
      if (p.y < gy - 0.01 || this.vel.y <= 0) {
        const bounce = under?.bounce ?? 0
        if (wasAir && bounce > 0 && this.vel.y < -1.2) {
          // a bed, a trampoline: it gives back most of your fall, and more if you push off it (Space held)
          const v = Math.min(bounce > 0.9 ? 8 : 2.8, -this.vel.y * bounce + (input.hold ? (bounce > 0.9 ? 2.2 : 0.5) : 0))
          p.y = gy
          this.vel.y = v
          this.grounded = false
          this.rising = false
          this.air = COYOTE
          this.dip = 0.12
          if (this.slamming) (this.slamming = false), this.onSlam(-this.vel.y)
          this.onBounce(v, bounce)
          // high enough, and you go over: a flip (two at the top), timed to land feet first
          if (v > 6 && !this.firstPerson && this.flip === 0) (this.flipEnd = (v > 7.5 ? 2 : 1) * Math.PI * 2), (this.flipRate = this.flipEnd / ((2 * v) / g))
        } else {
          if (wasAir && this.vel.y < -0.8) {
            this.dip = Math.min(0.22, -this.vel.y * 0.06)
            if (this.slamming) (this.slamming = false), (this.dip = 0.3), this.onSlam(-this.vel.y)
            else this.onLand(-this.vel.y)
          }
          p.y = gy
          if (this.vel.y < 0) this.vel.y = 0
          this.grounded = true
          this.rising = false
        }
      }
    } else this.grounded = false
    this.on = this.grounded ? under : null
    if (this.flipRate > 0) {
      this.flip += this.flipRate * dt
      if (this.flip >= this.flipEnd || this.grounded) (this.flip = 0), (this.flipRate = 0)
    }
    // a step up or down while walking: the feet take it at once, what's shown eases after (a slope's steady rise, up
    // to about 1 in 1.5, isn't a step)
    if (this.grounded && !wasAir) {
      const step = p.y - this.lastY
      if (Math.abs(step) > 0.04 * z + vh * dt * 0.65) this.lagY -= step
    }
    this.lagY = THREE.MathUtils.clamp(this.lagY, -0.8 * z, 0.8 * z) * (1 - ease(dt, 12))
    this.lastY = p.y

    // the body turns to where you look in first person, to where you go in third
    if (this.firstPerson) this.yaw = this.camYaw
    else if (fly) {
      // flying: facing the way you go once you're going, where you look while you hover
      const want = vh > 4 ? Math.atan2(-this.vel.x, -this.vel.z) : this.camYaw
      this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * ease(dt, 6)
    } else if (vh > 0.15 && len > 0) {
      const want = Math.atan2(-this.vel.x, -this.vel.z)
      let d = want - this.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      this.yaw += d * ease(dt, 11)
    }
    // flying: the body tips over into the line it flies (upright going up, head first diving), more the faster it goes,
    // and banks into turns
    const v3 = this.vel.length(), fast = fly ? THREE.MathUtils.smoothstep(v3, 3, 22) : 0
    this.flyT += ((fly ? 1 : 0) - this.flyT) * ease(dt, fly ? 5 : 7)
    this.flyFast += (fast - this.flyFast) * ease(dt, 4)
    const tiltTo = fly ? (Math.PI / 2 - Math.atan2(this.vel.y, vh)) * this.flyFast : 0
    this.tilt += (tiltTo - this.tilt) * ease(dt, 5)
    const yawRate = Math.atan2(Math.sin(this.yaw - this.lastYawF), Math.cos(this.yaw - this.lastYawF)) / Math.max(dt, 1e-4)
    this.lastYawF = this.yaw
    this.bankF += ((fly ? THREE.MathUtils.clamp(-yawRate * v3 * 0.045, -1.0, 1.0) * this.flyFast : 0) - this.bankF) * ease(dt, 4)
    const lope = this.froude > 0.5 && !inside, vz = vh / Math.sqrt(z)
    this.gait = vz < 0.08 ? 'stand' : input.fast && vz > 3 ? 'sprint' : lope ? 'lope' : 'walk'
    this.kick += ((input.fast && vz > 5 && this.grounded ? 1 : 0) - this.kick) * ease(dt, 3)
    this.dip *= Math.exp(-dt * 7)
    this.exertion = THREE.MathUtils.clamp(this.exertion + (vh > 3 ? dt * 0.06 : vh > 0.5 ? dt * 0.01 : -dt * 0.05), 0, 1)

    // the figure: where it's shown (steps smoothed), and its gait
    const d = this.drive, rz = Math.sqrt(z)
    d.dt = dt / rz
    d.pos.set(p.x, p.y + this.lagY, p.z).divideScalar(z)
    d.vel = z === 1 ? this.vel : this.dvel.copy(this.vel).divideScalar(rz)
    d.yaw = this.yaw
    d.grounded = this.grounded
    d.air = Math.max(0, p.y - gy) / z
    d.dip = this.dip
    d.lowG = !inside && g < 4 // (the long stride is low gravity's: not on the Isles)
    d.sprint = input.fast && vz > 4
    d.look = Math.atan2(Math.sin(this.camYaw - this.yaw), Math.cos(this.camYaw - this.yaw))
    d.pitch = this.camPitch
    d.fly = this.flyT
    d.flyFast = this.flyFast
    d.aim = this.aim
    this.suit.group.position.copy(d.pos)
    this.suit.group.rotation.set(0, this.yaw, 0)
    if (this.flyT > 0.001) {
      // (tipped and banked over the hips, a metre up; bobbing a little as you hover)
      const t = this.tilt * this.flyT, hp = 1.0, g = this.suit.group
      g.quaternion.setFromAxisAngle(UP, this.yaw).multiply(_qa.setFromAxisAngle(AX, -t)).multiply(_qb.setFromAxisAngle(UP, this.bankF * this.flyT))
      g.position.y += hp - hp * Math.cos(t) + 0.05 * Math.sin(performance.now() * 0.0021) * (1 - this.flyFast) * this.flyT
      g.position.x += hp * Math.sin(t) * Math.sin(this.yaw)
      g.position.z += hp * Math.sin(t) * Math.cos(this.yaw)
    } else if (this.flip > 0) {
      // (over the hips, a metre up: the feet go round them)
      const f = this.flip, hp = 1.0
      this.suit.group.rotation.set(f, this.yaw, 0, 'YXZ')
      this.suit.group.position.y += hp - hp * Math.cos(f)
      this.suit.group.position.x -= hp * Math.sin(f) * Math.sin(this.yaw)
      this.suit.group.position.z -= hp * Math.sin(f) * Math.cos(this.yaw)
    } else this.suit.group.rotation.order = 'XYZ'
    this.suit.indoors(inside)
    this.suit.animate(d)
    this.suit.group.visible = true
    this.suit.shown = !this.firstPerson
  }

  private push(b: Box) {
    const r = R * this.size
    const p = this.pos
    if (b.on && !b.on()) return
    if (p.y + 1.8 * this.size < b.y0 || p.y > b.y1) return
    const cx = THREE.MathUtils.clamp(p.x, b.x0, b.x1), cz = THREE.MathUtils.clamp(p.z, b.z0, b.z1)
    let ex = p.x - cx, ez = p.z - cz
    const d2 = ex * ex + ez * ez
    if (d2 >= r * r) return
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2)
      ex /= d
      ez /= d
      p.x += ex * (r - d)
      p.z += ez * (r - d)
      const vn = this.vel.x * ex + this.vel.z * ez
      if (vn < 0) (this.vel.x -= vn * ex), (this.vel.z -= vn * ez)
      return
    }
    // inside the box: out through the nearest face
    const a = p.x - b.x0, c = b.x1 - p.x, d = p.z - b.z0, e = b.z1 - p.z
    const m = Math.min(a, c, d, e)
    if (m === a) p.x = b.x0 - r
    else if (m === c) p.x = b.x1 + r
    else if (m === d) p.z = b.z0 - r
    else p.z = b.z1 + r
  }

  // a ring wall: kept to whichever side of it you're on, except through a gate
  private wall(ring: Ring) {
    const r = R * this.size
    const p = this.pos, ex = p.x - ring.x, ez = p.z - ring.z, d = Math.hypot(ex, ez)
    // (over it, flying: the glass is game.ts's)
    if (d < 1e-6 || !inWall(ring, p.x, p.y, p.z, r)) return
    const to = d < ring.r ? ring.r - ring.w - r : ring.r + ring.w + r
    p.x = ring.x + (ex / d) * to
    p.z = ring.z + (ez / d) * to
    const vn = (this.vel.x * ex + this.vel.z * ez) / d
    if ((d < ring.r && vn > 0) || (d >= ring.r && vn < 0)) (this.vel.x -= (vn * ex) / d), (this.vel.z -= (vn * ez) / d)
  }

  private disc(c: Disc) {
    const r = R * this.size
    const p = this.pos
    if (p.y + 1.8 * this.size < c.y0 || p.y > c.y1) return
    const ex = p.x - c.x, ez = p.z - c.z, d = Math.hypot(ex, ez), m = c.r + r
    if (d >= m || d < 1e-6) return
    p.x = c.x + (ex / d) * m
    p.z = c.z + (ez / d) * m
    const vn = (this.vel.x * ex + this.vel.z * ez) / d
    if (vn < 0) (this.vel.x -= (vn * ex) / d), (this.vel.z -= (vn * ez) / d)
  }

  // the colliders within reach of the camera's arm, once a frame
  private gather(w: WalkWorld) {
    this.nb = this.nd = 0
    if (this.size > 2) return
    for (const b of w.cistern.walls) this.nearBox(b)
    for (const b of w.boxes) this.nearBox(b)
    if (w.house) for (const b of w.house) this.nearBox(b)
    for (const c of w.cistern.discs) this.nearDisc(c)
    for (const c of w.extra) this.nearDisc(c)
    for (const c of w.more) this.nearDisc(c)
    for (let i = 0; i < w.rocks.count; i++) this.nearDisc(w.rocks.discs[i])
  }
  private nearBox(b: Box) {
    const p = this.pos, reach = 7
    if (this.nb >= NEAR_MAX || (b.on && !b.on())) return
    if (p.x < b.x0 - reach || p.x > b.x1 + reach || p.z < b.z0 - reach || p.z > b.z1 + reach) return
    this.nearBoxes[this.nb++] = b
  }
  private nearDisc(c: Disc) {
    const p = this.pos, reach = 7
    if (this.nd < NEAR_MAX && Math.abs(p.x - c.x) < c.r + reach && Math.abs(p.z - c.z) < c.r + reach) this.nearDiscs[this.nd++] = c
  }

  // is a point (base frame) inside something the camera shouldn't go into?
  private solid(x: number, y: number, z: number, w: WalkWorld) {
    const s = this.size, m = 0.22 * s
    for (let i = 0; i < this.nb; i++) {
      const b = this.nearBoxes[i]
      if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m && y > b.y0 - m && y < b.y1 + m) return true
    }
    for (let i = 0; i < this.nd; i++) {
      const c = this.nearDiscs[i]
      if (y > c.y0 - m && y < c.y1 + m && Math.hypot(x - c.x, z - c.z) < c.r + m) return true
    }
    if (s <= 2) {
      if (w.ring && inWall(w.ring, x, y, z, m)) return true
      if (w.rings) for (const r of w.rings) if (inWall(r, x, y, z, m)) return true
      if (w.ceils) for (const c of w.ceils) if (y > levelAt(c, x, z) - 0.45) return true // (clear of the beams under it)
    }
    // (the ground's only worth looking up near your feet's level: the camera's usually well over it)
    return y < this.pos.y + 1.2 * s && y < this.groundAt(x, y + s, z, w) + 0.25 * s
  }

  // The camera, in the base's frame: over your shoulder, or through your visor. dt: real seconds since the last call.
  camera(pos: THREE.Vector3, quat: THREE.Quaternion, dt = 1 / 60) {
    const F = _f.set(-Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), -Math.cos(this.camYaw) * Math.cos(this.camPitch))
    const shownY = this.pos.y + this.lagY
    if (this.firstPerson) {
      // the eye rides the hips (the gait's rise and fall, the crouch on landing), a little damped
      pos.copy(this.pos).setY(shownY + (EYE + this.suit.bob * 0.7) * this.size).addScaledVector(_r.set(F.x, 0, F.z).normalize(), 0.1 * this.size)
    } else {
      // the pivot over the right shoulder: its offset from you is on a stiff spring (tighter across than up and down),
      // so a step, a turn of the view or flying's lift are eased, but it moves with you exactly. (Sprung in the world, it
      // trailed 2v/k behind, metres in a fall, and by a little more or less each frame when frames came unevenly: you
      // juddered on the screen at speed, and past 5 m it snapped back, again and again, all the way down.)
      const right = _r.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw))
      _p.set(0, shownY - this.pos.y + (1.62 + 0.45 * this.flyFast) * this.size, 0).addScaledVector(right, 0.5 * this.size)
      if (!this.pivotSet) this.pivotOff.copy(_p), this.pivotV.set(0, 0, 0), (this.pivotSet = true)
      const h = Math.min(dt, 0.05)
      this.pivotOff.x = spring(this.pivotOff.x, _p.x, this.pivotV, 'x', 16, h)
      this.pivotOff.y = spring(this.pivotOff.y, _p.y, this.pivotV, 'y', 9, h)
      this.pivotOff.z = spring(this.pivotOff.z, _p.z, this.pivotV, 'z', 16, h)
      this.pivot.copy(this.pos).add(this.pivotOff)
      const want = (2.9 + 0.6 * this.kick + 1.3 * this.flyFast) * this.size
      // pull in to the first thing in the way (marched out from the pivot), and ease back out
      let reach = want
      const w = this.world
      if (w) {
        this.gather(w)
        if (this.solid(this.pivot.x, this.pivot.y, this.pivot.z, w)) reach = 0.4 * this.size
        else
          for (let s = 1; s <= 14; s++) {
            const t = (s / 14) * want
            _t.copy(this.pivot).addScaledVector(F, -t)
            if (this.solid(_t.x, _t.y, _t.z, w)) {
              reach = Math.max(0.4 * this.size, t - 0.3 * this.size)
              break
            }
          }
      }
      // (in at once only if the camera itself is in something; something just between it and you, quickly but eased,
      // so flying low past trees and roofs doesn't pop the view in and out)
      _t.copy(this.pivot).addScaledVector(F, -this.arm)
      if (reach < this.arm) this.arm = w && this.solid(_t.x, _t.y, _t.z, w) ? reach : this.arm + (reach - this.arm) * ease(dt, 14)
      else this.arm += (reach - this.arm) * ease(dt, 3)
      pos.copy(this.pivot).addScaledVector(F, -this.arm)
    }
    _t.copy(pos).add(F)
    _m.lookAt(pos, _t, UP)
    quat.setFromRotationMatrix(_m)
  }
}
