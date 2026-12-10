import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CASTER, CASTER_FAR } from '../render/shadows'
import { LIT_GLSL, litUniforms } from './look'
import { GROUND_GLSL } from './land'
import { FIELD, MAPPED, MAP_GLSL, PLAZA, REGIONS, groundY, inIsle, mapAt, mapU, regionOf, rng } from './shape'
import type { buildVillage } from './village'

// What grows on the main isle (AGENTS.md "The Isles"). Grass as the dome's is (city/grass.ts, after Small Magic): a
// tile of blades laid again and again round the eye, each blade working out from the map where it stands, how tall it
// is, and which way the wind and you lean it; cut into chunks, each its own draw, culled. Flowers: one instanced draw
// of heads and stems, shaped in the fragment shader (daisies, violets, roses, tall spikes, bells). Leaves: painterly
// dabs, quads turned to the eye and shaped as blots (the old tree's crown, the bushes, the ivy on the houses).
// Everything here is lit per vertex: thin things, and a lot of them.

type Village = ReturnType<typeof buildVillage>
const TILE = 34, CHUNKS = 4, BLADES = 560_000, FADE = new THREE.Vector4(11, 16, 3, 0)

const GRASS_VERT = /* glsl */ `
  ${LIT_GLSL}
  ${GROUND_GLSL}
  ${MAP_GLSL}
  uniform vec4 uFade; // where blades start to thin, where they're gone, how ragged that is
  attribute vec4 seed;
  varying vec3 vC;
  void main() {
    vec2 cell = seed.xy * ${TILE.toFixed(1)};
    vec2 w = cell + floor((uEye.xz - cell) / ${TILE.toFixed(1)} + 0.5) * ${TILE.toFixed(1)};
    vec4 m = inMap(w) ? mapAt(w) : vec4(-20.0, 0.0, 0.0, 0.0);
    float dist = distance(w, uEye.xz);
    // (far off, fewer blades and wider: a third of them go by the fade's start)
    float thin = smoothstep(uFade.x * 0.4, uFade.x, dist), pick = fract(seed.z * 7.13 + seed.w * 3.71);
    float keep = (1.0 - smoothstep(uFade.x, uFade.y, dist + (seed.z - 0.5) * uFade.z)) * step(seed.w * 0.9 + 0.06, m.a) * step(thin * 0.62, pick);
    vec3 root = vec3(w.x, m.r, w.y);
    vec4 v = modelViewMatrix * vec4(root + vec3(0.0, 0.2, 0.0), 1.0);
    if (keep < 0.01 || v.z > 0.8 || abs(v.x) > -v.z / projectionMatrix[0][0] + 0.8 || abs(v.y) > -v.z / projectionMatrix[1][1] + 0.8) {
      gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
      return;
    }
    // clumps: taller in a tuft's middle, leaning out from it
    vec2 cq = w * 0.075;
    float cl = cells(cq), clx = cells(cq + vec2(0.004, 0.0)) - cl, clz = cells(cq + vec2(0.0, 0.004)) - cl;
    float h = (0.075 + 0.17 * seed.z * seed.z + 0.09 * nz(w * 0.05)) * (1.3 - 0.6 * cl) * smoothstep(0.05, 0.6, m.a) * (1.0 - 0.75 * m.g) * mix(0.3, 1.0, keep);
    float ang = seed.z * 40.0;
    vec2 face = vec2(cos(ang), sin(ang)), side = vec2(-face.y, face.x);
    // the wind: one gust field over everything, a flutter on top
    float gust = nz2(w * 0.035 - uWind.xy * uNow * 0.1);
    vec2 lean = face * (0.1 + 0.22 * seed.w) + normalize(vec2(clx, clz) + 1e-5) * 0.35 * smoothstep(0.0, 0.5, cl) + uWind.xy * uWind.z * (0.15 + 1.2 * gust * gust) + side * sin(uNow * (2.0 + seed.w * 1.5) + seed.z * 30.0) * 0.06;
    // (and it bends away from you)
    vec2 dv = w - uPush.xy;
    float dl = length(dv);
    lean += dv / max(dl, 0.05) * (1.0 - smoothstep(0.0, uPush.z, dl)) * uPush.w;
    float ll = length(lean);
    if (ll > 1.4) lean *= 1.4 / ll;
    float t = position.y;
    vec3 p = root + vec3(lean.x * t * t * h, h * t * (1.0 - 0.35 * min(ll, 1.0) * t), lean.y * t * t * h) + vec3(side.x, 0.0, side.y) * position.x * 0.0105 * (1.0 + 2.6 * thin) * (1.0 - t * t);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    // a rounded blade: its normal turns across it, and toward the ground's own with distance
    vec3 nb = normalize(vec3(face.x, 0.0, face.y) * 0.87 + vec3(side.x, 0.0, side.y) * position.x * 0.5 + vec3(lean.x, 0.0, lean.y) * 0.3);
    vec3 n = normalize(mix(nb, vec3(0.0, 1.0, 0.0), 0.68 + 0.27 * thin));
    // (each blade a little its own: some darker, a few gone dry and straw-gold; dark down at the roots, in the
    // shade of the rest)
    float hue = fract(seed.z * 13.7 + seed.w * 5.3);
    vec3 g = grassCol(w) * (0.9 + 0.2 * seed.w + 0.2 * smoothstep(0.35, 0.8, gust)) * mix(0.8, 1.0, step(0.3, hue));
    g = mix(g, g * vec3(1.2, 1.05, 0.6) + vec3(0.03, 0.02, 0.0), step(0.92, hue) * 0.75);
    vec3 tip = g * 1.16 + vec3(0.06, 0.05, -0.01), base = g * vec3(0.48, 0.56, 0.48);
    vec3 alb = mix(base, tip, smoothstep(0.0, 0.85, t));
    // light: the sun (through its shadows, and the clouds'), the sky, and the sun through the blade from behind
    float sh = sunShadow(wp.xyz, vec3(0.0, 1.0, 0.0)) * cloudShadow(wp.xz + uEye.xz);
    float sun = smoothstep(-0.35, 0.7, dot(n, uSun)) * sh * mix(0.78, 1.0, t);
    vec3 V = normalize(wp.xyz);
    float through = pow(max(dot(V, uSun), 0.0), 4.0) * sh * t * (0.5 + 0.5 * seed.w);
    vec3 sky = mix(uBounce, uSkyCol, 0.5 + 0.5 * n.y) * mix(0.75, 1.0, t);
    vec3 col = alb * (uSunTint * 3.4 * sun + sky) + tip * uSunTint * 2.6 * through + lampLight(alb, n, wp.xyz);
    vC = air(col, wp.xyz, uSun);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`

