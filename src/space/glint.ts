import * as THREE from 'three'
import { bakeCube } from '../bake'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'

// The Glint (PLAN.md §5.6, Act I): a 300 m sphere in a gap it keeps clear in the Shoals, with a different sky inside
// it. It's the near mouth of a strait. Fly in and you come out of the far mouth in the Cinder system, next to a black
// hole, where clocks run 5% slow (the far mouth sits deep in the hole's well: that's what the tug did to it).
//
// The far side is built far out in the world (CINDER, 4 million km from Aurelia, past everything), shown only while
// you're there; the home sky, sun and bodies are hidden then, and the sky swaps to Cinder's.

export const GAP_R = 1_370e3 // m from Aurelia: the lane in the Shoals
export const GLINT_R = 150
export const SHOALS_SPIN = 0.0012 // rad/s, as the Shoals turn (asteroids.ts)
const PHASE = 2.2 // where on the ring it is at t = 0
export const CINDER = new THREE.Vector3(4e9, 0, 0)
export const CLOCK_RATE = 0.95
const RS = 3e7 // the hole's horizon radius, m (about 10 million suns)
export const HOLE = new THREE.Vector3(-1.1e8, 4e7, -2.6e8) // from the far mouth

// where the near mouth is (world), riding round with the Shoals
export function glintAt(t: number, out: THREE.Vector3) {
  const a = SHOALS_SPIN * t, x = Math.cos(PHASE) * GAP_R, z = Math.sin(PHASE) * GAP_R
  return out.set(x * Math.cos(a) + z * Math.sin(a), 1200, -x * Math.sin(a) + z * Math.cos(a))
}
export function glintVel(t: number, out: THREE.Vector3) {
  glintAt(t, out)
  return out.set(SHOALS_SPIN * out.z, 0, -SHOALS_SPIN * out.x)
}

export function cinderSky(renderer: THREE.WebGLRenderer) {
  return bakeCube(
    renderer,
    768,
    /* glsl */ `
    vec3 gN = normalize(vec3(-0.6, 0.5, 0.2));
    float lat = dot(dir, gN);
    float n1 = fbm(dir * 3.5 + 7.0, 7) * 0.5 + 0.5;
    float n2 = fbm(dir * 9.0 - 3.0, 6) * 0.5 + 0.5;
    vec3 col = vec3(0.95, 0.5, 0.22) * exp(-lat * lat / 0.02) * pow(n1, 2.0) * 0.24;
    col += vec3(0.55, 0.22, 0.42) * exp(-lat * lat / 0.2) * n2 * 0.06;
    col += vec3(0.012, 0.008, 0.006);
    vec3 c = floor(dir * 300.0);
    float h = fract(sin(dot(c, vec3(12.99, 78.23, 37.71))) * 43758.5);
    col += vec3(1.0, 0.86, 0.72) * step(0.996, h) * (0.3 + 1.6 * fract(h * 97.0));
    outColor = vec4(col, 1.0);`,
  ).texture
}

