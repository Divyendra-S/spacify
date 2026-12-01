import * as THREE from 'three'
import type { Lamps } from '../render/lamps'
import { VESK } from '../space/units'
import { renderer } from '../view'

// Fireworks under the dome (AGENTS.md "The houses"): shells sent up from the cart in the square (E there starts a
// show) or from behind a goal when one's scored, bursting forty to seventy metres up, under the glass. In a sixth of a
// g and the dome's thin air the stars hang and drift down slowly.
//
// Every spark is a point in one draw: where it started, how fast and which way, when, how long it lives, its colour;
// the vertex shader works out where it is now (linear drag, gravity: exact, so nothing is stepped on the CPU). New
// sparks go into a ring buffer, and only the part written is sent to the GPU. A burst also lights the town for a moment
// through one of the light decals (render/lamps.ts). Colours are well over bloom's threshold: the stars glow.

const MAX = 16384
const G = VESK.gravity

const VERT = /* glsl */ `
  attribute vec3 aV;
  attribute vec4 aT; // birth (s), life (s), size (m), kind (0 star, 1 trail, 2 glitter, 3 willow, 4 magic)
  attribute vec3 aC;
  uniform float uTime, uViewH, uG;
  varying vec3 vC;
  varying float vA;
  float h1(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
  void main() {
    float t = uTime - aT.x, life = aT.y, kind = aT.w;
    if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
    // linear drag k: v(t) = g/k + (v0 - g/k) e^-kt (magic's motes slow fast and drift a little up)
    bool magic = kind > 3.5;
    float k = magic ? 2.6 : kind > 2.5 ? 1.6 : kind > 1.5 ? 1.1 : kind > 0.5 ? 2.5 : 0.9;
    vec3 g = vec3(0.0, -uG, 0.0) * (magic ? -0.2 : kind > 2.5 ? 1.6 : 1.0);
    float e = exp(-k * t);
    vec3 p = position + g * t / k + (aV - g / k) * (1.0 - e) / k;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float f = t / life;
    // bright as it's thrown, cooling toward orange as it goes; glitter flickers at the end of its life
    float a = (1.0 - smoothstep(0.55, 1.0, f)) * (kind > 0.5 && kind < 1.5 ? 1.0 - f : 1.0);
    if (kind > 1.5 && kind < 2.5) a *= step(0.45, fract(sin(float(gl_VertexID) * 12.9898 + floor(uTime * 24.0) * 4.1) * 43758.5)) * 1.8;
    // (magic twinkles, and keeps its colour)
    if (magic) a *= 0.55 + 0.9 * fract(sin(float(gl_VertexID) * 7.13 + floor(uTime * 18.0) * 3.7) * 43758.5);
    vec3 c = magic ? aC : mix(aC, aC.r * vec3(1.0, 0.45, 0.12) + vec3(0.0), smoothstep(0.3, 1.0, f) * (kind > 2.5 ? 0.9 : 0.4));
    c *= 1.0 + 2.5 * (1.0 - smoothstep(0.0, 0.08, t)) * step(kind, 0.5);
    vC = c;
    vA = a;
    float size = aT.z * (magic ? 1.0 - 0.75 * f : kind > 2.5 ? 1.0 - 0.5 * f : 1.0);
    // (no smaller than a pixel and a half: then dimmer, so a far one doesn't flicker as it shrinks)
    float px = size * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 0.05);
    vA *= clamp(px / 1.5, 0.0, 1.0);
    gl_PointSize = clamp(px, 1.5, 128.0);
  }`

const FRAG = /* glsl */ `
  varying vec3 vC;
  varying float vA;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0 || vA <= 0.0) discard;
    float core = exp(-r * 5.0), halo = (1.0 - r) * 0.25;
    gl_FragColor = vec4(vC * (core + halo) * vA, 1.0);
  }`

const PALETTE = [
  [30, 5, 2], [26, 15, 3], [5, 24, 7], [4, 9, 32], [20, 6, 30], [22, 22, 24], [3, 20, 26], [30, 11, 18],
].map(c => new THREE.Color(c[0], c[1], c[2]))

type Shell = { p: THREE.Vector3; v: THREE.Vector3; t: number; fuse: number; type: number; col: THREE.Color; col2: THREE.Color; size: number; emit: number }

const _a = new THREE.Vector3()
const _c = new THREE.Color()

/** Sparks: one draw of points, each worked out in the vertex shader from where, when and how fast it started (the
 * fireworks' and magic's, fx/magic.ts). Positions are in the parent's frame, which must be upright (gravity is its -y). */
export class Sparks {
  readonly points: THREE.Points
  private readonly pos: THREE.BufferAttribute
  private readonly vel: THREE.BufferAttribute
  private readonly tim: THREE.BufferAttribute
  private readonly col: THREE.BufferAttribute
  private readonly mat: THREE.ShaderMaterial
  private head = 0
  private lo = MAX // the part of the buffer written this frame
  private hi = -1
  time = 0
  private lastEnd = -1 // when the last spark dies

