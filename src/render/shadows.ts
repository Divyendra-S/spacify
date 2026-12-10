import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Sun shadows (AGENTS.md "Lights"). Outside, the sun is the only light that matters, and on a moon with no air its
// shadows are black with hard edges: they're most of what makes a place look real. Two cascades follow the camera, a
// near one 220 m across (11 cm texels) and a far one 1.8 km across (0.9 m texels). Each is an orthographic depth render
// along the sun of everything flagged as a caster (layer CASTER), plus the terrain. The base and town shader, the
// terrain, the suit and the ships read them through `sunShadow()`.
//
// Everything the GPU sees is camera-relative, and so are these. The cascades snap to their texel grid in absolute world
// coordinates (the sun's direction is fixed in the world frame), so edges don't crawl as you move. The far cascade
// renders every third frame; the frames between, its matrix is shifted by how far the camera moved.

export const CASTER = 1 // the layer near-cascade casters are on
export const CASTER_FAR = 2 // and the far cascade's: only big things (a person's shadow at 1 m a texel is noise)
const SIZE = 2048
const CASCADES = [
  { half: 110, reach: 1500, offN: 0.16, offL: 0.12 },
  { half: 900, reach: 4000, offN: 1.3, offL: 1.0 },
]

export const shadowUniforms = {
  uShadowOn: { value: 0 },
  uShadowSun: { value: new THREE.Vector3(0, 1, 0) },
  uShadowM0: { value: new THREE.Matrix4() },
  uShadowM1: { value: new THREE.Matrix4() },
  uShadow0: { value: null as THREE.DepthTexture | null },
  uShadow1: { value: null as THREE.DepthTexture | null },
}

const f = (x: number) => x.toFixed(6)
export const SHADOW_GLSL = /* glsl */ `
  uniform float uShadowOn;
  uniform vec3 uShadowSun;
  uniform mat4 uShadowM0, uShadowM1;
  uniform sampler2DShadow uShadow0, uShadow1;
  float shadowTaps(sampler2DShadow m, vec3 c) {
    const float t = ${f(0.5 / SIZE)};
    return 0.25 * (texture(m, vec3(c.xy + vec2(-t, -t), c.z)) + texture(m, vec3(c.xy + vec2(t, -t), c.z))
                 + texture(m, vec3(c.xy + vec2(-t, t), c.z)) + texture(m, vec3(c.xy + vec2(t, t), c.z)));
  }
  // How much of the sun reaches camera-relative point p (normal n): 1 in sunlight, 0 in shadow. The point is pushed
  // off the surface and toward the sun by about a texel first, so a surface doesn't shadow itself.
  float sunShadow(vec3 p, vec3 n) {
    if (uShadowOn < 0.5) return 1.0;
    vec3 c = (uShadowM0 * vec4(p + n * ${f(CASCADES[0].offN)} + uShadowSun * ${f(CASCADES[0].offL)}, 1.0)).xyz;
    vec3 e = abs(c - 0.5);
    if (max(e.x, e.y) < 0.49 && e.z < 0.5) return shadowTaps(uShadow0, c);
    c = (uShadowM1 * vec4(p + n * ${f(CASCADES[1].offN)} + uShadowSun * ${f(CASCADES[1].offL)}, 1.0)).xyz;
    e = abs(c - 0.5);
    if (max(e.x, e.y) < 0.5 && e.z < 0.5) return mix(shadowTaps(uShadow1, c), 1.0, smoothstep(0.42, 0.5, max(e.x, e.y)));
    return 1.0;
  }
`

// three's own lit materials (the suit, the ships, the solar panels): the sun's directional light, picked out by its
// direction, goes through sunShadow() too. The camera sits at the origin, so the view matrix is a pure rotation.
const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
  Object.assign(shader.uniforms, shadowUniforms)
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <lights_pars_begin>',
      `#include <lights_pars_begin>
      ${SHADOW_GLSL}
      float sunThrough(vec3 dir, vec3 p, vec3 n) {
        mat3 toWorld = transpose(mat3(viewMatrix));
        if (uShadowOn < 0.5 || dot(toWorld * dir, uShadowSun) < 0.999) return 1.0;
        return sunShadow(toWorld * p, toWorld * n);
      }`,
    )
    .replace(
      '#include <lights_fragment_begin>',
      THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= sunThrough( directLight.direction, geometryPosition, geometryNormal );',
      ),
    )
}
export function receiveShadow<M extends THREE.Material>(m: M) {
  m.onBeforeCompile = patch
  return m
}

