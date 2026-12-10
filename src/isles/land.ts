import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { LIT_GLSL, SKY_GLSL, litUniforms } from './look'
import { FAR, MAPPED, MAP, farTop, rimAt, topOf, type Isle } from './shape'

// The isles' solid things (AGENTS.md "The Isles"): their grassy tops, the rock they hang from, and (village.ts) all
// that's built on them. Parts are put together in a Kit and merged, one mesh per material; one program paints every
// surface by its type (`S`), in the shader, with no textures but the baked noise and the main isle's map.

export const S = { top: 0, wild: 1, rock: 2, plaster: 3, stone: 4, wood: 5, moss: 6, glow: 7, cloth: 8, banner: 9, flag: 10, bark: 11, iron: 12, window: 13, thatch: 14, pad: 15, awning: 16, floor: 17, rug: 18, paint: 19, pane: 20, crystal: 21, koi: 22, chart: 23 }
/** Add to a surface type for a part indoors: lit by the room (its lamps, a little daylight), not the sky. */
export const IN = 32

const VERT = /* glsl */ `
  attribute vec3 aCol;
  attribute float aSurf, aSway;
  uniform float uNow;
  uniform vec4 uWind;
  varying vec3 vPos, vW, vN, vCol;
  varying vec2 vUv;
  varying float vSurf;
  void main() {
    vec3 p = position;
    if (aSway > 0.0) {
      // cloth and leaves in the wind (aSway: how far from what holds them)
      float t = uNow * 1.9 + p.x * 0.31 + p.z * 0.23;
      p.xz += uWind.xy * (sin(t) * 0.6 + sin(t * 2.3 + 1.7) * 0.3 + 0.5) * aSway * 0.16;
      p.y += sin(t * 1.4 + p.y) * aSway * 0.025;
    }
    vec4 w = modelMatrix * vec4(p, 1.0);
    vPos = w.xyz;
    vW = p;
    vN = mat3(modelMatrix) * normal;
    vCol = aCol;
    vUv = uv;
    vSurf = aSurf;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`

// the grass's colour at a place (the ground's and the blades' both: flora.ts), and flowers seen from afar as specks
export const GROUND_GLSL = /* glsl */ `
  vec3 grassCol(vec2 xz) {
    float a = nz(xz * 0.019), b = nz2(xz * 0.083);
    vec3 c = mix(vec3(0.2, 0.4, 0.08), vec3(0.5, 0.6, 0.14), smoothstep(0.3, 0.78, a * 0.65 + b * 0.5));
    return mix(c, vec3(0.14, 0.33, 0.09), smoothstep(0.58, 0.85, nz(xz * 0.05 + 3.0)) * 0.5);
  }
  // little flowers far off, as specks (near, the real ones stand over them: flora.ts)
  vec3 specks(vec3 alb, vec2 xz, float amount) {
    float c = cells(xz * 0.21);
    float h = fract(sin(dot(floor(xz * 3.36), vec2(12.9898, 78.233))) * 43758.5453);
    vec3 f = h < 0.4 ? vec3(0.6, 0.45, 0.95) : h < 0.7 ? vec3(0.95, 0.92, 0.85) : vec3(0.95, 0.55, 0.75);
    return mix(alb, f, (1.0 - smoothstep(0.08, 0.16, c)) * amount);
  }
`

