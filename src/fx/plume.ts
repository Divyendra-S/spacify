import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'

// Dust under a landing ship. In vacuum there's no air to make a cloud billow: each grain the exhaust picks up flies
// on a straight, nearly flat ballistic line, fast (Apollo footage: a thin sheet racing outward, gone when the engine
// stops). So: a radial sheet of streaks, a few degrees off the ground, moving at tens of metres a second.
//
// Every streak is computed in the vertex shader from its seed and the time; nothing per particle on the CPU.

const N = 800

export class Plume {
  readonly mesh: THREE.LineSegments
  private readonly u = {
    uCenter: { value: new THREE.Vector3() }, // ground under the ship, camera-relative
    uUp: { value: new THREE.Vector3(0, 1, 0) },
    uE: { value: new THREE.Vector3(1, 0, 0) },
    uN: { value: new THREE.Vector3(0, 0, 1) },
    uTime: { value: 0 },
    uPower: { value: 0 },
    uG: { value: 1.62 },
    uLight: { value: new THREE.Vector3(1, 1, 1) },
  }
  private t = 0

  constructor() {
    const seed = new Float32Array(N * 2 * 4), tail = new Float32Array(N * 2)
    for (let i = 0; i < N; i++) {
      const s = [Math.random() * Math.PI * 2, Math.random(), Math.random(), Math.random()]
      seed.set(s, i * 8)
      seed.set(s, i * 8 + 4)
      tail[i * 2 + 1] = 1
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
    g.setAttribute('aTail', new THREE.BufferAttribute(tail, 1))
    const m = new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        attribute vec4 aSeed; // angle, speed, launch angle, phase
        attribute float aTail;
        uniform vec3 uCenter, uUp, uE, uN;
        uniform float uTime, uPower, uG;
        varying float vA;
        void main() {
          float life = 1.6;
          float age = fract(uTime / life + aSeed.w) * life - aTail * 0.05;
          float v = mix(25.0, 90.0, aSeed.y * aSeed.y) * (0.5 + 0.5 * uPower);
          float th = mix(0.01, 0.07, aSeed.z);
          vec3 dir = uE * cos(aSeed.x) + uN * sin(aSeed.x);
          float r = 2.0 + v * cos(th) * max(age, 0.0);
          float h = max(v * sin(th) * age - 0.5 * uG * age * age, 0.0) + 0.15;
          vec3 p = uCenter + dir * r + uUp * h;
          vA = uPower * smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(life * 0.5, life, age)) * (1.0 - aTail) * smoothstep(1.0, 12.0, r);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform vec3 uLight;
        varying float vA;
        void main() {
          gl_FragColor = vec4(uLight * vec3(0.55, 0.52, 0.48) * vA * 0.35, 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    })
    this.mesh = new THREE.LineSegments(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    this.mesh.visible = false
  }

  // `ground`: the point under the ship (camera-relative); `up`: local vertical; `power`: 0..1 how much the exhaust is
  // lifting (thrust, fading with height); `light`: sun on the dust (and lamps, a little).
  update(dt: number, ground: THREE.Vector3, up: THREE.Vector3, power: number, light: number, g: number) {
    this.t = (this.t + dt) % 1000
    this.u.uTime.value = this.t
    this.u.uPower.value = power
    this.u.uCenter.value.copy(ground)
    this.u.uUp.value.copy(up)
    this.u.uE.value.set(1, 0, 0).projectOnPlane(up)
    if (this.u.uE.value.lengthSq() < 1e-4) this.u.uE.value.set(0, 0, 1).projectOnPlane(up)
    this.u.uE.value.normalize()
    this.u.uN.value.crossVectors(up, this.u.uE.value)
    this.u.uLight.value.setScalar(0.15 + light * 2.4)
    this.u.uG.value = g
    this.mesh.visible = power > 0.01
  }
}
