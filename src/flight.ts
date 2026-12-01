import * as THREE from 'three'
import { GEAR_H, type Ship } from './ship'
import { gravity, type Body } from './space/system'

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _g = new THREE.Vector3()
const _t = new THREE.Vector3()
const _a = new THREE.Vector3()
const _u = new THREE.Vector3()
const _r = new THREE.Vector3()
const _f = new THREE.Vector3()
const _al = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _m = new THREE.Matrix4()
const UP = new THREE.Vector3(0, 1, 0)

// The camera tour (the prologue's graduation flight) is a time-lapse: the sim runs 60× fast while ships fly ~1.4 km/s
// (orbital speeds round Aurelia), which on screen is the old diorama's 85 "units"/s at a thousand times the size.
export const TOUR_WARP = 60
export const CRUISE = (85 * 1000) / TOUR_WARP // m/s, physical
// What engines can do (PLAN.md §5.2): a fusion torch at 3 g, hover jets good for 1.5 g, and a Δv budget in m/s.
export const A_MAIN = 30
export const A_HOVER = 15
export const DV_FULL = 120_000
// Trails and the dust stream show at most this speed (the real one can be kilometres a second).
export const SHOW_SPEED = 120

// ---- the tour: arcade flight, turning in real time, moving in sim time

export function integrate(ship: Ship, target: THREE.Vector3, speed: number, dtTurn: number, dtMove: number) {
  ship.spin.lerp(target, 1 - Math.exp(-dtTurn * 4))
  _q.setFromEuler(_e.set(ship.spin.x * dtTurn, ship.spin.y * dtTurn, ship.spin.z * dtTurn, 'YXZ'))
  ship.quaternion.multiply(_q).normalize()
  const fwd = _v.set(0, 0, -1).applyQuaternion(ship.quaternion)
  ship.velocity.lerp(fwd.multiplyScalar(speed), 1 - Math.exp(-dtTurn * 1.6))
  ship.position.addScaledVector(ship.velocity, dtMove)
}

// The spin that turns the nose toward a point and banks into the turn, like a plane.
export function steerToward(ship: Ship, point: THREE.Vector3, out: THREE.Vector3, gain = 2.2) {
  const local = _v.copy(point).sub(ship.position).applyQuaternion(_q.copy(ship.quaternion).invert())
  if (local.lengthSq() < 1e-6) return out.set(0, 0, 0)
  local.normalize()
  const yaw = Math.atan2(-local.x, -local.z)
  const pitch = Math.atan2(local.y, Math.hypot(local.x, local.z))
  const right = _w.set(1, 0, 0).applyQuaternion(ship.quaternion)
  const bank = Math.asin(THREE.MathUtils.clamp(right.dot(UP), -1, 1))
  const wantBank = THREE.MathUtils.clamp(yaw * 1.6, -1.1, 1.1)
  return out.set(
    THREE.MathUtils.clamp(pitch * gain, -0.8, 0.8),
    THREE.MathUtils.clamp(yaw * gain, -0.8, 0.8),
    THREE.MathUtils.clamp((wantBank - bank) * 2.2, -1.6, 1.6),
  )
}

// Keep clear of a sphere: if inside, push out to its surface.
export function avoid(ship: Ship, center: THREE.Vector3, radius: number) {
  const d = ship.position.distanceTo(center)
  if (d < radius) ship.position.sub(center).setLength(radius).add(center)
}

// The tour's route round Aurelia (radius 600 km): the belt, the day side, a skim over the clouds, the night side, and
// back round toward the sunrise. In units of 1 km.
export function tour(sun: THREE.Vector3) {
  const S = sun.clone()
  const T = new THREE.Vector3().crossVectors(S, UP).normalize()
  const U = new THREE.Vector3().crossVectors(T, S).normalize()
  const at = (s: number, t: number, u: number) => S.clone().multiplyScalar(s).addScaledVector(T, t).addScaledVector(U, u).multiplyScalar(1000)
  return [
    at(150, 1350, 40), // in the Shoals, the planet half lit
    at(700, 900, 260), // swinging to the day side
    at(980, -150, 300), // sun at your back: the full disc, the glint on the sea
    at(420, -620, 120), // dropping toward the clouds
    at(-60, -700, 60), // skimming the terminator
    at(-700, -760, 160), // round onto the night side
    at(-1100, -500, 300), // out over the cities
    at(-1500, 60, 640), // behind the planet, just off its shadow's edge...
    at(-450, 120, 700), // ...flying sunward: the sun comes up over the rim
    at(200, 900, 420), // back toward the Shoals
  ]
}