const FRAG = /* glsl */ `
  ${LIT_GLSL}
  ${SKY_GLSL}
  ${GROUND_GLSL}
  uniform sampler2D uMap;
  uniform float uNight;
  varying vec3 vPos, vW, vN, vCol;
  varying vec2 vUv;
  varying float vSurf;
  vec4 mapAt(vec2 xz) { return texture2D(uMap, xz / ${(2 * MAP.half).toFixed(1)} + 0.5); }
  // planar coordinates on a surface, by which way it faces
  vec2 face(vec3 p, vec3 n) { vec3 a = abs(n); return a.y > max(a.x, a.z) ? p.xz : a.x > a.z ? p.zy : p.xy; }
  void main() {
    bool inside = vSurf > ${IN - 0.5};
    int s = int(vSurf + 0.5) - (inside ? ${IN} : 0);
    vec3 n = dot(vN, vN) > 1e-10 ? normalize(vN) : vec3(0.0, 1.0, 0.0);
    if (!gl_FrontFacing) n = -n;
    vec2 xz = vW.xz;
    vec4 m = mapAt(xz);
    // (anything standing on the main isle is darker where it meets the ground)
    float lift = vW.y - m.r;
    float ao = abs(xz.x) < ${MAP.half.toFixed(1)} && abs(xz.y) < ${MAP.half.toFixed(1)} ? mix(0.55, 1.0, smoothstep(0.0, 0.9, lift)) : 1.0;
    vec3 alb = vCol, emit = vec3(0.0);
    float under = 0.0; // light up off the clouds below
    if (s == ${S.top}) {
      ao = 1.0;
      float b = nz2(xz * 0.31);
      vec3 dirt = mix(vec3(0.36, 0.26, 0.17), vec3(0.5, 0.4, 0.29), b);
      // (near, it's what shows between the blades: their roots' colour, in their shade; far, the blades' own)
      float near = 1.0 - smoothstep(12.0, 22.0, length(vPos));
      alb = mix(dirt, grassCol(xz) * mix(1.02, 0.84, near * m.a), m.a);
      alb = specks(alb, xz, m.b * 0.8 * (1.0 - near * 0.7));
      // the rock comes through where it's steep
      alb = mix(alb, vec3(0.42, 0.37, 0.44), smoothstep(0.55, 0.35, n.y));
    } else if (s == ${S.wild}) {
      alb = specks(grassCol(xz * 1.3 + 50.0), xz, smoothstep(0.55, 0.8, nz(xz * 0.03)) * 0.6);
      alb = mix(alb, vec3(0.42, 0.37, 0.44), smoothstep(0.6, 0.35, n.y));
      ao = 1.0;
    } else if (s == ${S.rock}) {
      // strata, warm and lavender, streaked down; moss over the lip; darker toward the point; lit from the clouds below
      float t = vCol.r;
      float st = nz(vec2(vW.y * 0.035 + nz(xz * 0.012) * 0.9, 0.37));
      alb = mix(vec3(0.34, 0.29, 0.38), vec3(0.5, 0.39, 0.36), smoothstep(0.35, 0.65, st));
      alb *= 0.78 + 0.4 * nz2(vec2((xz.x + xz.y) * 0.09, vW.y * 0.012));
      alb *= 1.0 - 0.25 * smoothstep(0.45, 0.6, cells(face(vW, n) * 0.07));
      // fissures, down the cliffs
      alb *= 1.0 - 0.32 * smoothstep(0.6, 0.74, nz(vec2(face(vW, n).x * 0.07, vW.y * 0.004 + 0.3)));
      float moss = (1.0 - smoothstep(0.02, 0.1 + 0.08 * nz(xz * 0.1), t)) * smoothstep(-0.4, 0.3, n.y + 0.4);
      alb = mix(alb, vec3(0.2, 0.36, 0.1), moss);
      alb *= mix(1.0, 0.72, t);
      under = 0.5;
      ao = 1.0;
    } else if (s == ${S.plaster}) {
      float mot = nz(face(vW, n) * 0.35) * 0.6 + nz2(face(vW, n) * 1.3) * 0.4;
      alb = vCol * (0.88 + 0.2 * mot);
      alb = mix(alb, vec3(0.3, 0.36, 0.2), (1.0 - smoothstep(0.0, 0.5, lift)) * 0.5);
    } else if (s == ${S.stone} || s == ${S.flag}) {
      vec2 q = face(vW, n) * (s == ${S.flag} ? 0.9 : 0.55);
      float c = cells(q * 0.25);
      float id = fract(sin(dot(floor(q * 4.0) + floor(c * 7.0), vec2(7.1, 3.3))) * 913.7);
      alb = vCol * (0.82 + 0.3 * nz(q * 0.3) + 0.08 * id);
      if (s == ${S.flag}) {
        // a stepping stone: darker at its edge, moss creeping in
        float r = length(vUv - 0.5) * 2.0;
        alb *= 1.0 - 0.3 * smoothstep(0.75, 1.0, r) * step(0.5, n.y);
        alb = mix(alb, vec3(0.22, 0.36, 0.12), smoothstep(0.62, 0.8, nz2(xz * 0.7)) * 0.5);
      } else alb = mix(alb, vec3(0.24, 0.36, 0.14), smoothstep(0.6, 0.78, nz(q * 0.2 + 4.0)) * smoothstep(0.2, 0.8, n.y) * 0.6);
    } else if (s == ${S.wood}) {
      vec3 a = abs(n);
      float g = nz2(vec2(a.y > 0.7 ? vW.x + vW.z : (a.x > a.z ? vW.z : vW.x) * 9.0, vW.y * 0.6) * vec2(0.6, 0.1));
      alb = vCol * (0.75 + 0.45 * g);
    } else if (s == ${S.moss}) {
      // the roofs: moss and turf, lumpy, with flowers in it
      vec2 q = xz * 1.4 + vW.y;
      alb = mix(vec3(0.15, 0.32, 0.08), vec3(0.4, 0.52, 0.12), smoothstep(0.3, 0.75, nz(q * 0.05) * 0.6 + nz2(q * 0.2) * 0.5));
      alb = specks(alb, xz + vW.y * 0.7, 0.9);
      ao = mix(0.75, 1.0, smoothstep(-0.2, 0.5, n.y));
    } else if (s == ${S.glow}) {
      emit = vCol;
      alb = vec3(0.0);
    } else if (s == ${S.window}) {
      // a round window, lamplit: warm at the middle, its bars dark
      vec2 u = vUv - 0.5;
      float bar = max(1.0 - smoothstep(0.025, 0.04, abs(u.x)), 1.0 - smoothstep(0.025, 0.04, abs(u.y)));
      bar = max(bar, smoothstep(0.4, 0.46, length(u)));
      emit = vCol * (1.0 - 0.55 * length(u) * 2.0) * (1.0 - bar);
      alb = vec3(0.25, 0.16, 0.1) * bar;
    } else if (s == ${S.cloth} || s == ${S.banner} || s == ${S.awning}) {
      alb = vCol;
      // (an awning: its colour in stripes with cream, a scalloped hem)
      if (s == ${S.awning}) alb = mix(vCol, vec3(0.95, 0.9, 0.8), step(0.5, fract(vUv.x * 5.0)));
      if (s == ${S.banner}) {
        // a four-pointed star, in gold thread
        vec2 u = (vUv - vec2(0.5, 0.58)) * vec2(1.0, 1.25);
        vec2 a = abs(u);
        float star = (a.x * 6.0 + a.y) * (a.y * 6.0 + a.x) < 0.75 ? 1.0 : 0.0;
        alb = mix(alb, vec3(0.95, 0.78, 0.45), star);
        alb *= 1.0 - 0.35 * smoothstep(0.42, 0.5, max(abs(vUv.x - 0.5), 0.0));
      }
      // (the sun comes through cloth)
      float back = max(-dot(n, uSun), 0.0);
      emit = alb * uSunTint * 3.4 * 0.25 * back * sunShadow(vPos, -n);
    } else if (s == ${S.bark}) {
      float f = nz2(vec2(atan(vN.z, vN.x) * 3.0, vW.y * 0.08));
      alb = vCol * (0.65 + 0.6 * f);
    } else if (s == ${S.iron}) {
      alb = vec3(0.07, 0.06, 0.07);
    } else if (s == ${S.pad}) {
      // a lily pad: veined from its middle, paler at its rim
      vec2 u = vUv - 0.5;
      float r = length(u) * 2.0, vein = smoothstep(0.75, 1.0, abs(cos(atan(u.y, u.x) * 7.0)));
      alb = mix(vec3(0.1, 0.27, 0.09), vec3(0.3, 0.46, 0.13), r * 0.8 + 0.2 * nz2(xz * 2.0)) * (1.0 + 0.15 * vein * (1.0 - r));
      ao = 1.0;
    } else if (s == ${S.floor}) {
      // floorboards: planks along x, their joints, each its own shade
      vec2 f = vW.xz * vec2(1.0, 1.0 / 0.16);
      float row = floor(f.y), along = f.x + row * 1.37;
      float plank = fract(sin(row * 12.9898 + floor(along / 1.8) * 4.1) * 43758.5453);
      alb = vCol * (0.78 + 0.3 * plank) * (0.86 + 0.14 * nz2(vec2(along * 0.6, row))) * (1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.06, fract(f.y))));
      ao = 1.0;
    } else if (s == ${S.rug}) {
      // a round rug: rings of colour, a fringe of cream
      float r = length(vUv - 0.5) * 2.0;
      alb = mix(vCol, vec3(0.9, 0.82, 0.62), step(0.5, fract(r * 3.5)) * 0.55) * (0.9 + 0.1 * nz(vW.xz * 6.0));
      alb = mix(alb, vec3(0.86, 0.8, 0.66), smoothstep(0.92, 0.95, r));
      ao = 1.0;
    } else if (s == ${S.paint}) {
      // a painting: a sky, far hills, a meadow, a sun
      vec2 u = vUv;
      float hill = 0.45 + 0.08 * sin(u.x * 7.0 + vCol.r * 20.0) + 0.05 * sin(u.x * 17.0);
      alb = mix(vec3(0.95, 0.72, 0.62), vec3(0.55, 0.6, 0.9), u.y);
      alb = mix(alb, vec3(0.3, 0.45, 0.6), step(u.y, hill + 0.08) * 0.7);
      alb = mix(alb, vec3(0.35, 0.55, 0.2), step(u.y, hill));
      alb = mix(alb, vec3(1.0, 0.9, 0.6), 1.0 - smoothstep(0.07, 0.08, length(u - vec2(0.7, 0.72))));
      ao = 1.0;
    } else if (s == ${S.pane}) {
      // a window seen from inside: the day (or the night) through it, and its glazing bars
      vec2 u = vUv - 0.5;
      float bars = step(abs(u.x), 0.025) + step(abs(u.y), 0.025);
      emit = mix(mix(vec3(2.4, 2.2, 2.5), vec3(0.12, 0.15, 0.32), uNight), vec3(0.08, 0.06, 0.05), min(bars, 1.0));
      alb = vec3(0.0);
    } else if (s == ${S.crystal}) {
      // a crystal: its facets lit, and light from inside it brightest at its edges
      vec3 V = -normalize(vPos);
      float rim = pow(1.0 - abs(dot(n, V)), 2.0);
      alb = vCol * 0.35;
      emit = vCol * (0.45 + 1.6 * rim) * mix(1.0, 1.8, uNight) + vec3(1.0) * pow(max(dot(reflect(-V, n), uSun), 0.0), 40.0) * 2.0;
      ao = 1.0;
    } else if (s == ${S.koi}) {
      // a koi out of the water: orange and white in patches, wet and glossy
      float pat = nz(vUv * vec2(0.9, 0.5) + vCol.r);
      alb = mix(vec3(1.0, 0.4, 0.08), vec3(0.96, 0.94, 0.9), smoothstep(0.5, 0.56, pat));
      vec3 V = -normalize(vPos);
      emit = vec3(1.0) * pow(max(dot(reflect(-V, n), uSun), 0.0), 24.0) * 1.5 * uSunTint;
      ao = 1.0;
    } else if (s == ${S.chart}) {
      // a chart of the sky (the observatory's dome inside, a map on a desk): deep blue, a grid of brass lines, its
      // stars in gold and a band of the galaxy; they glow a little at night
      vec3 dd = -n;
      if (abs(n.y) > 0.98 && vCol.b > 0.25) dd = normalize(vec3(vUv.x - 0.5, 0.35, vUv.y - 0.5)); // (the desk's: flat)
      float la = asin(clamp(dd.y, -1.0, 1.0)), lo = atan(dd.z, dd.x);
      vec2 g = vec2(lo * 1.909859, la * 3.819719);
      vec2 w = max(fwidth(g), vec2(1e-4)), e = 0.5 - abs(fract(g) - 0.5);
      float line = max(1.0 - smoothstep(0.0, w.x * 1.3, e.x), 1.0 - smoothstep(0.0, w.y * 1.3, e.y));
      vec3 q = dd * 26.0, cell = floor(q);
      float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      vec3 sp = cell + 0.5 + 0.35 * (vec3(fract(h * 7.1), fract(h * 13.3), fract(h * 3.7)) - 0.5);
      float star = h > 0.7 ? exp(-dot(q - sp, q - sp) * (h > 0.97 ? 40.0 : 160.0)) * (h > 0.97 ? 1.6 : 1.0) : 0.0;
      float band = exp(-pow(dot(dd, normalize(vec3(0.35, 0.3, 0.88))) / 0.18, 2.0)) * (0.5 + 0.5 * nz(vec2(lo, la) * 0.4));
      alb = vCol + vec3(0.09, 0.08, 0.16) * band + vec3(0.55, 0.42, 0.2) * line * 0.6;
      emit = vec3(1.0, 0.82, 0.45) * star * (0.8 + 2.2 * uNight) + vec3(0.25, 0.22, 0.5) * band * 0.15 * (0.3 + uNight);
      ao = 1.0;
    } else if (s == ${S.thatch}) {
      alb = vCol * (0.8 + 0.35 * nz2(vec2(vW.x + vW.z, vW.y * 4.0) * 0.5));
    }
    // indoors: a little daylight, warm, through the windows (none at night); the room's own lamps
    vec3 col = inside ? alb * mix(vec3(0.62, 0.56, 0.52), vec3(0.07, 0.07, 0.1), uNight) * (0.75 + 0.25 * n.y) + lampLight(alb, n, vPos) + emit : lit(alb, n, vPos, ao) + emit;
    col += alb * uBelow * 0.35 * under * max(-n.y, 0.0);
    gl_FragColor = vec4(air(col, vPos, uSun), 1.0);
  }`

