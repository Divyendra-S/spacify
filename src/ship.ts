import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from './glsl'

// Ships, built from code (a stand-in for Blender models): a lathed fuselage, swept wings, twin engines with flames and
// light trails, a glass canopy, nav lights. Nose toward -Z.

export type ShipStyle = {
  hull: number
  accent: number
  glow: number // engine color
  span: number // wing reach
  sweep: number // how far back the wingtips sit
  girth: number // fuselage width
}

export const STYLES: ShipStyle[] = [
  { hull: 0xe9edf2, accent: 0xff6a1a, glow: 0x52c8ff, span: 3.1, sweep: 1.6, girth: 1 },
  { hull: 0x3a4048, accent: 0x18e0d0, glow: 0x7cf0ff, span: 2.6, sweep: 2.2, girth: 0.9 },
  { hull: 0x8a1c22, accent: 0xf2c14a, glow: 0xffa040, span: 2.3, sweep: 1.0, girth: 1.25 },
]

// Panel lines and grime, painted once, shared by every hull.
let panelTex: THREE.CanvasTexture | undefined
function panels() {
  if (panelTex) return panelTex
  const S = 512
  const c = Object.assign(document.createElement('canvas'), { width: S, height: S })
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, S, S)
  for (let i = 0; i < 140; i++) {
    const w = 20 + Math.random() * 120, h = 20 + Math.random() * 90
    const x = Math.floor(Math.random() * S), y = Math.floor(Math.random() * S)
    const v = 225 + Math.floor(Math.random() * 30)
    g.fillStyle = `rgb(${v},${v},${v})`
    g.fillRect(x, y, w, h)
    g.strokeStyle = 'rgba(40,40,40,0.55)'
    g.lineWidth = 1.5
    g.strokeRect(x + 0.5, y + 0.5, w, h)
  }
  g.strokeStyle = 'rgba(30,30,30,0.7)'
  g.lineWidth = 2
  for (let i = 0; i <= S; i += 64) {
    g.beginPath()
    g.moveTo(i, 0)
    g.lineTo(i, S)
    g.moveTo(0, i)
    g.lineTo(S, i)
    g.stroke()
  }
  for (let i = 0; i < 400; i++) {
    g.fillStyle = 'rgba(60,60,60,0.5)'
    g.fillRect(Math.random() * S, Math.random() * S, 2, 2) // rivets
  }
  panelTex = new THREE.CanvasTexture(c)
  panelTex.wrapS = panelTex.wrapT = THREE.RepeatWrapping
  panelTex.colorSpace = THREE.SRGBColorSpace
  panelTex.anisotropy = 8
  return panelTex
}

const flameMaterial = (color: THREE.Color) =>
  new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, power: { value: 0.6 }, color: { value: color } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      uniform float power;
      varying vec2 vUv;
      varying vec3 vN, vV;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z *= 0.4 + power; // longer at full throttle
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      uniform float time, power;
      uniform vec3 color;
      varying vec2 vUv;
      varying vec3 vN, vV;
      void main() {
        float along = 1.0 - vUv.y; // 1 at the nozzle, 0 at the tip
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);
        float flick = 0.8 + 0.2 * sin(time * 60.0 + along * 30.0) * sin(time * 37.0);
        float bands = 0.85 + 0.15 * sin(along * 40.0 - time * 50.0);
        vec3 c = mix(color, vec3(1.0), pow(along, 4.0) * edge) * pow(along, 2.6) * edge * flick * bands;
        gl_FragColor = vec4(c * (0.5 + power * 1.3), 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })

