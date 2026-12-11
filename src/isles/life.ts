import * as THREE from 'three'
import { litUniforms } from './look'
import { MAIN, MAPPED, POND, groundY, inIsle, rimAt, rng } from './shape'
import type { Glow } from './village'

// What's alive on the Isles besides the people (AGENTS.md "The Isles"): fireflies over the grass, butterflies that
// glow as if they'd kept the day's light, and white birds wheeling far out. Every one is worked out in the vertex
// shader from a seed and the time: nothing moves on the CPU.

export function buildLife(glows: Glow[], fires: THREE.Vector3[]) {
  const fireAt = fires[0]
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
          vB = blink * (1.0 - smoothstep(30.0, 60.0, -v.z)) * smoothstep(0.6, 2.5, -v.z); // (not right at the eye: a white blot)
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
          float d = length(v.xyz), s = iG.w * 1.35 * (1.0 + 0.004 * d);
          // (drawn toward the eye by most of its size, but never more than halfway, and smaller by as much, so on
          // screen it keeps the size it has where it is: pulled in at full size, it grew into a veil over the view)
          float k = 1.0 - min(s * 0.9, d * 0.5) / max(d, 1e-3);
          v.xyz *= k;
          v.xy += position.xy * s * k;
          vQ = position.xy;
          float breathe = 0.85 + 0.15 * sin(uNow * (2.1 + iC.w) + iC.w * 30.0) * sin(uNow * 3.7 + iC.w * 11.0);
          // (and gone as you come up to it: there you're in its light, and a halo would only haze the view)
          vCol = iC.rgb * breathe * smoothstep(s, s * 3.0, d) * (1.0 - smoothstep(100.0, 200.0, d)); // (and not as far as the next region)
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ;
        varying vec3 vCol;
        void main() {
          float r2 = dot(vQ, vQ);
          if (r2 > 1.0) discard;
          // (wide and soft: a warm haze round the light, no hard point at its heart)
          float k = exp(-r2 * 3.2) * 0.42 + exp(-r2 * 11.0) * 0.3;
          gl_FragColor = vec4(vCol * k * (1.0 - r2), 1.0);
        }`,
    }),
  )
  halos.frustumCulled = false
  halos.renderOrder = 8

  // ---- lights that move: the fire's flames (kind 0: tongues, turned to the eye about the upright), and at night sky
  // lanterns let go round the village, rising and drifting off on the wind until they're out of sight (kind 1).
  // One draw; every one worked out here from its seed and the time.
  // (seven tongues to each fire: the village's first)
  const F = 7 * fires.length, LN = 32, LT = F + LN
  const lA = new Float32Array(LT * 4), lB = new Float32Array(LT * 4)
  for (let j = 0; j < F; j++) {
    const i = j % 7, at = fires[Math.floor(j / 7)], a = (i / 7) * Math.PI * 2 + r(), d = i ? 0.15 + r() * 0.25 : 0
    lA.set([at.x + Math.cos(a) * d, at.y - 0.05, at.z + Math.sin(a) * d, 0], j * 4)
    lB.set([r(), 0, i ? 0.8 + r() * 0.4 : 1.5, i ? 0.95 + r() * 0.55 : 2.0], j * 4)
  }
  for (let i = 0; i < LN; i++) {
    // (from round the fire, and from all over the village)
    let x = 0, z = 0
    if (i < 8) {
      const a = r() * Math.PI * 2, d = 2.5 + r() * 3
      ;(x = fireAt.x + Math.cos(a) * d), (z = fireAt.z + Math.sin(a) * d)
    } else
      for (;;) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 50
        ;(x = Math.cos(a) * d), (z = Math.sin(a) * d)
        if (d < rimAt(MAIN, a) - 6) break
      }
    lA.set([x, groundY(x, 0, z) + 1.2, z, 1], (F + i) * 4)
    lB.set([r(), 70 + r() * 60, 0.32 + r() * 0.08, 0.5 + r() * 0.35], (F + i) * 4)
  }
  const lq = new THREE.PlaneGeometry(2, 2), lg = new THREE.InstancedBufferGeometry()
  lg.setAttribute('position', lq.getAttribute('position'))
  lg.setIndex(lq.getIndex())
  lg.setAttribute('iA', new THREE.InstancedBufferAttribute(lA, 4))
  lg.setAttribute('iB', new THREE.InstancedBufferAttribute(lB, 4))
  lg.instanceCount = LT
  const lights = new THREE.Mesh(
    lg,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uNow, uNight;
        uniform vec4 uWind;
        attribute vec4 iA, iB; // where (xyz), kind; seed, period, size (half-width), rise (m/s) or height
        varying vec2 vQ;
        varying float vKind, vA, vSeed;
        void main() {
          vec3 c = iA.xyz;
          vec2 half_;
          vKind = iA.w;
          vSeed = iB.x;
          if (iA.w < 0.5) {
            // a tongue of flame: standing on the fire, its height breathing
            float h = iB.w * (0.85 + 0.2 * sin(uNow * 7.0 + iB.x * 40.0) * sin(uNow * 3.1 + iB.x * 9.0));
            half_ = vec2(iB.z * 0.42, h * 0.5);
            c.y += half_.y;
            vA = 1.0;
          } else {
            // a lantern: let go at night, rising, the wind taking it
            float age = mod(uNow + iB.x * iB.y, iB.y);
            float rise = age * iB.w + 0.6 * smoothstep(0.0, 4.0, age);
            vec2 wind = normalize(uWind.xy + vec2(0.001)) * age * 0.55;
            c += vec3(wind.x + sin(age * 0.4 + iB.x * 30.0) * 1.2, rise, wind.y + cos(age * 0.33 + iB.x * 20.0) * 1.2);
            vA = uNight * smoothstep(0.0, 3.0, age) * (1.0 - smoothstep(iB.y * 0.75, iB.y, age));
            half_ = vec2(iB.z * 2.4) * step(0.01, vA);
          }
          vec4 v = modelViewMatrix * vec4(c, 1.0);
          if (iA.w < 0.5 && dot(v.xyz, v.xyz) > 230.0 * 230.0) half_ = vec2(0.0); // (another region's fire)
          if (iA.w < 0.5) {
            // (turned to the eye about the upright: the view's own up, kept upright in the world)
            vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, side = normalize(cross(up, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0));
            v.xyz += side * position.x * half_.x + up * position.y * half_.y;
            // (drawn a little toward the eye, so the logs don't cut it)
            v.xyz *= max(length(v.xyz) - 0.3, 0.05) / max(length(v.xyz), 1e-3);
          } else v.xy += position.xy * half_;
          vQ = position.xy;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNow;
        uniform sampler2D uNoise;
        varying vec2 vQ;
        varying float vKind, vA, vSeed;
        void main() {
          if (vA <= 0.0) discard;
          vec2 q = vQ;
          if (vKind < 0.5) {
            // flame: a tongue narrowing up, torn by noise rising through it; white-gold at its heart, red at its edges
            float y = q.y * 0.5 + 0.5;
            vec2 nq = vec2(q.x * 0.35 + vSeed * 7.0, y * 0.55 - uNow * 0.9);
            float tn = texture2D(uNoise, nq).r, tn2 = texture2D(uNoise, nq * 2.1 + 0.3).g;
            float x = q.x + (tn - 0.5) * 0.9 * y + (tn2 - 0.5) * 0.3;
            float w = (1.0 - y) * (0.75 + 0.25 * y) * 0.95;
            float d = 1.0 - smoothstep(w * 0.35, w, abs(x));
            d *= smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.55 + 0.35 * tn, 1.0, y));
            d *= 0.55 + 0.9 * tn2;
            if (d < 0.01) discard;
            float heat = d * (1.0 - y * 0.7);
            vec3 col = mix(vec3(1.0, 0.16, 0.02), vec3(2.6, 0.9, 0.18), smoothstep(0.1, 0.5, heat));
            col = mix(col, vec3(3.6, 2.0, 0.65), smoothstep(0.55, 0.95, heat));
            gl_FragColor = vec4(col * d * 1.05, 1.0);
          } else {
            // a paper lantern: warm, brightest low where its flame is, darker at its frame; a glow round it
            // (a bag of paper: narrow at its open foot, its shoulders round, its ribs faintly dark; the flame low in it)
            vec2 u = q * 2.3;
            float w = 0.5 + 0.22 * smoothstep(-1.0, 0.5, u.y);
            float body = pow(abs(u.x) / w, 3.0) + pow(abs(u.y - 0.05) / 0.95, 3.0);
            float paper = 1.0 - smoothstep(0.75, 1.0, body);
            float rib = 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.06, abs(abs(u.x / w) - 0.45))) - 0.4 * (1.0 - smoothstep(0.0, 0.08, abs(u.y + 0.86)));
            float flame = exp(-dot(u - vec2(0.0, -0.62), u - vec2(0.0, -0.62)) * 9.0);
            float glow = exp(-dot(q, q) * 6.0) * 0.3 + exp(-dot(q, q) * 26.0) * 0.35;
            float flick = 0.85 + 0.15 * sin(uNow * 9.0 + vSeed * 60.0);
            vec3 col = vec3(2.4, 0.95, 0.3) * paper * rib * mix(1.25, 0.55, u.y * 0.5 + 0.5) + vec3(6.5, 3.4, 1.1) * flame * paper + vec3(1.0, 0.42, 0.12) * glow;
            gl_FragColor = vec4(col * vA * flick, 1.0);
          }
        }`,
    }),
  )
  lights.frustumCulled = false
  lights.renderOrder = 8

  const group = new THREE.Group()
  group.add(flies, flyers, halos, lights)
  return { group, uniforms }
}