export function isleMaterial(map: THREE.Texture, side: THREE.Side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    uniforms: { ...litUniforms(), uMap: { value: map } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side,
  })
}

// ---- the Kit: parts, each a surface type and a colour, merged into one mesh
const _c = new THREE.Color()
export class Kit {
  readonly parts: THREE.BufferGeometry[] = []
  add(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, surf: number, col: THREE.ColorRepresentation | [number, number, number] = 0xffffff, sway: number | ((p: THREE.Vector3) => number) = 0) {
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', g.getAttribute('position').clone())
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    out.setAttribute('normal', g.getAttribute('normal').clone())
    const n = out.getAttribute('position').count
    out.setAttribute('uv', g.getAttribute('uv') ? g.getAttribute('uv').clone() : new THREE.BufferAttribute(new Float32Array(n * 2), 2))
    if (g.index) out.setIndex(g.index.clone())
    else out.setIndex([...Array(n).keys()])
    if (m) out.applyMatrix4(m)
    const c = Array.isArray(col) ? col : (_c.set(col), [_c.r, _c.g, _c.b])
    const cs = new Float32Array(n * 3), ss = new Float32Array(n).fill(surf), ws = new Float32Array(n)
    const p = out.getAttribute('position'), v = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      cs.set(c, i * 3)
      ws[i] = typeof sway === 'number' ? sway : sway(v.fromBufferAttribute(p, i))
    }
    out.setAttribute('aCol', new THREE.BufferAttribute(cs, 3))
    out.setAttribute('aSurf', new THREE.BufferAttribute(ss, 1))
    out.setAttribute('aSway', new THREE.BufferAttribute(ws, 1))
    this.parts.push(out)
    return out
  }
  mesh(material: THREE.Material) {
    const m = new THREE.Mesh(mergeGeometries(this.parts, false)!, material)
    m.geometry.computeBoundingSphere()
    m.matrixAutoUpdate = false
    return m
  }
}

