import * as THREE from 'three'
import { Builder, litMaterial } from '../render/lit'
import type { Lamps } from '../render/lamps'

// Act I's first job, laid out round the Cistern (base frame: x east, y up, z south). Built at load, hidden until the
// story needs them (AGENTS.md: nothing compiles mid-game).
//
// KESTREL: the old base's survey drone, down on the rim 2.2 km north-east. Its blinking beacon is a light decal.
// Ice: seven cores of dirty ice in the shadow of the rim, tagged on your visor by WREN (that's why they glow).
// Gates: Dr. Neis's survey line, ten markers WREN projects into your HUD, from the wreck back to the pad.

export const WRECK = new THREE.Vector3(1580, 0, -1460) // y is filled in from the ground
export const ICE_N = 7
export const GATE_N = 10
export const GATE_R = 16

export type Props = ReturnType<typeof buildProps>

export function buildProps(parent: THREE.Object3D, detail: THREE.Texture, lamps: Lamps, groundY: (x: number, y: number, z: number) => number) {
  const group = new THREE.Group()
  parent.add(group)

  // ---- the wreck: a broken drone, nose down in a skid of thrown regolith
  WRECK.y = groundY(WRECK.x, 0, WRECK.z)
  const wreck = new THREE.Group()
  wreck.position.copy(WRECK)
  wreck.position.y -= 0.35 // dug in
  wreck.rotation.set(0.12, 0.7, -0.22)
  group.add(wreck)
  const b = new Builder()
  const hull = 0xc9c4b8, dark = 0x3a3c40, burnt = 0x1c1a18, orange = 0xd8641e
  b.add(new THREE.CylinderGeometry(0.9, 1.1, 7.5, 12), hull, [0, 0.4, 0], [Math.PI / 2, 0, 0])
  b.add(new THREE.ConeGeometry(0.9, 2.2, 12), burnt, [0, 0.1, -4.6], [-Math.PI / 2 - 0.25, 0, 0])
  b.add(new THREE.BoxGeometry(5.2, 0.12, 1.6), hull, [-3.1, 0.6, 0.8], [0, 0.1, 0.12])
  b.add(new THREE.BoxGeometry(2.6, 0.12, 1.5), hull, [2.4, 0.2, 1.1], [0.5, -0.4, -0.7]) // the broken wing
  b.add(new THREE.BoxGeometry(0.3, 0.3, 7.6), orange, [0, 1.25, 0])
  b.add(new THREE.CylinderGeometry(0.55, 0.7, 1.6, 10), dark, [0, 0.4, 4.4], [Math.PI / 2, 0, 0])
  b.add(new THREE.BoxGeometry(1.2, 0.8, 1.0), dark, [0.2, 1.4, 1.6]) // the recorder's housing
  const lit = litMaterial(detail, true, new THREE.Color(0.004, 0.004, 0.005))
  wreck.add(b.mesh(lit))
  // debris thrown along the skid, each piece lying on the ground (base frame, not the tilted hull's)
  const d = new Builder()
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39, r = 5 + ((i * 37) % 19)
    const sz = 0.2 + ((i * 13) % 7) * 0.12
    const x = WRECK.x + Math.cos(a) * r - 6, z = WRECK.z + Math.sin(a) * r * 0.6 + 8
    d.add(new THREE.BoxGeometry(sz * 2, sz * 0.4, sz * 1.4), i % 3 ? hull : dark, [x, groundY(x, 0, z) + sz * 0.1, z], [0.2 * Math.sin(i), i * 2, 0.2 * Math.cos(i)])
  }
  const debris = d.mesh(lit)
  group.add(debris)
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.2) })
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), beaconMat)
  beacon.position.set(0.2, 1.95, 1.6)
  wreck.add(beacon)
  let blink = 0
  lamps.add(wreck, new THREE.Vector3(0.2, 2.6, 1.6), new THREE.Color(1, 0.15, 0.08), 6, 14, () => blink)
  // the recorder, once you've pulled it, is gone from the housing
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.46), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.8, 2.6) }))
  core.position.set(0.2, 1.85, 2.15)
  wreck.add(core)
  wreck.visible = false
  debris.visible = false

  // ---- ice cores, in the rim's shadow round the wreck
  const iceGeo = new THREE.OctahedronGeometry(0.55, 0).scale(0.8, 1.7, 0.8)
  const ice = new THREE.InstancedMesh(iceGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 1.5, 2.4) }), ICE_N)
  const icePos: THREE.Vector3[] = []
  const _o = new THREE.Object3D()
  for (let i = 0; i < ICE_N; i++) {
    const a = i * 2.2 + 0.6, r = 45 + ((i * 53) % 110)
    const x = WRECK.x + Math.cos(a) * r, z = WRECK.z + Math.sin(a) * r
    const p = new THREE.Vector3(x, groundY(x, 0, z) + 0.7, z)
    icePos.push(p)
    _o.position.copy(p)
    _o.rotation.set(0.2 * Math.sin(i), i, 0.2 * Math.cos(i))
    _o.updateMatrix()
    ice.setMatrixAt(i, _o.matrix)
    lamps.add(group, p.clone().setY(p.y + 0.8), new THREE.Color(0.4, 0.8, 1), 1.2, 4, () => (ice.visible && !taken[i] ? 1 : 0))
  }
  const taken = new Array<boolean>(ICE_N).fill(false)
  ice.frustumCulled = false
  ice.visible = false
  group.add(ice)
  const takeIce = (i: number) => {
    taken[i] = true
    _o.position.set(0, -1e4, 0)
    _o.scale.setScalar(0)
    _o.updateMatrix()
    ice.setMatrixAt(i, _o.matrix)
    ice.instanceMatrix.needsUpdate = true
    _o.scale.setScalar(1)
  }

  // ---- the survey gates: a snaking line from the wreck back to the pad, 50-110 m up
  const gates: { pos: THREE.Vector3; normal: THREE.Vector3 }[] = []
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < GATE_N; i++) {
    const u = (i + 0.5) / GATE_N
    const x = THREE.MathUtils.lerp(WRECK.x - 120, 40, u) + Math.sin(u * Math.PI * 2.2) * 380
    const z = THREE.MathUtils.lerp(WRECK.z + 60, -60, u) + Math.cos(u * Math.PI * 1.7) * 220
    pts.push(new THREE.Vector3(x, groundY(x, 0, z) + 55 + 45 * Math.sin(u * 9), z))
  }
  const gateMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(GATE_R, 0.55, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffffff }), GATE_N)
  for (let i = 0; i < GATE_N; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(GATE_N - 1, i + 1)]
    const n = new THREE.Vector3().subVectors(next, prev).normalize()
    gates.push({ pos: pts[i], normal: n })
    _o.position.copy(pts[i])
    _o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    _o.updateMatrix()
    gateMesh.setMatrixAt(i, _o.matrix)
    gateMesh.setColorAt(i, new THREE.Color(0.5, 0.3, 0.1))
  }
  gateMesh.frustumCulled = false
  gateMesh.visible = false
  group.add(gateMesh)
  const gateCol = new THREE.Color()
  const paintGates = (next: number) => {
    for (let i = 0; i < GATE_N; i++) {
      if (i < next) gateCol.setRGB(0.25, 1.1, 0.45)
      else if (i === next) gateCol.setRGB(3.2, 1.5, 0.35)
      else if (i === next + 1) gateCol.setRGB(1.1, 0.55, 0.15)
      else gateCol.setRGB(0.45, 0.25, 0.08)
      gateMesh.setColorAt(i, gateCol)
    }
    gateMesh.instanceColor!.needsUpdate = true
  }
  paintGates(0)

  return {
    group,
    wreck,
    debris,
    core,
    ice,
    icePos,
    taken,
    takeIce,
    gates,
    gateMesh,
    paintGates,
    update(time: number) {
      blink = Math.sin(time * 4) > 0.55 ? 1 : 0
      beaconMat.color.setRGB(blink ? 6 : 0.3, blink ? 0.4 : 0.02, blink ? 0.2 : 0.01)
      ;(ice.material as THREE.MeshBasicMaterial).color.setRGB(0.55, 1.5 + 0.4 * Math.sin(time * 2), 2.4 + 0.5 * Math.sin(time * 2))
    },
  }
}
