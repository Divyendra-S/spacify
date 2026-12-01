import * as THREE from 'three'
import { receiveShadow } from '../render/shadows'

// A person in a surface suit, built from code (a stand-in until there are rigged models; PLAN.md §9.8). Feet at the
// origin, facing -z. Animated by hand: joints are groups we turn.

const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10)

export class Suit {
  readonly group = new THREE.Group()
  private readonly body = new THREE.Group()
  private readonly hips: THREE.Group[] = []
  private readonly knees: THREE.Group[] = []
  private readonly shoulders: THREE.Group[] = []
  private readonly elbows: THREE.Group[] = []
  private readonly head = new THREE.Group()

  constructor() {
    const white = receiveShadow(new THREE.MeshStandardMaterial({ color: 0xe6e4df, roughness: 0.82, metalness: 0.02 }))
    const grey = receiveShadow(new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.6, metalness: 0.3 }))
    const dark = receiveShadow(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.7, metalness: 0.2 }))
    const orange = receiveShadow(new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6, emissive: 0xff6a1a, emissiveIntensity: 0.08 }))
    const visor = receiveShadow(new THREE.MeshPhysicalMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.08, clearcoat: 1, envMapIntensity: 2.2 }))
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 5.4) })
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat)
      m.position.set(x, y, z)
      parent.add(m)
      return m
    }
    this.group.add(this.body)
    this.body.position.y = 0.95 // hips
    // torso, pack, collar
    add(this.body, cap(0.21, 0.36), white, 0, 0.3, 0).scale.set(1.15, 1, 0.85)
    add(this.body, new THREE.BoxGeometry(0.5, 0.62, 0.26), grey, 0, 0.32, 0.27)
    add(this.body, new THREE.BoxGeometry(0.52, 0.08, 0.28), orange, 0, 0.6, 0.27)
    add(this.body, new THREE.CylinderGeometry(0.15, 0.17, 0.08, 16), grey, 0, 0.58, 0)
    add(this.body, new THREE.BoxGeometry(0.26, 0.16, 0.06), dark, 0, 0.34, -0.2) // chest controls
    // head: helmet, gold visor, two lamps
    this.head.position.set(0, 0.69, 0)
    this.body.add(this.head)
    add(this.head, new THREE.SphereGeometry(0.17, 24, 16), white)
    const v = add(this.head, new THREE.SphereGeometry(0.155, 24, 12, Math.PI * 1.1, Math.PI * 0.8, Math.PI * 0.28, Math.PI * 0.42), visor, 0, 0.0, -0.025)
    v.scale.setScalar(1.06)
    for (const x of [-0.12, 0.12]) add(this.head, new THREE.SphereGeometry(0.02, 8, 6), lamp, x, 0.1, -0.11)
    // arms
    for (const s of [-1, 1]) {
      const sh = new THREE.Group()
      sh.position.set(s * 0.29, 0.5, 0)
      this.body.add(sh)
      add(sh, cap(0.075, 0.22), white, 0, -0.16, 0)
      add(sh, new THREE.CylinderGeometry(0.08, 0.08, 0.04, 10), orange, 0, -0.06, 0)
      const el = new THREE.Group()
      el.position.y = -0.33
      sh.add(el)
      add(el, cap(0.068, 0.2), white, 0, -0.14, 0)
      add(el, new THREE.SphereGeometry(0.065, 10, 8), dark, 0, -0.31, 0)
      this.shoulders.push(sh)
      this.elbows.push(el)
    }
    // legs
    for (const s of [-1, 1]) {
      const hip = new THREE.Group()
      hip.position.set(s * 0.11, 0, 0)
      this.body.add(hip)
      add(hip, cap(0.095, 0.3), white, 0, -0.21, 0)
      const kn = new THREE.Group()
      kn.position.y = -0.44
      hip.add(kn)
      add(kn, cap(0.085, 0.3), white, 0, -0.2, 0)
      add(kn, new THREE.BoxGeometry(0.15, 0.1, 0.27), dark, 0, -0.45, -0.04)
      this.hips.push(hip)
      this.knees.push(kn)
    }
  }

  // phase: 0..1 through a stride; gait: 0 standing, 1 walking, 2 loping (a lunar skip); amount: 0..1;
  // air: 0 on the ground, 1 at the top of a hop; inside: arms closer in.
  pose(phase: number, gait: number, amount: number, air: number, lean: number) {
    const a = phase * Math.PI * 2
    const sw = Math.sin(a)
    let hipL = 0, hipR = 0, kneeL = 0, kneeR = 0, armL = 0, armR = 0, bob = 0
    if (gait === 1) {
      hipL = sw * 0.42 * amount
      hipR = -sw * 0.42 * amount
      kneeL = Math.max(0, -Math.cos(a)) * 0.7 * amount
      kneeR = Math.max(0, Math.cos(a)) * 0.7 * amount
      armL = -sw * 0.35 * amount
      armR = sw * 0.35 * amount
      bob = -Math.abs(Math.cos(a)) * 0.02 * amount
    } else if (gait === 2) {
      // a skip: one leg leads, the other trails; legs tuck a little in the air
      hipL = (0.35 + 0.2 * sw) * amount
      hipR = (-0.3 + 0.2 * sw) * amount
      kneeL = (0.25 + air * 0.25) * amount
      kneeR = (0.45 + air * 0.2) * amount
      armL = (-0.25 + 0.15 * sw) * amount
      armR = (0.1 + 0.15 * sw) * amount
    }
    this.hips[0].rotation.x = hipL
    this.hips[1].rotation.x = hipR
    this.knees[0].rotation.x = -kneeL
    this.knees[1].rotation.x = -kneeR
    this.shoulders[0].rotation.set(armL, 0, -0.18)
    this.shoulders[1].rotation.set(armR, 0, 0.18)
    this.elbows[0].rotation.x = 0.35 + Math.max(0, armL) * 0.6
    this.elbows[1].rotation.x = 0.35 + Math.max(0, armR) * 0.6
    this.body.position.y = 0.95 + bob
    this.body.rotation.x = -lean
  }
}
