import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from './glsl'

// Fine dust in a box that wraps round the camera: streaks that stretch with your speed, so you feel it.
export function dust(count = 1100, box = 260) {
  const pos = new Float32Array(count * 2 * 3), tail = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    const x = Math.random() * box, y = Math.random() * box, z = Math.random() * box
    pos.set([x, y, z, x, y, z], i * 6)
    tail[i * 2 + 1] = 1
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('tail', new THREE.BufferAttribute(tail, 1))
  const u = { box: { value: box }, origin: { value: new THREE.Vector3() }, velocity: { value: new THREE.Vector3() } }
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      attribute float tail;
      uniform float box;
      uniform vec3 origin, velocity;
      varying float vA;
      void main() {
        vec3 p = mod(position - origin, box) - box * 0.5 + origin;
        float d = length(p - origin) / (box * 0.5);
        p -= velocity * 0.025 * tail;
        vA = (1.0 - smoothstep(0.5, 1.0, d)) * smoothstep(0.03, 0.12, d) * (1.0 - tail * 0.9);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      varying float vA;
      void main() {
        gl_FragColor = vec4(vec3(0.55, 0.62, 0.75) * vA * 0.45, 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
  const lines = new THREE.LineSegments(g, m)
  lines.frustumCulled = false
  return {
    lines,
    update(camera: THREE.Camera, velocity: THREE.Vector3) {
      u.origin.value.copy(camera.position)
      u.velocity.value.copy(velocity)
    },
  }
}
