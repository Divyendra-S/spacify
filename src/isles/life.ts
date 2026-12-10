import * as THREE from 'three'
import { litUniforms } from './look'
import { MAIN, MAPPED, POND, groundY, inIsle, rimAt, rng } from './shape'
import type { Glow } from './village'

// What's alive on the Isles besides the people (AGENTS.md "The Isles"): fireflies over the grass, butterflies that
// glow as if they'd kept the day's light, and white birds wheeling far out. Every one is worked out in the vertex
// shader from a seed and the time: nothing moves on the CPU.

export function buildLife(glows: Glow[]) {
  const uniforms = { ...litUniforms(), uViewH: { value: 800 } }
  const r = rng(123)

  // ---- fireflies: points, drifting and blinking
  const N = 560, pos = new Float32Array(N * 3), seed = new Float32Array(N * 4)
  for (let i = 0; i < N; i++) {
    let x = 0, z = 0
    // (most over the village, the rest over the hamlets)
    const s = i < 400 ? MAIN : MAPPED[1 + (i % (MAPPED.length - 1))]
    for (;;) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * s.r * 0.9
      x = s.x + Math.cos(a) * d
      z = s.z + Math.sin(a) * d
      if (inIsle(s, x, z, 3)) break
    }
    // (more of them round the pond)
    if (i < 90) (x = POND.x + (r() - 0.5) * 22), (z = POND.z + (r() - 0.5) * 22)
    pos.set([x, groundY(x, 0, z) + 0.3 + r() * 2.2, z], i * 3)
    seed.set([r(), r(), r(), r()], i * 4)
  }
  const fg = new THREE.BufferGeometry()
  fg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  fg.setAttribute('seed', new THREE.BufferAttribute(seed, 4))
  const flies = new THREE.Points(
    fg,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uNow, uViewH;
        attribute vec4 seed;
        varying float vB;
        void main() {
          vec3 p = position + vec3(sin(uNow * (0.3 + seed.x * 0.4) + seed.y * 20.0) * 1.4, sin(uNow * (0.5 + seed.z * 0.5) + seed.w * 9.0) * 0.4, cos(uNow * (0.25 + seed.y * 0.35) + seed.x * 17.0) * 1.4);
          vec4 v = modelViewMatrix * vec4(p, 1.0);
          float blink = pow(0.5 + 0.5 * sin(uNow * (1.2 + seed.w * 1.8) + seed.z * 30.0), 3.0);
          vB = blink * (1.0 - smoothstep(30.0, 60.0, -v.z));
          gl_PointSize = max(1.5, 0.09 * uViewH * projectionMatrix[1][1] * 0.5 / max(-v.z, 0.1));
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        varying float vB;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float a = exp(-dot(d, d) * 18.0) * vB;
          gl_FragColor = vec4(vec3(1.0, 0.88, 0.42) * a * 9.0, 1.0);
        }`,
    }),
  )
  flies.frustumCulled = false
  flies.renderOrder = 8

  // ---- butterflies and birds: two wings each, flapping (kind 0: a butterfly near the flowers, 1: a bird far out)
  const B = 34, G = 16, M = B + G
  const iA = new Float32Array(M * 4), iB = new Float32Array(M * 4)
  for (let i = 0; i < M; i++) {
    if (i < B) {
      let x = 0, z = 0
      for (;;) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 45
        x = Math.cos(a) * d
        z = Math.sin(a) * d
        if (d < rimAt(MAIN, a) - 6) break
      }
      iA.set([x, groundY(x, 0, z) + 0.8, z, 0], i * 4)
      iB.set([r(), 1.5 + r() * 3, 0.08 + r() * 0.05, r()], i * 4)
    } else {
      iA.set([(r() - 0.5) * 200, 40 + r() * 70, -60 + (r() - 0.5) * 200, 1], i * 4)
      iB.set([r(), 110 + r() * 140, 0.55 + r() * 0.3, r()], i * 4)
    }
  }
  const wings = new THREE.BufferGeometry()
  wings.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -0.5, 0, 0, -0.5, -1, 0, 0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, 0.5], 3))
  wings.setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7])
  const wg = new THREE.InstancedBufferGeometry()
  wg.setAttribute('position', wings.getAttribute('position'))
  wg.setIndex(wings.getIndex())
  wg.setAttribute('iA', new THREE.InstancedBufferAttribute(iA, 4))
  wg.setAttribute('iB', new THREE.InstancedBufferAttribute(iB, 4))
  wg.instanceCount = M
  const flyers = new THREE.Mesh(
    wg,
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uNow;
        uniform vec3 uSunTint, uSkyCol;
        attribute vec4 iA, iB; // home (xyz), kind; seed, range, size, speed
        varying vec2 vUv;
        varying float vKind;
        varying vec3 vCol;
        vec3 path(float t) {
          float s = iB.x * 40.0, R = iB.y;
          if (iA.w < 0.5) return iA.xyz + vec3(sin(t * 0.37 + s) * R, 0.5 + 0.45 * sin(t * 0.9 + s) + 0.3 * sin(t * 2.3 + s), cos(t * 0.29 + s * 1.3) * R * 0.8);
          return iA.xyz + vec3(cos(t * (0.05 + iB.w * 0.03) + s) * R, 6.0 * sin(t * 0.11 + s), sin(t * (0.05 + iB.w * 0.03) + s) * R * 0.7);
        }
        void main() {
          float t = uNow * (iA.w < 0.5 ? 0.9 + iB.w * 0.4 : 1.0);
          vec3 c = path(t), ahead = path(t + 0.05) - c;
          float yaw = atan(ahead.x, ahead.z);
          float flap = iA.w < 0.5 ? sin(uNow * (14.0 + iB.w * 6.0) + iB.x * 50.0) * 1.05 : sin(uNow * (4.0 + iB.w) + iB.x * 50.0) * 0.55 * step(0.4, fract(uNow * 0.11 + iB.x));
          vec3 p = position;
          float a = flap * sign(p.x);
          p = vec3(p.x * cos(a), abs(p.x) * sin(a), p.z);
          p *= iB.z;
          p = vec3(p.x * cos(yaw) + p.z * sin(yaw), p.y, -p.x * sin(yaw) + p.z * cos(yaw));
          vUv = vec2(abs(position.x), position.z);
          vKind = iA.w;
          vCol = iA.w < 0.5 ? vec3(1.0, 0.92, 0.7) * 5.0 : uSunTint * 2.4 + uSkyCol * 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(c + p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vKind;
        varying vec3 vCol;
        void main() {
          vec2 u = vUv;
          if (vKind < 0.5) {
            float fore = length((u - vec2(0.5, -0.15)) * vec2(1.0, 1.3)), hind = length((u - vec2(0.38, 0.25)) * vec2(1.1, 1.4));
            if (min(fore, hind) > 0.42) discard;
          } else if (u.y > 0.35 * (1.0 - u.x) + 0.05 || u.y < -0.25 * (1.0 - u.x * 0.7) - 0.05) discard;
          gl_FragColor = vec4(vCol, 1.0);
        }`,
    }),
  )
  flyers.frustumCulled = false

  // ---- halos round every lantern, lit window and the shrine's star: soft, additive, turned to the eye and drawn a
  // little toward it (so a wall behind doesn't cut them), breathing as a flame does
  const G4 = new Float32Array(glows.length * 4), C4 = new Float32Array(glows.length * 4)
  glows.forEach((g, i) => {
    G4.set([g.p.x, g.p.y, g.p.z, g.size], i * 4)
    C4.set([g.color.r, g.color.g, g.color.b, r()], i * 4)
  })
  const hq = new THREE.PlaneGeometry(2, 2), hg = new THREE.InstancedBufferGeometry()
  hg.setAttribute('position', hq.getAttribute('position'))
  hg.setIndex(hq.getIndex())
  hg.setAttribute('iG', new THREE.InstancedBufferAttribute(G4, 4))
  hg.setAttribute('iC', new THREE.InstancedBufferAttribute(C4, 4))
  hg.instanceCount = glows.length
  const halos = new THREE.Mesh(
    hg,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uNow;
        attribute vec4 iG, iC;
        varying vec2 vQ;
        varying vec3 vCol;
        void main() {
          vec4 v = modelViewMatrix * vec4(iG.xyz, 1.0);
          float d = length(v.xyz), s = iG.w * (1.0 + 0.004 * d);
          v.xyz *= max(d - s * 0.9, 0.05) / max(d, 1e-3);
          v.xy += position.xy * s;
          vQ = position.xy;
          float breathe = 0.85 + 0.15 * sin(uNow * (2.1 + iC.w) + iC.w * 30.0) * sin(uNow * 3.7 + iC.w * 11.0);
          vCol = iC.rgb * breathe * (1.0 - smoothstep(120.0, 260.0, d));
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ;
        varying vec3 vCol;
        void main() {
          float r2 = dot(vQ, vQ);
          if (r2 > 1.0) discard;
          float k = exp(-r2 * 5.0) * 0.55 + exp(-r2 * 28.0) * 0.9;
          gl_FragColor = vec4(vCol * k * (1.0 - r2), 1.0);
        }`,
    }),
  )
  halos.frustumCulled = false
  halos.renderOrder = 8

  const group = new THREE.Group()
  group.add(flies, flyers, halos)
  return { group, uniforms }
}
