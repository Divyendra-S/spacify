import * as THREE from 'three'
import { SUN_DIR } from '../sky'
import { veskShape, type Site } from '../terrain/vesk'
import { STAMPS, TOWN } from '../base/layout'
import { START, turn } from './clock'
import { AURELIA, VESK } from './units'

// Where everything is at universe time t. The world frame is centred on Aurelia and doesn't rotate (float64 metres).
// Aurelia spins once per 26 h; Vesk moves on a circular Kepler orbit and keeps one face to Aurelia.

const Y = new THREE.Vector3(0, 1, 0)
const S = SUN_DIR
const T = new THREE.Vector3().crossVectors(S, Y).normalize()
const U = new THREE.Vector3().crossVectors(T, S).normalize()

// Vesk starts where the old diorama had it (seen from Aurelia: a crescent), on an orbit roughly over Aurelia's
// equator, prograde.
const M0 = S.clone().multiplyScalar(500).addScaledVector(T, -1450).addScaledVector(U, 420).normalize()
const N = Y.clone().addScaledVector(M0, -Y.dot(M0)).normalize()
const B = new THREE.Vector3().crossVectors(N, M0)
const OMEGA = Math.sqrt((AURELIA.GM + VESK.GM) / VESK.orbit ** 3)
export const VESK_MONTH = (2 * Math.PI) / OMEGA

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _m = new THREE.Matrix4()

export class Body {
  readonly pos = new THREE.Vector3() // centre, world frame
  readonly vel = new THREE.Vector3()
  readonly quat = new THREE.Quaternion() // body frame → world
  readonly spin = new THREE.Vector3() // angular velocity, world frame (rad/s)
  private inv = new THREE.Quaternion()
  constructor(
    readonly name: string,
    readonly radius: number,
    readonly GM: number,
  ) {}
  sync() {
    this.inv.copy(this.quat).invert()
  }
  toWorld(local: THREE.Vector3, out: THREE.Vector3) {
    return out.copy(local).applyQuaternion(this.quat).add(this.pos)
  }
  toBody(world: THREE.Vector3, out: THREE.Vector3) {
    return out.copy(world).sub(this.pos).applyQuaternion(this.inv)
  }
  dirToBody(world: THREE.Vector3, out: THREE.Vector3) {
    return out.copy(world).applyQuaternion(this.inv)
  }
  // velocity of a point fixed to the body, at world position p
  surfaceVel(p: THREE.Vector3, out: THREE.Vector3) {
    _a.copy(p).sub(this.pos)
    return out.crossVectors(this.spin, _a).add(this.vel)
  }
}

export const aurelia = new Body('Aurelia', AURELIA.radius, AURELIA.GM)
export const vesk = new Body('Vesk', VESK.radius, VESK.GM)
export const system = { aureliaSpin: 0, cloudSpin: 0 }
const BODIES = [aurelia, vesk]

export function updateSystem(t: number) {
  system.aureliaSpin = turn(t, AURELIA.day)
  system.cloudSpin = turn(t, AURELIA.day / 1.04) // the weather runs a little ahead of the ground
  aurelia.quat.setFromAxisAngle(Y, 0)
  aurelia.sync()
  const phi = OMEGA * (t - START)
  const c = Math.cos(phi), s = Math.sin(phi)
  vesk.pos.copy(M0).multiplyScalar(c).addScaledVector(B, s).multiplyScalar(VESK.orbit)
  vesk.vel.copy(M0).multiplyScalar(-s).addScaledVector(B, c).multiplyScalar(VESK.orbit * OMEGA)
  // tidally locked: body x points at Aurelia, y along the orbit's axis
  _a.copy(vesk.pos).normalize().negate()
  _b.crossVectors(_a, N)
  vesk.quat.setFromRotationMatrix(_m.makeBasis(_a, N, _b))
  vesk.spin.copy(N).multiplyScalar(OMEGA)
  vesk.sync()
}

// Gravity at world position p (both bodies; the ship's own frame is Aurelia's, which is free-falling round the sun).
export function gravity(p: THREE.Vector3, out: THREE.Vector3) {
  out.set(0, 0, 0)
  for (const b of BODIES) {
    _a.copy(b.pos).sub(p)
    const d2 = Math.max(_a.lengthSq(), 1)
    out.addScaledVector(_a, b.GM / (d2 * Math.sqrt(d2)))
  }
  return out
}

// ---- the Cistern's site
//
// Chosen at load, the way you'd choose one: on the near side (Aurelia stays put in the sky), on level ground, at local
// morning when the game starts, so the first landing has low sun and long light.

function sunElevation(b: THREE.Vector3, t: number) {
  updateSystem(t)
  return Math.asin(THREE.MathUtils.clamp(vesk.dirToBody(SUN_DIR, _a).dot(b), -1, 1))
}

export function chooseSite(): Site {
  const raw = veskShape({ radius: VESK.radius, relief: VESK.relief })
  const R = VESK.radius
  let best: THREE.Vector3 | undefined, score = -Infinity
  const b = new THREE.Vector3(), e = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3()
  const deg = THREE.MathUtils.radToDeg
  for (let lat = -40; lat <= 40; lat += 2.5)
    for (let lon = -70; lon <= 70; lon += 2.5) {
      const la = THREE.MathUtils.degToRad(lat), lo = THREE.MathUtils.degToRad(lon)
      b.set(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo))
      const el = deg(sunElevation(b, START))
      if (el < 3 || el > 16) continue
      if (sunElevation(b, START + 3600) < sunElevation(b, START)) continue // the sun must be rising
      // flat? sample a 300 m cross
      e.crossVectors(Y, b).normalize()
      n.crossVectors(b, e)
      const h0 = raw(b.x, b.y, b.z)
      let rough = 0
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]]) {
        q.copy(b).addScaledVector(e, (u * 300) / R).addScaledVector(n, (v * 300) / R).normalize()
        rough += Math.abs(raw(q.x, q.y, q.z) - h0)
      }
      const aureliaUp = deg(Math.asin(b.x)) // Aurelia sits on body +x
      const sc = -Math.abs(el - 9) * 2 - rough * 0.4 + Math.min(aureliaUp, 60) * 0.5
      if (sc > score) (score = sc), (best = b.clone())
    }
  updateSystem(START)
  b.copy(best ?? new THREE.Vector3(1, 0, 0))
  const r = raw(b.x, b.y, b.z)
  const east = new THREE.Vector3().crossVectors(Y, b).normalize()
  const south = new THREE.Vector3().crossVectors(east, b)
  // the old town's level: the mean of the natural ground over its footprint, as a height over the Cistern's
  let sum = 0
  for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
    q.copy(b).multiplyScalar(r).addScaledVector(east, TOWN.x + u * 300).addScaledVector(south, TOWN.z + v * 300).normalize()
    sum += raw(q.x, q.y, q.z)
  }
  const town = { kind: 'flat' as const, ...TOWN, h: sum / 9 - r }
  const dome = { kind: 'dome' as const, x: TOWN.x, z: TOWN.z, h: town.h } // (after the town's level: it's raised from there)
  return { origin: b.clone().multiplyScalar(r).toArray(), east: east.toArray(), up: b.toArray(), south: south.toArray(), stamps: [...STAMPS, town, dome] }
}
