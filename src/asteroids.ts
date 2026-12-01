import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { NOISE } from './glsl'

// The belt: a few thousand rocks in four shapes, one draw call per shape. Each tumbles on its own axis, turned in the
// vertex shader (nothing per rock on the CPU each frame).

function hash(x: number, y: number, z: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
function vnoise(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const xf = x - xi, yf = y - yi, zf = z - zi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf)
  const l = (a: number, b: number, t: number) => a + (b - a) * t
  const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz)
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1
}
function fbm(x: number, y: number, z: number, oct: number) {
  let a = 0.5, s = 0, n = 0
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y, z)
    n += a
    x = x * 2.03 + 1.7
    y = y * 2.03 + 9.2
    z = z * 2.03 + 3.1
    a *= 0.5
  }
  return s / n
}

function rock(seed: number, stretch: THREE.Vector3, detail: number) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail)
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  g = mergeVertices(g)
  const p = g.attributes.position as THREE.BufferAttribute
  const col = new Float32Array(p.count * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const n1 = fbm(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3, 4)
    const n2 = fbm(v.x * 4 + seed * 2, v.y * 4, v.z * 4, 4)
    // a dent or two, like old impacts
    let dent = 0
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Vector3(hash(seed, k, 1) - 0.5, hash(seed, k, 2) - 0.5, hash(seed, k, 3) - 0.5).normalize()
      const d = v.distanceTo(c)
      dent += d < 0.6 ? -(1 - (d / 0.6) ** 2) * 0.18 : 0
    }
    const disp = n1 * 0.32 + n2 * 0.08 + dent
    v.multiplyScalar(1 + disp).multiply(stretch)
    p.setXYZ(i, v.x, v.y, v.z)
    const ao = 0.5 + 0.5 * THREE.MathUtils.smoothstep(disp, -0.3, 0.25)
    col.set([ao, ao, ao], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

export function belt(center: THREE.Vector3, inner: number, outer: number, count: number) {
  const group = new THREE.Group()
  group.position.copy(center)
  group.rotation.set(0.12, 0, 0.05)
  const time = { value: 0 }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0.04, envMapIntensity: 0.35 })
  material.onBeforeCompile = shader => {
    shader.uniforms.time = time
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float time;
        attribute vec4 aSpin;
        varying vec3 vRock;
        varying float vSize;
        vec3 spinV(vec3 v) {
          vec3 a = normalize(aSpin.xyz);
          float t = time * aSpin.w;
          return v * cos(t) + cross(a, v) * sin(t) + a * dot(a, v) * (1.0 - cos(t));
        }`,
      )
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = spinV(objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = position;\nvSize = length(instanceMatrix[0].xyz);\ntransformed = spinV(transformed);')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRock;
        varying float vSize;
        ${NOISE}
        vec3 bump(vec3 pos, vec3 n, vec2 dh) {
          vec3 sx = dFdx(pos), sy = dFdy(pos);
          vec3 r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
          vec3 b = abs(det) * n - g;
          return dot(b, b) > 1e-20 ? normalize(b) : n;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rockH = fbm(vRock * 3.0, 4) * 0.06 + (1.0 - abs(snoise(vRock * 9.0))) * 0.015;
        float mottle = fbm(vRock * 2.2 + 7.0, 3);
        diffuseColor.rgb *= 0.72 + 0.45 * mottle + rockH * 3.0;`,
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bump(-vViewPosition, normal, vec2(dFdx(rockH), dFdy(rockH)) * vSize);')
  }
  material.customProgramCacheKey = () => 'tumbling-rock'

  const shapes = [new THREE.Vector3(1.3, 0.85, 0.95), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1.6, 0.7, 0.8), new THREE.Vector3(1.1, 0.95, 0.7)]
  // Two tiers: a few big rocks finely shaped, many small ones coarse (you never see them up close for long).
  const tiers = [
    { count: Math.round(count * 0.06), detail: 9, size: () => 6000 + Math.pow(Math.random(), 2) * 22000 },
    { count: Math.round(count * 0.94), detail: 3, size: () => 400 + Math.pow(Math.random(), 3) * 5000 },
  ]
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3(), e = new THREE.Euler()
  const tint = new THREE.Color()
  for (const tier of tiers)
    shapes.forEach((stretch, si) => {
      const per = Math.ceil(tier.count / shapes.length)
      const geo = rock(si * 13.7 + 2, stretch, tier.detail)
      const spin = new Float32Array(per * 4)
      const mesh = new THREE.InstancedMesh(geo, material, per)
      for (let i = 0; i < per; i++) {
        // round the ring, in clumps, thicker in the middle
        let a = 0, r = 0
        for (;;) {
          a = Math.random() * Math.PI * 2
          r = inner + (outer - inner) * (0.5 + (Math.random() + Math.random() + Math.random() - 1.5) / 3)
          if (Math.abs(r - 1_370e3) < 30e3) continue // the lane the Glint keeps clear (space/glint.ts)
          const clump = 0.5 + 0.5 * Math.sin(a * 7 + Math.sin(a * 3) * 2) * Math.sin(a * 13 + 1)
          if (Math.random() < 0.25 + 0.75 * clump) break
        }
        const y = (Math.random() + Math.random() + Math.random() - 1.5) * 28_000
        pos.set(Math.cos(a) * r, y, Math.sin(a) * r)
        const size = tier.size()
        s.setScalar(size)
        q.setFromEuler(e.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3))
        m.compose(pos, q, s)
        mesh.setMatrixAt(i, m)
        const k = Math.random()
        tint.setRGB(0.27 + k * 0.1, 0.24 + k * 0.07, 0.22 + k * 0.04)
        if (Math.random() < 0.2) tint.setRGB(0.16, 0.16, 0.17) // a dark carbon one
        mesh.setColorAt(i, tint)
        spin.set([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5 + 1e-3, (Math.random() - 0.5) * (0.6 / Math.sqrt(size))], i * 4)
      }
      geo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      group.add(mesh)
    })
  return {
    group,
    // `dtReal` turns the rocks (a tumble you can see); `t`: universe time, for the ring's orbit round Aurelia (Kepler:
    // ~1.2e-3 rad/s at 1.4 thousand km).
    update(dtReal: number, t: number) {
      time.value = (time.value + dtReal) % 10000
      group.rotation.y = (t * 0.0012) % (Math.PI * 2)
    },
  }
}
