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
  climb?: boolean // free running (the Isles): see Walker.reach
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
// A disc can be a roof: a dome (half an ellipsoid, `dome` m high over its rim) or a cone (`cone` m high).
export type Level = { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; y: number; gx: number; gz: number; bounce?: number; r?: number; dome?: number; cone?: number }
export const levelAt = (l: Level, x: number, z: number) => {
  if (!l.r) return x >= l.x0 && x <= l.x1 && z >= l.z0 && z <= l.z1 ? l.y + l.gx * (x - l.cx) + l.gz * (z - l.cz) : NaN
  const q = ((x - l.cx) ** 2 + (z - l.cz) ** 2) / (l.r * l.r)
  return q < 1 ? l.y + (l.dome ? l.dome * Math.sqrt(1 - q) : l.cone ? l.cone * (1 - Math.sqrt(q)) : 0) : NaN
}

// Something to take hold of (free running, Walker.reach): a ring's face or top, a box's side or top edge, a level's
// rim; round (cx, cz, r) or a rectangle in plan; its top and foot, and free if nothing's under its edge to brace your
// feet on. And the point of it held: its place in plan, the way out from it, how far out you are.
type Hold = {
  round: boolean; cx: number; cz: number; r: number; x0: number; x1: number; z0: number; z1: number
  ring: Ring | null; lvl: Level | null; top: number; lo: number; free: boolean
  x: number; z: number; nx: number; nz: number; d: number
}
const hold = (): Hold => ({ round: false, cx: 0, cz: 0, r: 0, x0: 0, x1: 0, z0: 0, z1: 0, ring: null, lvl: null, top: 0, lo: 0, free: false, x: 0, z: 0, nx: 0, nz: 1, d: 0 })
// the point of h nearest (px, pz), the way out there, and how far out (px, pz) is
const place = (h: Hold, px: number, pz: number) => {
  if (h.round) {
    const ex = px - h.cx, ez = pz - h.cz, d = Math.hypot(ex, ez) || 1e-6
    // (inside a ring wall: its inner face, the way out from it inward)
    const r = h.ring && d < h.ring.r ? h.ring.r - h.ring.w : h.r, s = h.ring && d < h.ring.r ? -1 : 1
    h.nx = (s * ex) / d
    h.nz = (s * ez) / d
    h.x = h.cx + (ex / d) * r
    h.z = h.cz + (ez / d) * r
    h.d = s * (d - r)
    return
  }
  h.x = THREE.MathUtils.clamp(px, h.x0, h.x1)
  h.z = THREE.MathUtils.clamp(pz, h.z0, h.z1)
  const ex = px - h.x, ez = pz - h.z
  h.d = Math.hypot(ex, ez)
  if (Math.abs(ex) > Math.abs(ez)) (h.nx = Math.sign(ex)), (h.nz = 0)
  else (h.nx = 0), (h.nz = Math.sign(ez) || 1)
}
const GRIP = 2.42 // hip heights from your feet up to the edge you hang from (the clips' hands, 2.15, and a wrist over)
const BRACE = 0.32 // and out from the wall to your hips, your feet on it (a free hang: under the edge)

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
// a clip's length (s), and where its hips end up (hip heights, the figure's frame), for the moves free running times
const clipDur = (n: string) => Suit.moves?.clips[n]?.dur ?? 1
const clipEnd = (n: string, out: THREE.Vector3) => {
  const m = Suit.moves, c = m?.clips[n]
  if (!m || !c) return out.set(0, 0, -0.5)
  const k = (c.at + c.n - 1) * m.B * 4 + (m.B - 1) * 4
  return out.set(m.data[k] / 2048, m.data[k + 1] / 2048, m.data[k + 2] / 2048)
}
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
  private brake = 12 // how fast you stop when you let go (set as you let go)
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
    this.loose()
    this.suit.reset()
  }

  /** F: take off, or come down (you fall the rest of the way). */
  toggleFly() {
    this.flying = !this.flying
    this.slamming = false
    this.loose()
    if (this.flying) {
      this.grounded = false
      this.flip = this.flipRate = 0
      if (this.vel.y < 2.5) this.vel.y = 2.5 // (up off the ground)
    }
    return this.flying
  }

  /** X: from the air, a dive at the ground (`onSlam` when you hit it); on the ground, false (the blast is now). */
  slam() {
    if (this.grounded && !this.flying && this.mode === 'walk') return false
    this.loose()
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
    this.loose()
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
    // (free running: a box's top; the walls keep you out of it from the side, so you're only over it having come down
    // on it or climbed onto it)
    if (w.climb)
      for (const b of w.boxes) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 <= y + STEP * this.size && b.y1 > best && !(b.on && !b.on())) (best = b.y1), (this.under = null)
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
    if (this.mode !== 'walk') return this.holding(input, dt, w)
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
      // boots grip: speed comes on in about a tenth of a second and goes off a little faster (never more than 40 m/s²),
      // but from a run over a runner's last two steps, about 0.75 m (suit.ts's stop); in the air you can still steer a
      // little (the suit's thrusters, say)
      if (len > 0) this.brake = Math.hypot(this.vel.x, this.vel.z) > 2.2 ? Math.max(5, Math.hypot(this.vel.x, this.vel.z) / 0.75) : 12
      const rate = this.grounded ? (len > 0 ? 9 : this.brake) : 1.4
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
    this.landV = 0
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
            this.landV = -this.vel.y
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
    if (w.climb && !fly && z === 1 && this.reach(input, dt, w, wasAir)) return this.show(dt, w, input)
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
    if (this.playT > 0) this.yaw = this.playYaw
    else if (this.runT > 0) this.yaw = Math.atan2(this.hold.nx, this.hold.nz)
    else if (this.firstPerson) this.yaw = this.camYaw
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
    this.show(dt, w, input)
  }

  // the figure: where it's shown (steps smoothed), and its gait
  private show(dt: number, w: WalkWorld, input: WalkInput) {
    const p = this.pos, z = this.size, gy = this.ground, inside = w.pressurised, vz = Math.hypot(this.vel.x, this.vel.z) / Math.sqrt(z)
    const d = this.drive, rz = Math.sqrt(z)
    d.dt = dt / rz
    d.pos.set(p.x, p.y + this.lagY, p.z).divideScalar(z)
    d.vel = z === 1 ? this.vel : this.dvel.copy(this.vel).divideScalar(rz)
    d.yaw = this.yaw
    d.grounded = this.grounded
    d.air = Math.max(0, p.y - gy) / z
    d.dip = this.dip
    d.lowG = !inside && w.g < 4 // (the long stride is low gravity's: not on the Isles)
    d.sprint = input.fast && vz > 4
    d.look = Math.atan2(Math.sin(this.camYaw - this.yaw), Math.cos(this.camYaw - this.yaw))
    d.pitch = this.camPitch
    d.fly = this.flyT
    d.flyFast = this.flyFast
    d.aim = this.aim
    // (a fight's stance, standing still in one: isles/combat.ts)
    const stand = !this.act && this.stance && this.grounded && this.mode === 'walk' && !this.flying && Math.hypot(this.vel.x, this.vel.z) < 0.6
    d.act = stand ? this.stance : this.act
    d.actT = stand ? (this.stanceT += dt) : this.actT
    d.anchor = this.anchored ? this.anchorAt : null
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

  // ---- free running (the Isles: w.climb)
  // With ⇧ held you take hold of what's in front of you: an edge (a box's top, a ring wall's top with nothing over it,
  // the rim of a level: a roof's eave, a deck's side, the lighthouse's gallery) or a wall's face (a ring's, a box's
  // side). Running at a wall you run up it first, and at something low you vault it; with C held, walking off an edge
  // you drop to hang from it. Hanging, A/D go along it (round a ring, to a box's corner), W climbs (a hop up a face; at
  // the top, over onto what's there), S climbs down, C lets go and Space jumps off (with A, D or W, a leap to the next
  // hold that way). A long drop, going on, lands in a roll. Each move is a clip (suit.ts: d.act), timed here.
  mode: 'walk' | 'hang' | 'move' = 'walk'
  private readonly hold = hold()
  private readonly cand = hold()
  private readonly tmp = hold()
  private best = 0
  private act = ''
  private actT = 0
  private anchored = false
  private readonly anchorAt = new THREE.Vector3()
  private runT = 0 // s left of a run up a wall
  private cool = 0 // s before you'll take hold again, having let go
  private rollT = 0
  private landV = 0 // how fast you came down, this frame
  private stillC = false // C held since it took you down to hang (it lets go once pressed again)
  get rolling() {
    return this.rollT > 0
  }
  private playT = 0 // s left of a clip played where you stand (perform)
  private playRate = 1
  private playYaw = 0
  private lunge = 0
  private side = 0
  private lungeT = 0
  /** a clip held while you stand still in a fight (isles/combat.ts: the fists' or the sword's stance), or '' */
  stance = ''
  private stanceT = 0
  /** A clip played where you stand, at `rate` times its speed, facing `yaw` and carried `lunge` m/s forward (back, if
   * less than 0) and `side` m/s to the right for its first `lungeT` s: a strike, a parry, a dodge, a blow taken
   * (isles/combat.ts). False if you're not on foot. */
  perform(act: string, yaw: number, rate = 1, lunge = 0, lungeT = Infinity, side = 0) {
    if (this.mode !== 'walk' || this.flying || !this.grounded) return false
    this.act = act
    this.actT = 0
    this.playT = clipDur(act) / rate
    this.playRate = rate
    this.playYaw = this.yaw = yaw
    this.lunge = lunge
    this.side = side
    this.lungeT = lungeT
    this.rollT = this.runT = 0
    return true
  }
  /** Stop the clip being performed (cut short by a blow, or a counter). */
  stopPlaying() {
    if (this.playT > 0) (this.playT = 0), (this.act = '')
  }
  /** The clip being performed, and how far into it (s of the clip). */
  get playing() {
    return this.playT > 0 ? this.act : ''
  }
  get playedT() {
    return this.actT
  }
  private readonly mv = { t: 0, dur: 1, rate: 1, arc: 0, then: 'walk' as 'walk' | 'hang', go: 0, from: new THREE.Vector3(), to: new THREE.Vector3() }

  // (let go of whatever you're holding, out of any move)
  private loose() {
    this.mode = 'walk'
    this.act = ''
    this.anchored = false
    this.runT = this.rollT = this.playT = 0
  }

  // in walking: a roll going on, a run up a wall, something to take hold of or vault. True if you're now hanging or
  // in a move.
  private reach(input: WalkInput, dt: number, w: WalkWorld, wasAir: boolean) {
    const p = this.pos, vh = Math.hypot(this.vel.x, this.vel.z), hip = this.suit.pelvis0
    this.anchored = false
    if (this.playT > 0) {
      this.playT -= dt
      this.actT += dt * this.playRate
      const on = (this.lungeT -= dt) > 0, l = on ? this.lunge : 0, r = on ? this.side : 0
      this.vel.x = -Math.sin(this.yaw) * l + Math.cos(this.yaw) * r
      this.vel.z = -Math.cos(this.yaw) * l - Math.sin(this.yaw) * r
      if (this.playT <= 0) this.act = ''
      return false
    }
    if (this.rollT > 0) {
      // (on along the ground, whatever's pressed)
      this.rollT -= dt
      this.actT += dt * 1.4
      this.vel.x = -Math.sin(this.yaw) * 4.2
      this.vel.z = -Math.cos(this.yaw) * 4.2
      if (this.rollT <= 0 || !this.grounded) this.act = ''
      return false
    }
    if (this.grounded && wasAir && this.landV > 9 && vh > 1.5) {
      this.act = 'roll'
      this.actT = 0
      this.rollT = (clipDur('roll') / 1.4) * 0.8
      return false
    }
    if (this.runT > 0) {
      // running up a wall: at the top of it, the edge if it's in reach, else the wall itself
      this.runT -= dt
      this.actT += dt
      this.vel.x = this.vel.z = 0
      if (this.find(w, 'edge', p.y + 1.4, p.y + 2.7) || (this.vel.y < 0.8 && this.find(w, 'face', p.y + 2.15 * hip))) return this.grab()
      if (this.runT <= 0 || this.grounded) (this.runT = 0), (this.act = '')
      return false
    }
    this.act = ''
    this.cool -= dt
    if (this.grounded && input.slow && vh > 0.3 && this.cool <= 0 && this.dropTo(w)) return true
    if (!input.fast || this.cool > 0) return false
    if (!this.grounded && this.vel.y < 3 && this.find(w, 'edge', p.y + 1.5, p.y + 2.6)) return this.grab()
    if (this.grounded && vh > 2 && (input.fwd !== 0 || input.right !== 0)) {
      if (this.find(w, 'low', p.y + 0.35, p.y + 1.4)) {
        const c = this.cand, deep = c.round ? 2 * (c.ring?.w ?? 0.1) : c.nx ? c.x1 - c.x0 : c.z1 - c.z0
        const tx = c.x - c.nx * (deep + 0.7), tz = c.z - c.nz * (deep + 0.7), g = this.groundAt(tx, c.top + 0.2, tz, w)
        if (deep < 1.6 && Number.isFinite(g)) {
          // (over a drop, you land level and fall from there)
          const ty = g < p.y - 0.8 ? p.y : g
          this.yaw = Math.atan2(c.nx, c.nz)
          this.go('vault', _t.set(tx, ty, tz), Math.max(0.45, (c.d + deep + 0.7) / Math.max(vh, 3.5)), 'walk', false, c.top + 0.25 - Math.max(p.y, ty))
          this.mv.go = vh
          return true
        }
      }
      if (this.find(w, 'face', p.y + 2.15 * hip) && this.cand.top > p.y + 2.2 && this.cand.d < R + 0.2) {
        // a run up the wall: two or three steps up it, about two metres
        Object.assign(this.hold, this.cand)
        this.vel.set(0, 5.4, 0)
        this.grounded = false
        this.runT = 0.9
        this.act = 'wallrun'
        this.actT = 0
        this.yaw = Math.atan2(this.hold.nx, this.hold.nz)
      }
    }
    return false
  }

  // C held, walking off an edge: down to hang from it (the clip steps off, turns round and takes hold)
  private dropTo(w: WalkWorld) {
    const p = this.pos, v = Math.hypot(this.vel.x, this.vel.z), fx = this.vel.x / v, fz = this.vel.z / v, x = p.x, z = p.z, yaw = this.yaw
    // (looked for from just out past you, facing back)
    p.x += fx * 0.6
    p.z += fz * 0.6
    this.yaw = Math.atan2(fx, fz)
    const ok = this.find(w, 'edge', p.y - 0.5, p.y + 0.15) && this.groundAt(p.x, this.cand.top - 0.1, p.z, w) < this.cand.top - 1.8
    p.x = x
    p.z = z
    this.yaw = yaw
    if (!ok) return false
    const h = Object.assign(this.hold, this.cand), hip = this.suit.pelvis0, e = clipEnd('drop', _d)
    this.yaw = Math.atan2(-h.nx, -h.nz)
    this.go('drop', this.at(h, _t, h.top - GRIP * hip), clipDur('drop') / 1.3, 'hang', true)
    // (played facing out, it ends turned round to the wall: held so that its end is where you'll hang)
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw)
    this.anchorAt.set(_t.x - (e.x * c + e.z * sn) * hip, _t.y, _t.z - (-e.x * sn + e.z * c) * hip)
    this.stillC = true
    return true
  }

  // Space with A, D or W, hanging: a leap to the next hold that way (along, or an edge over you), if there's one
  private leap(w: WalkWorld, input: WalkInput) {
    const p = this.pos, h = this.hold, hip = this.suit.pelvis0, hands = p.y + GRIP * hip, x = p.x, z = p.z
    const side = Math.abs(input.right) > 0.3 ? Math.sign(input.right) : 0, rx = h.nz * side, rz = -h.nx * side
    // (looked for from out from the wall, 1.5 m that way)
    p.x += h.nx * 0.45 + rx * 1.5
    p.z += h.nz * 0.45 + rz * 1.5
    const edge = side ? this.find(w, 'edge', hands - 1, hands + 0.9) : this.find(w, 'edge', hands + 0.3, hands + 1.7)
    const ok = edge || (side && this.find(w, 'face', hands))
    p.x = x
    p.z = z
    const c = this.cand
    if (!ok || (side && Math.abs((c.x - h.x) * rx + (c.z - h.z) * rz) < 0.7)) return false
    const y = edge ? c.top - GRIP * hip : Math.min(p.y, c.top - GRIP * hip)
    Object.assign(h, c)
    this.go(side ? (side > 0 ? 'hop_r' : 'hop_l') : 'leap', this.at(h, _t, y), side ? 0.85 : 0.75, 'hang', false, 0.12)
    return true
  }

  // take hold of this.cand: an edge (hands on it) or a face (where you are on it), over a fifth of a second
  private grab() {
    const h = Object.assign(this.hold, this.cand), p = this.pos, hip = this.suit.pelvis0
    const edge = p.y + GRIP * hip > h.top - 0.3
    const y = edge ? h.top - GRIP * hip : p.y
    this.runT = 0
    this.vel.set(0, 0, 0)
    this.yaw = Math.atan2(h.nx, h.nz)
    this.go(h.free ? 'hang' : 'brace', this.at(h, _t, y), 0.2, 'hang', false)
    return true
  }

  // where you hang from h (its point now), your feet at y
  private at(h: Hold, out: THREE.Vector3, y: number) {
    const o = (h.free ? -0.07 : BRACE) * this.suit.pelvis0
    return out.set(h.x + h.nx * o, y, h.z + h.nz * o)
  }

  // a move: to `to` over `dur` s (an arc of `arc` m over the line), its clip played through, then hanging or walking.
  // Anchored, the clip moves the body from where you are now.
  private go(act: string, to: THREE.Vector3, dur: number, then: 'walk' | 'hang', anchored: boolean, arc = 0) {
    const m = this.mv
    m.from.copy(this.pos)
    m.to.copy(to)
    m.t = 0
    m.dur = dur
    m.rate = clipDur(act) / dur
    m.arc = Math.max(0, arc)
    m.then = then
    m.go = 0
    this.mode = 'move'
    this.act = act
    this.actT = 0
    this.anchored = anchored
    this.anchorAt.copy(this.pos)
    this.lagY = 0
  }

  // hanging, or in a move
  private holding(input: WalkInput, dt: number, w: WalkWorld) {
    const p = this.pos, h = this.hold, hip = this.suit.pelvis0
    this.grounded = false
    this.lagY = 0
    this.vel.set(0, 0, 0)
    if (this.mode === 'move') {
      const m = this.mv
      m.t += dt
      const u = Math.min(1, m.t / m.dur), e = u * u * (3 - 2 * u)
      p.lerpVectors(m.from, m.to, m.arc ? u : e)
      p.y += m.arc * Math.sin(Math.PI * u)
      this.actT += dt * m.rate
      // (dropping to hang, the camera comes round with you to the wall)
      if (this.act === 'drop') {
        const want = Math.atan2(h.nx, h.nz)
        this.camYaw += Math.atan2(Math.sin(want - this.camYaw), Math.cos(want - this.camYaw)) * ease(dt, 3)
      }
      if (u >= 1) {
        if (m.then === 'hang') (this.mode = 'hang'), (this.act = h.free ? 'hang' : 'brace'), (this.yaw = Math.atan2(h.nx, h.nz))
        else {
          this.mode = 'walk'
          this.act = ''
          this.vel.set(-Math.sin(this.yaw) * m.go, 0, -Math.cos(this.yaw) * m.go)
        }
        this.anchored = false
        this.actT = 0
      }
      input.jump = false
      return this.show(dt, w, input)
    }
    this.yaw = Math.atan2(h.nx, h.nz)
    const hands = p.y + GRIP * hip, top = hands > h.top - 0.03
    if (!input.slow) this.stillC = false
    if (input.jump && (Math.abs(input.right) > 0.3 || input.fwd > 0.3) && this.leap(w, input)) {
      input.jump = false
      return this.show(dt, w, input)
    }
    if ((input.slow && !this.stillC) || input.jump) {
      // C lets go; Space jumps off it, away
      const off = input.jump
      input.jump = false
      this.mode = 'walk'
      this.act = ''
      this.air = COYOTE
      this.cool = 0.5
      this.vel.set(h.nx * (off ? 3.6 : 0.8), off ? 4.4 : 0, h.nz * (off ? 3.6 : 0.8))
      if (off) this.yaw += Math.PI
      return this.show(dt, w, input)
    }
    // A/D: along it, round a ring, to a box's corner, not through a doorway
    const side = THREE.MathUtils.clamp(input.right, -1, 1), up = input.fwd
    let name = h.free ? 'hang' : 'brace'
    if (Math.abs(side) > 0.1) {
      const v = 0.6 * side, rx = h.nz, rz = -h.nx, t = Object.assign(this.tmp, h)
      place(t, p.x + rx * v * dt, p.z + rz * v * dt)
      if (!t.ring || inWall(t.ring, t.x, hands - 1.2, t.z, 0.05)) {
        Object.assign(h, t)
        this.at(h, p, p.y)
        name += side > 0 ? '_r' : '_l'
        this.actT += (dt * Math.abs(v)) / Math.max(0.05, (Suit.moves?.clips[name]?.speed ?? 0.4) * hip)
      }
    } else this.actT += dt
    if (name !== this.act) (this.act = name), (this.actT = 0)
    if (up > 0.3) {
      // W: over the top onto what's there; up to a rim over you; or a hop up the wall (on to the next one up it)
      const ty = top ? this.standOn(w, h) : NaN, rim = top || h.free ? false : this.rimOver(w, hands)
      if (Number.isFinite(ty)) {
        const c = Math.cos(this.yaw), sn = Math.sin(this.yaw), e = clipEnd('climb', _d), o = h.free ? (BRACE + 0.07) * hip : 0
        // (the climb starts from a braced hang: from a free one, the body's put out from the wall first)
        _t.set(p.x + h.nx * o + (e.x * c + e.z * sn) * hip, ty, p.z + h.nz * o + (-e.x * sn + e.z * c) * hip)
        this.go('climb', _t, clipDur('climb'), 'walk', true)
        this.anchorAt.set(p.x + h.nx * o, p.y, p.z + h.nz * o)
      } else if (rim) {
        Object.assign(h, this.cand)
        this.go('hop_up', this.at(h, _t, h.top - GRIP * hip), clipDur('hop_up') / 1.8, 'hang', true)
      } else if (!h.free) {
        // (a wall that goes on up from this one's top, a tower's next band: on to it)
        if (h.ring && p.y + (GRIP + 0.74) * hip > h.top && w.rings)
          for (const r of w.rings)
            if (r !== h.ring && r.x === h.ring.x && r.z === h.ring.z && (r.y0 ?? -1e9) <= h.top + 0.1 && (r.y0 ?? -1e9) > h.top - 0.5 && (r.top ?? 0) > h.top && Math.abs(r.r + r.w - h.r) < 0.6) {
              h.ring = r
              h.r = r.r + r.w
              h.top = r.top ?? 0
              h.lo = r.y0 ?? -1e9
              break
            }
        const y = Math.min(p.y + 0.74 * hip, h.top - GRIP * hip)
        if (y > p.y + 0.1) this.go('hop_up', this.at(h, _t, y), clipDur('hop_up') / 1.8, 'hang', true)
      }
    } else if (up < -0.3) {
      // S: down a hop; from under an overhang, down onto the wall under it; near the ground, let go
      const y = p.y - 0.83 * hip, g = this.groundAt(p.x, p.y, p.z, w)
      if (h.free && y > g + 0.3 && this.find(w, 'face', y + 2.15 * hip)) {
        Object.assign(h, this.cand)
        this.go('hop_down', this.at(h, _t, y), clipDur('hop_down') / 1.5, 'hang', true)
      } else if (h.free || y < g + 0.3 || y < h.lo - 0.5) {
        this.mode = 'walk'
        this.act = ''
        this.cool = 0.5
        this.vel.set(h.nx * 0.5, 0, h.nz * 0.5)
      } else this.go('hop_down', this.at(h, _t, y), clipDur('hop_down') / 1.5, 'hang', true)
    }
    return this.show(dt, w, input)
  }

  // something to take hold of in front of you (into this.cand, nearest first): an 'edge', its top between a and b; a
  // 'face', a wall at hands' height a; something 'low' to vault, its top between a and b
  private find(w: WalkWorld, kind: 'edge' | 'face' | 'low', a: number, b = a) {
    const t = this.tmp
    this.best = Infinity
    t.lvl = null
    if (w.rings)
      for (const r of w.rings) {
        if (r.top === undefined) continue
        t.round = true
        t.cx = r.x
        t.cz = r.z
        t.r = r.r + r.w
        t.ring = r
        t.top = r.top
        t.lo = r.y0 ?? -1e9
        t.free = false
        this.test(w, kind, a, b)
      }
    t.ring = null
    for (const bx of w.boxes) {
      if (bx.on && !bx.on()) continue
      t.round = false
      t.x0 = bx.x0
      t.x1 = bx.x1
      t.z0 = bx.z0
      t.z1 = bx.z1
      t.top = bx.y1
      t.lo = bx.y0
      t.free = false
      this.test(w, kind, a, b)
    }
    if (kind === 'edge' && w.levels)
      for (const l of w.levels) {
        if (l.bounce) continue
        t.round = !!l.r
        t.cx = l.cx
        t.cz = l.cz
        t.r = l.r ?? 0
        t.x0 = l.x0
        t.x1 = l.x1
        t.z0 = l.z0
        t.z1 = l.z1
        t.top = t.lo = l.y
        t.free = true
        t.lvl = l
        this.test(w, kind, a, b)
      }
    return this.best < Infinity
  }
  private test(w: WalkWorld, kind: 'edge' | 'face' | 'low', a: number, b: number) {
    const t = this.tmp, p = this.pos
    place(t, p.x, p.z)
    // (outside it; a rim, under it too: a roof's eave over you)
    if (t.d < (t.lvl ? -0.6 : 0.05) || t.d > R + (kind === 'edge' ? 0.55 : 0.3) || t.d >= this.best) return
    if (t.nx * Math.sin(this.yaw) + t.nz * Math.cos(this.yaw) < 0.45) return // (in front of you)
    if (kind !== 'low' && t.ring && t.nx * (p.x - t.cx) + t.nz * (p.z - t.cz) < 0) return // (a ring's inside: to vault out over only)
    if (kind === 'face') {
      if (t.lo > a - 1.5 || t.top < a - 0.3 || t.top - t.lo < 2) return
    } else if (t.top < a || t.top > b) return
    if (t.ring && !inWall(t.ring, t.x, Math.min(t.top, a) - 0.4, t.z, 0.05)) return // (a doorway)
    if (kind === 'edge' && this.covered(w, t)) return
    this.best = t.d
    Object.assign(this.cand, t)
  }
  // is there something over an edge (a roof over a wall's top), so there's no hold on it?
  private covered(w: WalkWorld, t: Hold) {
    const x = t.x - t.nx * 0.35, z = t.z - t.nz * 0.35
    if (w.levels)
      for (const l of w.levels) {
        if (l === t.lvl) continue
        const y = levelAt(l, x, z)
        if (y > t.top + 0.1 && y < t.top + 1.8) return true
      }
    if (w.ceils)
      for (const c of w.ceils) {
        const y = levelAt(c, x, z)
        if (y > t.top && y < t.top + 1.8) return true
      }
    return false
  }
  // the height of what's over the edge to climb onto (NaN if nothing, or no room)
  private standOn(w: WalkWorld, h: Hold) {
    const x = h.x - h.nx * 0.4, z = h.z - h.nz * 0.4, y = this.groundAt(x, h.top + 0.6, z, w)
    if (!(y > h.top - 1.2 && y < h.top + 1.0)) return NaN
    if (w.ceils) for (const c of w.ceils) if (levelAt(c, x, z) < y + 1.9 && levelAt(c, x, z) > y) return NaN
    return y
  }
  // a rim over you, out from the wall (a roof's eave, a gallery), that a hop up would take hold of: into this.cand
  private rimOver(w: WalkWorld, hands: number) {
    const p = this.pos, h = this.hold
    if (!w.levels) return false
    let best = Infinity
    const t = this.tmp
    for (const l of w.levels) {
      if (l.bounce || l.y < hands - 0.2 || l.y > hands + 0.8) continue
      t.round = !!l.r
      t.cx = l.cx
      t.cz = l.cz
      t.r = l.r ?? 0
      t.x0 = l.x0
      t.x1 = l.x1
      t.z0 = l.z0
      t.z1 = l.z1
      t.ring = null
      t.lvl = l
      t.top = t.lo = l.y
      t.free = true
      place(t, p.x + h.nx * 0.8, p.z + h.nz * 0.8) // (from out past you)
      const out = (t.x - h.x) * h.nx + (t.z - h.z) * h.nz
      if (t.d > 0.05 && out > -0.1 && out < 0.9 && Math.hypot(t.x - p.x, t.z - p.z) < 1 && l.y < best) (best = l.y), Object.assign(this.cand, t)
    }
    return best < Infinity
  }

  private push(b: Box) {
    const r = R * this.size
    const p = this.pos
    if (b.on && !b.on()) return
    // (where box tops are ground: within a step of its top, coming down on it, you're stood on it, not shoved off)
    if (p.y + 1.8 * this.size < b.y0 || p.y > b.y1 - (this.world?.climb ? 0.4 : 0)) return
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
      // (clear of the beams under a ceiling; over it, on a roof, it's open air)
      if (w.ceils)
        for (const c of w.ceils) {
          const cy = levelAt(c, x, z)
          if (y > cy - 0.45 && y < cy + 0.6) return true
        }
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
