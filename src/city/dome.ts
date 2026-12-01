import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { LOOK, baseLight, type Builder } from '../render/lit'
import type { Box } from '../base/cistern'
import { AIR_GLSL, DOME, DOME_R, GATE, GATES, K, airUniforms } from './air'
import { renderer } from '../view'

// The dome over Vesk Station's middle (AGENTS.md "The dome"): 440 m of glass on a ring wall, with air under it. Its
// panels show a day sky from inside (the colonists' own Earth, as they remember it: blue, clouds, hills far off), so
// from inside it's opaque: nothing of the black sky or the moon outside shows, and the town beyond the wall isn't
// seen. From outside it's glass: the town's gardens under it, and the inside of its far side, lit blue.
//
// The sky is Small Magic v2.2.1's (src/meadow/world.js): MIT, Copyright (c) 2026 Patch, see LICENSES/small-magic.txt.
// The hills on its horizon are ours.

const yc = DOME.wall + DOME.h - DOME_R // the sphere's centre (town frame)
const CAP = Math.acos((DOME_R - DOME.h) / DOME_R)
const c = (hex: string, k = K) => new THREE.Color(hex).multiplyScalar(k)

// the sky's noise (value noise on a sine hash, as Small Magic's), and the ridgelines of the land on its horizon
const NOISE = /* glsl */ `
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
  float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h2(vec2(i, 0.37)), h2(vec2(i + 1.0, 0.37)), f); }
  float ridge(float x, int oct) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * n1(x); x = x * 2.1 + 3.7; a *= 0.5; } return s; }`

