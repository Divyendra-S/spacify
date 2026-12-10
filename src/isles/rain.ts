import * as THREE from 'three'
import { airUniforms } from '../city/air'
import { nightUniforms } from './night'

// A shower on the Isles (AGENTS.md "The Isles"): R, or the button. The sky goes over (look.ts's weather(), night.ts's
// greys), drops ring the lake (water.ts), and these streaks fall round the eye: one draw of thin quads, each a drop's
// path worked out in the vertex shader from its seed and the time, wrapped in a box that moves with you. Camera-relative
// (it's in the scene, not root), as AGENTS.md asks of anything that writes its own positions. At Frostpeak (uSnow) they
// are flakes instead, slow and wandering, always a few and many in a shower.

const N = 6000, BOX = 34

export function buildRain() {
  const seed = new Float32Array(N * 4)
  for (let i = 0; i < N * 4; i++) seed[i] = Math.random()
  const q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', q.getAttribute('position'))
  g.setIndex(q.getIndex())
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4))
  g.instanceCount = N
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { uSnow: { value: 0 }, uNow: airUniforms.uNow, uEye: airUniforms.uEye, uWind: airUniforms.uWind, uRain: nightUniforms.uRain, uNight: nightUniforms.uNight },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uNow, uRain, uSnow;
        uniform vec3 uEye;
        uniform vec4 uWind;
        attribute vec4 seed;
        varying float vA;
        varying float vX;
        void main() {
          vec3 fall = mix(vec3(uWind.x * 1.6, -11.0 - 3.0 * seed.w, uWind.y * 1.6), vec3(uWind.x * 0.5, -0.9 - 0.6 * seed.w, uWind.y * 0.5), uSnow);
          // (where it is, in a box round the eye that the drops fall through and wrap round)
          vec3 p = mod(seed.xyz * ${BOX.toFixed(1)} + fall * uNow - uEye, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
          p.xz += uSnow * 0.45 * vec2(sin(uNow * 0.8 + seed.y * 40.0), cos(uNow * 0.7 + seed.z * 40.0));
          vec3 a = (viewMatrix * vec4(p, 1.0)).xyz, b = (viewMatrix * vec4(p + fall * 0.06, 1.0)).xyz;
          vec3 side = normalize(cross(a, b - a) + vec3(1e-5)) * mix(0.005 + 0.0009 * length(a), 0.014 + 0.0009 * length(a), uSnow);
          vec3 v = mix(a, b, position.y) + side * position.x * 2.0;
          float d = length(a);
          float amt = max(uRain, uSnow * 0.45);
          vA = amt * step(seed.w, amt) * (1.0 - smoothstep(6.0 + 8.0 * uSnow, 16.0 + 8.0 * uSnow, d)) * smoothstep(0.4, 1.2, d);
          vX = position.x * 2.0;
          gl_Position = projectionMatrix * vec4(v, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight, uSnow;
        varying float vA;
        varying float vX;
        void main() {
          if (vA <= 0.0) discard;
          gl_FragColor = vec4(mix(vec3(0.8, 0.85, 0.95), vec3(0.2, 0.25, 0.4), uNight) * mix(1.0, 1.6, uSnow) * vA * (1.0 - vX * vX) * 0.85, 1.0);
        }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 9
  mesh.visible = false
  return mesh
}
