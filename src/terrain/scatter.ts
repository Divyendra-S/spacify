import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { LAMP_GLSL } from '../render/lamps'
import { SHADOW_GLSL } from '../render/shadows'
import { GRID } from './tilegen'
import type { Terrain } from './terrain'

// Rocks on the ground: pebbles, cobbles and the odd knee-high block, everywhere on Vesk, in one draw.
//
// Nothing is stored. The draw is instanced over the terrain's own near tiles (the first `rockTiles` of its instance
// buffers, the ones within REACH) and shares their attributes, so each instance is a tile and carries a few hundred
// rocks as geometry. The vertex shader works out each rock from a hash of its tile and its number: where in the tile
// it lies (on the tile's own triangles, read from the terrain's atlas), how big, which way turned, how deep in the dust.
// Sizes follow a power law, and a tile's smallest rock grows with the tile, so every level of the quadtree holds the
// same number of rocks over a given size per square metre and there's no line where one level gives way to the next.
// Rocks too small to cover a pixel collapse to nothing. (Small Magic's grass works out its blades the same way: from
// a seed, on the GPU, every frame.)

const BIG = 40 // rocks per tile cut from 20 corners: the larger ones
const SMALL = 260 // and pebbles, from 8
const PER_TILE = BIG + SMALL
const RMIN = 0.0014 // a tile's smallest rock radius, per metre of tile width (3 cm on the finest tiles)
const RMAX = 0.42 // m: bigger than this needs a collider (none here)
const CAST_MIN = 0.07 // m: smaller rocks don't cast (they'd be under a texel of the near cascade)
export const REACH = 100 // m: rocks are drawn this far out (the terrain puts the tiles that hold them first)

// one tile's worth: rocks of unit size, each the hull of a handful of corners scattered round a lumpy ball (no two
// alike, and none of them a regular solid), and which rock each vertex belongs to
function tileGeometry() {
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const pos: number[] = [], rock: number[] = [], index: number[] = []
  let bigIndices = 0
  const v = new THREE.Vector3()
  for (let id = 0; id < PER_TILE; id++) {
    const corners: THREE.Vector3[] = [], n = id < BIG ? 20 : 8
    for (let i = 0; i < n; i++) {
      // spread over the ball (golden-angle spiral), each nudged and pushed in or out
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996 + rnd() * 0.9
      v.set(Math.cos(a) * r, y, Math.sin(a) * r).addScaledVector(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5), 0.35)
      corners.push(v.clone().setLength(0.7 + 0.45 * rnd()))
    }
    const hull = new ConvexGeometry(corners)
    hull.deleteAttribute('normal')
    if (hull.getAttribute('uv')) hull.deleteAttribute('uv')
    const g = mergeVertices(hull)
    const p = g.getAttribute('position'), v0 = pos.length / 3, ix = g.index!
    for (let i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i)), rock.push(id)
    for (let i = 0; i < ix.count; i++) index.push(v0 + ix.getX(i))
    if (id === BIG - 1) bigIndices = index.length
  }
  return { pos, rock, index, bigIndices }
}

