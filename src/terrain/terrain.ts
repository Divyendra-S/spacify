import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { LAMP_GLSL, lampUniforms } from '../render/lamps'
import { SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import { FACES, GRID, TEXELS, genTile, type TileInfo } from './tilegen'
import { veskShape, type Shape } from './vesk'
import { REACH as ROCK_REACH } from './scatter'
import { AIR_GLSL, airUniforms } from '../city/air'

// A planet's surface you can land on (PLAN.md §9.4): a quadtree on the cube-sphere, every visible tile drawn in ONE
// instanced draw call. Tiles are built in workers and live in two texture arrays (the "atlas"); the vertex shader reads
// each vertex's position from them, so one small grid geometry serves every tile at every level.
//
// Precision: tiles store positions relative to their own centre, and each frame the CPU (float64) works out where each
// tile's centre is relative to the camera. The GPU only ever adds small numbers.

const K = 2.5 // a tile splits once the camera is closer than K of its widths (~11 px quads at 1080p)
const MAX_INSTANCES = 1200
const UPLOADS_PER_FRAME = 8
const DETAIL_PERIOD = 25 // metres: the detail texture's largest repeat

class Node {
  state = 0 // 0 none, 1 being built, 2 resident
  layer = -1
  used = -1
  wanted = -1
  dist = 0
  cx = 0
  cy = 0
  cz = 0
  radius = 0
  rMin = 0
  rMax = 0
  children: Node[] | null = null
  constructor(
    readonly face: number,
    readonly level: number,
    readonly x: number,
    readonly y: number,
  ) {}
  set(info: TileInfo) {
    this.cx = info.cx
    this.cy = info.cy
    this.cz = info.cz
    this.radius = info.radius
    this.rMin = info.rMin
    this.rMax = info.rMax
  }
}

type Result = { node: Node; info: TileInfo; fine: Float32Array; coarse: Float32Array }

const wrap = (v: number) => ((v % DETAIL_PERIOD) + DETAIL_PERIOD) % DETAIL_PERIOD
const _c = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _sphere = new THREE.Sphere()
const CAST_REACH = [300, 1400] // m: tiles nearer than these cast shadows into the near and far cascades
const _frustum = new THREE.Frustum()

export class Terrain {
  readonly mesh: THREE.Mesh
  readonly shape: (x: number, y: number, z: number) => number
  readonly radius: number
  readonly uniforms
  readonly stats = { tiles: 0, building: 0, resident: 0, level: 0 }
  keep = 0 // m: tiles nearer than this are drawn even outside the view (they cast the sun's shadows into it)
  private vert = ''
  // the tiles that cast the sun's shadows go first in the instance buffers (those for the near cascade, then the far
  // one's), so the shadow pass can draw just them: castCounts[k] is how many cascade k needs (the rocks scattered on
  // the ground, terrain/scatter.ts, ride on the first `rockTiles` of them)
  private readonly tileLists: Node[][] = [[], [], [], []]
  private castGeo?: THREE.InstancedBufferGeometry
  readonly castCounts = [0, 0]
  rockTiles = 0 // the first of those, within the rocks' reach
  private readonly maxLevel: number
  private readonly roots: Node[] = []
  private readonly fineTex: THREE.DataArrayTexture
  private readonly coarseTex: THREE.DataArrayTexture
  private readonly free: number[] = []
  private readonly resident: Node[] = []
  private readonly workers: Worker[] = []
  private readonly inflight: number[] = []
  private readonly jobs = new Map<number, Node>()
  private nextJob = 1
  private readonly want: Node[] = []
  private readonly results: Result[] = []
  private frame = 0
  private readonly sizes: number[] = []
  private readonly occluder: number
  readonly geo: THREE.InstancedBufferGeometry
  private readonly aOrigin: THREE.InstancedBufferAttribute
  private readonly aCenter: THREE.InstancedBufferAttribute
  private readonly aTile: THREE.InstancedBufferAttribute
  private readonly aFace: THREE.InstancedBufferAttribute
  private readonly instanceAttrs: THREE.InstancedBufferAttribute[]
  private count = 0
  // this frame's view, in the body's frame
  private camX = 0
  private camY = 0
  private camZ = 0
  private camD = 0
  private rot = new THREE.Quaternion()
  private rel = new THREE.Vector3()
  private byPriority = (a: Node, b: Node) => a.level - b.level || a.dist - b.dist

  constructor(renderer: THREE.WebGLRenderer, shape: Shape, bake: THREE.Texture, detail: THREE.Texture, maxLevel = 13) {
    this.radius = shape.radius
    this.maxLevel = maxLevel
    this.shape = veskShape(shape)
    for (let l = 0; l <= maxLevel; l++) this.sizes.push((Math.PI * 0.5 * shape.radius) / (1 << l))
    this.occluder = shape.radius * (1 - shape.relief * 0.36) // below the lowest crater floor

    const gl = renderer.getContext() as WebGL2RenderingContext
    // 1024 tiles resident (~36 MB of float textures): enough for the full quadtree down to 0.8 m quads at the ground
    const layers = Math.min(1024, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number)
    const tex = () => {
      const t = new THREE.DataArrayTexture(new Float32Array(TEXELS * 4 * layers), GRID, GRID, layers)
      t.format = THREE.RGBAFormat
      t.type = THREE.FloatType
      t.minFilter = t.magFilter = THREE.NearestFilter
      t.generateMipmaps = false
      return t
    }
    this.fineTex = tex()
    this.coarseTex = tex()
    for (let i = layers - 1; i >= 0; i--) this.free.push(i)

    // the six faces, built now so there's always ground to draw
    const fine = new Float32Array(TEXELS * 4), coarse = new Float32Array(TEXELS * 4)
    for (let f = 0; f < 6; f++) {
      const n = new Node(f, 0, 0, 0)
      this.install({ node: n, info: genTile(this.shape, f, 0, 0, 0, fine, coarse), fine, coarse })
      this.roots.push(n)
    }

    const threads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))
    for (let i = 0; i < threads; i++) {
      const w = new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module' })
      w.postMessage({ type: 'init', shape })
      w.onmessage = (e: MessageEvent) => {
        const node = this.jobs.get(e.data.id)
        this.inflight[i]--
        if (!node) return
        this.jobs.delete(e.data.id)
        this.results.push({ node, info: e.data.info, fine: e.data.fine, coarse: e.data.coarse })
      }
      this.workers.push(w)
      this.inflight.push(0)
    }

    // one grid, plus a skirt hanging from each edge to hide cracks between levels
    const G = GRID, Q = G - 1
    const grid: number[] = []
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) grid.push(i, j, 0)
    const skirtStart = grid.length / 3
    const edges = [
      (k: number) => [k, 0],
      (k: number) => [k, Q],
      (k: number) => [0, k],
      (k: number) => [Q, k],
    ]
    for (const e of edges) for (let k = 0; k < G; k++) grid.push(...e(k), 1)
    const index: number[] = []
    const v = (i: number, j: number) => j * G + i
    for (let j = 0; j < Q; j++)
      for (let i = 0; i < Q; i++) index.push(v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j), v(i + 1, j + 1), v(i, j + 1))
    const s = (edge: number, k: number) => skirtStart + edge * G + k
    for (let k = 0; k < Q; k++) {
      index.push(v(k, 0), s(0, k), v(k + 1, 0), v(k + 1, 0), s(0, k), s(0, k + 1)) // j = 0, facing -b
      index.push(v(k, Q), v(k + 1, Q), s(1, k), v(k + 1, Q), s(1, k + 1), s(1, k)) // j = Q, facing +b
      index.push(v(0, k), v(0, k + 1), s(2, k), v(0, k + 1), s(2, k + 1), s(2, k)) // i = 0, facing -t
      index.push(v(Q, k), s(3, k), v(Q, k + 1), v(Q, k + 1), s(3, k), s(3, k + 1)) // i = Q, facing +t
    }
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('aGrid', new THREE.Float32BufferAttribute(grid, 3))
    geo.setIndex(index)
    const inst = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(MAX_INSTANCES * n), n).setUsage(THREE.DynamicDrawUsage)
    this.aOrigin = inst(3)
    this.aCenter = inst(3)
    this.aTile = inst(4)
    this.aFace = inst(4)
    geo.setAttribute('aOrigin', this.aOrigin)
    geo.setAttribute('aCenter', this.aCenter)
    geo.setAttribute('aTile', this.aTile)
    geo.setAttribute('aFace', this.aFace)
    this.instanceAttrs = [this.aOrigin, this.aCenter, this.aTile, this.aFace]
    geo.instanceCount = 0
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
    this.geo = geo

    this.uniforms = {
      uFine: { value: this.fineTex },
      uCoarse: { value: this.coarseTex },
      uBake: { value: bake },
      uDetail: { value: detail },
      uRot: { value: new THREE.Matrix3() },
      uRadius: { value: shape.radius },
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uSunI: { value: 1 },
      uShine: { value: new THREE.Vector3(0, 1, 0) },
      uTown: { value: new THREE.Vector4(0, 0, 0, -1e9) }, // the old town: centre (camera-relative) and radius
      uShineCol: { value: new THREE.Vector3() },
      ...lampUniforms,
      ...shadowUniforms,
      ...airUniforms,
    }
    const faces = FACES.map(F => `vec3(${F[3]}.0, ${F[4]}.0, ${F[5]}.0), vec3(${F[6]}.0, ${F[7]}.0, ${F[8]}.0)`).join(', ')
    const vert = /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        precision highp sampler2DArray;
        uniform sampler2DArray uFine, uCoarse;
        uniform mat3 uRot;
        uniform float uRadius;
        attribute vec3 aGrid;
        attribute vec3 aOrigin;
        attribute vec3 aCenter;
        attribute vec4 aTile; // atlas layer, morph start, morph end, skirt depth
        attribute vec4 aFace; // detail offset (m), tile width (m), face
        varying vec3 vPos, vN, vDir, vT, vB;
        varying vec2 vM;
        varying float vH;
        const vec3 TB[12] = vec3[12](${faces});
        vec3 unpackN(float w) {
          float iu = floor(w / 4096.0);
          float iv = w - iu * 4096.0;
          vec2 e = vec2(iu, iv) / 4095.0 * 2.0 - 1.0;
          vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
          float t = max(-n.z, 0.0);
          n.x += n.x >= 0.0 ? -t : t;
          n.y += n.y >= 0.0 ? -t : t;
          return n;
        }
        void main() {
          ivec3 tc = ivec3(int(aGrid.x + 0.5), int(aGrid.y + 0.5), int(aTile.x + 0.5));
          vec4 f = texelFetch(uFine, tc, 0);
          vec4 c = texelFetch(uCoarse, tc, 0);
          // slide toward the coarser grid with distance, so the next level up takes over seamlessly
          float d = length(aOrigin + uRot * f.xyz);
          float k = clamp((d - aTile.y) / max(aTile.z - aTile.y, 1e-3), 0.0, 1.0);
          vec3 lp = mix(f.xyz, c.xyz, k);
          vec3 n = mix(unpackN(f.w), unpackN(c.w), k);
          vec3 body = aCenter + lp;
          vec3 up = normalize(body);
          lp -= up * aGrid.z * aTile.w;
          vec3 p = aOrigin + uRot * lp;
          vPos = p;
          vN = uRot * (dot(n, n) > 1e-8 ? normalize(n) : up);
          vDir = up;
          vH = length(body) - uRadius;
          int fi = int(aFace.w + 0.5) * 2;
          vT = uRot * TB[fi];
          vB = uRot * TB[fi + 1];
          vM = aFace.xy + aGrid.xy * (aFace.z / ${(GRID - 1).toFixed(1)});
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          ${LOGDEPTH_VERT}
        }`
    this.vert = vert
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform samplerCube uBake;
        uniform sampler2D uDetail;
        uniform mat3 uRot;
        uniform vec3 uSun, uShine, uShineCol;
        uniform float uSunI;
        uniform vec4 uTown;
        varying vec3 vPos, vN, vDir, vT, vB;
        varying vec2 vM;
        varying float vH;
        ${LAMP_GLSL}
        ${SHADOW_GLSL}
        ${AIR_GLSL}
        // The ground under the dome (city/garden.ts): meadow, earth lanes, flagstones; lit the dome's way. After Small
        // Magic's land (MIT, LICENSES/small-magic.txt).
        vec3 gardenGround(vec3 p, vec3 n, float dist) {
          vec3 l = domeLocal(p);
          vec2 xz = l.xz;
          vec4 gk = gardenAt(xz);
          vec3 root, tip;
          meadow(xz, root, tip);
          // near, it's the dark between the blades; further, where the blades give out, the grass seen from above
          vec3 c = mix(root * 1.2, tip * 0.8, smoothstep(5.0, 44.0, dist));
          // the earth of the lanes: its edge ragged where the grass grows over it, and darker there (damp, and in the
          // grass's shade); pebbles, dark and pale, trodden into it
          // (only where there's a lane: its ragged edge reaches 0.31 past the map's own, so under 0.01 there's none)
          if (gk.r > 0.01) {
            float er = smoothstep(0.32, 0.68, gk.r + (aNoise(xz * 1.9 + 3.0) - 0.5) * 0.42 + (aNoise(xz * 5.3) - 0.5) * 0.2);
            vec3 earth = uEarth * (0.82 + 0.36 * smoothstep(0.3, 0.7, aNoise(xz * 1.3))) * (0.9 + 0.1 * aNoise(xz * 7.0));
            float pb = aNoise(xz * 15.0 + 17.0), near = 1.0 - smoothstep(6.0, 22.0, dist);
            earth *= (1.0 - 0.2 * smoothstep(0.8, 0.86, pb) * near) * (1.0 + 0.14 * smoothstep(0.1, 0.05, pb) * near);
            earth *= 1.0 - 0.32 * (1.0 - smoothstep(0.0, 0.45, er)) * step(0.02, er);
            c = mix(c, earth, er);
          }
          // flagstones, each its own shade, none square with the next; moss in some of the joints (the joints' width
          // on screen is taken before the branch: derivatives need every pixel of a quad)
          vec2 fc = xz / 0.95;
          float row = floor(fc.y);
          fc.x += 0.5 * mod(row, 2.0) + 0.37 * fract(sin(row * 127.1 + 3.0) * 43758.5453);
          float fw = fwidth(fc.x);
          if (gk.g > 0.0) {
            vec2 ff = fract(fc);
            float joint = min(min(ff.x, 1.0 - ff.x), min(ff.y, 1.0 - ff.y)) * 0.95;
            vec3 pave = vec3(0.4, 0.37, 0.33) * (0.8 + 0.34 * aHash(floor(fc) + 7.0)) * (0.94 + 0.1 * smoothstep(0.3, 0.7, aNoise(xz * 2.1)));
            pave *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.045 + fw, joint)) * (1.0 - smoothstep(0.05, 0.15, fw));
            pave = mix(pave, mix(uG4, uG2, 0.6) * 0.75, (1.0 - smoothstep(0.0, 0.03, joint)) * smoothstep(0.45, 0.6, aNoise(xz * 0.9 + 5.0)) * 0.8 * (1.0 - smoothstep(0.05, 0.15, fw)));
            c = mix(c, pave, gk.g);
          }
          vec3 up = normalize(uRot * vDir);
          float sun = smoothstep(-0.1, 0.55, dot(n, uSun)) * smoothstep(-0.03, 0.08, dot(up, uSun)) * uSunI;
          if (sun > 0.0) sun *= sunShadow(p, n) * cloudShade(xz);
          // (the grass shades its own ground: what's bare has the full sun)
          vec3 col = domeLit(c, sun * mix(1.0, 0.62, gk.a * (1.0 - gk.r) * (1.0 - gk.g)), 1.0);
          col += lampLight(c, n, p);
          return col;
        }
        void main() {
          float dist = length(vPos);
          float under = underDome(vPos);
          if (under > 0.999) {
            vec3 ng0 = dot(vN, vN) > 1e-8 ? normalize(vN) : normalize(uRot * vDir);
            gl_FragColor = vec4(air(gardenGround(vPos, ng0, dist), vPos, uSun), 1.0);
            ${LOGDEPTH_FRAG}
            return;
          }
          vec3 V = dist > 1e-6 ? -vPos / dist : vec3(0.0, 0.0, 1.0);
          vec4 bk = textureCube(uBake, vDir);
          vec3 nb = bk.xyz * 2.0 - 1.0;
          nb = uRot * (dot(nb, nb) > 1e-6 ? normalize(nb) : vDir);
          vec3 ng = dot(vN, vN) > 1e-8 ? normalize(vN) : nb;
          // far off, the bake holds finer relief than the coarse tiles do; close in, the tiles hold far more
          vec3 n = normalize(mix(ng, nb, smoothstep(4000.0, 30000.0, dist)));
          vec3 n0 = n;
          // regolith: grain, pebbles and clods at three scales, fading out with distance
          vec4 d0 = texture2D(uDetail, vM / ${DETAIL_PERIOD.toFixed(1)});
          vec4 d1 = texture2D(uDetail, vM / ${(DETAIL_PERIOD / 4).toFixed(2)});
          vec4 d2 = texture2D(uDetail, vM / ${(DETAIL_PERIOD / 20).toFixed(2)});
          vec2 slope = (d0.rg - 0.5) * 0.5 * (1.0 - smoothstep(600.0, 2500.0, dist))
                     + (d1.rg - 0.5) * 0.55 * (1.0 - smoothstep(60.0, 400.0, dist))
                     + (d2.rg - 0.5) * 0.6 * (1.0 - smoothstep(6.0, 60.0, dist));
          vec3 tn = normalize(vT - n * dot(vT, n)), bn = normalize(vB - n * dot(vB, n));
          n = normalize(n - (tn * slope.x + bn * slope.y));
          float alb = bk.a * (0.82 + 0.36 * d0.b * (1.0 - smoothstep(1500.0, 6000.0, dist)) + 0.2 * (d1.b - 0.5) * (1.0 - smoothstep(80.0, 500.0, dist)));
          // Lunar soil isn't Lambertian: a blend with Lommel-Seeliger keeps the full disc evenly bright, and the
          // opposition surge brightens the ground round your own shadow's direction.
          vec3 up = uRot * vDir;
          // (the grain's relief shades it, but a texture can't shadow itself: it stays within half again of the smooth
          // ground's light, or a slope turning from the sun breaks up into black specks like soot)
          float m0 = dot(n0, uSun), m1 = dot(n, uSun);
          float mu0 = max(m0, 0.0) * clamp(1.0 + (m1 - m0) / max(abs(m0), 0.12), 0.45, 1.55), mu = max(dot(n, V), 0.0);
          float ls = 2.0 * mu0 / (mu0 + mu + 1e-4);
          float g = acos(clamp(dot(uSun, V), -1.0, 1.0));
          float surge = 1.0 + 0.4 * exp(-g / 0.06);
          float lit = mix(mu0, min(ls, 2.0), 0.55) * surge;
          lit *= smoothstep(-0.03, 0.05, dot(up, uSun)); // past the terminator, the horizon has it
          // rocks, rims, buildings, ships: hard-edged and nearly black (a little scattered in off what's sunlit)
          if (lit > 0.0) lit *= 0.025 + 0.975 * sunShadow(vPos, ng);
          vec3 col = vec3(alb) * vec3(1.0, 0.97, 0.93) * lit * 3.4 * uSunI;
          col += vec3(alb) * uShineCol * max(dot(n, uShine), 0.0);
          col += vec3(alb) * 0.006;
          // in the old town, the sunlit walls light the ground's shade (as they do the streets': render/lit.ts)
          float town = 1.0 - smoothstep(uTown.w, uTown.w + 60.0, distance(vPos, uTown.xyz));
          col += vec3(alb) * 0.12 * 3.4 * 0.5 * uSunI * smoothstep(-0.02, 0.12, dot(up, uSun)) * town;
          col += lampLight(vec3(alb), n, vPos);
          if (under > 0.0) col = mix(col, gardenGround(vPos, n0, dist), under);
          gl_FragColor = vec4(air(col, vPos, uSun), 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    })
    this.mesh = new THREE.Mesh(geo, material)
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.renderOrder = -4
  }

  private install(r: Result) {
    const n = r.node
    let layer = this.free.pop()
    if (layer === undefined) layer = this.evict()
    if (layer === undefined) {
      n.state = 0 // no room this frame; ask again later
      return
    }
    n.layer = layer
    n.set(r.info)
    n.state = 2
    const o = layer * TEXELS * 4
    ;(this.fineTex.image.data as Float32Array).set(r.fine, o)
    ;(this.coarseTex.image.data as Float32Array).set(r.coarse, o)
    this.fineTex.addLayerUpdate(layer)
    this.coarseTex.addLayerUpdate(layer)
    this.fineTex.needsUpdate = true
    this.coarseTex.needsUpdate = true
    if (n.level > 0) this.resident.push(n)
  }

  // Free the layer of the tile least recently drawn (never one drawn in the last two frames).
  private evict() {
    let best = -1, age = this.frame - 2
    for (let i = 0; i < this.resident.length; i++) {
      const n = this.resident[i]
      if (n.used < age) (age = n.used), (best = i)
    }
    if (best < 0) return undefined
    const n = this.resident[best]
    this.resident[best] = this.resident[this.resident.length - 1]
    this.resident.pop()
    n.state = 0
    const layer = n.layer
    n.layer = -1
    return layer
  }

  // Each frame. `camBody`: the camera in the body's frame; `rot`: the body's orientation; `rel`: the body's centre
  // relative to the camera (all float64). `camera` sits at the origin (floating origin).
  // Before the shadow pass renders cascade k: draw only the tiles it needs.
  readonly castFor = (k: number) => {
    if (this.castGeo) this.castGeo.instanceCount = this.castCounts[k]
  }

  // The terrain's stand-in for the sun's shadow pass (render/shadows.ts): the same tiles and vertices, depth only.
  depthMesh() {
    const g = (this.castGeo = new THREE.InstancedBufferGeometry())
    g.setIndex(this.geo.index)
    for (const k in this.geo.attributes) g.setAttribute(k, this.geo.attributes[k])
    g.boundingSphere = this.geo.boundingSphere
    g.instanceCount = 0
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: this.vert,
        fragmentShader: `${LOGDEPTH_FRAG_PARS}\nvoid main() {\n${LOGDEPTH_FRAG}\n}`,
        colorWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1.5,
        polygonOffsetUnits: 2,
      }),
    )
    m.frustumCulled = false
    m.matrixAutoUpdate = false
    return m
  }

  update(camBody: THREE.Vector3, rot: THREE.Quaternion, rel: THREE.Vector3, camera: THREE.Camera) {
    this.frame++
    for (let k = 0; k < UPLOADS_PER_FRAME && this.results.length; k++) this.install(this.results.shift()!)

    this.camX = camBody.x
    this.camY = camBody.y
    this.camZ = camBody.z
    this.camD = camBody.length()
    this.rot.copy(rot)
    this.rel.copy(rel)
    this.uniforms.uRot.value.setFromMatrix4(_m.makeRotationFromQuaternion(rot))
    _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))

    this.count = 0
    this.want.length = 0
    this.stats.level = 0
    for (const l of this.tileLists) l.length = 0
    if (this.mesh.visible) for (const r of this.roots) this.visit(r)
    for (let k = 0; k < 4; k++) {
      for (const n of this.tileLists[k]) this.draw(n)
      if (k === 0) this.rockTiles = this.count
      if (k === 1 || k === 2) this.castCounts[k - 1] = this.count
    }

    // ask the workers for what's missing, coarse levels and near tiles first
    this.want.sort(this.byPriority)
    for (const n of this.want) {
      if (n.state !== 0) continue
      let w = 0
      for (let i = 1; i < this.workers.length; i++) if (this.inflight[i] < this.inflight[w]) w = i
      if (this.inflight[w] >= 2) break
      const id = this.nextJob++
      this.jobs.set(id, n)
      this.inflight[w]++
      n.state = 1
      this.workers[w].postMessage({ id, face: n.face, level: n.level, x: n.x, y: n.y })
    }

    const c = this.count
    this.geo.instanceCount = c
    for (const a of this.instanceAttrs) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, c * a.itemSize)
      a.needsUpdate = true
    }
    this.stats.tiles = c
    this.stats.building = this.jobs.size + this.results.length
    this.stats.resident = this.resident.length + 6
  }

  /** Ground known to be level (the dome's floor, where everything on it is drawn by its shader and the grass): a cap
   *  round `dir` (body frame, unit), `ang` radians across. A tile wholly inside it splits no further than `level`.
   *  `wall`: the angle out to the outside of the dome's wall. */
  flat: { dir: THREE.Vector3; ang: number; wall: number; level: number } | null = null
  /** Set each frame: the eye's inside the dome. From there its sky hides everything beyond the wall, and the ground
   *  outside shows only through `windows` (the gates' outer mouths: centre, body frame, and radius), so a tile wholly
   *  outside is drawn only when one of them could show it. */
  enclosed = false
  windows: { at: THREE.Vector3; r: number }[] = []

  private hidden(n: Node) {
    const f = this.flat!
    const cl = Math.sqrt(n.cx * n.cx + n.cy * n.cy + n.cz * n.cz)
    if (Math.acos(Math.min(1, (n.cx * f.dir.x + n.cy * f.dir.y + n.cz * f.dir.z) / cl)) - n.radius / cl < f.wall) return false
    const ex = n.cx - this.camX, ey = n.cy - this.camY, ez = n.cz - this.camZ, d = Math.sqrt(ex * ex + ey * ey + ez * ez)
    if (n.radius >= d) return false
    const grow = Math.asin(n.radius / d)
    for (const w of this.windows) {
      const ax = w.at.x - this.camX, ay = w.at.y - this.camY, az = w.at.z - this.camZ, L = Math.sqrt(ax * ax + ay * ay + az * az)
      const a = Math.acos(Math.max(-1, Math.min(1, (ex * ax + ey * ay + ez * az) / (d * L))))
      if (a < Math.atan(w.r / L) + grow) return false
    }
    return true
  }

  private levelled(n: Node) {
    const f = this.flat
    if (!f || n.level < f.level) return false
    const cl = Math.sqrt(n.cx * n.cx + n.cy * n.cy + n.cz * n.cz)
    const a = Math.acos(Math.min(1, (n.cx * f.dir.x + n.cy * f.dir.y + n.cz * f.dir.z) / cl))
    return a + n.radius / cl < f.ang
  }

  private visit(n: Node) {
    n.used = this.frame
    _c.set(n.cx, n.cy, n.cz).applyQuaternion(this.rot).add(this.rel)
    _sphere.center.copy(_c)
    _sphere.radius = n.radius
    const dx = n.cx - this.camX, dy = n.cy - this.camY, dz = n.cz - this.camZ
    const d = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - n.radius)
    if (d >= this.keep && !_frustum.intersectsSphere(_sphere)) return
    if (this.belowHorizon(n)) return
    if (this.enclosed && this.flat && this.hidden(n)) return
    if (n.level < this.maxLevel && d < K * this.sizes[n.level] && !this.levelled(n)) {
      const ch = n.children ?? (n.children = this.split(n))
      if (ch[0].state === 2 && ch[1].state === 2 && ch[2].state === 2 && ch[3].state === 2) {
        for (let i = 0; i < 4; i++) this.visit(ch[i])
        return
      }
      for (let i = 0; i < 4; i++) {
        const c = ch[i]
        c.used = this.frame
        if (c.state === 0) {
          c.dist = d
          this.want.push(c)
        }
      }
    }
    this.tileLists[d < ROCK_REACH ? 0 : d < CAST_REACH[0] ? 1 : d < CAST_REACH[1] ? 2 : 3].push(n)
  }

  private split(n: Node) {
    const l = n.level + 1, x = n.x * 2, y = n.y * 2
    return [new Node(n.face, l, x, y), new Node(n.face, l, x + 1, y), new Node(n.face, l, x, y + 1), new Node(n.face, l, x + 1, y + 1)]
  }

  // Hidden behind the body's curve? (Tested against a sphere lower than any ground.)
  private belowHorizon(n: Node) {
    const D = this.camD, occ = this.occluder
    if (D <= occ) return false
    const cl = Math.sqrt(n.cx * n.cx + n.cy * n.cy + n.cz * n.cz)
    const cos = (n.cx * this.camX + n.cy * this.camY + n.cz * this.camZ) / (cl * D)
    const a = Math.acos(Math.min(1, Math.max(-1, cos)))
    const lim = Math.acos(occ / D) + Math.acos(Math.min(1, occ / n.rMax)) + n.radius / occ
    return a > lim
  }

  private draw(n: Node) {
    if (this.count >= MAX_INSTANCES) return
    _c.set(n.cx, n.cy, n.cz).applyQuaternion(this.rot).add(this.rel)
    const i = this.count++
    this.stats.level = Math.max(this.stats.level, n.level)
    const O = this.aOrigin.array as Float32Array, C = this.aCenter.array as Float32Array
    const T = this.aTile.array as Float32Array, F = this.aFace.array as Float32Array
    O[i * 3] = _c.x
    O[i * 3 + 1] = _c.y
    O[i * 3 + 2] = _c.z
    C[i * 3] = n.cx
    C[i * 3 + 1] = n.cy
    C[i * 3 + 2] = n.cz
    const L = n.level, size = this.sizes[L]
    const end = L === 0 ? 1e30 : K * this.sizes[L - 1]
    T[i * 4] = n.layer
    T[i * 4 + 1] = end * 0.8
    T[i * 4 + 2] = end
    T[i * 4 + 3] = (size / (GRID - 1)) * 1.5 + 2
    // detail coordinates in metres, wrapped (in float64) to keep the shader's numbers small
    const scale = this.radius * Math.PI * 0.25, su = 2 / (1 << L)
    F[i * 4] = wrap((-1 + n.x * su) * scale)
    F[i * 4 + 1] = wrap((-1 + n.y * su) * scale)
    F[i * 4 + 2] = su * scale
    F[i * 4 + 3] = n.face
  }

  // Ground under a body-frame direction: radius, and (optionally) the surface normal, from the same function the
  // tiles are built from. For collisions.
  heightAt(x: number, y: number, z: number) {
    const l = 1 / Math.sqrt(x * x + y * y + z * z)
    return this.shape(x * l, y * l, z * l)
  }
}
