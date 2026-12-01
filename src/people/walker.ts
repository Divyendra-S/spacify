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
  ring?: { x: number; z: number; r: number; w: number; gaps: number[]; gap: number } // the dome's wall (r, w half its thickness), open at its gates (angles; gap: half a gate's width, m)
  house?: Box[] // the walls and furniture of the house you're at (city/homes.ts)
  levels?: Level[] // floors and things to stand on that aren't the ground: a house's floor, a bed, a trampoline
  ceils?: Level[] // and ceilings over you
}

// A level surface: a rectangle in plan (or a disc, radius r, round (cx, cz)) on a plane through (cx, y, cz) with slope
// (gx, gz) (the old town's floors are tilted 1° in the Cistern's frame), and how much it throws you back up if you land
// on it (a bed, a trampoline).
export type Level = { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; y: number; gx: number; gz: number; bounce?: number; r?: number }
export const levelAt = (l: Level, x: number, z: number) =>
  (l.r ? (x - l.cx) ** 2 + (z - l.cz) ** 2 < l.r * l.r : x >= l.x0 && x <= l.x1 && z >= l.z0 && z <= l.z1) ? l.y + l.gx * (x - l.cx) + l.gz * (z - l.cz) : NaN

const _f = new THREE.Vector3()
const _r = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _p = new THREE.Vector3()
const _t = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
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
  private buffered = 0 // s left on a press of Space
  private rising = false // going up from a jump, Space still held
  private world?: WalkWorld
  // the third-person camera's pivot (base frame), on its spring, and how far out the arm is
  private readonly pivot = new THREE.Vector3()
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
    ground: (x, y, z) => (this.world ? this.groundAt(x, y, z, this.world) : this.pos.y),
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
    this.suit.reset()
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
      if (fy <= y + STEP && fy > best) best = fy
    }
    if (w.levels)
      for (const l of w.levels) {
        const fy = levelAt(l, x, z)
        if (fy <= y + STEP && fy > best) (best = fy), (this.under = l)
      }
    let open = y > -20
    for (const h of w.cistern.holes) if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1) open = false
    if (open) {
      const t = w.groundY(x, y, z)
      if (t <= y + STEP && t > best) (best = t), (this.under = null)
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
    const speed = input.slow ? (inside ? 1.2 : 1.6) : input.fast ? (inside ? 4.2 : 7.2) : inside ? 2.6 : 4.4
    const wx = (fwd.x * ix + right.x * iz) * speed, wz = (fwd.z * ix + right.z * iz) * speed
    // boots grip: speed comes on in about a tenth of a second and goes off a little faster (never more than 40 m/s²);
    // in the air you can still steer a little (the suit's thrusters, say)
    const rate = this.grounded ? (len > 0 ? 9 : 12) : 1.4
    let dx = (wx - this.vel.x) * ease(dt, rate), dz = (wz - this.vel.z) * ease(dt, rate)
    const dl = Math.hypot(dx, dz), lim = 40 * dt
    if (dl > lim) (dx *= lim / dl), (dz *= lim / dl)
    this.vel.x += dx
    this.vel.z += dz
    const vh = Math.hypot(this.vel.x, this.vel.z)
    this.froude = (vh * vh) / (g * LEG)

    // the jump: kept a moment if pressed early, allowed a moment after stepping off an edge, cut short if let go
    if (input.jump) this.buffered = BUFFER
    input.jump = false
    this.buffered = Math.max(0, this.buffered - dt)
    this.air = this.grounded ? 0 : this.air + dt
    if (this.buffered > 0 && this.air < COYOTE && this.vel.y <= 0.5) {
      this.vel.y = inside ? 2.0 : 2.7 // inside: 1.2 m (the hab's ceiling); outside: 2.2 m up, 3.3 s in the air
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
    this.pos.addScaledVector(this.vel, dt)

    // walls and discs (in plan view, if they overlap you vertically)
    const p = this.pos
    for (const b of w.cistern.walls) this.push(b)
    for (const c of w.cistern.discs) this.disc(c)
    for (const c of w.extra) this.disc(c)
    for (const b of w.boxes) this.push(b)
    if (w.house) for (const b of w.house) this.push(b)
    for (const c of w.more) this.disc(c)
    for (let i = 0; i < w.rocks.count; i++) this.disc(w.rocks.discs[i])
    if (w.ring) this.wall(w.ring)

    // the ground: stick to it walking downhill, land on it falling
    // a ceiling over you stops your head
    if (w.ceils)
      for (const c of w.ceils) {
        const cy = levelAt(c, p.x, p.z)
        if (cy > p.y + 1.0 && p.y + 1.85 > cy) (p.y = cy - 1.85), (this.vel.y = Math.min(this.vel.y, 0))
      }
    const gy = this.groundAt(p.x, p.y, p.z, w)
    const under = this.under
    this.ground = gy
    const wasAir = !this.grounded
    if (p.y <= gy || (this.grounded && p.y - gy < 0.35 && this.vel.y <= 0)) {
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
          this.onBounce(v, bounce)
          // high enough, and you go over: a flip (two at the top), timed to land feet first
          if (v > 6 && !this.firstPerson && this.flip === 0) (this.flipEnd = (v > 7.5 ? 2 : 1) * Math.PI * 2), (this.flipRate = this.flipEnd / ((2 * v) / g))
        } else {
          if (wasAir && this.vel.y < -0.8) {
            this.dip = Math.min(0.22, -this.vel.y * 0.06)
            this.onLand(-this.vel.y)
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
      if (Math.abs(step) > 0.04 + vh * dt * 0.65) this.lagY -= step
    }
    this.lagY = THREE.MathUtils.clamp(this.lagY, -0.8, 0.8) * (1 - ease(dt, 12))
    this.lastY = p.y

    // the body turns to where you look in first person, to where you go in third
    if (this.firstPerson) this.yaw = this.camYaw
    else if (vh > 0.15 && len > 0) {
      const want = Math.atan2(-this.vel.x, -this.vel.z)
      let d = want - this.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      this.yaw += d * ease(dt, 11)
    }
    const lope = this.froude > 0.5 && !inside
    this.gait = vh < 0.08 ? 'stand' : input.fast && vh > 3 ? 'sprint' : lope ? 'lope' : 'walk'
    this.kick += ((input.fast && vh > 5 && this.grounded ? 1 : 0) - this.kick) * ease(dt, 3)
    this.dip *= Math.exp(-dt * 7)
    this.exertion = THREE.MathUtils.clamp(this.exertion + (vh > 3 ? dt * 0.06 : vh > 0.5 ? dt * 0.01 : -dt * 0.05), 0, 1)

    // the figure: where it's shown (steps smoothed), and its gait
    const d = this.drive
    d.dt = dt
    d.pos.set(p.x, p.y + this.lagY, p.z)
    d.yaw = this.yaw
    d.grounded = this.grounded
    d.air = Math.max(0, p.y - gy)
    d.dip = this.dip
    d.lowG = !inside
    d.sprint = input.fast && vh > 4
    d.look = Math.atan2(Math.sin(this.camYaw - this.yaw), Math.cos(this.camYaw - this.yaw))
    d.pitch = this.camPitch
    this.suit.group.position.copy(d.pos)
    this.suit.group.rotation.set(0, this.yaw, 0)
    if (this.flip > 0) {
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
    const p = this.pos
    if (b.on && !b.on()) return
    if (p.y + 1.8 < b.y0 || p.y > b.y1) return
    const cx = THREE.MathUtils.clamp(p.x, b.x0, b.x1), cz = THREE.MathUtils.clamp(p.z, b.z0, b.z1)
    let ex = p.x - cx, ez = p.z - cz
    const d2 = ex * ex + ez * ez
    if (d2 >= R * R) return
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2)
      ex /= d
      ez /= d
      p.x += ex * (R - d)
      p.z += ez * (R - d)
      const vn = this.vel.x * ex + this.vel.z * ez
      if (vn < 0) (this.vel.x -= vn * ex), (this.vel.z -= vn * ez)
      return
    }
    // inside the box: out through the nearest face
    const a = p.x - b.x0, c = b.x1 - p.x, d = p.z - b.z0, e = b.z1 - p.z
    const m = Math.min(a, c, d, e)
    if (m === a) p.x = b.x0 - R
    else if (m === c) p.x = b.x1 + R
    else if (m === d) p.z = b.z0 - R
    else p.z = b.z1 + R
  }

  // a ring wall: kept to whichever side of it you're on, except through a gate
  private wall(ring: NonNullable<WalkWorld['ring']>) {
    const p = this.pos, ex = p.x - ring.x, ez = p.z - ring.z, d = Math.hypot(ex, ez)
    if (d < 1e-6 || Math.abs(d - ring.r) >= ring.w + R) return
    const a = Math.atan2(ez, ex)
    for (const g of ring.gaps) {
      const da = Math.atan2(Math.sin(a - g), Math.cos(a - g))
      if (Math.abs(da) * ring.r < ring.gap) return
    }
    const to = d < ring.r ? ring.r - ring.w - R : ring.r + ring.w + R
    p.x = ring.x + (ex / d) * to
    p.z = ring.z + (ez / d) * to
    const vn = (this.vel.x * ex + this.vel.z * ez) / d
    if ((d < ring.r && vn > 0) || (d >= ring.r && vn < 0)) (this.vel.x -= (vn * ex) / d), (this.vel.z -= (vn * ez) / d)
  }

  private disc(c: Disc) {
    const p = this.pos
    if (p.y + 1.8 < c.y0 || p.y > c.y1) return
    const ex = p.x - c.x, ez = p.z - c.z, d = Math.hypot(ex, ez), m = c.r + R
    if (d >= m || d < 1e-6) return
    p.x = c.x + (ex / d) * m
    p.z = c.z + (ez / d) * m
    const vn = (this.vel.x * ex + this.vel.z * ez) / d
    if (vn < 0) (this.vel.x -= (vn * ex) / d), (this.vel.z -= (vn * ez) / d)
  }

  // the colliders within reach of the camera's arm, once a frame
  private gather(w: WalkWorld) {
    this.nb = this.nd = 0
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
    const m = 0.22
    for (let i = 0; i < this.nb; i++) {
      const b = this.nearBoxes[i]
      if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m && y > b.y0 - m && y < b.y1 + m) return true
    }
    for (let i = 0; i < this.nd; i++) {
      const c = this.nearDiscs[i]
      if (y > c.y0 - m && y < c.y1 + m && Math.hypot(x - c.x, z - c.z) < c.r + m) return true
    }
    const ring = w.ring
    if (ring) {
      const d = Math.hypot(x - ring.x, z - ring.z)
      if (Math.abs(d - ring.r) < ring.w + m) {
        const a = Math.atan2(z - ring.z, x - ring.x)
        let gate = false
        for (const g of ring.gaps) if (Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) * ring.r < ring.gap - m) gate = true
        if (!gate) return true
      }
    }
    if (w.ceils) for (const c of w.ceils) if (y > levelAt(c, x, z) - 0.45) return true // (clear of the beams under it)
    // (the ground's only worth looking up near your feet's level: the camera's usually well over it)
    return y < this.pos.y + 1.2 && y < this.groundAt(x, y + 1, z, w) + 0.25
  }

  // The camera, in the base's frame: over your shoulder, or through your visor. dt: real seconds since the last call.
  camera(pos: THREE.Vector3, quat: THREE.Quaternion, dt = 1 / 60) {
    const F = _f.set(-Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), -Math.cos(this.camYaw) * Math.cos(this.camPitch))
    const shownY = this.pos.y + this.lagY
    if (this.firstPerson) {
      // the eye rides the hips (the gait's rise and fall, the crouch on landing), a little damped
      pos.copy(this.pos).setY(shownY + EYE + this.suit.bob * 0.7).addScaledVector(_r.set(F.x, 0, F.z).normalize(), 0.1)
    } else {
      // the pivot over the right shoulder follows on a stiff spring (tighter across than up and down, so the gait's
      // bounce and the steps are taken out); the arm is a little longer at a run
      const right = _r.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw))
      _p.copy(this.pos).setY(shownY + 1.62).addScaledVector(right, 0.5)
      if (!this.pivotSet || this.pivot.distanceToSquared(_p) > 25) this.pivot.copy(_p), this.pivotV.set(0, 0, 0), (this.pivotSet = true)
      const h = Math.min(dt, 0.05)
      this.pivot.x = spring(this.pivot.x, _p.x, this.pivotV, 'x', 16, h)
      this.pivot.y = spring(this.pivot.y, _p.y, this.pivotV, 'y', 9, h)
      this.pivot.z = spring(this.pivot.z, _p.z, this.pivotV, 'z', 16, h)
      const want = 2.9 + 0.6 * this.kick
      // pull in to the first thing in the way (marched out from the pivot), and ease back out
      let reach = want
      const w = this.world
      if (w) {
        this.gather(w)
        if (this.solid(this.pivot.x, this.pivot.y, this.pivot.z, w)) reach = 0.4
        else
          for (let s = 1; s <= 14; s++) {
            const t = (s / 14) * want
            _t.copy(this.pivot).addScaledVector(F, -t)
            if (this.solid(_t.x, _t.y, _t.z, w)) {
              reach = Math.max(0.4, t - 0.3)
              break
            }
          }
      }
      this.arm = reach < this.arm ? reach : this.arm + (reach - this.arm) * ease(dt, 3)
      pos.copy(this.pivot).addScaledVector(F, -this.arm)
    }
    _t.copy(pos).add(F)
    _m.lookAt(pos, _t, UP)
    quat.setFromRotationMatrix(_m)
  }
}