const PASS_FRAG = /* glsl */ `
  varying vec3 vC;
  void main() { gl_FragColor = vec4(vC, 1.0); }`

// light for something thin, per vertex: how it's lit (for a white albedo; the fragment's colour multiplies it), and the
// air in front of it
const LIGHT_VARY = /* glsl */ `
  varying vec3 vLight;
  varying vec4 vHaze;
  void light(vec3 n, vec3 p, float ao) {
    vLight = lit(vec3(1.0), n, p, ao);
    float d = length(p);
    vHaze = vec4(mix(uHaze, uHazeSun, pow(max(dot(p / max(d, 1e-3), uSun), 0.0), 3.0) * 0.6), uAirK > 0.0 ? (1.0 - exp(-d * uAirK)) * 0.97 : 0.0);
  }`

export type Flora = { group: THREE.Group; leaves: THREE.Mesh; update: (eye: THREE.Vector3) => void }

export function buildFlora(village: Village): Flora {
  const group = new THREE.Group()
  const uniforms = { ...litUniforms(), ...mapU }
  const rnd = rng(9)

  // ---- grass
  const blade = new THREE.BufferGeometry()
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0.5, 0, 1, 0.5, 0, 0, 1, 0], 3))
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
  const grassMat = new THREE.ShaderMaterial({ uniforms: { ...uniforms, uFade: { value: FADE } }, vertexShader: GRASS_VERT, fragmentShader: PASS_FRAG })
  const chunks: { x: number; z: number; mesh: THREE.Mesh; half: number; r0: number }[] = []
  const SPOTS = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]
  const per = Math.round(BLADES / (CHUNKS * CHUNKS)), size = TILE / CHUNKS
  for (let cz = 0; cz < CHUNKS; cz++)
    for (let cx = 0; cx < CHUNKS; cx++) {
      const seed = new Float32Array(per * 4)
      for (let i = 0; i < per; i++) seed.set([(cx + rnd()) / CHUNKS, (cz + rnd()) / CHUNKS, rnd(), rnd()], i * 4)
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', blade.getAttribute('position'))
      g.setIndex(blade.getIndex())
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4))
      g.instanceCount = per
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), size * Math.SQRT1_2 + 1.2)
      const mesh = new THREE.Mesh(g, grassMat)
      mesh.matrixAutoUpdate = false
      group.add(mesh)
      chunks.push({ x: (cx + 0.5) * size, z: (cz + 0.5) * size, mesh, half: size / 2, r0: g.boundingSphere.radius })
    }

  // ---- flowers: where the map has them, in the window boxes, on the roofs, round the shrine and the pond
  type F = { p: THREE.Vector3; s: number; type: number }
  const flowers: F[] = []
  const m4 = [0, 0, 0, 0]
  // types: 0 daisy (some glow), 1 violet, 2 rose-pink, 3 spike (lupin), 4 bell (on the ivy), 5 small gold
  const pick = () => {
    const u = rnd()
    return u < 0.3 ? 0 : u < 0.55 ? 1 : u < 0.68 ? 2 : u < 0.86 ? 3 : 5
  }
  const onLand = (x: number, z: number) => MAPPED.some(s => inIsle(s, x, z, 1.2))
  // (in each region's map: the village's gets the most)
  for (const [ri, r] of REGIONS.entries()) {
    const want = flowers.length + (ri ? 9_000 : 34_000), want2 = want + (ri ? 4_000 : 10_000)
    for (let tries = 0; tries < 600_000 && flowers.length < want; tries++) {
      const x = r.x + (rnd() * 2 - 1) * r.half, z = r.z + (rnd() * 2 - 1) * r.half
      mapAt(x, z, m4)
      if (m4[2] < 0.05 || rnd() > m4[2]) continue
      if (!onLand(x, z)) continue
      const type = pick()
      flowers.push({ p: new THREE.Vector3(x, groundY(x, 0, z), z), s: (type === 3 ? 0.8 : 0.75) + rnd() * 0.5, type })
    }
    // a sprinkle of small ones in all the grass
    for (let tries = 0; tries < 240_000 && flowers.length < want2; tries++) {
      const x = r.x + (rnd() * 2 - 1) * r.half, z = r.z + (rnd() * 2 - 1) * r.half
      mapAt(x, z, m4)
      if (m4[3] < 0.6 || rnd() < 0.7) continue
      if (!onLand(x, z)) continue
      flowers.push({ p: new THREE.Vector3(x, groundY(x, 0, z), z), s: 0.5 + rnd() * 0.3, type: rnd() < 0.6 ? 0 : 5 })
    }
  }
  // the mill's field: lavender in rows, a tuft every few hands along each
  for (let z = FIELD.z0 + 0.6; z < FIELD.z1 - 0.3; z += 1.1)
    for (let x = FIELD.x0 + 0.4; x < FIELD.x1 - 0.3; x += 0.32 + rnd() * 0.12)
      for (let k = 0; k < 3; k++) {
        const px = x + (rnd() - 0.5) * 0.2, pz = z + (rnd() - 0.5) * 0.35
        flowers.push({ p: new THREE.Vector3(px, groundY(px, 0, pz), pz), s: 0.75 + rnd() * 0.3, type: 3 })
      }
  for (const b of village.boxBeds)
    for (let i = 0; i < 9; i++) flowers.push({ p: b.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.7, 0, (rnd() - 0.5) * 0.7)), s: 0.6 + rnd() * 0.3, type: [1, 2, 0][i % 3] })
  for (const r of village.roofSpots) flowers.push({ p: r.p.clone(), s: 0.8 + rnd() * 0.5, type: rnd() < 0.5 ? 0 : 1 })
  for (const p of village.padFlowers) flowers.push({ p: p.clone(), s: 0.55 + rnd() * 0.2, type: rnd() < 0.6 ? 2 : 0 })
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2, d = 2.6 + rnd() * 0.8, x = PLAZA.x + Math.cos(a) * d, z = PLAZA.z + Math.sin(a) * d
    if (rnd() < 0.5) continue
    flowers.push({ p: new THREE.Vector3(x, groundY(x, 0, z), z), s: 0.8 + rnd() * 0.4, type: rnd() < 0.5 ? 0 : 3 })
  }
  for (const v of village.vines)
    for (let k = 0; k < 3; k++) if (rnd() < 0.6) flowers.push({ p: v.p.clone().addScaledVector(v.out, 0.12).setY(v.p.y - v.len * (0.3 + 0.6 * rnd())), s: 0.8, type: 4 })
  const fPos = new Float32Array(flowers.length * 4), fKind = new Float32Array(flowers.length * 4)
  flowers.forEach((f, i) => {
    fPos.set([f.p.x, f.p.y, f.p.z, f.s], i * 4)
    // (a tenth of the daisies glow, as if they'd kept the day's light)
    fKind.set([f.type + (f.type === 0 && rnd() < 0.12 ? 10 : 0), rnd() * 6.28, rnd(), rnd()], i * 4)
  })
  const fq = new THREE.BufferGeometry()
  fq.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1, 0, 1, 1, 0, 1, -1, 1, 1, 1, 1, 1], 3))
  fq.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6])
  const fg = new THREE.InstancedBufferGeometry()
  fg.setAttribute('position', fq.getAttribute('position'))
  fg.setIndex(fq.getIndex())
  fg.setAttribute('iPos', new THREE.InstancedBufferAttribute(fPos, 4))
  fg.setAttribute('iKind', new THREE.InstancedBufferAttribute(fKind, 4))
  fg.instanceCount = flowers.length
  const flowerMesh = new THREE.Mesh(
    fg,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        ${LIT_GLSL}
        ${LIGHT_VARY}
        attribute vec4 iPos, iKind;
        varying vec2 vUv;
        varying float vType, vPart, vGlow, vSeed;
        void main() {
          float type = mod(iKind.x, 10.0);
          vType = type;
          vGlow = step(9.5, iKind.x);
          vSeed = iKind.w;
          vec3 base = iPos.xyz;
          vec3 toEye = uEye - base;
          float dist = length(toEye);
          float s = iPos.w * (1.0 - smoothstep(32.0, 46.0, dist + iKind.z * 6.0));
          vec4 v = modelViewMatrix * vec4(base, 1.0);
          if (s < 0.01 || v.z > 1.0 || abs(v.x) > -v.z / projectionMatrix[0][0] + 1.0 || abs(v.y) > -v.z / projectionMatrix[1][1] + 1.0) {
            gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
            return;
          }
          float spike = step(2.5, type) * step(type, 3.5), bell = step(3.5, type) * step(type, 4.5);
          float H = spike > 0.5 ? (0.45 + 0.35 * iKind.w) * s : bell > 0.5 ? 0.0 : (0.12 + 0.14 * iKind.w) * s;
          vec2 sway = uWind.xy * uWind.z * 0.1 * sin(uNow * 1.6 + iKind.z * 6.28) * (H + 0.1);
          vec2 dv = base.xz - uPush.xy;
          float dl = length(dv);
          sway += dv / max(dl, 0.05) * (1.0 - smoothstep(0.0, uPush.z, dl)) * uPush.w * 0.25;
          vec3 top = base + vec3(sway.x, H, sway.y);
          vec3 p, n;
          vec3 e = normalize(uEye - top);
          if (position.z < 0.5) {
            // the head: a disc facing up, turned a little toward the eye (bells hang, facing it)
            float hs = spike > 0.5 ? 0.0 : (type > 4.5 ? 0.045 : type < 0.5 ? 0.06 : 0.085) * s * (bell > 0.5 ? 0.8 : 1.0);
            vec3 up = bell > 0.5 ? e : normalize(vec3(0.0, 1.0, 0.0) * 0.8 + e * 0.45 + vec3(cos(iKind.y), 0.0, sin(iKind.y)) * 0.25);
            vec3 ax = normalize(cross(up, vec3(cos(iKind.y), 0.0, sin(iKind.y)) + vec3(0.0, 0.01, 0.0)));
            vec3 ay = cross(up, ax);
            p = top + (ax * position.x + ay * position.y) * hs;
            n = up;
            vUv = position.xy;
            vPart = 0.0;
          } else {
            // the stem (or the spike of florets), a strip turned to the eye
            vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toEye + vec3(0.001, 0.0, 0.0)));
            float wd = spike > 0.5 ? 0.075 * s : 0.006;
            p = mix(base, top, position.y) + side * position.x * wd;
            p.y -= 0.03;
            n = normalize(e + vec3(0.0, 0.6, 0.0));
            vUv = vec2(position.x, position.y);
            vPart = 1.0;
          }
          vec4 wp = modelMatrix * vec4(p, 1.0);
          light(n, wp.xyz, 0.9);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vLight;
        varying vec4 vHaze;
        varying vec2 vUv;
        varying float vType, vPart, vGlow, vSeed;
        vec3 petal(float t) {
          return t < 0.5 ? vec3(0.95, 0.93, 0.88) : t < 1.5 ? mix(vec3(0.45, 0.32, 0.9), vec3(0.62, 0.5, 0.98), vSeed) : t < 2.5 ? vec3(0.95, 0.5, 0.68) : t < 3.5 ? mix(vec3(0.52, 0.38, 0.92), vec3(0.78, 0.6, 0.98), vSeed) : t < 4.5 ? vec3(0.5, 0.36, 0.86) : vec3(1.0, 0.78, 0.25);
        }
        void main() {
          vec3 alb;
          float emit = 0.0;
          if (vPart < 0.5) {
            float r = length(vUv), a = atan(vUv.y, vUv.x);
            float np = vType < 0.5 ? 9.0 : vType > 4.5 ? 6.0 : 5.0;
            float edge = vType > 3.5 && vType < 4.5 ? 0.85 - 0.25 * smoothstep(0.0, 1.0, -vUv.y) : 0.6 + 0.4 * pow(abs(cos(a * np * 0.5 + vSeed * 6.0)), 0.6);
            if (r > edge) discard;
            alb = petal(vType) * (0.75 + 0.35 * r);
            float eye = vType < 0.5 || vType > 4.5 ? 0.26 : 0.18;
            alb = mix(alb, vType < 0.5 ? vec3(1.0, 0.75, 0.2) : vec3(0.98, 0.85, 0.4), 1.0 - smoothstep(eye - 0.06, eye, r));
            emit = vGlow * (1.0 - smoothstep(0.2, 0.9, r)) * 7.0;
          } else if (vType > 2.5 && vType < 3.5) {
            // a lupin: florets up the top two thirds, narrowing, on a green stem
            float y = vUv.y, x = vUv.x;
            if (y < 0.3) {
              if (abs(x) > 0.12) discard;
              alb = vec3(0.16, 0.34, 0.1);
            } else {
              float w = 1.0 - pow((y - 0.3) / 0.7, 1.4) * 0.85;
              vec2 g = vec2(x / w * 2.0, y * 16.0);
              vec2 c = fract(g) - 0.5;
              if (abs(x) > w || dot(c, c) > 0.3) discard;
              alb = petal(3.0) * (0.7 + 0.45 * (0.5 - c.y));
            }
          } else {
            alb = vec3(0.16, 0.34, 0.1);
          }
          vec3 col = alb * vLight + alb * emit;
          gl_FragColor = vec4(mix(col, vHaze.rgb, vHaze.a), 1.0);
        }`,
    }),
  )
  flowerMesh.frustumCulled = false
  flowerMesh.renderOrder = 1 // (it discards)
  group.add(flowerMesh)

  // ---- leaves: dabs in the old tree's crown, the bushes, the ivy
  type D = { p: THREE.Vector3; n: THREE.Vector3; s: number; kind: number }
  const dabs: D[] = []
  const inBall = (c: THREE.Vector3, r: number, count: number, size: number, kind: number, squash = 0.75) => {
    for (let i = 0; i < count; i++) {
      const u = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1)
      if (u.lengthSq() > 1 || u.lengthSq() < 1e-4) {
        i--
        continue
      }
      const d = Math.pow(u.length(), 0.35)
      const n = u.clone().normalize()
      dabs.push({ p: c.clone().add(new THREE.Vector3(n.x * d * r, n.y * d * r * squash, n.z * d * r)), n, s: size * (0.75 + 0.5 * rnd()), kind })
    }
  }
  for (const c of village.crown) inBall(c.c, c.r, Math.round(c.r * c.r * 190 * (c.share ?? 1)), 0.5, c.kind ?? 0)
  for (const b of village.bushes) {
    const r = 0.65 + rnd() * 0.5
    inBall(b.clone().setY(b.y + r * 0.55), r, Math.round(r * r * 150), 0.3, 1)
    if (rnd() < 0.4) for (let i = 0; i < 6; i++) dabs.push({ p: b.clone().add(new THREE.Vector3((rnd() - 0.5) * r * 1.6, r * (0.6 + rnd() * 0.6), (rnd() - 0.5) * r * 1.6)), n: new THREE.Vector3(0, 1, 0), s: 0.13, kind: 3 })
  }
  for (const v of village.vines) {
    const n = Math.round(v.len / 0.09)
    for (let i = 0; i < n; i++) {
      const t = i / n
      const at = v.p.clone().addScaledVector(v.out, 0.08 + 0.05 * Math.sin(t * 9)).add(new THREE.Vector3((rnd() - 0.5) * 0.1, -t * v.len, (rnd() - 0.5) * 0.1))
      dabs.push({ p: at, n: v.out.clone().setY(0.3).normalize(), s: 0.15 + rnd() * 0.08, kind: 2 })
      if (rnd() < 0.3) dabs.push({ p: at.clone().addScaledVector(v.out, 0.06), n: v.out.clone(), s: 0.09 + rnd() * 0.04, kind: v.lilac ? 5 : 3 })
    }
  }
  // moss in tufts over the roofs, thickest at their lip, and blossom in it
  for (const m of village.roofMoss) {
    dabs.push({ p: m.p, n: m.n, s: 0.17 + rnd() * 0.1, kind: 4 })
    if (rnd() < 0.12) dabs.push({ p: m.p.clone().addScaledVector(m.n, 0.12), n: m.n, s: 0.1 + rnd() * 0.05, kind: rnd() < 0.6 ? 3 : 5 })
  }
  const dPos = new Float32Array(dabs.length * 4), dN = new Float32Array(dabs.length * 4)
  dabs.forEach((d, i) => {
    dPos.set([d.p.x, d.p.y, d.p.z, d.s], i * 4)
    dN.set([d.n.x, d.n.y, d.n.z, d.kind + rnd() * 0.9], i * 4)
  })
  const dq = new THREE.PlaneGeometry(2, 2)
  const dg = new THREE.InstancedBufferGeometry()
  dg.setAttribute('position', dq.getAttribute('position'))
  dg.setIndex(dq.getIndex())
  dg.setAttribute('iPos', new THREE.InstancedBufferAttribute(dPos, 4))
  dg.setAttribute('iN', new THREE.InstancedBufferAttribute(dN, 4))
  dg.instanceCount = dabs.length
  const leaves = new THREE.Mesh(
    dg,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        ${LIT_GLSL}
        ${LIGHT_VARY}
        attribute vec4 iPos, iN;
        varying vec2 vUv;
        varying vec3 vAlb;
        varying float vKind, vSeed;
        void main() {
          vec3 c = iPos.xyz;
          float kind = floor(iN.w), sd = fract(iN.w) / 0.9;
          vKind = kind;
          vSeed = sd;
          vec4 v = modelViewMatrix * vec4(c, 1.0);
          float s = iPos.w;
          if (v.z > s || abs(v.x) > -v.z / projectionMatrix[0][0] + 2.0 || abs(v.y) > -v.z / projectionMatrix[1][1] + 2.0) {
            gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
            return;
          }
          // (they flutter)
          c += vec3(uWind.x, 0.0, uWind.y) * sin(uNow * 2.3 + sd * 40.0 + c.y) * 0.03 * (kind < 0.5 ? 1.5 : 1.0);
          float a = sd * 6.28;
          vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
          v = modelViewMatrix * vec4(c, 1.0);
          v.xy += q * s;
          vec3 e = normalize(uEye - c);
          vec3 n = normalize(iN.xyz * 0.85 + e * 0.35);
          vec3 wp = (modelMatrix * vec4(c, 1.0)).xyz;
          light(n, wp, mix(0.5, 1.0, smoothstep(-0.6, 0.6, iN.y)));
          // two greens, cool in the shade and warm where the sun turns it; blossoms white or lilac
          float warm = smoothstep(-0.3, 0.8, dot(iN.xyz, uSun));
          vec3 cool = kind < 0.5 ? vec3(0.14, 0.32, 0.13) : kind < 1.5 ? vec3(0.12, 0.29, 0.11) : kind < 2.5 ? vec3(0.1, 0.27, 0.09) : vec3(0.22, 0.38, 0.1);
          vec3 sunny = kind < 0.5 ? vec3(0.36, 0.52, 0.13) : kind < 1.5 ? vec3(0.34, 0.5, 0.12) : kind < 2.5 ? vec3(0.28, 0.46, 0.11) : vec3(0.44, 0.56, 0.13);
          vAlb = mix(cool, sunny, warm) * (0.8 + 0.4 * sd);
          if (kind > 2.5 && kind < 3.5) vAlb = vec3(0.97, 0.93, 0.92);
          if (kind > 4.5) vAlb = mix(vec3(0.72, 0.6, 0.98), vec3(0.88, 0.8, 1.0), sd);
          // the sun through the leaves at the crown's edge, from behind
          float through = pow(max(dot(normalize(wp), uSun), 0.0), 4.0) * (1.0 - 0.5 * max(dot(iN.xyz, -normalize(wp)), 0.0));
          vLight += uSunTint * 2.2 * through * sunShadow(wp, uSun) * (kind > 2.5 && kind < 3.5 ? 0.3 : 1.0);
          vUv = position.xy;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vLight, vAlb;
        varying vec4 vHaze;
        varying vec2 vUv;
        varying float vKind, vSeed;
        void main() {
          float r = length(vUv), a = atan(vUv.y, vUv.x);
          // a blot of leaves: three lobes, ragged; a blossom of five petals; a tuft of moss, round
          bool bloom = (vKind > 2.5 && vKind < 3.5) || vKind > 4.5;
          float edge = bloom ? 0.62 + 0.38 * pow(abs(cos(a * 2.5 + vSeed * 6.0)), 0.7) : vKind > 3.5 ? 0.85 + 0.1 * cos(a * 6.0 + vSeed * 9.0) : 0.72 + 0.2 * cos(a * 3.0 + vSeed * 6.0) + 0.08 * cos(a * 7.0 + vSeed * 13.0);
          if (r > edge) discard;
          vec3 alb = vAlb * (0.8 + 0.35 * (vUv.y * 0.5 + 0.5));
          if (bloom) alb = mix(vec3(1.0, 0.85, 0.45), alb, smoothstep(0.12, 0.22, r));
          vec3 col = alb * vLight;
          gl_FragColor = vec4(mix(col, vHaze.rgb, vHaze.a), 1.0);
        }`,
    }),
  )
  leaves.frustumCulled = false
  leaves.renderOrder = 1
  group.add(leaves)

  // the crown's and the bushes' shadows: balls only the sun's cameras see
  const balls = [...village.crown.filter(c => !c.kind).map(c => ({ c: c.c, r: c.r * 0.82 })), ...village.bushes.map(b => ({ c: b.clone().setY(b.y + 0.5), r: 0.6 }))]
  const shade = new THREE.Mesh(mergeGeometries(balls.map(b => new THREE.IcosahedronGeometry(b.r, 1).scale(1, 0.75, 1).translate(b.c.x, b.c.y, b.c.z)))!)
  shade.layers.set(CASTER)
  shade.layers.enable(CASTER_FAR)
  group.add(shade)

  const update = (eye: THREE.Vector3) => {
    const r = regionOf(eye.x, eye.z)
    for (const c of chunks) {
      const x = c.x + Math.round((eye.x - c.x) / TILE) * TILE, z = c.z + Math.round((eye.z - c.z) / TILE) * TILE
      const s = (c.mesh.geometry as THREE.InstancedBufferGeometry).boundingSphere!
      const far = Math.hypot(x - eye.x, z - eye.z) > FADE.y + 2 + s.radius
      const outside = Math.abs(x - r.x) > r.half + s.radius || Math.abs(z - r.z) > r.half + s.radius
      c.mesh.visible = !far && !outside
      if (!c.mesh.visible) continue
      // (its ball spans the ground's heights under it: off an isle the map reads -20, so those don't count)
      let lo = Infinity, hi = -Infinity
      for (const [u, v] of SPOTS) {
        const y = mapAt(x + u * c.half, z + v * c.half, m4)[0]
        if (y > -19) (lo = Math.min(lo, y)), (hi = Math.max(hi, y))
      }
      if (lo > hi) lo = hi = 0
      s.center.set(x, (lo + hi) / 2, z)
      s.radius = c.r0 + (hi - lo) / 2
    }
  }
  return { group, leaves, update }
}