// ---- piloting: the hero's ship once you have it

export type Mode = 'tour' | 'flight' | 'hover' | 'landed' | 'auto'

export type Input = {
  spin: THREE.Vector3 // wanted pitch, yaw, roll rates (flight)
  fwd: number // -1..1 (hover: forward/back)
  right: number // -1..1 (hover: strafe)
  up: number // -1..1 (hover: climb/descend)
  yaw: number // -1..1 (hover: turn)
  fast: boolean
}

// The body you can land on, and its ground.
export type Ground = { body: Body; radiusAt: (x: number, y: number, z: number) => number }

export class Pilot {
  mode: Mode = 'tour'
  setSpeed = CRUISE
  dv = DV_FULL
  thrust = new THREE.Vector3() // engines' acceleration this frame (world), for the HUD and the flames
  alt = Infinity // gear above the ground (m), when near the ground body
  vRel = new THREE.Vector3() // velocity relative to the ground body's surface
  readonly landedPos = new THREE.Vector3() // body frame
  readonly landedQuat = new THREE.Quaternion() // body frame
  target: (() => THREE.Vector3) | undefined // autopilot: hold point, world
  // autopilot to a point in space (not over the ground): its velocity, and on arrival hold station in flight mode
  targetVel: ((out: THREE.Vector3) => THREE.Vector3) | undefined
  // a local frame that overrides the ground body's when you're near it (the Glint, riding round with the Shoals)
  local: ((p: THREE.Vector3, out: THREE.Vector3) => boolean) | undefined
  boost = 0 // 0..1, the afterburner (Shift in flight)
  private waypoint: THREE.Vector3 | undefined
  onEvent: (kind: 'landed' | 'hard' | 'impact' | 'arrived' | 'liftoff', speed: number) => void = () => {}

  constructor(
    readonly ship: Ship,
    readonly ground: Ground,
    readonly avoidBody: Body, // Aurelia: no landing there yet (M4), so the autopilot routes round it
    readonly avoidRadius: number,
  ) {}

  private altitude(p: THREE.Vector3) {
    const b = this.ground.body
    b.toBody(p, _al)
    const d = _al.length()
    return d - this.ground.radiusAt(_al.x / d, _al.y / d, _al.z / d) - GEAR_H
  }

  // Ground normal (world) under world position p, from the height function.
  normalAt(p: THREE.Vector3, out: THREE.Vector3) {
    const b = this.ground.body
    b.toBody(p, _r).normalize()
    const e = _u.crossVectors(Math.abs(_r.y) < 0.9 ? UP : _w.set(1, 0, 0), _r).normalize()
    const n = _f.crossVectors(_r, e)
    const R = this.ground.radiusAt(_r.x, _r.y, _r.z)
    const h = 1.5 / R
    const at = (a: number, c: number) => {
      _t.copy(_r).addScaledVector(e, a * h).addScaledVector(n, c * h).normalize()
      return this.ground.radiusAt(_t.x, _t.y, _t.z)
    }
    const dx = (at(1, 0) - at(-1, 0)) / 3, dz = (at(0, 1) - at(0, -1)) / 3
    out.copy(_r).addScaledVector(e, -dx).addScaledVector(n, -dz).normalize()
    return out.applyQuaternion(b.quat)
  }