// A rigid thing of many parts (a ship) casts as one: its solid parts merged into a single mesh only the shadow
// cameras see (one draw a cascade instead of thirty).
export function castAsOne(o: THREE.Object3D) {
  o.updateWorldMatrix(true, true)
  const inv = new THREE.Matrix4().copy(o.matrixWorld).invert()
  const parts: THREE.BufferGeometry[] = []
  o.traverse(c => {
    const m = c as THREE.Mesh
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    if (mats.some(x => x.transparent || x.blending !== THREE.NormalBlending)) return
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', m.geometry.getAttribute('position').clone())
    if (m.geometry.index) g.setIndex(m.geometry.index.clone())
    parts.push(g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)))
  })
  const one = new THREE.Mesh(mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)), false)!)
  one.layers.set(CASTER)
  one.layers.enable(CASTER_FAR)
  o.add(one)
}

// Flag a group's solid meshes as casters (not glows that blend, flames or holograms): the near cascade takes anything
// bigger than a fist, the far one only things metres across (one draw each per cascade, so the small parts of a ship
// are left out).
export function castShadows(o: THREE.Object3D, skip?: (m: THREE.Mesh) => boolean) {
  o.updateWorldMatrix(true, true)
  const s = new THREE.Vector3()
  o.traverse(c => {
    const m = c as THREE.Mesh
    if (!m.isMesh || (skip && skip(m))) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    if (mats.some(x => x.transparent || x.blending !== THREE.NormalBlending)) return
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere()
    m.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s)
    const r = m.geometry.boundingSphere!.radius * Math.max(s.x, s.y, s.z)
    if (r < 0.25) return
    m.layers.enable(CASTER)
    if (r >= 3 && !(m as THREE.InstancedMesh).isInstancedMesh) m.layers.enable(CASTER_FAR)
  })
}

// from clip space to the depth texture's: x and y from -1..1 to 0..1; z is already the depth (reversed, 0..1)
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1)
const _c = new THREE.Vector3()
const _d = new THREE.Vector3()
const _m = new THREE.Matrix4()

const _aimM = new THREE.Matrix4(), _zero = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0), _y = new THREE.Vector3(0, 1, 0)

export class Shadows {
  private readonly cams: THREE.OrthographicCamera[]
  private readonly targets: THREE.WebGLRenderTarget[]
  private readonly depth = new THREE.MeshDepthMaterial({ side: THREE.BackSide, colorWrite: false })
  private readonly ground = new THREE.Scene() // the ground's depth stand-ins (the terrain, and the rocks on it)
  private readonly right = new THREE.Vector3()
  private readonly up = new THREE.Vector3()
  private readonly q = new THREE.Quaternion()
  // each cascade's matrix as rendered, and where the camera was then (absolute world)
  private readonly made = CASCADES.map(() => ({ m: new THREE.Matrix4(), at: new THREE.Vector3(), ok: false }))
  private frame = 0

