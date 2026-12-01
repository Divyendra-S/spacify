import * as THREE from 'three'
import type { Lamps } from '../render/lamps'
import { Sparks } from './fireworks'

// Your magic (AGENTS.md "Powers"): what it looks like. The walker flies, blinks and slams (people/walker.ts), the
// town's loose things are blasted and lifted (city/play.ts), and game.ts reads the keys and ties it together; this is
// the light of it, all in the base's frame, in the colour of whoever you are (people/cast.ts):
//
// - sparks: motes that twinkle and drift up (the fireworks' sparks, fx/fireworks.ts, one draw of its own);
// - bolts: orbs of light from your hand along where you look, trailing sparks, bursting on whatever they meet;
// - the telekinetic beam: two strands twisting round a curve from your hand to what you hold (one draw, the curve and
//   the strands worked out in the vertex shader);
// - a slam's shockwave: a ring of light along the ground, spreading.
//
// Everything is built at load and hidden; nothing here adds a light: the glow on what's round them is three light
// decals (render/lamps.ts). Per frame: no allocation.

const BOLTS = 8
const BOLT_SPEED = 34 // m/s
const BOLT_LIFE = 3 // s (about 100 m)
const WAVE_T = 0.85 // s a slam's ring takes to spread
const WAVE_R = 16 // m it spreads to

type Bolt = { p: THREE.Vector3; v: THREE.Vector3; t: number; live: boolean; emit: number }

const BEAM_SEG = 48
const BEAM_RAD = 5
const BEAM_VERT = /* glsl */ `
  attribute vec3 aS; // along (0..1), round (rad), which strand
  uniform vec3 uA, uB, uC;
  uniform float uTime, uOn;
  varying float vU, vStrand;
  void main() {
    float u = aS.x;
    // a quadratic curve: from the hand (uA), bent along where you look (uB), to what you hold (uC)
    vec3 p = mix(mix(uA, uB, u), mix(uB, uC, u), u);
    vec3 T = mix(uB - uA, uC - uB, u);
    float tl = length(T);
    T = tl > 1e-5 ? T / tl : vec3(0.0, 0.0, 1.0);
    vec3 up = abs(T.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 N = normalize(cross(T, up)), B = cross(T, N);
    // two strands twisting round it, apart in the middle and together at the ends
    float ph = u * 14.0 - uTime * 7.0 + aS.z * 3.14159;
    vec3 c = p + (N * cos(ph) + B * sin(ph)) * (0.14 * sin(3.14159 * u) * uOn);
    float r = 0.02 + 0.01 * sin(u * 30.0 - uTime * 20.0);
    vU = u;
    vStrand = aS.z;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(c + (N * cos(aS.y) + B * sin(aS.y)) * r, 1.0);
  }`
