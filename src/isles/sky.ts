import * as THREE from 'three'
import { K } from '../city/air'
import { LIT_GLSL, SKY_GLSL, litUniforms } from './look'
import { FAR, POND, STREAM, rng } from './shape'

// The Isles' sky (AGENTS.md "The Isles"): painted per pixel, behind everything (drawn after the solid things, so only
// where nothing is); a sea of cloud far below, its billows lit by the low sun from one function of noise; cumulus as
// soft sprites (a sphere's light on each, a silver edge when the sun's behind it), sorted back to front now and then;
// and a beam of light standing up from the temple on the highest isle.

const lin = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k)
export const SEA_Y = -95

export function buildSky() {
  const uniforms = litUniforms()

  // ---- the sky: a ball round the eye
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 48, 24),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = skyAt(d);
          float sd = dot(d, uSun);
          // the sun, and its glare
          col += uSunTint * (smoothstep(0.99955, 0.9998, sd) * 70.0 + pow(max(sd, 0.0), 900.0) * 6.0);
          // high cloud: streaks drifting, pink where the sun's behind them
          if (d.y > 0.0) {
            vec2 p = d.xz / (d.y + 0.12) * 1.4 + uNow * vec2(0.004, 0.002);
            float n = nz(p * vec2(0.05, 0.12)) * 0.6 + nz2(p * 0.21) * 0.4;
            float cl = smoothstep(0.5, 0.78, n) * smoothstep(0.0, 0.12, d.y) * (1.0 - smoothstep(0.5, 0.9, d.y));
            vec3 cc = mix(uHorizon * 1.05, uHorizonSun * 1.4, pow(max(sd, 0.0) * 0.5 + 0.5, 4.0));
            col = mix(col, cc, cl * 0.65);
            // the first stars, high up
            vec3 g = floor(d * 380.0);
            float h = fract(sin(dot(g, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            col += vec3(1.0, 0.95, 1.1) * step(0.9985, h) * smoothstep(0.45, 0.95, d.y) * 1.2;
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  )
  dome.renderOrder = 3 // (after the solid things: only where nothing's been drawn)
  dome.frustumCulled = false

  // ---- the sea of cloud below
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(8000, 96).rotateX(-Math.PI / 2).translate(0, SEA_Y, 0),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLit: { value: lin('#ffd2c4', 1.05 * K) }, uShade: { value: lin('#8a7ccc', 0.5 * K) }, uDeep: { value: lin('#7a6cb8', 0.42 * K) } },
      vertexShader: /* glsl */ `
        varying vec3 vPos, vW;
        void main() {
          vW = position;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vPos = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        uniform vec3 uLit, uShade, uDeep;
        varying vec3 vPos, vW;
        float billows(vec2 p) {
          vec2 w = uNow * vec2(0.6, 0.25);
          return nz((p + w) * 0.0011) * 0.55 + nz2((p - w * 0.7) * 0.0042) * 0.3 + nz((p + w * 1.3) * 0.013) * 0.15;
        }
        void main() {
          vec2 p = vW.xz;
          float dist = length(vPos);
          float e = 8.0 + dist * 0.01;
          float h = billows(p), hx = billows(p + vec2(e, 0.0)), hz = billows(p + vec2(0.0, e));
          vec3 n = normalize(vec3(-(hx - h) / e * 160.0, 1.0, -(hz - h) / e * 160.0));
          float l = smoothstep(-0.35, 0.9, dot(n, uSun));
          vec3 col = mix(uShade, uLit, l);
          // (gaps between the billows go deep and violet)
          col = mix(uDeep, col, smoothstep(0.18, 0.6, h));
          // the sun's own glow off them, looking toward it
          vec3 V = vPos / max(dist, 1.0);
          col += uGlow * pow(max(dot(V, uSun), 0.0), 8.0) * 0.5 * l;
          // far off, they're the horizon
          vec3 hor = skyAt(normalize(vec3(V.x, 0.0, V.z)));
          col = mix(col, hor, smoothstep(600.0, 7000.0, dist));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  )
  sea.matrixAutoUpdate = false

  // ---- cumulus: soft sprites, each lit as a ball of cloud
  const r = rng(31)
  type Puff = { x: number; y: number; z: number; s: number; seed: number; mist: number }
  const puffs: Puff[] = []
  const add = (x: number, y: number, z: number, s: number, mist = 0) => puffs.push({ x, y, z, s, seed: r(), mist })
  // round the main isle's rock, under its lip
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, d = 45 + r() * 70
    add(Math.cos(a) * d, -28 - r() * 45, Math.sin(a) * d, 14 + r() * 22)
  }
  // heaped on the sea, out to the horizon
  for (let i = 0; i < 170; i++) {
    const a = r() * Math.PI * 2, d = 250 + Math.pow(r(), 0.7) * 5200, s = 50 + r() * 140 * (0.5 + d / 5200)
    add(Math.cos(a) * d, SEA_Y + s * 0.25, Math.sin(a) * d, s)
  }
  // round the far isles
  for (const s of FAR)
    for (let i = 0; i < (s.r > 20 ? 4 : 1); i++) {
      const a = r() * Math.PI * 2, d = s.r * (1.1 + r() * 0.8)
      add(s.x + Math.cos(a) * d, s.y - s.depth * (0.3 + r() * 0.5), s.z + Math.sin(a) * d, s.r * (0.4 + r() * 0.4))
    }
  // and the main fall's mist, where it goes into the cloud
  const fx = STREAM.x1 - STREAM.x0, fz = STREAM.z1 - STREAM.z0, fl = Math.hypot(fx, fz)
  for (let i = 0; i < 7; i++) add(STREAM.x1 + (fx / fl) * (6 + r() * 4) + (r() - 0.5) * 8, POND.y - 38 - r() * 22, STREAM.z1 + (fz / fl) * (6 + r() * 4) + (r() - 0.5) * 8, 7 + r() * 7, 1)
  const N = puffs.length
  const pc = new Float32Array(N * 4), pk = new Float32Array(N * 2)
  const quad = new THREE.PlaneGeometry(2, 2)
  const pg = new THREE.InstancedBufferGeometry()
  pg.setAttribute('position', quad.getAttribute('position'))
  pg.setIndex(quad.getIndex())
  const aC = new THREE.InstancedBufferAttribute(pc, 4), aK = new THREE.InstancedBufferAttribute(pk, 2)
  aC.setUsage(THREE.DynamicDrawUsage)
  aK.setUsage(THREE.DynamicDrawUsage)
  pg.setAttribute('iC', aC)
  pg.setAttribute('iK', aK)
  pg.instanceCount = N
  const cloud = new THREE.Mesh(
    pg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLit: { value: lin('#ffd6c8', 1.0 * K) }, uShade: { value: lin('#8f80d0', 0.55 * K) } },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 iC;
        attribute vec2 iK;
        uniform float uNow;
        uniform vec3 uEye;
        varying vec2 vUv;
        varying vec3 vC, vRight, vUp, vBack;
        varying float vFade, vSeed, vMist, vSea;
        void main() {
          vec3 c = iC.xyz + vec3(sin(uNow * 0.02 + iK.x * 9.0), 0.0, cos(uNow * 0.017 + iK.x * 7.0)) * iC.w * 0.1;
          vec4 v = modelViewMatrix * vec4(c, 1.0);
          float s = iC.w;
          vC = (modelMatrix * vec4(c, 1.0)).xyz;
          float d = length(v.xyz);
          vFade = smoothstep(s * 0.6, s * 1.6, d);
          vSeed = iK.x;
          vMist = iK.y;
          vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vBack = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          vUv = position.xy;
          v.xy += position.xy * s;
          // (how far above the sea this corner is, in its own size: where the sea cuts it, it fades)
          vSea = ((modelMatrix * vec4(c, 1.0)).y + uEye.y + dot(vRight * position.x + vUp * position.y, vec3(0.0, s, 0.0)) - ${SEA_Y.toFixed(1)}) / s;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        uniform vec3 uLit, uShade;
        varying vec2 vUv;
        varying vec3 vC, vRight, vUp, vBack;
        varying float vFade, vSeed, vMist, vSea;
        void main() {
          vec2 u = vUv;
          float b = nz(u * 0.32 + vSeed * 7.0) * 0.65 + nz2(u * 0.7 + vSeed * 3.0) * 0.35;
          float r = length(u) - (b - 0.5) * 0.55;
          float a = (1.0 - smoothstep(0.55, 1.0, r)) * (1.0 - smoothstep(0.82, 1.0, length(u))) * smoothstep(0.0, 0.45, vSea) * vFade;
          if (a < 0.004) discard;
          vec3 nv = vec3(u * 0.9 + (b - 0.5) * 0.6, 0.0);
          nv.z = sqrt(max(1.0 - dot(nv.xy, nv.xy), 0.05));
          vec3 n = normalize(vRight * nv.x + vUp * nv.y + vBack * nv.z);
          float l = smoothstep(-0.45, 1.0, dot(n, uSun));
          vec3 col = mix(uShade, uLit, l) * mix(0.8, 1.0, n.y * 0.5 + 0.5);
          // a silver edge with the sun behind
          vec3 V = normalize(vC);
          col += uGlow * pow(1.0 - nv.z, 2.0) * pow(max(dot(V, uSun), 0.0), 5.0) * 1.4;
          col = mix(col, uSkyCol * 1.6 + uSunTint * 1.2, vMist * 0.6);
          col = mix(col, skyAt(normalize(vec3(V.x, min(V.y, 0.02), V.z))), smoothstep(500.0, 6500.0, length(vC)) * 0.85);
          col = air(col, vC, uSun);
          a *= mix(0.92, 0.55, vMist);
          gl_FragColor = vec4(col * a, a);
        }`,
    }),
  )
  cloud.renderOrder = 4
  cloud.frustumCulled = false
  const order = puffs.map((_, i) => i), d2 = new Float32Array(N)
  let frame = 0
  /** Back to front, every few frames (eye: world). */
  const sort = (eye: THREE.Vector3) => {
    if (frame++ % 12) return
    for (let i = 0; i < N; i++) d2[i] = (puffs[i].x - eye.x) ** 2 + (puffs[i].y - eye.y) ** 2 + (puffs[i].z - eye.z) ** 2
    order.sort((a, b) => d2[b] - d2[a])
    for (let k = 0; k < N; k++) {
      const p = puffs[order[k]]
      pc.set([p.x, p.y, p.z, p.s], k * 4)
      pk.set([p.seed, p.mist], k * 2)
    }
    aC.needsUpdate = aK.needsUpdate = true
  }

  // ---- the temple's beam
  const beams = new THREE.Group()
  for (const s of FAR) {
    if (s.ruin !== 'temple') continue
    const h = 900
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(3, 6, h, 24, 1, true).translate(s.x, s.y + 9.5 + h / 2, s.z),
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying float vUp, vEdge;
          void main() {
            vUp = uv.y;
            vec4 w = modelMatrix * vec4(position, 1.0);
            vec3 n = normalize(mat3(modelMatrix) * normal);
            vEdge = abs(dot(n, normalize(-w.xyz)));
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uNow;
          uniform vec3 uSunTint;
          varying float vUp, vEdge;
          void main() {
            float k = pow(1.0 - vUp, 1.6) * pow(vEdge, 2.0) * (0.85 + 0.15 * sin(uNow * 1.3 + vUp * 40.0));
            gl_FragColor = vec4(vec3(1.0, 0.85, 0.6) * k * 3.0, 1.0);
          }`,
      }),
    )
    beam.renderOrder = 5
    beams.add(beam)
  }

  return { dome, sea, cloud, beams, sort }
}