  update(input: Input, dtReal: number, dtSim: number) {
    const ship = this.ship
    this.thrust.set(0, 0, 0)
    if (this.mode === 'landed') return this.sitLanded(input)
    if (this.mode === 'flight') this.flight(input, dtReal, dtSim)
    else if (this.mode === 'hover') this.hover(input, dtReal, dtSim)
    else if (this.mode === 'auto') this.auto(dtReal, dtSim)
    // never inside Aurelia (landing there is M4)
    avoid(ship, this.avoidBody.pos, this.avoidRadius)
    this.alt = this.altitude(ship.position)
    this.nearVelocity(_v) // the ground's frame near Vesk, the Glint's near it
    this.vRel.copy(ship.velocity).sub(_v)
  }

  // Flight assist on: the computer fires whatever it takes (within 3 g) to fly at the set speed along the nose, relative
  // to the nearest body. Gravity is real; ask too much near a big world and you'll sink.
  private flight(input: Input, dtReal: number, dtSim: number) {
    const ship = this.ship
    // the mouse turns the nose directly (a short smoothing, not a lag you can feel)
    ship.spin.lerp(input.spin, 1 - Math.exp(-dtReal * 14))
    _q.setFromEuler(_e.set(ship.spin.x * dtReal, ship.spin.y * dtReal, ship.spin.z * dtReal, 'YXZ'))
    ship.quaternion.multiply(_q).normalize()
    const fwd = _f.set(0, 0, -1).applyQuaternion(ship.quaternion)
    const ref = this.nearVelocity(_w)
    // the afterburner: three times the set speed (and 300 m/s more), at up to 7.5 g
    const speed = this.setSpeed + this.boost * (this.setSpeed * 2 + 300), aMax = A_MAIN * (1 + 1.5 * this.boost)
    const n = Math.max(1, Math.ceil(dtSim / 0.2)), h = dtSim / n
    for (let i = 0; i < n; i++) {
      gravity(ship.position, _g)
      _t.copy(ref).addScaledVector(fwd, speed).sub(ship.velocity).divideScalar(1.2).sub(_g)
      if (_t.length() > aMax) _t.setLength(aMax)
      this.burn(_t, h)
    }
    ship.throttle = Math.max(0.15, _t.dot(fwd) / A_MAIN) * 1.2 + this.boost * 0.6
    ship.belly = 0
    // touching the ground in flight mode: stop, and let the hover computer take it
    const alt = this.altitude(ship.position)
    if (alt < 0) {
      const b = this.ground.body
      _u.copy(ship.position).sub(b.pos).normalize()
      b.surfaceVel(ship.position, _v)
      const hit = _a.copy(ship.velocity).sub(_v).length()
      ship.position.addScaledVector(_u, -alt)
      ship.velocity.copy(_v)
      this.mode = 'hover'
      ship.setGear(true)
      this.onEvent('impact', hit)
    }
  }