// The mouth: through it you see the other side's sky, bent; round its edge, the Einstein ring.
export function mouthMaterial(sky: THREE.Texture, twist: THREE.Matrix3, tint: THREE.Vector3) {
  return new THREE.ShaderMaterial({
    uniforms: { uSky: { value: sky }, uTwist: { value: twist }, uTint: { value: tint }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      varying vec3 vPos, vN;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vPos = w.xyz;
        vN = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      uniform samplerCube uSky;
      uniform mat3 uTwist;
      uniform vec3 uTint;
      uniform float uTime;
      varying vec3 vPos, vN;
      void main() {
        vec3 V = normalize(vPos + vec3(0.0, 0.0, 1e-6));
        vec3 n = dot(vN, vN) > 1e-10 ? normalize(vN) : -V;
        float mu = clamp(-dot(V, n), 0.0, 1.0);
        vec3 d = uTwist * normalize(mix(V, -n, 0.45 * (1.0 - mu)));
        vec3 sky = textureCube(uSky, d).rgb * uTint * 3.0;
        float ring = exp(-pow((mu - 0.06) / 0.045, 2.0));
        vec3 col = sky * smoothstep(0.0, 0.18, mu) + vec3(1.5, 1.7, 2.3) * ring * (2.2 + 0.5 * sin(uTime * 1.3));
        gl_FragColor = vec4(col, 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
}

// The hole's accretion disk: white-hot inside, red outside, turning, and brighter on the side coming toward you.
function diskMaterial(billboard: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uRs: { value: RS } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      varying vec3 vPos, vLocal;
      void main() {
        vLocal = position;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vPos = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      uniform float uTime, uRs;
      varying vec3 vPos, vLocal;
      void main() {
        float r = length(vLocal.xy) / uRs;
        float a = atan(vLocal.y, vLocal.x);
        float t = clamp((r - 3.0) / 9.0, 0.0, 1.0);
        vec3 hot = mix(vec3(2.6, 2.4, 2.2), vec3(2.2, 0.9, 0.25), smoothstep(0.0, 0.5, t));
        hot = mix(hot, vec3(0.7, 0.12, 0.04), smoothstep(0.5, 1.0, t));
        float bands = 0.65 + 0.35 * sin(r * 9.0 - uTime * 0.6 / max(r, 1.0) * 6.0 + sin(a * 3.0 + r) * 1.5);
        float edge = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.85, 1.0, t));
        ${billboard ? 'float beam = 0.9;' : 'float beam = 0.55 + 0.45 * sin(a + 0.6);'}
        gl_FragColor = vec4(hot * bands * edge * beam * ${billboard ? '0.6' : '1.0'}, 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
}

export function buildCinder(homeSky: THREE.Texture) {
  const group = new THREE.Group()
  group.position.copy(CINDER)
  // the far mouth: through it, home
  const far = new THREE.Mesh(new THREE.SphereGeometry(GLINT_R, 64, 32), mouthMaterial(homeSky, new THREE.Matrix3(), new THREE.Vector3(1, 1, 1)))
  group.add(far)
  // the hole: a shadow 2.6 horizon radii across, its disk, and the disk's far side lensed up round it (always faces you)
  const hole = new THREE.Group()
  hole.position.copy(HOLE)
  hole.add(new THREE.Mesh(new THREE.SphereGeometry(RS * 2.6, 48, 24), new THREE.MeshBasicMaterial({ color: 0x000000 })))
  const disk = new THREE.Mesh(new THREE.RingGeometry(RS * 3, RS * 12, 160, 4), diskMaterial(false))
  disk.rotation.set(-Math.PI / 2 + 0.22, 0, 0.3)
  disk.renderOrder = 4
  const halo = new THREE.Mesh(new THREE.RingGeometry(RS * 2.65, RS * 4.2, 128, 2), diskMaterial(true))
  halo.renderOrder = 4
  hole.add(disk, halo)
  group.add(hole)
  // the Unhurried's ring: sixty-four dark monoliths, 300 m tall, round the far mouth, glyphs lit along them
  const N = 64
  const stones = new THREE.InstancedMesh(new THREE.BoxGeometry(40, 300, 40), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6, metalness: 0.4 }), N)
  const glyphs = new THREE.InstancedMesh(new THREE.BoxGeometry(42, 2.5, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.6, 3.0) }), N * 6)
  const o = new THREE.Object3D()
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2
    o.position.set(Math.cos(a) * 1600, Math.sin(i * 1.7) * 60, Math.sin(a) * 1600)
    o.rotation.set(0, -a, 0)
    o.scale.set(1, 0.8 + 0.4 * Math.abs(Math.sin(i * 2.3)), 1)
    o.updateMatrix()
    stones.setMatrixAt(i, o.matrix)
    for (let k = 0; k < 6; k++) {
      o.position.y = Math.sin(i * 1.7) * 60 + (k - 2.5) * 38 + Math.sin(i * 5 + k) * 12
      o.position.x = Math.cos(a) * 1578
      o.position.z = Math.sin(a) * 1578
      o.scale.set(0.3 + 0.7 * Math.abs(Math.sin(i * 3 + k * 7)), 1, 1)
      o.updateMatrix()
      glyphs.setMatrixAt(i * 6 + k, o.matrix)
    }
  }
  const ring = new THREE.Group()
  ring.add(stones, glyphs)
  ring.rotation.set(0.35, 0, 0.15)
  group.add(ring)
  group.visible = false
  return {
    group,
    far,
    hole,
    update(time: number) {
      ;(disk.material as THREE.ShaderMaterial).uniforms.uTime.value = time
      ;(halo.material as THREE.ShaderMaterial).uniforms.uTime.value = time
      ;(far.material as THREE.ShaderMaterial).uniforms.uTime.value = time
      ring.rotation.y = time * 0.004
    },
    faceHalo(camQuat: THREE.Quaternion) {
      halo.quaternion.copy(camQuat)
    },
  }
}