  constructor(parent: THREE.Object3D, private readonly max = MAX) {
    const g = new THREE.BufferGeometry()
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3)
    this.vel = new THREE.BufferAttribute(new Float32Array(max * 3), 3)
    this.tim = new THREE.BufferAttribute(new Float32Array(max * 4).fill(-1e6), 4)
    this.col = new THREE.BufferAttribute(new Float32Array(max * 3), 3)
    for (const a of [this.pos, this.vel, this.tim, this.col]) a.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', this.pos)
    g.setAttribute('aV', this.vel)
    g.setAttribute('aT', this.tim)
    g.setAttribute('aC', this.col)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uViewH: { value: 1000 }, uG: { value: G } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.points = new THREE.Points(g, this.mat)
    this.points.frustumCulled = false
    this.points.renderOrder = 4 // (after the solid scene and the water, before the glass)
    this.points.userData.noShadow = true
    parent.add(this.points)
  }

  /** One spark from (x, y, z) at (vx, vy, vz), living `life` s, `size` m across; colour `c` times `k` (well over 1 glows). */
  spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, c: THREE.Color, k = 1) {
    const i = this.head
    this.head = (this.head + 1) % this.max
    this.pos.setXYZ(i, x, y, z)
    this.vel.setXYZ(i, vx, vy, vz)
    this.tim.setXYZW(i, this.time, life, size, kind)
    this.col.setXYZ(i, c.r * k, c.g * k, c.b * k)
    if (i < this.lo) this.lo = i
    if (i > this.hi) this.hi = i
    this.lastEnd = Math.max(this.lastEnd, this.time + life)
  }

  /** Each frame; `busy`: keep drawing even with no spark alive. */
  update(dt: number, busy = false) {
    this.time += dt
    // only what was written goes up to the GPU
    if (this.hi >= this.lo) {
      for (const a of [this.pos, this.vel, this.tim, this.col]) {
        a.clearUpdateRanges()
        a.addUpdateRange(this.lo * a.itemSize, (this.hi - this.lo + 1) * a.itemSize)
        a.needsUpdate = true
      }
      this.lo = this.max
      this.hi = -1
    }
    this.mat.uniforms.uTime.value = this.time
    this.mat.uniforms.uViewH.value = renderer.domElement.height
    this.points.visible = this.time < this.lastEnd || busy
  }
}

export class Fireworks {
  readonly sparks: Sparks
  private time = 0
  private readonly shells: Shell[] = []
  private queue: { at: number; x: number; y: number; z: number; dir: THREE.Vector3; type: number }[] = []
  private readonly flashAt = new THREE.Object3D()
  private flash = 0
  showing = 0 // s left of the show
  /** sound hooks: launch(x, y, z), burst(x, y, z, size) (town frame) */
  onLaunch: (p: THREE.Vector3) => void = () => {}
  onBurst: (p: THREE.Vector3, size: number, crackle: boolean) => void = () => {}