  // The landing computer: you ask for a velocity over the ground; it tilts the ship and works the hover jets to give
  // it you, holding height when you let go. Below 25 m it won't let you come down faster than a gentle touchdown.
  private hover(input: Input, dtReal: number, dtSim: number) {
    const ship = this.ship, b = this.ground.body
    const up = _u.copy(ship.position).sub(b.pos).normalize()
    // heading: the nose, flattened onto the ground, turned by the yaw input
    const fwd = _f.set(0, 0, -1).applyQuaternion(ship.quaternion).projectOnPlane(up)
    if (fwd.lengthSq() < 1e-6) fwd.set(1, 0, 0).projectOnPlane(up)
    fwd.normalize().applyAxisAngle(up, -input.yaw * 0.9 * dtReal)
    const right = _r.crossVectors(fwd, up).normalize()
    // up and down faster the higher you are (a 1.5 km hold takes ~30 s to come down from, not three minutes)
    const alt0 = Math.max(0, this.altitude(ship.position))
    const hs = input.fast ? 120 : 32, vs = (input.fast ? 3 : 1) * THREE.MathUtils.clamp(alt0 * 0.05, 8, 50)
    const n = Math.max(1, Math.ceil(dtSim / 0.05)), h = dtSim / n
    const aH = _a
    for (let i = 0; i < n; i++) {
      gravity(ship.position, _g)
      b.surfaceVel(ship.position, _v)
      const vRel = _v.subVectors(ship.velocity, _v)
      const vUp = vRel.dot(up)
      vRel.addScaledVector(up, -vUp) // horizontal part
      _t.copy(fwd).multiplyScalar(input.fwd * hs).addScaledVector(right, input.right * hs)
      aH.subVectors(_t, vRel).divideScalar(1.4)
      const lim = _t.distanceTo(vRel) > 25 ? 12 : 5
      if (aH.length() > lim) aH.setLength(lim)
      let want = input.up * vs
      const alt = this.altitude(ship.position)
      // the flare: never faster down than you could stop at ~3 m/s² in the height left, and a gentle last few metres
      if (want <= 0) want = Math.max(want, -Math.max(0.9, Math.min(alt * 0.35, Math.sqrt(6 * Math.max(alt, 0)))))
      const aU = THREE.MathUtils.clamp((want - vUp) / 0.9, -6, 6)
      _t.copy(aH).addScaledVector(up, aU).sub(_g)
      if (_t.length() > A_HOVER) _t.setLength(A_HOVER)
      this.burn(_t, h)
      if (this.altitude(ship.position) <= 0 && this.touchdown()) return
    }
    ship.belly = Math.min(1, _t.length() / A_HOVER) * 1.3
    ship.throttle = 0.12
    // attitude: level, leaning into the acceleration like a helicopter
    _w.copy(up).addScaledVector(aH, 0.035).normalize()
    const back = _g.crossVectors(right.crossVectors(fwd, _w).normalize(), _w)
    _q.setFromRotationMatrix(_m.makeBasis(right, _w, back))
    ship.quaternion.slerp(_q, 1 - Math.exp(-dtReal * 5))
  }

  private touchdown() {
    const ship = this.ship, b = this.ground.body
    const up = _u.copy(ship.position).sub(b.pos).normalize()
    b.surfaceVel(ship.position, _v)
    const rel = _a.subVectors(ship.velocity, _v)
    const vUp = rel.dot(up)
    const vH = Math.sqrt(Math.max(0, rel.lengthSq() - vUp * vUp))
    const alt = this.altitude(ship.position)
    ship.position.addScaledVector(up, -alt)
    if (vUp < -2.6 || vH > 2.2) {
      // too hard: the gear takes it and throws you back up
      ship.velocity.copy(_v).addScaledVector(up, Math.min(-vUp * 0.3, 4))
      this.onEvent('hard', Math.hypot(vUp, vH))
      return false
    }
    // down: sit level on the ground, nose where it was
    this.normalAt(ship.position, _w)
    const fwd = _f.set(0, 0, -1).applyQuaternion(ship.quaternion).projectOnPlane(_w).normalize()
    const right = _r.crossVectors(fwd, _w).normalize()
    _q.setFromRotationMatrix(_m.makeBasis(right, _w, _g.crossVectors(right, _w)))
    b.toBody(ship.position, this.landedPos)
    this.landedQuat.copy(b.quat).invert().multiply(_q)
    this.mode = 'landed'
    this.onEvent('landed', Math.hypot(vUp, vH))
    this.sitLanded()
    return true
  }

  // Parked: fixed to the ground, moving with it. Climb (up) to lift off.
  private sitLanded(input?: Input) {
    const ship = this.ship, b = this.ground.body
    b.toWorld(this.landedPos, ship.position)
    ship.quaternion.copy(b.quat).multiply(this.landedQuat)
    b.surfaceVel(ship.position, ship.velocity)
    ship.belly = 0
    ship.throttle = 0
    this.alt = 0
    this.vRel.set(0, 0, 0)
    if (input && input.up > 0.5) {
      _u.copy(ship.position).sub(b.pos).normalize()
      ship.velocity.addScaledVector(_u, 1.5)
      ship.position.addScaledVector(_u, 0.05)
      this.mode = 'hover'
      this.onEvent('liftoff', 0)
    }
  }