  constructor(private readonly sun: THREE.Vector3) {
    this.targets = CASCADES.map(() => {
      const d = new THREE.DepthTexture(SIZE, SIZE)
      d.type = THREE.UnsignedIntType
      d.compareFunction = THREE.GreaterEqualCompare // (reversed depth: nearer the sun is larger)
      d.minFilter = d.magFilter = THREE.LinearFilter
      return new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture: d, format: THREE.RedFormat, type: THREE.UnsignedByteType })
    })
    shadowUniforms.uShadow0.value = this.targets[0].depthTexture
    shadowUniforms.uShadow1.value = this.targets[1].depthTexture
    this.cams = CASCADES.map((c, k) => {
      const cam = new THREE.OrthographicCamera(-c.half, c.half, c.half, -c.half, 0, 2 * c.reach)
      // (the renderer's depth is reversed: three would turn this camera's projection over on its first render; turned
      // now, the matrix the receivers use matches from the first frame)
      ;(cam as unknown as { _reversedDepth: boolean })._reversedDepth = true
      cam.updateProjectionMatrix()
      cam.layers.set(k ? CASTER_FAR : CASTER)
      return cam
    })
    this.aim()
  }

  /** Turn the cascades to the sun as it is now (after it moves: the Isles' night swaps it for the moon). */
  aim() {
    const sun = this.sun
    shadowUniforms.uShadowSun.value.copy(sun)
    // the cameras look down the sun, turned the same way always (so the texel grid is fixed in the world)
    // (as a camera's lookAt: its -z to the target)
    _aimM.lookAt(sun, _zero, Math.abs(sun.y) > 0.95 ? _x : _y)
    this.q.setFromRotationMatrix(_aimM)
    this.right.set(1, 0, 0).applyQuaternion(this.q)
    this.up.set(0, 1, 0).applyQuaternion(this.q)
    for (const cam of this.cams) cam.quaternion.copy(this.q)
    for (const m of this.made) m.ok = false
  }

  // The terrain casts too: a mesh on its geometry with a material that places vertices as the terrain's does.
  // (Or a group of them: the trees' stand-in is one mesh for each part of the town, so a cascade draws only what it covers.)
  addGround(mesh: THREE.Object3D, forCascade: (k: number) => void) {
    mesh.traverse(o => {
      o.layers.set(CASTER)
      o.layers.enable(CASTER_FAR)
    })
    this.ground.add(mesh)
    this.groundFor.push(forCascade)
  }
  private readonly groundFor: ((k: number) => void)[] = []

  off() {
    shadowUniforms.uShadowOn.value = 0
    for (const m of this.made) m.ok = false
  }

  // camWorld: the camera's absolute world position; fwd: where it looks (world)
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camWorld: THREE.Vector3, fwd: THREE.Vector3) {
    const bg = scene.background
    const auto = scene.matrixWorldAutoUpdate
    scene.background = null
    scene.overrideMaterial = this.depth
    scene.matrixWorldAutoUpdate = false // the frame already updated every matrix
    const target = renderer.getRenderTarget()
    this.frame++
    for (let k = 0; k < CASCADES.length; k++) {
      const c = CASCADES[k], made = this.made[k]
      if (k === 1 && made.ok && this.frame % 3) continue
      // centre a little ahead of the eye, snapped to texels in the light's frame
      const texel = (2 * c.half) / SIZE
      _c.copy(camWorld).addScaledVector(fwd, c.half * 0.45)
      const x = Math.round(_c.dot(this.right) / texel) * texel
      const y = Math.round(_c.dot(this.up) / texel) * texel
      const z = _c.dot(this.sun)
      _d.copy(this.right).multiplyScalar(x).addScaledVector(this.up, y).addScaledVector(this.sun, z + c.reach).sub(camWorld)
      const cam = this.cams[k]
      cam.position.copy(_d)
      cam.updateMatrixWorld()
      made.m.multiplyMatrices(BIAS, cam.projectionMatrix).multiply(cam.matrixWorldInverse)
      made.at.copy(camWorld)
      made.ok = true
      renderer.setRenderTarget(this.targets[k])
      renderer.render(scene, cam)
      renderer.autoClear = false
      for (const f of this.groundFor) f(k)
      renderer.render(this.ground, cam)
      renderer.autoClear = true
    }
    renderer.setRenderTarget(target)
    scene.overrideMaterial = null
    scene.background = bg
    scene.matrixWorldAutoUpdate = auto
    // a cascade rendered on an earlier frame: shift by how far the camera has moved since
    for (let k = 0; k < CASCADES.length; k++) {
      const made = this.made[k]
      const u = k ? shadowUniforms.uShadowM1.value : shadowUniforms.uShadowM0.value
      _d.copy(camWorld).sub(made.at)
      u.copy(made.m).multiply(_m.makeTranslation(_d.x, _d.y, _d.z))
    }
    shadowUniforms.uShadowOn.value = 1
  }

  // Compile every program the shadow pass uses (AGENTS.md: nothing compiles after load): the depth material on a plain
  // mesh and an instanced one, each with normals and without (three keys the program on it: the ships' merged stand-ins
  // and the boulders have none), and the terrain's stand-in.
  warm(renderer: THREE.WebGLRenderer) {
    const s = new THREE.Scene()
    s.overrideMaterial = this.depth
    const box = new THREE.BoxGeometry(1, 1, 1)
    const bare = new THREE.BufferGeometry().setAttribute('position', box.getAttribute('position'))
    for (const g of [box, bare]) {
      const a = new THREE.Mesh(g)
      const b = new THREE.InstancedMesh(g, undefined, 1)
      a.frustumCulled = b.frustumCulled = false
      a.layers.set(CASTER)
      b.layers.set(CASTER)
      s.add(a, b)
    }
    // and a skinned one (you, on foot: people/suit.ts)
    const skin = box.clone()
    const n = skin.getAttribute('position').count
    skin.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4), 4))
    skin.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).fill(0.25), 4))
    const sk = new THREE.SkinnedMesh(skin)
    const bone = new THREE.Bone()
    sk.add(bone)
    sk.bind(new THREE.Skeleton([bone]))
    sk.frustumCulled = false
    sk.layers.set(CASTER)
    s.add(sk)
    const cam = this.cams[0]
    cam.position.set(0, 0, 0).addScaledVector(this.sun, 10)
    cam.updateMatrixWorld()
    // (and set up both depth textures: one sampled before its target's first render reads as the wrong kind)
    const target = renderer.getRenderTarget()
    for (const t of this.targets) {
      renderer.setRenderTarget(t)
      renderer.render(s, cam)
      renderer.render(this.ground, cam)
    }
    renderer.setRenderTarget(target)
    box.dispose()
  }
}