const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor, uColor2;
  uniform float uTime, uOn;
  varying float vU, vStrand;
  void main() {
    float flow = 0.5 + 0.5 * sin(vU * 46.0 - uTime * 24.0 + vStrand * 2.0);
    float ends = smoothstep(0.0, 0.05, vU) * (0.6 + 0.4 * smoothstep(1.0, 0.9, vU));
    gl_FragColor = vec4(mix(uColor, uColor2, flow) * (0.45 + 1.2 * flow) * ends * uOn, 1.0);
  }`

const WAVE_VERT = /* glsl */ `
  varying float vH;
  void main() {
    vH = uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`
const WAVE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uFade;
  varying float vH;
  void main() {
    // brightest just over the ground, fading up
    float a = smoothstep(0.0, 0.2, vH) * pow(1.0 - vH, 2.5) * uFade;
    gl_FragColor = vec4(uColor * a, 1.0);
  }`

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _c = new THREE.Color()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const rnd = () => Math.random() * 2 - 1

/** What `update` needs from the game each frame (base frame). */
export type MagicFrame = {
  hand: THREE.Vector3 // the right hand's palm
  aim: number // 0..1, the arm out (casting, telekinesis)
  held: THREE.Vector3 | null // what you hold by telekinesis, if anything
  look: THREE.Vector3 // where you look (unit)
  fly: number // 0..1, flying
  feet: THREE.Vector3
  vel: THREE.Vector3 // yours
  hits: (p: THREE.Vector3) => boolean // is p in something (a bolt stops there)?
}

export class Magic {
  readonly sparks: Sparks
  readonly orbs: THREE.InstancedMesh
  readonly beam: THREE.Mesh
  readonly wave: THREE.Mesh
  readonly aura = new THREE.Color(1, 0.6, 0.28)
  readonly aura2 = new THREE.Color(1, 0.9, 0.7)
  /** a bolt has burst at p (base frame): game.ts blasts what's near and plays it */
  onHit: (p: THREE.Vector3) => void = () => {}
  /** s of slowed time left, and how slowed it is (0..1, eased) */
  slow = 0
  slowK = 0
  /** how hard the camera's shaking (m), dying away */
  shake = 0
  private readonly bolts: Bolt[] = Array.from({ length: BOLTS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, live: false, emit: 0 }))
  // the light decals: two bolts, a flash, your hand
  private readonly anchors = [0, 1, 2, 3].map(() => new THREE.Object3D())
  private readonly lit = [0, 0, 0, 0]
  private readonly lampCol: THREE.Vector3[]
  private waveT = -1
  private beamOn = 0
  private time = 0
  private trail = 0

  constructor(parent: THREE.Object3D, lamps: Lamps) {
    this.sparks = new Sparks(parent, 8192)
    // bolts: bright orbs (bloom makes their glow)
    this.orbs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 2), new THREE.MeshBasicMaterial({ color: 0xffffff }), BOLTS)
    for (let i = 0; i < BOLTS; i++) this.orbs.setColorAt(i, _c.setRGB(1, 1, 1))
    this.orbs.count = 0
    this.orbs.frustumCulled = false
    this.orbs.userData.noShadow = true
    // the beam: two strands of a tube, BEAM_SEG long and BEAM_RAD round
    const g = new THREE.BufferGeometry(), S: number[] = [], idx: number[] = []
    for (let k = 0; k < 2; k++) {
      const o = S.length / 3
      for (let i = 0; i <= BEAM_SEG; i++) for (let j = 0; j <= BEAM_RAD; j++) S.push(i / BEAM_SEG, (j / BEAM_RAD) * Math.PI * 2, k)
      for (let i = 0; i < BEAM_SEG; i++)
        for (let j = 0; j < BEAM_RAD; j++) {
          const a = o + i * (BEAM_RAD + 1) + j, b = a + BEAM_RAD + 1
          idx.push(a, b, a + 1, a + 1, b, b + 1)
        }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(S.length), 3))
    g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 3))
    g.setIndex(idx)
    this.beam = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() }, uTime: { value: 0 }, uOn: { value: 0 }, uColor: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() } },
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    )
    // the shockwave: an open band, its foot a little under the ground
    this.wave = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.3, 0),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uFade: { value: 0 } },
        vertexShader: WAVE_VERT,
        fragmentShader: WAVE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    )
    for (const m of [this.orbs, this.beam, this.wave]) {
      m.frustumCulled = false
      m.renderOrder = 4 // (with the sparks: after the solid scene)
      m.userData.noShadow = true
      m.visible = false
      parent.add(m)
    }
    parent.add(...this.anchors)
    const reach = [10, 10, 26, 6], power = [3, 3, 9, 1.5]
    this.lampCol = this.anchors.map((o, i) => lamps.add(o, new THREE.Vector3(), new THREE.Color(1, 1, 1), power[i], reach[i], () => this.lit[i], 1))
    this.colours(this.aura, this.aura2)
  }

  /** The colours of your magic (each figure has its own: people/cast.ts). */
  colours(a: THREE.Color, b: THREE.Color) {
    this.aura.copy(a)
    this.aura2.copy(b)
    const bu = (this.beam.material as THREE.ShaderMaterial).uniforms
    ;(bu.uColor.value as THREE.Color).copy(a).multiplyScalar(3)
    ;(bu.uColor2.value as THREE.Color).copy(b).multiplyScalar(4)
    ;((this.wave.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).copy(a).lerp(b, 0.25).multiplyScalar(13)
    const power = [3, 3, 9, 1.5]
    this.lampCol.forEach((c, i) => c.set(a.r, a.g, a.b).multiplyScalar(power[i]))
  }

  /** A bolt from `from` along `dir` (unit). False if they're all in the air. */
  cast(from: THREE.Vector3, dir: THREE.Vector3, carry: THREE.Vector3) {
    const b = this.bolts.find(x => !x.live)
    if (!b) return false
    b.live = true
    b.t = 0
    b.emit = 0
    b.p.copy(from)
    b.v.copy(dir).multiplyScalar(BOLT_SPEED).addScaledVector(carry, 0.5)
    // a flare at the hand
    for (let i = 0; i < 40; i++) {
      _a.set(rnd(), rnd(), rnd()).normalize().multiplyScalar(1 + Math.random() * 2.5).addScaledVector(dir, 3)
      this.mote(from, _a, 0.35 + Math.random() * 0.3, 0.07, i & 1 ? this.aura : this.aura2, 9)
    }
    this.lit[3] = 1
    return true
  }

  /** A blink, from and to (feet, base frame): you go up in sparks there, and they rush in here. */
  blinked(from: THREE.Vector3, to: THREE.Vector3) {
    for (let i = 0; i < 160; i++) {
      // there: a body's height of motes, flying apart
      _a.set(from.x + rnd() * 0.35, from.y + Math.random() * 1.85, from.z + rnd() * 0.35)
      _b.set(rnd(), rnd() * 0.6, rnd()).normalize().multiplyScalar(1.5 + Math.random() * 2.5)
      this.mote(_a, _b, 0.5 + Math.random() * 0.5, 0.08, i & 1 ? this.aura : this.aura2, 8)
      // here: falling in to where you stand (drag 2.6/s: thrown at -2.6 × the offset, a mote comes to rest at the middle)
      _s.set(rnd(), rnd() * 0.8, rnd()).normalize().multiplyScalar(1.4 + Math.random() * 0.8)
      _a.set(to.x + _s.x, to.y + 0.9 + _s.y, to.z + _s.z)
      _b.copy(_s).multiplyScalar(-2.6)
      this.mote(_a, _b, 0.45 + Math.random() * 0.2, 0.07, i & 1 ? this.aura2 : this.aura, 10)
    }
    this.flash(to, 0.8)
  }

  /** A slam at `at` (feet, base frame): `power` 0..1. */
  slam(at: THREE.Vector3, power: number) {
    this.waveT = 0
    this.wave.position.copy(at)
    this.wave.visible = true
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2, sp = 8 + Math.random() * 10
      _b.set(Math.cos(a) * sp, 1 + Math.random() * 4, Math.sin(a) * sp)
      _a.set(at.x + Math.cos(a) * 0.5, at.y + 0.15, at.z + Math.sin(a) * 0.5)
      this.sparks.spark(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, 0.8 + Math.random() * 0.6, 0.12, i % 3 ? 4 : 0, i & 1 ? this.aura : this.aura2, 7)
    }
    this.flash(_a.copy(at).setY(at.y + 1), 0.6 + 0.4 * power)
    this.shake = Math.max(this.shake, 0.12 + 0.2 * power)
  }

  /** Time slowed for `s` seconds (0: back now). */
  slowFor(s: number) {
    this.slow = s
  }

  private flash(p: THREE.Vector3, k: number) {
    this.anchors[2].position.copy(p)
    this.lit[2] = Math.max(this.lit[2], k)
  }

  private burst(p: THREE.Vector3) {
    for (let i = 0; i < 180; i++) {
      _b.set(rnd(), rnd(), rnd()).normalize().multiplyScalar(3 + Math.random() * 9)
      this.sparks.spark(p.x, p.y, p.z, _b.x, _b.y, _b.z, 0.6 + Math.random() * 0.7, 0.11, i % 4 ? 4 : 2, i & 1 ? this.aura : this.aura2, 9)
    }
    this.flash(p, 1)
    this.onHit(p)
  }

  // one mote at p, thrown at v
  private mote(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, c: THREE.Color, k: number) {
    this.sparks.spark(p.x, p.y, p.z, v.x, v.y, v.z, life, size, 4, c, k)
  }

  /** Each frame: `dt` the world's (slowed with time), `real` the clock's. */
  update(dt: number, real: number, f: MagicFrame) {
    this.time += dt
    this.sparks.time += dt // (what's thrown this frame is born now; see the end)
    // time: slowed over a third of a second, back over half of one
    this.slow = Math.max(0, this.slow - real)
    this.slowK += ((this.slow > 0 ? 1 : 0) - this.slowK) * (1 - Math.exp(-real * (this.slow > 0 ? 6 : 4)))
    if (this.slowK < 0.001) this.slowK = 0
    this.shake *= Math.exp(-real * 7)
    if (this.shake < 0.002) this.shake = 0
    // bolts: flying, trailing sparks, until they meet something or burn out
    let n = 0
    for (const b of this.bolts) {
      if (!b.live) continue
      b.t += dt
      let hit = false
      for (let k = 0; k < 3 && !hit; k++) {
        b.p.addScaledVector(b.v, dt / 3)
        hit = f.hits(b.p)
      }
      if (hit || b.t > BOLT_LIFE) {
        b.live = false
        if (hit) this.burst(b.p)
        else for (let i = 0; i < 30; i++) this.mote(b.p, _b.set(rnd(), rnd(), rnd()).multiplyScalar(2), 0.5, 0.07, this.aura2, 8) // (fizzled out)
        continue
      }
      // its glow: a big mote that lives a frame or two, going with it (no program of its own)
      this.sparks.spark(b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, 0.05, 1.1, 4, this.aura, 4)
      b.emit += dt * 420
      while (b.emit >= 1) {
        b.emit -= 1
        const back = Math.random() * 0.75
        _a.copy(b.p).addScaledVector(b.v, -dt * back)
        const ph = (this.time - back * dt) * 40
        _b.set(Math.cos(ph) * 1.2 + rnd() * 0.5, Math.sin(ph) * 1.2 + rnd() * 0.5, rnd() * 0.5).addScaledVector(b.v, 0.04)
        this.mote(_a, _b, 0.3 + Math.random() * 0.35, 0.07, Math.random() < 0.5 ? this.aura : this.aura2, 8)
      }
      _q.identity()
      _m.compose(b.p, _q, _s.setScalar(1 + 0.15 * Math.sin(this.time * 40 + n)))
      this.orbs.setMatrixAt(n, _m)
      this.orbs.setColorAt(n, _c.copy(this.aura2).lerp(this.aura, 0.4).multiplyScalar(14))
      if (n < 2) this.anchors[n].position.copy(b.p) // (the first two light what's round them)
      n++
    }
    this.orbs.count = n
    this.orbs.visible = n > 0
    if (n) {
      this.orbs.instanceMatrix.needsUpdate = true
      if (this.orbs.instanceColor) this.orbs.instanceColor.needsUpdate = true
    }
    this.lit[0] = n > 0 ? 1 : 0
    this.lit[1] = n > 1 ? 1 : 0
    // the flash and the hand's glow die away
    this.lit[2] *= Math.exp(-real * 6)
    if (this.lit[2] < 0.01) this.lit[2] = 0
    this.anchors[3].position.copy(f.hand)
    this.lit[3] = Math.max(this.lit[3] * Math.exp(-real * 5), f.aim * (0.35 + 0.15 * Math.sin(this.time * 9)))
    if (this.lit[3] < 0.01) this.lit[3] = 0
    // the hand, casting or holding: motes curling off it
    if (f.aim > 0.3 && Math.random() < f.aim * 0.9) {
      _a.copy(f.hand).add(_b.set(rnd() * 0.06, rnd() * 0.06, rnd() * 0.06))
      this.mote(_a, _b.set(rnd() * 0.6, 0.4 + Math.random() * 0.6, rnd() * 0.6), 0.6, 0.05, Math.random() < 0.5 ? this.aura : this.aura2, 8)
    }
    // telekinesis: the beam to what you hold, sparks along it and round it
    this.beamOn += ((f.held ? 1 : 0) - this.beamOn) * (1 - Math.exp(-real * (f.held ? 10 : 6)))
    if (this.beamOn < 0.01) this.beamOn = 0
    const bu = (this.beam.material as THREE.ShaderMaterial).uniforms
    this.beam.visible = this.beamOn > 0
    if (f.held) {
      const A = bu.uA.value as THREE.Vector3, B = bu.uB.value as THREE.Vector3, C = bu.uC.value as THREE.Vector3
      A.copy(f.hand)
      C.copy(f.held)
      B.copy(A).addScaledVector(f.look, A.distanceTo(C) * 0.45)
      for (let i = 0; i < 3; i++) {
        const u = Math.random()
        _a.copy(A).lerp(B, u).lerp(_b.copy(B).lerp(C, u), u)
        this.mote(_a, _b.set(rnd(), rnd(), rnd()).multiplyScalar(0.5), 0.4, 0.05, this.aura2, 8)
      }
      _b.set(rnd(), rnd(), rnd()).normalize()
      this.mote(_a.copy(C).addScaledVector(_b, 0.5), _b.multiplyScalar(-0.6), 0.5, 0.06, this.aura, 8)
    }
    bu.uTime.value = this.time
    bu.uOn.value = this.beamOn
    // flying: a trail of motes behind you, thicker the faster you go; hovering, a few dropping from your feet
    if (f.fly > 0.05) {
      const sp = f.vel.length()
      this.trail += real * f.fly * (25 + sp * 7)
      while (this.trail >= 1) {
        this.trail -= 1
        if (sp > 2.5) {
          _a.copy(f.feet).addScaledVector(f.vel, -0.035 - Math.random() * 0.03).add(_b.set(rnd() * 0.25, 0.4 + Math.random() * 1.2, rnd() * 0.25))
          this.mote(_a, _b.copy(f.vel).multiplyScalar(-0.08).add(_s.set(rnd() * 0.5, rnd() * 0.5, rnd() * 0.5)), 0.7 + Math.random() * 0.6, 0.075, Math.random() < 0.6 ? this.aura : this.aura2, 7)
        } else {
          _a.copy(f.feet).add(_b.set(rnd() * 0.2, 0.05, rnd() * 0.2))
          this.mote(_a, _b.set(rnd() * 0.3, -1.4 - Math.random(), rnd() * 0.3), 0.8, 0.06, Math.random() < 0.5 ? this.aura : this.aura2, 7)
        }
      }
    }
    // a slam's ring, spreading and fading
    if (this.waveT >= 0) {
      this.waveT += real
      const t = this.waveT / WAVE_T, r = WAVE_R * (1 - (1 - Math.min(t, 1)) ** 2.2)
      this.wave.scale.set(Math.max(r, 0.1), 1.6, Math.max(r, 0.1))
      ;(this.wave.material as THREE.ShaderMaterial).uniforms.uFade.value = (1 - Math.min(t, 1)) ** 1.5
      if (t >= 1) (this.waveT = -1), (this.wave.visible = false)
    }
    this.sparks.update(0)
  }

  /** At load, to compile their programs: shown. */
  warm(on: boolean) {
    this.sparks.points.visible = this.beam.visible = this.wave.visible = this.orbs.visible = on
    this.orbs.count = on ? 1 : 0
    ;(this.beam.material as THREE.ShaderMaterial).uniforms.uOn.value = on ? 1 : 0
  }
}