  // Set down in place (a save that says we're landed).
  landAt(bodyPos: THREE.Vector3, bodyQuat: THREE.Quaternion) {
    this.landedPos.copy(bodyPos)
    this.landedQuat.copy(bodyQuat)
    this.mode = 'landed'
    this.ship.setGear(true)
    this.sitLanded()
  }

  // Autopilot: fly to the target hold point and stop there, the fast way: accelerate at up to 3 g, flip halfway, brake.
  // (Desired speed √(2·a·d) toward the target: the most you can still shed in the distance left.) Routes round Aurelia.
  private auto(dtReal: number, dtSim: number) {
    const ship = this.ship
    const n = Math.max(1, Math.ceil(dtSim / 0.2)), h = dtSim / n
    for (let i = 0; i < n; i++) {
      const goal = this.waypoint ?? this.target!()
      const r = _r.subVectors(ship.position, goal)
      const d = r.length()
      const tv = this.targetVel ? this.targetVel(_v) : this.ground.body.surfaceVel(goal, _v)
      if (this.waypoint) tv.set(0, 0, 0)
      const rel = _a.subVectors(ship.velocity, tv)
      if (this.waypoint && d < 20_000) {
        this.waypoint = undefined
        continue
      }
      if (!this.waypoint && d < (this.targetVel ? 300 : 40) && rel.length() < 3) {
        this.mode = this.targetVel ? 'flight' : 'hover'
        this.setSpeed = 0
        ship.setGear(!this.targetVel)
        this.onEvent('arrived', 0)
        return
      }
      gravity(ship.position, _g)
      const want = _t.copy(r).multiplyScalar(-Math.sqrt(2 * A_MAIN * 0.6 * d) / Math.max(d, 1e-6))
      _w.subVectors(want, rel).divideScalar(1.0).sub(_g)
      if (_w.length() > A_MAIN) _w.setLength(A_MAIN)
      this.burn(_w, h)
    }
    // nose along the thrust: flip-and-burn
    if (_w.lengthSq() > 1) {
      _f.copy(_w).normalize()
      _q.setFromRotationMatrix(_m.lookAt(_t.set(0, 0, 0), _f, Math.abs(_f.y) > 0.95 ? _u.set(1, 0, 0) : UP))
      ship.quaternion.slerp(_q, 1 - Math.exp(-dtReal * 3))
    }
    ship.throttle = Math.min(1.5, _w.length() / A_MAIN * 1.3)
    ship.belly = 0
  }

  startAuto(target: () => THREE.Vector3, targetVel?: (out: THREE.Vector3) => THREE.Vector3) {
    this.target = target
    this.targetVel = targetVel
    this.mode = 'auto'
    this.ship.setGear(false)
    // if Aurelia is in the way, go round it first
    const p = this.ship.position, goal = target()
    const c = this.avoidBody.pos
    _t.subVectors(goal, p)
    const len = _t.length()
    const s = THREE.MathUtils.clamp(_a.subVectors(c, p).dot(_t) / (len * len), 0, 1)
    const closest = _a.copy(p).addScaledVector(_t, s)
    const miss = closest.distanceTo(c)
    const clear = this.avoidRadius + 400_000
    this.waypoint = undefined
    if (miss < clear) {
      const side = _u.subVectors(closest, c)
      if (side.lengthSq() < 1) side.crossVectors(_t, UP)
      this.waypoint = new THREE.Vector3().copy(c).addScaledVector(side.normalize(), clear + 300_000)
    }
  }

  // seconds left on the autopilot's trip, roughly
  eta() {
    if (this.mode !== 'auto' || !this.target) return 0
    const goal = this.waypoint ?? this.target()
    const d = this.ship.position.distanceTo(goal)
    const v = this.ship.velocity.length()
    return Math.max(2 * Math.sqrt(d / (A_MAIN * 0.6)) - v / (A_MAIN * 0.6), d / Math.max(v, 1)) + (this.waypoint ? 600 : 0)
  }