// ---- the isles' ground: a mapped isle's top (a grid, its edge pulled onto the rim) and every isle's rock under it
function gridTopGeometry(s: Isle) {
  const step = 0.5, half = Math.ceil(s.r * 1.45), n = Math.round((2 * half) / step) + 1
  const pos = new Float32Array(n * n * 3), inside = new Uint8Array(n * n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let x = -half + i * step, z = -half + j * step
      const d = Math.hypot(x, z), R = rimAt(s, Math.atan2(z, x)) - 0.05
      inside[j * n + i] = d < R ? 1 : 0
      if (d >= R) (x *= R / d), (z *= R / d)
      pos.set([s.x + x, topOf(s, s.x + x, s.z + z), s.z + z], (j * n + i) * 3)
    }
  const idx: number[] = []
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1
      if (inside[a] + inside[b] + inside[c] + inside[d] === 0) continue
      idx.push(a, c, b, b, c, d)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// the top of a far isle: rings out from its middle
function farTopGeometry(s: Isle, seg: number, rings: number) {
  const pos: number[] = [0, s.y + farTop(s, 0, 0), 0]
  for (let k = 1; k <= rings; k++)
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, r = rimAt(s, a) * (k / rings) * (k === rings ? 0.999 : 1)
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      pos.push(x, s.y + farTop(s, x, z), z)
    }
  const idx: number[] = []
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i)
  for (let k = 1; k < rings; k++)
    for (let i = 0; i < seg; i++) {
      const a = 1 + (k - 1) * seg + i, b = 1 + (k - 1) * seg + ((i + 1) % seg), c = a + seg, d = b + seg
      idx.push(a, b, c, b, d, c)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g.translate(s.x, 0, s.z)
}

