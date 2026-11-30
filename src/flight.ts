import * as THREE from 'three'
import type { Ship } from './ship'

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _m = new THREE.Matrix4()
const UP = new THREE.Vector3(0, 1, 0)

export const CRUISE = 85
export const BOOST = 260

// Turn the ship toward its target spin rates, then move it. `assist` pulls the velocity onto the nose (arcade flight).
export function integrate(ship: Ship, target: THREE.Vector3, speed: number, dt: number) {
  ship.spin.lerp(target, 1 - Math.exp(-dt * 4))
  _q.setFromEuler(_e.set(ship.spin.x * dt, ship.spin.y * dt, ship.spin.z * dt, 'YXZ'))
  ship.quaternion.multiply(_q).normalize()
  const fwd = _v.set(0, 0, -1).applyQuaternion(ship.quaternion)
  ship.velocity.lerp(fwd.multiplyScalar(speed), 1 - Math.exp(-dt * 1.6))
  ship.position.addScaledVector(ship.velocity, dt)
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

// Keep clear of a sphere (the planet, the moon): if inside the margin, aim outward.
export function avoid(ship: Ship, center: THREE.Vector3, radius: number) {
  const d = ship.position.distanceTo(center)
  if (d < radius) ship.position.sub(center).setLength(radius).add(center)
}

// The tour the autopilot flies when you're not: belt, the day side, a skim over the clouds, the moon, the night side,
// and back round toward the sunrise.
export function tour(sun: THREE.Vector3, moon: THREE.Vector3) {
  const S = sun.clone()
  const T = new THREE.Vector3().crossVectors(S, UP).normalize()
  const U = new THREE.Vector3().crossVectors(T, S).normalize()
  const at = (s: number, t: number, u: number) => S.clone().multiplyScalar(s).addScaledVector(T, t).addScaledVector(U, u)
  return [
    at(150, 1350, 40), // in the belt, the planet half lit
    at(700, 900, 260), // swinging to the day side
    at(980, -150, 300), // sun at your back: the full disc, the glint on the sea
    at(420, -620, 120), // dropping toward the clouds
    at(-60, -700, 60), // skimming the terminator
    moon.clone().add(at(200, -260, 160)), // past the moon
    at(-1100, -500, 300), // out over the night side: the cities
    at(-1500, 60, 640), // behind the planet, just off its shadow's edge...
    at(-450, 120, 700), // ...flying sunward: the sun comes up over the rim
    at(200, 900, 420), // back toward the belt
  ]
}

// The camera: chase, or (in the tour) a run of shots that cut every few seconds.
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

  update(ship: Ship, dt: number, boost: number) {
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
      // a fixed point the ship will pass close by; the camera stays put and turns to follow
      if (Number.isNaN(this.anchor.x)) {
        const fwd = _w.set(0, 0, -1).applyQuaternion(q)
        this.anchor.copy(ship.position).addScaledVector(fwd, ship.velocity.length() * 1.5).add(_v.set(7, 2.5, 0).applyQuaternion(q))
      }
      cam.position.copy(this.anchor)
      this.up.lerp(UP, k).normalize()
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