// How a rock is lit (the boulders share it: ./boulders.ts). Wants vPos (camera-relative), vUp, vRound (out from the
// rock's middle) and vTone (0..1: which rock).
export const ROCK_FRAG = /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform vec3 uSun, uShine, uShineCol;
        uniform float uSunI;
        varying vec3 vPos, vUp, vRound;
        varying float vTone;
        ${LAMP_GLSL}
        ${SHADOW_GLSL}
        void main() {
          // flat faces: broken rock, not river stones
          vec3 n = cross(dFdx(vPos), dFdy(vPos));
          n = dot(n, n) > 1e-14 ? normalize(n) : normalize(vUp);
          if (dot(n, vPos) > 0.0) n = -n;
          // (four billion years of micrometeorites wear the edges: a little of the rounded normal in the flat one)
          vec3 nr = dot(vRound, vRound) > 1e-12 ? normalize(vRound) : n;
          n = normalize(mix(n, nr, 0.3 * step(0.0, dot(nr, n))));
          vec3 up = normalize(vUp);
          float dist = length(vPos);
          vec3 V = dist > 1e-6 ? -vPos / dist : vec3(0.0, 0.0, 1.0);
          // basalt darker than the soil, breccia and anorthosite paler; dust settled on whatever faces up
          // grain: vesicles, crystals and pits (value noise in the rock's own metres, fading out before it shimmers)
          vec3 gp = vRound * 9.0 + vTone * 37.0, gi = floor(gp), gf = fract(gp);
          gf = gf * gf * (3.0 - 2.0 * gf);
          float g = mix(mix(mix(fract(sin(dot(gi, vec3(7.1, 157.3, 113.7))) * 43758.5), fract(sin(dot(gi + vec3(1, 0, 0), vec3(7.1, 157.3, 113.7))) * 43758.5), gf.x),
                            mix(fract(sin(dot(gi + vec3(0, 1, 0), vec3(7.1, 157.3, 113.7))) * 43758.5), fract(sin(dot(gi + vec3(1, 1, 0), vec3(7.1, 157.3, 113.7))) * 43758.5), gf.x), gf.y),
                        mix(mix(fract(sin(dot(gi + vec3(0, 0, 1), vec3(7.1, 157.3, 113.7))) * 43758.5), fract(sin(dot(gi + vec3(1, 0, 1), vec3(7.1, 157.3, 113.7))) * 43758.5), gf.x),
                            mix(fract(sin(dot(gi + vec3(0, 1, 1), vec3(7.1, 157.3, 113.7))) * 43758.5), fract(sin(dot(gi + vec3(1, 1, 1), vec3(7.1, 157.3, 113.7))) * 43758.5), gf.x), gf.y), gf.z);
          float gw = 1.0 - smoothstep(0.02, 0.08, fwidth(gp.x) / 9.0 * 9.0);
          float alb = mix(0.07, 0.2, vTone * vTone) * (1.0 + (g - 0.5) * 0.45 * gw);
          alb = mix(alb, 0.13, smoothstep(0.35, 0.95, dot(n, up)) * 0.65 * (0.7 + 0.6 * g));
          float mu0 = max(dot(n, uSun), 0.0), mu = max(dot(n, V), 0.0);
          float lit = mix(mu0, min(2.0 * mu0 / (mu0 + mu + 1e-4), 2.0), 0.3);
          lit *= smoothstep(-0.03, 0.05, dot(up, uSun));
          if (lit > 0.0) lit *= 0.025 + 0.975 * sunShadow(vPos, n);
          vec3 col = vec3(alb) * vec3(1.0, 0.97, 0.93) * lit * 3.4 * uSunI;
          // the sunlit ground round it lights its shaded sides and underhangs
          col += vec3(alb) * 0.14 * max(dot(up, uSun), 0.0) * 3.4 * uSunI * (0.5 - 0.5 * dot(n, up));
          col += vec3(alb) * uShineCol * max(dot(n, uShine), 0.0);
          col += vec3(alb) * 0.006;
          col += lampLight(vec3(alb), n, vPos);
          gl_FragColor = vec4(col, 1.0);
          ${LOGDEPTH_FRAG}
        }`

export class Scatter {
  readonly mesh: THREE.Mesh
  readonly depth: THREE.Mesh // its stand-in for the near cascade of the sun's shadows
  readonly uniforms = {
    uPx: { value: 1000 }, // pixels per unit of tan: half the viewport's height times the projection's y scale
    uClear: { value: [new THREE.Vector4(0, -1e7, 0, 0), new THREE.Vector4(0, -1e7, 0, 0)] }, // camera-relative centre, inner radius
    uClearK: { value: [new THREE.Vector4(1, 1, RMAX, 0), new THREE.Vector4(1, 1, RMAX, 0)] }, // outer radius, density inside, largest rock inside
  }
  readonly shared: Record<string, THREE.IUniform> // the uniforms its material reads (the boulders' reads them too)
  private readonly geo: THREE.InstancedBufferGeometry
  private readonly depthGeo: THREE.InstancedBufferGeometry

  constructor(private readonly terrain: Terrain) {
    const t = tileGeometry()
    const make = () => {
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3))
      g.setAttribute('aRock', new THREE.Float32BufferAttribute(t.rock, 1))
      for (const k of ['aOrigin', 'aCenter', 'aTile', 'aFace']) g.setAttribute(k, terrain.geo.getAttribute(k))
      g.setIndex(t.index)
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
      g.instanceCount = 0
      return g
    }
    this.geo = make()
    this.depthGeo = make()
    this.depthGeo.setDrawRange(0, t.bigIndices) // (only the big ones cast: the pebbles are under a texel)
    const T = terrain.uniforms
    const uniforms = (this.shared = {
      ...this.uniforms,
      uFine: T.uFine, uCoarse: T.uCoarse, uRot: T.uRot,
      uSun: T.uSun, uSunI: T.uSunI, uShine: T.uShine, uShineCol: T.uShineCol,
      uLampPos: T.uLampPos, uLampCol: T.uLampCol,
      uShadowOn: T.uShadowOn, uShadowSun: T.uShadowSun, uShadowM0: T.uShadowM0, uShadowM1: T.uShadowM1, uShadow0: T.uShadow0, uShadow1: T.uShadow1,
    })
    const vert = (depth: boolean) => /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      precision highp sampler2DArray;
      uniform sampler2DArray uFine, uCoarse;
      uniform mat3 uRot;
      uniform float uPx;
      uniform vec4 uClear[2], uClearK[2];
      attribute vec3 aOrigin, aCenter;
      attribute vec4 aTile, aFace;
      attribute float aRock;
      varying vec3 vPos, vUp, vRound;
      varying float vTone;
      uint rkH(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
      float rkF(inout uint s) { s = rkH(s); return float(s >> 8u) / 16777216.0; }
      float rkCell(ivec3 c) { return float(rkH(uint(c.x) * 73856093u ^ uint(c.y) * 19349663u ^ uint(c.z) * 83492791u) >> 8u) / 16777216.0; }
      float rkNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        ivec3 c = ivec3(i);
        return mix(mix(mix(rkCell(c), rkCell(c + ivec3(1, 0, 0)), f.x), mix(rkCell(c + ivec3(0, 1, 0)), rkCell(c + ivec3(1, 1, 0)), f.x), f.y),
                   mix(mix(rkCell(c + ivec3(0, 0, 1)), rkCell(c + ivec3(1, 0, 1)), f.x), mix(rkCell(c + ivec3(0, 1, 1)), rkCell(c + ivec3(1, 1, 1)), f.x), f.y), f.z);
      }
      // a point on a tile at grid coordinates g, on the same two triangles per quad its index draws
      vec3 rkAt(sampler2DArray t, vec2 g, int L) {
        ivec2 i = min(ivec2(g), ivec2(${GRID - 2}));
        vec2 f = g - vec2(i);
        vec3 a = texelFetch(t, ivec3(i, L), 0).xyz, d = texelFetch(t, ivec3(i + 1, L), 0).xyz;
        if (f.x > f.y) { vec3 b = texelFetch(t, ivec3(i.x + 1, i.y, L), 0).xyz; return a + f.x * (b - a) + f.y * (d - b); }
        vec3 c = texelFetch(t, ivec3(i.x, i.y + 1, L), 0).xyz;
        return a + f.y * (c - a) + f.x * (d - c);
      }
      void main() {
        // its size: a power law from the tile's smallest rock up (the first ${BIG} take the top of it)
        float rmin = aFace.z * ${RMIN.toFixed(5)}, split = rmin * ${Math.sqrt(PER_TILE / BIG).toFixed(4)};
        bool big = aRock < ${BIG}.5;
        float lo = big ? split : rmin, hi = big ? ${RMAX.toFixed(3)} : min(split, ${RMAX.toFixed(3)});
        uint s = rkH(floatBitsToUint(aCenter.x) ^ rkH(floatBitsToUint(aCenter.y) ^ rkH(floatBitsToUint(aCenter.z)))) ^ rkH(uint(aRock) * 2654435761u + 1u);
        float r = lo < hi ? lo / sqrt(1.0 - rkF(s) * (1.0 - lo * lo / (hi * hi))) : 0.0;
        // (most rocks in a tile are too small to see from its nearest edge: gone before the atlas is read)
        float near = max(length(aOrigin) - aFace.z * 0.75, 0.5);
        ${depth ? `if (r < ${CAST_MIN}) r = 0.0;` : ''}
        if (r * uPx / near < 0.5 || near > ${REACH.toFixed(1)}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        // where it lies
        vec2 g = vec2(rkF(s), rkF(s)) * ${(GRID - 1).toFixed(1)};
        int L = int(aTile.x + 0.5);
        vec3 fl = rkAt(uFine, g, L), cl = rkAt(uCoarse, g, L);
        float k = clamp((length(aOrigin + uRot * fl) - aTile.y) / max(aTile.z - aTile.y, 1e-3), 0.0, 1.0);
        vec3 lp = mix(fl, cl, k), body = aCenter + lp;
        vec3 c = aOrigin + uRot * lp, up = uRot * normalize(body);
        // rockier ground and smoother, in drifts tens of metres across; and the ground that's been cleared
        float dens = mix(0.18, 1.0, smoothstep(0.25, 0.8, rkNoise(body / 80.0)));
        float cap = ${RMAX.toFixed(3)};
        for (int i = 0; i < 2; i++) {
          float m = smoothstep(uClear[i].w, uClearK[i].x, length(c - uClear[i].xyz));
          dens *= mix(uClearK[i].y, 1.0, m);
          cap = min(cap, mix(uClearK[i].z, ${RMAX.toFixed(3)}, m));
        }
        if (rkF(s) > dens || r > cap) r = 0.0;
        // under a pixel it's gone, and past REACH (both on the way, by shrinking, so nothing pops)
        float dist = length(c);
        r *= smoothstep(0.5, 1.4, r * uPx / max(dist, 0.1)) * (1.0 - smoothstep(${(REACH * 0.75).toFixed(1)}, ${REACH.toFixed(1)}, dist));
        if (r <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        // its shape and lie: squat, turned any way, tipped a little, sunk in the dust
        vec3 a = abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 t0 = normalize(cross(a, up)), b0 = cross(up, t0);
        float yaw = rkF(s) * 6.2832;
        vec3 T = cos(yaw) * t0 + sin(yaw) * b0;
        vec3 U = normalize(up + (T * (rkF(s) - 0.5) + cross(T, up) * (rkF(s) - 0.5)) * 0.6);
        T = normalize(T - U * dot(T, U));
        vec3 B = cross(T, U); // right-handed, or the faces turn inside out
        vec3 sc = vec3(0.75 + 0.55 * rkF(s), 0.4 + 0.45 * rkF(s), 0.75 + 0.55 * rkF(s)) * r;
        // (and each corner pushed in or out its own way for this rock, so no two of the same base shape match)
        vec3 q = position * sc * (0.8 + 0.4 * rkCell(ivec3(floor(position * 2.0 + 0.5)) + ivec3(int(s >> 20u))));
        float sink = sc.y * (0.2 + 0.4 * rkF(s));
        vec3 p = c + T * q.x + U * (q.y - sink) + B * q.z;
        vPos = p;
        vRound = T * q.x + U * q.y + B * q.z; // out from the rock's middle: its faces' edges, worn round
        vUp = up;
        vTone = rkF(s);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        ${LOGDEPTH_VERT}
      }`
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: vert(false),
      fragmentShader: ROCK_FRAG,
    })
    this.mesh = new THREE.Mesh(this.geo, material)
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.renderOrder = -3
    this.depth = new THREE.Mesh(
      this.depthGeo,
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: vert(true),
        fragmentShader: `${LOGDEPTH_FRAG_PARS}\nvoid main() {\n${LOGDEPTH_FRAG}\n}`,
        colorWrite: false,
      }),
    )
    this.depth.frustumCulled = false
    this.depth.matrixAutoUpdate = false
  }

  // Before the shadow pass renders cascade k: rocks cast only into the near one.
  readonly castFor = (k: number) => {
    this.depthGeo.instanceCount = k === 0 ? this.terrain.rockTiles : 0
  }

  // Each frame, after the terrain's update. `pxScale`: the projection's y scale times half the viewport's height.
  update(pxScale: number) {
    this.mesh.visible = this.terrain.mesh.visible
    this.geo.instanceCount = this.terrain.rockTiles
    this.uniforms.uPx.value = pxScale
  }

  // A stretch of cleared ground (a base, a town): camera-relative centre, full rocks from `outer` out; inside
  // `inner`, `density` of them and none bigger than `largest`.
  clear(i: number, at: THREE.Vector3, inner: number, outer: number, density: number, largest: number) {
    this.uniforms.uClear.value[i].set(at.x, at.y, at.z, inner)
    this.uniforms.uClearK.value[i].set(outer, density, largest, 0)
  }
}
