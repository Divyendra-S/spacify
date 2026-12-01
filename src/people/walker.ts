import * as THREE from 'three'
import type { Box, Cistern, Disc } from '../base/cistern'
import { Suit } from './suit'

// You, on foot, in the base's frame (x east, y up, z south; feet at `pos`).
//
// It plays like an FPP game (Outlier's controller): the body goes where you push it, now, and stops when you let go.
// Vesk shows in the jump and the gait, not in sluggish controls: Space throws you two metres up and you hang there for
// three seconds, and past a Froude number v²/(gL) of 0.5 (0.85 m/s here, PLAN.md §5.4) the view takes the long bouncing
// stride of the Apollo lope.

export const LEG = 0.9
const R = 0.33 // body radius for collisions
const STEP = 0.7 // highest step you take without a hop
const EYE = 1.62

export type WalkInput = { fwd: number; right: number; fast: boolean; slow: boolean; jump: boolean; look: THREE.Vector2 } // look: radians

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
}

const _f = new THREE.Vector3()
const _r = new THREE.Vector3()
const _m = new THREE.Matrix4()
const UP = new THREE.Vector3(0, 1, 0)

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
  private phase = 0
  private stride = 0 // distance walked, for the bob and footsteps
  private bob = 0 // how much the head bobs (eases to 1 while walking)
  private dip = 0 // m the eye sinks on landing, easing back
  private ground = 0
  firstPerson = true
  onStep: (strength: number) => void = () => {}
  onLand: (speed: number) => void = () => {}
  onJump: () => void = () => {}

  place(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p)
    this.vel.set(0, 0, 0)
    this.yaw = this.camYaw = yaw
    this.grounded = false
  }

  groundAt(x: number, y: number, z: number, w: WalkWorld) {
    let best = -Infinity
    for (const f of w.cistern.floors) {
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue
      const fy = f.y()
      if (fy <= y + STEP && fy > best) best = fy
    }
    let open = y > -20
    for (const h of w.cistern.holes) if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1) open = false
    if (open) {
      const t = w.groundY(x, y, z)
      if (t <= y + STEP && t > best) best = t
    }
    return best
  }

  update(input: WalkInput, dt: number, w: WalkWorld) {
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
    const speed = input.slow ? 1.1 : input.fast ? (inside ? 4.2 : 6.0) : inside ? 2.3 : 2.8
    const wx = (fwd.x * ix + right.x * iz) * speed, wz = (fwd.z * ix + right.z * iz) * speed
    // boots grip; in the air you can still steer a little (the suit's thrusters, say)
    const acc = this.grounded ? (len > 0 ? 14 : 11) : 2.5
    let dx = wx - this.vel.x, dz = wz - this.vel.z
    const dl = Math.hypot(dx, dz), lim = acc * dt
    if (dl > lim) (dx *= lim / dl), (dz *= lim / dl)
    this.vel.x += dx
    this.vel.z += dz
    const vh = Math.hypot(this.vel.x, this.vel.z)
    this.froude = (vh * vh) / (g * LEG)

    if (this.grounded && input.jump) {
      this.vel.y = inside ? 2.0 : 2.7 // inside: 1.2 m (the hab's ceiling); outside: 2.2 m up, 3.3 s in the air
      this.grounded = false
      this.onJump()
    }
    input.jump = false
    this.vel.y -= g * dt
    this.pos.addScaledVector(this.vel, dt)

    // walls and discs (in plan view, if they overlap you vertically)
    const p = this.pos
    for (const b of w.cistern.walls) this.push(b)
    for (const c of w.cistern.discs) this.disc(c)
    for (const c of w.extra) this.disc(c)
    for (const b of w.boxes) this.push(b)
    for (const c of w.more) this.disc(c)
    for (let i = 0; i < w.rocks.count; i++) this.disc(w.rocks.discs[i])
    if (w.ring) this.wall(w.ring)

    // the ground: stick to it walking downhill, land on it falling
    const gy = this.groundAt(p.x, p.y, p.z, w)
    this.ground = gy
    const wasAir = !this.grounded
    if (p.y <= gy || (this.grounded && p.y - gy < 0.35 && this.vel.y <= 0)) {
      if (p.y < gy - 0.01 || this.vel.y <= 0) {
        if (wasAir && this.vel.y < -0.8) {
          this.dip = Math.min(0.28, -this.vel.y * 0.07)
          this.onLand(-this.vel.y)
        }
        p.y = gy
        if (this.vel.y < 0) this.vel.y = 0
        this.grounded = true
      }
    } else this.grounded = false

    // the body turns to where you look in first person, to where you go in third
    if (this.firstPerson) this.yaw = this.camYaw
    else if (vh > 0.15) {
      const want = Math.atan2(-this.vel.x, -this.vel.z)
      let d = want - this.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      this.yaw += d * (1 - Math.exp(-dt * 8))
    }
    const lope = this.froude > 0.5 && !inside
    this.gait = vh < 0.08 ? 'stand' : input.fast && vh > 3 ? 'sprint' : lope ? 'lope' : 'walk'
    // strides: long and slow on Vesk; a footstep at each half cycle
    const strideLen = lope ? 2.4 : 1.4
    if (this.grounded) {
      const before = Math.floor(this.stride / strideLen)
      this.stride += vh * dt
      if (Math.floor(this.stride / strideLen) !== before && vh > 0.3) this.onStep(Math.min(1, vh / 4))
    }
    this.bob += ((this.grounded && vh > 0.3 ? 1 : 0) - this.bob) * Math.min(1, dt * 8)
    this.dip *= Math.exp(-dt * 7)
    this.exertion = THREE.MathUtils.clamp(this.exertion + (vh > 3 ? dt * 0.06 : vh > 0.5 ? dt * 0.01 : -dt * 0.05), 0, 1)
    this.phase = (this.phase + (vh * dt) / (lope ? 2.2 : 1.3)) % 1
    const air = THREE.MathUtils.clamp((p.y - gy) / 0.25, 0, 1)
    this.suit.pose(this.phase, this.gait === 'stand' ? 0 : lope || this.gait === 'sprint' ? 2 : 1, Math.min(vh / 0.9, 1), air, lope ? 0.18 : vh * 0.05)
    this.suit.group.position.copy(p)
    this.suit.group.rotation.set(0, this.yaw, 0)
    this.suit.group.visible = !this.firstPerson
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

  // The camera, in the base's frame: over your shoulder, or through your visor.
  camera(pos: THREE.Vector3, quat: THREE.Quaternion) {
    const F = _f.set(-Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), -Math.cos(this.camYaw) * Math.cos(this.camPitch))
    const L = this.froude > 0.5 ? 2.4 : 1.4
    const bob = (Math.abs(Math.sin((this.stride / L) * Math.PI)) - 0.5) * (this.froude > 0.5 ? 0.11 : 0.05) * this.bob
    if (this.firstPerson) pos.copy(this.pos).setY(this.pos.y + EYE + bob - this.dip).addScaledVector(_r.set(F.x, 0, F.z).normalize(), 0.1)
    else {
      pos.copy(this.pos).setY(this.pos.y + 1.45).addScaledVector(F, -4.2)
      pos.y = Math.max(pos.y, this.ground + 0.35)
    }
    _r.copy(pos).add(F)
    _m.lookAt(pos, _r, UP)
    quat.setFromRotationMatrix(_m)
  }
}