// The rock an isle hangs from: rings down from its rim, narrowing to a point, rough with ledges. aCol.r: how far down.
function rockGeometry(s: Isle, seg: number, rings: number, topAt: (x: number, z: number) => number) {
  const pos: number[] = [], t: number[] = []
  const low = s.y - 3
  for (let k = 0; k <= rings; k++) {
    const f = k / rings
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, R = rimAt(s, a), ca = Math.cos(a), sa = Math.sin(a)
      // (the first ring is the grass's own edge, where its top ends: anywhere under it, you'd see through the gap into
      // the hollow isle and out to the sky, a pale seam all round; the second is the lip)
      const edge = s.main || s.town ? R - 0.05 : R * 0.999, top = topAt(ca * edge, sa * edge)
      let r: number, y: number
      if (k === 0) (r = edge), (y = top + 0.01)
      else if (k === 1) (r = R + 0.1), (y = top - 0.45)
      else {
        // a cliff first, nearly sheer, then the rock tapers to its point: an upturned bell
        const u = (k - 1) / (rings - 1), j = Math.min(1, (k - 2) / (rings - 1) * 6)
        const cliff = 0.28, v = Math.max(0, (u - cliff) / (1 - cliff))
        r = R * (u < cliff ? 1 - 0.1 * (u / cliff) ** 2 : 0.9 * (1 - Math.pow(v, 0.85) * 0.97) * (1 - 0.25 * v * (1 - v)))
        y = top + (low - top) * Math.min(1, u * 4) - s.depth * (u < cliff ? u * 0.55 : 0.55 * cliff + ((u - cliff) * (1 - 0.55 * cliff)) / (1 - cliff))
        const rough = noiseRing(s.seed, a, u)
        r *= 1 + 0.16 * rough * j
        r += Math.sin(y * 0.55 + rough * 3) * 0.35 * j * Math.min(4, s.r * 0.08)
      }
      pos.push(s.x + ca * r, y, s.z + sa * r)
      t.push(k < 2 ? 0 : (k - 1) / (rings - 1))
    }
  }
  const idx: number[] = []
  for (let k = 0; k < rings; k++)
    for (let i = 0; i < seg; i++) {
      const a = k * seg + i, b = k * seg + ((i + 1) % seg), c = a + seg, d = b + seg
      idx.push(a, b, c, b, d, c)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return { g, t }
}
// rough by angle and depth, seamless round the isle
function noiseRing(seed: number, a: number, u: number) {
  let v = 0, amp = 0.5, f = 1.6
  for (let o = 0; o < 4; o++, amp *= 0.5, f *= 2.1) v += amp * (Math.sin(Math.cos(a) * f * 2.3 + seed * 3.1 + u * f * 5.0) * Math.cos(Math.sin(a) * f * 2.9 - seed + u * f * 3.3))
  return v
}

const addRock = (kit: Kit, s: Isle, seg: number, rings: number, topAt: (x: number, z: number) => number) => {
  const { g, t } = rockGeometry(s, seg, rings, topAt)
  const part = kit.add(g, null, S.rock)
  const c = part.getAttribute('aCol') as THREE.BufferAttribute
  for (let i = 0; i < t.length; i++) c.setXYZ(i, t[i], 0, 0)
}

export function buildLand(material: THREE.Material) {
  const near = new Kit(), far = new Kit()
  for (const s of MAPPED) {
    near.add(gridTopGeometry(s), null, S.top)
    addRock(near, s, s.main ? 384 : 220, s.main ? 30 : 24, (x, z) => topOf(s, s.x + x, s.z + z))
  }
  for (const s of FAR) {
    const big = s.r > 20
    const kit = s.r < 12 ? near : far
    kit.add(farTopGeometry(s, big ? 96 : 40, big ? 14 : 6), null, S.wild)
    addRock(kit, s, big ? 128 : 48, big ? 22 : 12, (x, z) => s.y + farTop(s, x, z))
  }
  return { near: near.mesh(material), far: far.mesh(material) }
}