// A ribbon of light left behind an engine: a strip of points, oldest last, turned to face the camera in the shader.
export class Trail {
  readonly mesh: THREE.Mesh
  private pts: Float32Array
  private geo: THREE.BufferGeometry
  constructor(readonly n: number, color: THREE.Color, width: number) {
    this.pts = new Float32Array(n * 3)
    const pos = new Float32Array(n * 2 * 3), next = new Float32Array(n * 2 * 3), side = new Float32Array(n * 2), age = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      side[i * 2] = -1
      side[i * 2 + 1] = 1
      age[i * 2] = age[i * 2 + 1] = i / (n - 1)
    }
    const index: number[] = []
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    this.geo = new THREE.BufferGeometry()
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('next', new THREE.BufferAttribute(next, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('side', new THREE.BufferAttribute(side, 1))
    this.geo.setAttribute('age', new THREE.BufferAttribute(age, 1))
    this.geo.setIndex(index)
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        uniforms: { color: { value: color }, width: { value: width }, power: { value: 0.6 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          ${LOGDEPTH_VERT_PARS}
          attribute vec3 next;
          attribute float side, age;
          uniform float width;
          varying float vAge, vSide, vNear;
          void main() {
            vNear = smoothstep(6.0, 30.0, distance(cameraPosition, position));
            vec3 t = next - position;
            vec3 v = cameraPosition - position;
            vec3 o = cross(t, v);
            o = dot(o, o) > 1e-12 ? normalize(o) : vec3(0.0);
            vAge = age;
            vSide = side;
            vec3 p = position + o * side * width * (1.0 - age * 0.7);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
            ${LOGDEPTH_VERT}
          }`,
        fragmentShader: /* glsl */ `
          ${LOGDEPTH_FRAG_PARS}
          uniform vec3 color;
          uniform float power;
          varying float vAge, vSide, vNear;
          void main() {
            float a = pow(1.0 - vAge, 2.2) * (1.0 - vSide * vSide * 0.85) * smoothstep(0.0, 0.04, vAge) * vNear;
            gl_FragColor = vec4(color * a * (0.3 + power * 0.8), 1.0);
            ${LOGDEPTH_FRAG}
          }`,
      }),
    )
    this.mesh.frustumCulled = false
  }
  reset(p: THREE.Vector3) {
    for (let i = 0; i < this.n; i++) p.toArray(this.pts, i * 3)
    this.write()
  }
  // every frame: the newest point in front, the rest shift back one
  push(p: THREE.Vector3) {
    this.pts.copyWithin(3, 0, (this.n - 1) * 3)
    p.toArray(this.pts, 0)
    this.write()
  }
  private write() {
    const pos = this.geo.attributes.position.array as Float32Array
    const next = this.geo.attributes.next.array as Float32Array
    const P = this.pts, n = this.n
    for (let i = 0; i < n; i++) {
      const j = i < n - 1 ? i + 1 : i - 1
      const s = i < n - 1 ? 1 : -1
      for (let k = 0; k < 3; k++) {
        pos[i * 6 + k] = pos[i * 6 + 3 + k] = P[i * 3 + k]
        // `next` points away from the nose, so the ribbon's width runs the same way all along it
        next[i * 6 + k] = next[i * 6 + 3 + k] = P[i * 3 + k] + (P[j * 3 + k] - P[i * 3 + k]) * s
      }
    }
    this.geo.attributes.position.needsUpdate = true
    this.geo.attributes.next.needsUpdate = true
  }
}

export class Ship {
  readonly group = new THREE.Group()
  readonly velocity = new THREE.Vector3()
  readonly spin = new THREE.Vector3() // pitch, yaw, roll rates (rad/s, ship's own axes)
  throttle = 0.6
  readonly trails: Trail[] = []
  private flames: THREE.ShaderMaterial[] = []
  private nozzles: THREE.Vector3[] = []
  private nav: THREE.Mesh[] = []
  private static _v = new THREE.Vector3()

  constructor(readonly style: ShipStyle) {
    const s = style
    const hull = new THREE.MeshPhysicalMaterial({
      color: s.hull,
      metalness: 0.55,
      roughness: 0.38,
      clearcoat: 0.7,
      clearcoatRoughness: 0.18,
      map: panels(),
      roughnessMap: panels(),
      envMapIntensity: 1.2,
    })
    const dark = new THREE.MeshStandardMaterial({ color: 0x15181d, metalness: 0.8, roughness: 0.45, envMapIntensity: 1 })
    const accent = new THREE.MeshStandardMaterial({ color: s.accent, metalness: 0.3, roughness: 0.35, emissive: s.accent, emissiveIntensity: 0.15 })
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1622, metalness: 0.1, roughness: 0.04, clearcoat: 1, envMapIntensity: 2.2, emissive: 0x0a3a50, emissiveIntensity: 0.25 })
    const glow = new THREE.Color(s.glow)

    // fuselage
    const prof = [
      [0.0, 3.5], [0.14, 3.2], [0.32, 2.5], [0.5, 1.5], [0.6, 0.4], [0.62, -0.6], [0.58, -1.6], [0.5, -2.4], [0.44, -2.7], [0.0, -2.72],
    ].map(([r, y]) => new THREE.Vector2(r * s.girth, y))
    const body = new THREE.LatheGeometry(prof, 28)
    body.rotateX(-Math.PI / 2)
    body.scale(1.15, 0.62, 1)
    const fus = new THREE.Mesh(body, hull)
    this.group.add(fus)

    // a dark spine and an accent stripe either side
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 3.6), dark)
    spine.position.set(0, 0.36 * s.girth, 0.6)
    this.group.add(spine)
    for (const x of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.8), accent)
      stripe.position.set(x * 0.5 * s.girth, 0.18, -0.4)
      stripe.rotation.y = x * 0.06
      this.group.add(stripe)
    }

    // canopy
    const can = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass)
    can.scale.set(0.46 * s.girth, 0.42, 1.25)
    can.position.set(0, 0.22, -1.05)
    this.group.add(can)

    // wings
    for (const x of [-1, 1]) {
      const shape = new THREE.Shape()
      const pts: [number, number][] = [[0, 0.9], [s.span, -s.sweep + 0.2], [s.span + 0.15, -s.sweep - 0.55], [0.2, -2.2]]
      shape.moveTo(pts[0][0] * x, pts[0][1])
      for (const p of pts.slice(1)) shape.lineTo(p[0] * x, p[1])
      shape.closePath()
      const wg = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.05, bevelSegments: 2 })
      wg.rotateX(-Math.PI / 2) // shape's y (forward) becomes -z, its depth becomes thickness
      wg.computeVertexNormals()
      const wing = new THREE.Mesh(wg, hull)
      wing.position.set(x * 0.35 * s.girth, -0.02, 0.2)
      wing.rotation.z = x * 0.07
      this.group.add(wing)
      // wingtip pod with an accent band, and a nav light
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.4, 12), dark)
      pod.rotation.x = Math.PI / 2
      pod.position.set(x * (s.span + 0.4 * s.girth), x * 0.07 * s.span - 0.02, s.sweep - 0.1)
      this.group.add(pod)
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(x < 0 ? 0xff2020 : 0x20ff60).multiplyScalar(2.5) }))
      light.position.copy(pod.position).add(new THREE.Vector3(0, 0, -0.72))
      this.group.add(light)
      this.nav.push(light)
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.12), accent)
      band.position.set(x * (s.span * 0.55 + 0.3), x * 0.07 * s.span * 0.5 + 0.03, s.sweep * 0.5 - 0.1)
      band.rotation.y = -x * Math.atan2(s.sweep, s.span) * 0.9
      this.group.add(band)
    }

    // tail fins
    for (const x of [-1, 1]) {
      const shape = new THREE.Shape()
      shape.moveTo(0, 0)
      shape.lineTo(0.9, 0)
      shape.lineTo(1.2, 0.85)
      shape.lineTo(0.85, 0.88)
      shape.closePath()
      const fg = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.025, bevelSegments: 1 })
      fg.rotateY(-Math.PI / 2)
      fg.computeVertexNormals()
      const fin = new THREE.Mesh(fg, hull)
      fin.position.set(x * 0.32 * s.girth, 0.22, 1.2)
      fin.rotation.z = -x * 0.38
      this.group.add(fin)
    }

    // engines
    for (const x of [-1, 1]) {
      const ex = x * 0.78 * s.girth
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.33, 2.4, 24), hull)
      nac.rotation.x = Math.PI / 2
      nac.position.set(ex, -0.06, 1.35)
      this.group.add(nac)
      const intake = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.05, 10, 24), dark)
      intake.position.set(ex, -0.06, 0.15)
      this.group.add(intake)
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.3, 24, 1, true), dark)
      ring.rotation.x = Math.PI / 2
      ring.position.set(ex, -0.06, 2.65)
      this.group.add(ring)
      const core = new THREE.Mesh(new THREE.CircleGeometry(0.21, 24), new THREE.MeshBasicMaterial({ color: glow.clone().multiplyScalar(1.8) }))
      core.position.set(ex, -0.06, 2.7)
      this.group.add(core)
      const fm = flameMaterial(glow)
      this.flames.push(fm)
      const cone = new THREE.ConeGeometry(0.24, 2.2, 20, 1, true)
      cone.rotateX(Math.PI / 2) // tip toward +Z, behind
      cone.translate(0, 0, 1.1)
      const flame = new THREE.Mesh(cone, fm)
      flame.position.set(ex, -0.06, 2.72)
      flame.userData.flame = true
      this.group.add(flame)
      const inner = new THREE.Mesh(cone.clone().scale(0.55, 0.55, 0.6), fm)
      inner.position.copy(flame.position)
      this.group.add(inner)
      this.nozzles.push(new THREE.Vector3(ex, -0.06, 3.0))
      this.trails.push(new Trail(40, glow.clone().multiplyScalar(0.5), 0.08))
    }
    // a white strobe on the spine
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 12, 12) }))
    strobe.position.set(0, 0.44 * s.girth, 1.9)
    this.group.add(strobe)
    this.nav.push(strobe)
  }

  get position() {
    return this.group.position
  }
  get quaternion() {
    return this.group.quaternion
  }

  place(p: THREE.Vector3, q: THREE.Quaternion) {
    this.group.position.copy(p)
    this.group.quaternion.copy(q)
    this.group.updateMatrixWorld()
    this.nozzles.forEach((n, i) => this.trails[i].reset(Ship._v.copy(n).applyMatrix4(this.group.matrixWorld)))
  }

  // after the flight code has moved it: flames, trails, lights
  animate(t: number) {
    const power = THREE.MathUtils.clamp(this.throttle, 0, 1.6)
    for (const f of this.flames) {
      f.uniforms.time.value = t
      f.uniforms.power.value = power
    }
    this.group.updateMatrixWorld()
    this.nozzles.forEach((n, i) => {
      this.trails[i].push(Ship._v.copy(n).applyMatrix4(this.group.matrixWorld))
      ;(this.trails[i].mesh.material as THREE.ShaderMaterial).uniforms.power.value = power
    })
    const blink = (t * 1.2) % 1 < 0.08
    this.nav[this.nav.length - 1].visible = blink
  }
}