  constructor(parent: THREE.Object3D, lamps: Lamps) {
    this.sparks = new Sparks(parent)
    parent.add(this.flashAt)
    lamps.add(this.flashAt, new THREE.Vector3(), new THREE.Color(1, 0.82, 0.62), 320, 130, () => this.flash, 1)
  }
  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, c: THREE.Color, k = 1) {
    this.sparks.spark(x, y, z, vx, vy, vz, life, size, kind, c, k)
  }

  /** Send a shell up from (x, y, z) (town frame), leaning along `dir`; it bursts after its fuse. */
  launch(x: number, y: number, z: number, dir?: THREE.Vector3, type = -1) {
    const v = new THREE.Vector3((Math.random() - 0.5) * 3, 30 + Math.random() * 6, (Math.random() - 0.5) * 3)
    if (dir) v.addScaledVector(dir, 4)
    const t = type >= 0 ? type : Math.floor(Math.random() * 6)
    const c = PALETTE[Math.floor(Math.random() * PALETTE.length)]
    this.shells.push({ p: new THREE.Vector3(x, y, z), v, t: 0, fuse: 1.6 + Math.random() * 0.6, type: t, col: c, col2: PALETTE[Math.floor(Math.random() * PALETTE.length)], size: 0.8 + Math.random() * 0.5, emit: 0 })
    this.onLaunch(_a.set(x, y, z))
  }

  /** A show from the cart: about thirty shells over half a minute, ending in a flurry. */
  show(x: number, y: number, z: number) {
    if (this.showing > 0) return
    this.showing = 34
    let at = 0
    for (let i = 0; i < 30; i++) {
      at += i < 22 ? 0.7 + Math.random() * 1.1 : 0.18 + Math.random() * 0.2
      this.queue.push({ at: this.time + at, x, y, z, dir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(1.2), type: -1 })
    }
  }
  /** A salute: a few quick shells from (x, y, z). */
  salute(x: number, y: number, z: number) {
    for (let i = 0; i < 5; i++) this.queue.push({ at: this.time + i * 0.35, x, y, z, dir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5), type: i === 4 ? 1 : 0 })
  }

  private burst(s: Shell) {
    const { p, col, col2 } = s
    const n = s.type === 4 ? 160 : 320, sp = 13 * s.size
    switch (s.type) {
      case 0: // a peony: a sphere of stars
        for (let i = 0; i < n; i++) {
          _a.randomDirection().multiplyScalar(sp * (0.92 + Math.random() * 0.16))
          this.spark(p.x, p.y, p.z, _a.x + s.v.x * 0.3, _a.y + s.v.y * 0.2, _a.z + s.v.z * 0.3, 2.6 + Math.random() * 0.8, 0.55, 0, i & 1 ? col : col2)
        }
        break
      case 1: // a crossette of glitter: a sphere that crackles
        for (let i = 0; i < n; i++) {
          _a.randomDirection().multiplyScalar(sp * (0.85 + Math.random() * 0.3))
          this.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 3.2 + Math.random() * 1.2, 0.4, 2, _c.setRGB(26, 20, 10))
        }
        break
      case 2: // a ring, tilted
        {
          const ax = new THREE.Vector3().randomDirection(), u = new THREE.Vector3().crossVectors(ax, new THREE.Vector3(0.3, 1, 0.1)).normalize(), w = new THREE.Vector3().crossVectors(ax, u)
          for (let i = 0; i < 200; i++) {
            const a = (i / 200) * Math.PI * 2
            _a.copy(u).multiplyScalar(Math.cos(a) * sp).addScaledVector(w, Math.sin(a) * sp)
            this.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 2.8, 0.6, 0, col)
          }
          for (let i = 0; i < 80; i++) {
            _a.randomDirection().multiplyScalar(sp * 0.35)
            this.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 2.2, 0.45, 0, col2)
          }
        }
        break
      case 3: // a willow: long gold trails that hang and droop
        for (let i = 0; i < 260; i++) {
          _a.randomDirection().multiplyScalar(sp * 0.8 * (0.9 + Math.random() * 0.2))
          this.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 5.5 + Math.random() * 1.5, 0.5, 3, _c.setRGB(26, 15, 4))
        }
        break
      case 4: // a heart
        for (let i = 0; i < 220; i++) {
          const t = (i / 220) * Math.PI * 2
          const hx = 16 * Math.sin(t) ** 3, hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
          this.spark(p.x, p.y, p.z, hx * 0.75 * s.size, hy * 0.75 * s.size, 0, 2.8, 0.6, 0, _c.setRGB(32, 5, 12))
        }
        break
      default: // a chrysanthemum in two colours with a glittering heart
        for (let i = 0; i < 280; i++) {
          _a.randomDirection().multiplyScalar(sp * (0.95 + Math.random() * 0.1))
          this.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 3.0, 0.5, 0, _a.y > 0 ? col : col2)
        }
        for (let i = 0; i < 90; i++) {
          _a.randomDirection().multiplyScalar(sp * 0.4)
          this.spark(p.x, p.y, p.z, _a.x, _a.y, _a.z, 2.4, 0.35, 2, _c.setRGB(24, 22, 18))
        }
    }
    this.flashAt.position.copy(p)
    this.flash = 1
    this.onBurst(p, s.size, s.type === 1 || s.type === 5)
  }

  update(dt: number) {
    this.time += dt
    this.sparks.time = this.time // (sparks are born at this frame's time; see the end)
    if (this.showing > 0) this.showing -= dt
    // shells queued for later go up when it's time
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i]
      if (q.at > this.time) continue
      this.launch(q.x, q.y, q.z, q.dir, q.type)
      this.queue.splice(i, 1)
    }
    // shells: rising on their charge, trailing sparks, until the fuse burns down
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i]
      s.t += dt
      s.v.y -= G * dt
      s.v.multiplyScalar(1 - 0.25 * dt)
      s.p.addScaledVector(s.v, dt)
      s.emit += dt * 140
      while (s.emit >= 1) {
        s.emit -= 1
        _a.randomDirection().multiplyScalar(1.2)
        const f = Math.random()
        this.spark(s.p.x - s.v.x * dt * f, s.p.y - s.v.y * dt * f, s.p.z - s.v.z * dt * f, _a.x - s.v.x * 0.15, _a.y - s.v.y * 0.15, _a.z - s.v.z * 0.15, 0.5 + Math.random() * 0.5, 0.22, 1, _c.setRGB(22, 11, 3))
      }
      if (s.t >= s.fuse) {
        this.burst(s)
        this.shells.splice(i, 1)
      }
    }
    this.flash *= Math.exp(-dt * 5)
    if (this.flash < 0.01) this.flash = 0
    this.sparks.update(0, this.shells.length > 0)
  }

  /** At load, to compile its program: shown. */
  warm(on: boolean) {
    this.sparks.points.visible = on
  }
}