// The land's outline round the horizon depends only on the bearing, so it's worked out once, at load, by the GPU (the
// same GLSL, so the same hills), into a strip the sky reads: r the mountains' height, g their light and shade, b the
// downs', a the woods' (all radians of elevation). 4096 across: ten texels or more to the finest wrinkle.
const RIDGE_N = 4096
function bakeRidges() {
  const rt = new THREE.WebGLRenderTarget(RIDGE_N, 1, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false })
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        ${NOISE}
        void main() {
          float az = (gl_FragCoord.x / ${RIDGE_N.toFixed(1)} - 0.5) * 6.2831853;
          float mtn = 0.03 + 0.32 * pow(ridge(az * 1.6 + 11.0, 6), 2.0) * (0.45 + 0.55 * n1(az * 0.8 + 2.0));
          float sh = 0.5 + 0.5 * sin(az * 23.0 + ridge(az * 6.0, 3) * 9.0);
          float dwn = 0.018 + 0.07 * ridge(az * 4.0 + 3.0, 4);
          float wod = 0.012 + 0.03 * ridge(az * 9.0 + 7.0, 3);
          gl_FragColor = vec4(mtn, sh, dwn, wod);
        }`,
    }),
  )
  quad.frustumCulled = false
  const before = renderer.getRenderTarget()
  renderer.setRenderTarget(rt)
  renderer.render(quad, new THREE.OrthographicCamera())
  renderer.setRenderTarget(before)
  quad.geometry.dispose()
  ;(quad.material as THREE.Material).dispose()
  return rt.texture
}

export function buildDome(group: THREE.Group, hull: Builder, glow: Builder, boxes: Box[]) {
  const geo = new THREE.SphereGeometry(DOME_R, 160, 40, 0, Math.PI * 2, 0, CAP).translate(0, yc, 0)
  geo.deleteAttribute('uv')
  const vert = /* glsl */ `
    ${LOGDEPTH_VERT_PARS}
    varying vec3 vPos, vLocal;
    void main() {
      vLocal = position;
      vec4 w = modelMatrix * vec4(position, 1.0);
      vPos = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
      ${LOGDEPTH_VERT}
    }`
  // the struts: a triangular lattice laid over the dome from above, 15 m a side (lines of three directions)
  const STRUTS = /* glsl */ `
    float struts(vec2 q, float w) {
      float s = 0.0;
      for (int i = 0; i < 3; i++) {
        float a = float(i) * 1.0472;
        float t = dot(q, vec2(cos(a), sin(a))) / 15.0;
        float d = abs(fract(t) - 0.5) * 15.0, fw = fwidth(t) * 15.0;
        s = max(s, (1.0 - smoothstep(w - fw, w + fw, d)) * (1.0 - smoothstep(0.15, 0.6, fw / w)));
      }
      return s;
    }`
  const sky = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { ...airUniforms, uSun: baseLight.uSun, uRidges: { value: bakeRidges() }, uZenith: { value: c('#2f79e6') }, uHorizon: { value: c('#b9e2ff') }, uCloud: { value: c('#fffaf0', 1.45 * K) }, uCloudMid: { value: c('#f6e4ee') }, uCloudShade: { value: c('#9fb4ea') } },
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        ${AIR_GLSL}
        uniform vec3 uSun, uZenith, uHorizon, uCloud, uCloudMid, uCloudShade;
        uniform sampler2D uRidges;
        varying vec3 vPos, vLocal;
        ${STRUTS}
        ${NOISE}
        // heaped clouds with level bottoms, bigger and closer together toward the horizon
        float cloud(vec3 d) {
          if (d.y <= 0.0) return 0.0;
          vec2 p = d.xz / (d.y + 0.2) * 1.35 + vec2(uNow * 0.006, 0.0);
          float m = fbm(p * 0.62 + 3.0);
          if (m < 0.316) return 0.0; // (the finer layer adds at most 0.22 × 0.97: no cloud here either way)
          m += 0.22 * fbm(p * 2.4);
          return smoothstep(0.53, 0.7, m) * smoothstep(0.0, 0.07, d.y);
        }
        void main() {
          mat3 R = mat3(uDomeInv);
          vec3 d = normalize(R * vPos), s = normalize(R * uSun);
          // the land far off, in three layers, each paler and bluer than the one in front: mountains, downs, woods
          // (their outlines from the strip baked at load; none rises past 0.35 rad)
          float az = atan(d.z, d.x), el = asin(clamp(d.y, -1.0, 1.0));
          float sunSide = 0.5 + 0.5 * cos(az - atan(s.z, s.x));
          vec4 rg = vec4(0.0);
          float fine = 0.0;
          if (el < 0.36) {
            rg = textureLod(uRidges, vec2(az / 6.2831853 + 0.5, 0.5), 0.0);
            fine = n1(az * 160.0);
          }
          float mtn = rg.r, dwn = rg.b, wod = rg.a + 0.008 * fine;
          vec3 col;
          if (el < mtn) {
            float k = (mtn - el) / max(mtn, 1e-3), sh = rg.g;
            vec3 m = mix(vec3(0.33, 0.43, 0.62), vec3(0.62, 0.7, 0.86), sh * sunSide) * ${K.toFixed(4)} * 0.62;
            m = mix(m, vec3(0.93, 0.96, 1.0) * ${(K * 0.95).toFixed(4)}, smoothstep(0.75, 0.9, 1.0 - k) * step(0.08, mtn)); // snow on the peaks
            col = mix(m, uHaze, 0.45 + 0.25 * k);
          } else {
            // (the sky only where no land is in front of it)
            float up = clamp(d.y, 0.0, 1.0), toSun = max(dot(d, s), 0.0);
            col = mix(uHorizon, uZenith, pow(up, 0.55));
            col = mix(col, vec3(1.0, 0.93, 0.8) * ${K.toFixed(4)}, pow(toSun, 6.0) * 0.5);
            col += vec3(1.0, 0.9, 0.7) * ${K.toFixed(4)} * (pow(toSun, 900.0) * 30.0 + pow(toSun, 60.0) * 0.5);
            // clouds, painted in three tones: lit where they face the sun, rose in their bodies, blue underneath
            float cl = cloud(d);
            if (cl > 0.0) {
              vec3 toS = normalize(s - d * dot(s, d) + 1e-5);
              float c2 = cloud(normalize(d + toS * 0.045)), c3 = cloud(normalize(d - vec3(0.0, 0.05, 0.0)));
              float light = clamp((cl - c2) * 2.2 + 0.55, 0.0, 1.0), under = clamp((c3 - cl) * 1.5 + 0.2, 0.0, 1.0);
              vec3 cc = mix(uCloudShade, uCloudMid, smoothstep(0.15, 0.5, light));
              cc = mix(cc, uCloud, smoothstep(0.5, 0.85, light));
              cc = mix(cc, uCloudShade * 0.9, under * 0.5);
              col = mix(col, cc, cl * 0.96);
            }
          }
          if (el < dwn) col = mix(mix(vec3(0.16, 0.36, 0.2), vec3(0.34, 0.55, 0.26), sunSide * 0.7) * ${K.toFixed(4)} * 0.55, uHaze, 0.42);
          if (el < wod) col = mix(vec3(0.07, 0.22, 0.13) * ${K.toFixed(4)} * (0.75 + 0.5 * fine), uHaze, 0.3);
          // seen from high up (flying, or at the top of a trampoline's throw), what's below the horizon is the land
          // beyond the wall, looked down on: fields and woods painted on a plane at the town's level, fading into the
          // haze of distance. (From the ground the eye's never above the wall's top, and none of this is drawn.)
          float high = smoothstep(11.0, 26.0, uEye.y);
          if (high > 0.0 && d.y < 0.0) {
            float t = min(uEye.y / max(-d.y, 1e-4), 2e4);
            vec2 P = uEye.xz + d.xz * t;
            float f = fbm(P * 0.0035 + 3.0), g = n2(P * 0.03), wd = smoothstep(0.5, 0.58, fbm(P * 0.0055 + 11.0));
            vec3 field = mix(vec3(0.24, 0.45, 0.2), vec3(0.5, 0.6, 0.28), smoothstep(0.35, 0.7, f)) * (0.88 + 0.24 * g);
            vec3 land = mix(field, vec3(0.08, 0.24, 0.13), wd) * (0.75 + 0.35 * sunSide) * ${(K * 0.55).toFixed(4)};
            land = mix(land, uHaze, 0.15 + 0.8 * (1.0 - exp(-t * 0.0011)));
            col = mix(col, land, high * smoothstep(0.0, -0.004, el));
          }
          // and woods just beyond the wall, painted on the glass's foot (in its own metres, so they stand on the wall
          // wherever you are): what the trees in front leave, they fill. Crowns along their top, darker low down.
          // (no crown is over 13.8 m)
          float hw = vLocal.y - ${DOME.wall.toFixed(1)}, la = atan(vLocal.z, vLocal.x) * ${DOME.r.toFixed(1)};
          float crown = hw < 14.0 ? 7.0 + 5.0 * ridge(la * 0.02 + 5.0, 3) + 1.8 * sqrt(abs(sin(la * 0.55 + 3.0 * n1(la * 0.08)))) + 0.6 * n1(la * 2.1) : 0.0;
          if (hw < crown) {
            // (crowns: blots a few metres across, lit on their upper sides)
            vec2 q = vec2(la, hw * 1.25) * 0.42;
            float blot = n2(q) * 0.65 + n2(q * 2.3 + 7.0) * 0.35, lift = n2(q + vec2(0.0, -0.35));
            float k = clamp(hw / crown, 0.0, 1.0), lit = smoothstep(0.42, 0.7, blot) * smoothstep(0.35, 0.65, blot - lift + 0.5);
            vec3 w = mix(vec3(0.05, 0.17, 0.11), vec3(0.17, 0.38, 0.17), lit * (0.4 + 0.6 * k) * (0.6 + 0.4 * sunSide)) * ${K.toFixed(4)};
            // (from close by it's a painting on glass, plainly: it's for the far side of the dome, so near the wall it
            // gives way to the sky, and the real trees and the wall itself are what's seen there)
            col = mix(col, mix(w, uHaze, 0.3 - 0.12 * k), smoothstep(30.0, 80.0, length(vPos)) * (1.0 - high));
          }
          // and the struts the panels hang from, faint
          col = mix(col, uHorizon * 1.05, struts(vLocal.xz, 0.16) * 0.035);
          gl_FragColor = vec4(col, 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  // (from inside, it's drawn first: everything outside it then fails the depth test before it's shaded)
  sky.renderOrder = -6
  sky.frustumCulled = false
  sky.userData.noShadow = true
  // the glass, seen from outside: the black sky in it, the sun's glint, the struts
  const glass = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...airUniforms, uSun: baseLight.uSun, uSunI: baseLight.uSunI },
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        ${AIR_GLSL}
        uniform vec3 uSun;
        uniform float uSunI;
        varying vec3 vPos, vLocal;
        ${STRUTS}
        void main() {
          vec3 n = normalize(vLocal - vec3(0.0, ${yc.toFixed(2)}, 0.0));
          n = normalize(transpose(mat3(uDomeInv)) * n);
          vec3 V = normalize(-vPos);
          float f = pow(1.0 - max(dot(n, V), 0.0), 4.0);
          vec3 r = reflect(-V, n);
          vec3 col = vec3(0.05, 0.06, 0.07) + vec3(30.0) * pow(max(dot(r, uSun), 0.0), 600.0) * uSunI;
          float a = 0.06 + 0.5 * f;
          float st = struts(vLocal.xz, 0.2);
          vec3 metal = vec3(0.35) * (0.15 + 3.4 * max(dot(n, uSun), 0.0)) * uSunI;
          col = mix(col, metal, st);
          a = mix(a, 0.85, st);
          gl_FragColor = vec4(col, a);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  glass.frustumCulled = false
  glass.renderOrder = 5
  glass.userData.noShadow = true
  group.add(sky, glass)

  // the ring wall it stands on, broken at the gates; and the gates: airlocks through it along their streets
  const W = 0.7, gap = (GATE.half + 2.2) / DOME.r
  const gates = [...GATES].sort((p, q) => p.a - q.a)
  for (let i = 0; i < gates.length; i++) {
    const a0 = gates[i].a + gap, a1 = (i + 1 < gates.length ? gates[i + 1].a : gates[0].a + Math.PI * 2) - gap
    // (three's cylinders start their angle at +z and go toward +x: theta = pi/2 - our angle)
    const len = a1 - a0, segs = Math.max(4, Math.round((len * DOME.r) / 6))
    // (coursed stone, in straight lengths of about 6 m: each a piece, so the courses run along it)
    for (let k = 0; k < segs; k++) {
      const a = a0 + ((k + 0.5) / segs) * len, sl = (len / segs) * DOME.r + 0.06
      // (ivy over its inner face: LOOK.ivy draws it on the piece's +z, which this turn points inward)
      hull.block(LOOK.ivy, k % 3 ? 0xa79f92 : 0x9f998c, sl, DOME.wall + 1.2, 2 * W, [Math.cos(a) * DOME.r, (DOME.wall - 1.2) / 2, Math.sin(a) * DOME.r], -a - Math.PI / 2)
    }
  }
  for (const g of GATES) {
    const alongX = Math.abs(g.x) > Math.abs(g.z), L = GATE.len, H = GATE.h, hw = GATE.half
    // a box given along the street (x) and across it (z), from the gate's middle
    const bx = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, col: number, metal = false) => {
      ;[x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)]
      ;[z0, z1] = [Math.min(z0, z1), Math.max(z0, z1)]
      if (metal) return alongX ? hull.box(col, g.x + x0, y0, g.z + z0, g.x + x1, y1, g.z + z1) : hull.box(col, g.x + z0, y0, g.z + x0, g.x + z1, y1, g.z + x1)
      const [cx, cz, sx, sz] = alongX ? [g.x + (x0 + x1) / 2, g.z + (z0 + z1) / 2, x1 - x0, z1 - z0] : [g.x + (z0 + z1) / 2, g.z + (x0 + x1) / 2, z1 - z0, x1 - x0]
      return hull.block(LOOK.stone, col, sx, y1 - y0, sz, [cx, (y0 + y1) / 2, cz])
    }
    for (const s of [-1, 1]) {
      bx(-L / 2, s * hw, L / 2, s * (hw + 1.4), -0.5, DOME.wall + 0.4, 0xb3ab9e) // its side walls
      bx(-L / 2 - 0.3, s * (hw + 1.4), L / 2 + 0.3, s * (hw + 1.7), -0.5, DOME.wall + 0.6, 0x7c776f)
      const b = alongX ? { x0: g.x - L / 2, x1: g.x + L / 2, z0: g.z + Math.min(s * hw, s * (hw + 6)), z1: g.z + Math.max(s * hw, s * (hw + 6)) } : { z0: g.z - L / 2, z1: g.z + L / 2, x0: g.x + Math.min(s * hw, s * (hw + 6)), x1: g.x + Math.max(s * hw, s * (hw + 6)) }
      boxes.push({ ...b, y0: -2, y1: DOME.wall + 1 })
    }
    bx(-L / 2, -hw - 1.7, L / 2, hw + 1.7, H, DOME.wall + 0.6, 0x9a9387) // the lintel and roof
    // the two doors, slid open into the walls, and a ring of light round each mouth
    for (const e of [-1, 1]) {
      bx(e * L / 2 - 0.15, -hw - 0.1, e * L / 2 + 0.15, -hw + 0.25, 0, H, 0x5f6670, true)
      bx(e * L / 2 - 0.15, hw - 0.25, e * L / 2 + 0.15, hw + 0.1, 0, H, 0x5f6670, true)
      const lc = new THREE.Color(1.6, 2.2, 2.6), x0 = e * L / 2 - 0.05, x1 = e * L / 2 + 0.05, z0 = -hw + 0.3, z1 = hw - 0.3
      if (alongX) glow.box(lc, g.x + x0, H - 0.25, g.z + z0, g.x + x1, H - 0.12, g.z + z1)
      else glow.box(lc, g.x + z0, H - 0.25, g.z + x0, g.x + z1, H - 0.12, g.z + x1)
    }
  }
  return { sky, glass }
}