  // the ground body's velocity if we're near it, else Aurelia's frame
  nearVelocity(out: THREE.Vector3) {
    if (this.local && this.local(this.ship.position, out)) return out
    const b = this.ground.body
    return this.ship.position.distanceTo(b.pos) < b.radius * 40 ? b.surfaceVel(this.ship.position, out) : out.set(0, 0, 0)
  }

  private burn(thrust: THREE.Vector3, h: number) {
    const ship = this.ship
    ship.velocity.addScaledVector(thrust, h).addScaledVector(_g, h)
    ship.position.addScaledVector(ship.velocity, h)
    this.dv = Math.max(0, this.dv - thrust.length() * h)
    this.thrust.copy(thrust)
  }
}

// ---- the camera: chase, or (in the tour) a run of shots that cut every few seconds

export type Shot = 'chase' | 'flyby' | 'hero' | 'wide' | 'cockpit'
export const SHOTS: Shot[] = ['chase', 'hero', 'flyby', 'wide', 'chase', 'cockpit']

export class Director {
  shot: Shot = 'chase'
  private offset = new THREE.Vector3(0, 2.4, 10.5)
  private up = new THREE.Vector3(0, 1, 0)
  private anchor = new THREE.Vector3()
  private since = 0
  private index = 0
  auto = true
  constructor(readonly camera: THREE.PerspectiveCamera) {}

  cut(shot?: Shot) {
    this.index = shot ? SHOTS.indexOf(shot) : (this.index + 1) % SHOTS.length
    this.shot = SHOTS[this.index]
    this.since = 0
    this.anchor.set(NaN, NaN, NaN)
  }

  // `speed`: how fast the ship seems to move on screen (m/s); `drag`: how far to carry the fly-by anchor along with
  // it this frame (at time-lapse speeds a fixed camera would see it for one frame).
  update(ship: Ship, dt: number, boost: number, speed: number, drag: THREE.Vector3, up?: THREE.Vector3) {
    this.since += dt
    if (this.auto && this.since > (this.shot === 'flyby' ? 4.5 : 9)) this.cut()
    const cam = this.camera
    const q = ship.quaternion
    const k = 1 - Math.exp(-dt * 5)
    let want: THREE.Vector3
    switch (this.shot) {
      case 'hero': // ahead and to the side, looking back at the ship
        want = _v.set(7, 1.2, -15).applyQuaternion(q)
        break
      case 'wide':
        want = _v.set(-34, 12, 46).applyQuaternion(q)
        break
      case 'cockpit':
        want = _v.set(0, 0.62, -0.7).applyQuaternion(q)
        break
      default:
        want = _v.set(0, 2.3 + boost * 0.3, 10.5 + boost * 3).applyQuaternion(q)
    }
    if (this.shot === 'flyby') {
      // a point the ship will pass close by; the camera stays (nearly) put and turns to follow
      if (Number.isNaN(this.anchor.x)) {
        const fwd = _w.set(0, 0, -1).applyQuaternion(q)
        this.anchor.copy(ship.position).addScaledVector(fwd, Math.min(speed, 260) * 1.5).add(_v.set(7, 2.5, 0).applyQuaternion(q))
      }
      this.anchor.add(drag)
      cam.position.copy(this.anchor)
      this.up.lerp(up ?? UP, k).normalize()
      cam.up.copy(this.up)
      cam.lookAt(ship.position)
      return
    }
    this.offset.lerp(want, this.shot === 'cockpit' ? 1 : k)
    cam.position.copy(ship.position).add(this.offset)
    const shipUp = _w.set(0, 1, 0).applyQuaternion(q)
    this.up.lerp(shipUp, this.shot === 'cockpit' ? 1 : k * 0.8).normalize()
    if (this.shot === 'cockpit') {
      cam.quaternion.copy(q)
      return
    }
    const look = this.shot === 'chase' ? _v.set(0, 1.0, -12).applyQuaternion(q).add(ship.position) : _v.copy(ship.position)
    _m.lookAt(cam.position, look, this.up)
    cam.quaternion.setFromRotationMatrix(_m)
  }
}
