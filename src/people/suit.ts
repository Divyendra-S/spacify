import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { LAMP_GLSL, lampUniforms } from '../render/lamps'
import { CASTER, SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import { baseLight } from '../render/lit'
import { AIR_GLSL, K, airUniforms } from '../city/air'
import { ROOM_GLSL, roomUniforms } from '../city/homes'

// You (AGENTS.md "The figure"). The figure is a model, one of five (cast.ts: Grab3D's astronaut, wizard, ninja, knight
// and cyborg, CC0, AI-assisted; see LICENSES/): one skinned mesh of about 300k triangles on a 24-bone humanoid rig,
// with 2K colour, roughness/metal and normal maps. Their own walk and run clips aren't used.
//
// It's animated in code (`animate`) on a skeleton of our own that nothing draws: a gait cycle whose stride and cadence
// follow the speed, feet planted in the world for their stance and swung on an arc to where they'll land (so they
// don't slide, even turning), two-bone IK to reach them over uneven ground, heel-and-toe roll, the hips dropping to let
// a long stride reach, arms and shoulders against the legs, a lean into speed and into turns, the head turning to
// where you look, a tuck in the air and a crouch on landing. `dress()` gives that skeleton the model's proportions
// (each leg's own lengths, its ankle's height), and every frame `retarget()` turns the model's bones to match ours.
// Feet at the origin, facing -z.
//
// One program lights it the way the place you're in is lit: on airless Vesk the raw sun (through its shadows), the
// glow off the sunlit ground and nothing else; under the dome the dome's painter's light, its sky in the shade and its
// haze. GGX on the model's own maps, reflecting an analytic sky (black over lit regolith outside; blue over the meadow
// under the dome), with dust on the boots.

/** A model, loading (start it early: it's 14 MB). */
export const loadSuitModel = (url: string) => new GLTFLoader().loadAsync(url)

// our skeleton: [name, parent, offset from it (m)] (dress() moves the hips and legs to the model's)
const BONES: [string, number, [number, number, number]][] = [
  ['root', -1, [0, 0, 0]],
  ['pelvis', 0, [0, 0.98, 0]],
  ['spine', 1, [0, 0.1, 0]],
  ['chest', 2, [0, 0.2, 0]],
  ['neck', 3, [0, 0.3, 0]],
  ['head', 4, [0, 0.06, 0]],
  ['armL', 3, [-0.215, 0.22, 0]],
  ['foreL', 6, [0, -0.29, 0]],
  ['handL', 7, [0, -0.26, 0]],
  ['armR', 3, [0.215, 0.22, 0]],
  ['foreR', 9, [0, -0.29, 0]],
  ['handR', 10, [0, -0.26, 0]],
  ['thighL', 1, [-0.1, -0.06, 0]],
  ['shinL', 12, [0, -0.42, 0]],
  ['footL', 13, [0, -0.41, 0]],
  ['thighR', 1, [0.1, -0.06, 0]],
  ['shinR', 15, [0, -0.42, 0]],
  ['footR', 16, [0, -0.41, 0]],
]
const enum J { root, pelvis, spine, chest, neck, head, armL, foreL, handL, armR, foreR, handR, thighL, shinL, footL, thighR, shinR, footR }

// The model's bones that ours drive (the rest follow their parents, as at rest), and those whose rest direction is
// turned to ours (straight down) first: the model stands in an A-pose with its knees and elbows a little bent.
const DRIVEN: Record<string, J> = {
  Hips: J.pelvis, Spine02: J.spine, Spine: J.chest, neck: J.neck, Head: J.head,
  LeftArm: J.armL, LeftForeArm: J.foreL, LeftHand: J.handL, RightArm: J.armR, RightForeArm: J.foreR, RightHand: J.handR,
  LeftUpLeg: J.thighL, LeftLeg: J.shinL, LeftFoot: J.footL, RightUpLeg: J.thighR, RightLeg: J.shinR, RightFoot: J.footR,
}
const ALIGN: Record<string, string> = {
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand',
  RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
}
const SIDES = [['Left', -1], ['Right', 1]] as const // (facing -z, your left is -x)
const TOE_OUT = 0.12 // how far the feet turn out (rad; the model's own turn out twice that)

type RigBone = { bone: THREE.Bone; parent: number; drive: number; pre: THREE.Quaternion; toe: number; w: THREE.Quaternion }
type Rig = { list: RigBone[]; armQ: THREE.Quaternion; armInv: THREE.Matrix4; footPre: THREE.Quaternion[] }

const SUIT_VERT = /* glsl */ `
  #include <skinning_pars_vertex>
  varying vec3 vPos, vN, vRest;
  varying vec2 vUv;
  void main() {
    vec3 objectNormal = normal;
    vec3 transformed = position;
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
    vec4 w = modelMatrix * vec4(transformed, 1.0);
    vPos = w.xyz;
    vN = mat3(modelMatrix) * objectNormal;
    vUv = uv;
    vRest = position;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`

const SUIT_FRAG = /* glsl */ `
  uniform vec3 uSun, uUp, uAmb, uDust, uAura;
  uniform float uSunI, uSunVis, uFill, uVisor, uWhite, uHue;
  uniform sampler2D uMap, uMR, uNormalMap;
  varying vec3 vPos, vN, vRest;
  varying vec2 vUv;
  ${AIR_GLSL}
  ${LAMP_GLSL}
  ${SHADOW_GLSL}
  ${ROOM_GLSL}
  float dGGX(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d + 1e-7); }
  // Karis' fit of the split-sum environment term
  vec2 envBRDF(float rough, float nv) {
    vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
    float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    return vec2(-1.04, 1.04) * a + r.zw;
  }
  // the normal map, in a tangent frame from the screen-space derivatives (no tangents stored; three's own way)
  vec3 mapNormal(vec3 p, vec3 n, vec2 uv, vec3 m) {
    vec3 q0 = dFdx(p), q1 = dFdy(p);
    vec2 st0 = dFdx(uv), st1 = dFdy(uv);
    vec3 q1perp = cross(q1, n), q0perp = cross(n, q0);
    vec3 T = q1perp * st0.x + q0perp * st1.x;
    vec3 B = q1perp * st0.y + q0perp * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float k = det > 1e-30 ? inversesqrt(det) : 0.0;
    vec3 r = T * (m.x * k) + B * (m.y * k) + n * m.z;
    return dot(r, r) > 1e-12 ? normalize(r) : n;
  }
  void main() {
    vec3 n = dot(vN, vN) > 1e-10 ? normalize(vN) : uUp;
    if (!gl_FrontFacing) n = -n;
    n = mapNormal(vPos, n, vUv, texture(uNormalMap, vUv).xyz * 2.0 - 1.0);
    float dist = length(vPos);
    vec3 V = dist > 1e-5 ? -vPos / dist : vec3(0.0, 0.0, 1.0);
    vec3 alb = texture(uMap, vUv).rgb;
    if (uHue != 0.0) {
      // the townsfolk's own colours (city/folk.ts): the hue turned round the grey axis where the colour's strong and
      // far from skin's (so faces and hands stay faces and hands; greys, blacks and whites don't move)
      vec3 k = vec3(0.57735), g = k * dot(k, alb), c = alb - g;
      float cl = length(c);
      if (cl > 1e-4) {
        float skin = dot(c / cl, vec3(0.7071, -0.0, -0.7071));
        float amt = smoothstep(0.03, 0.12, cl) * (1.0 - smoothstep(0.88, 0.97, skin));
        float a = uHue * amt;
        alb = max(g + c * cos(a) + cross(k, c) * sin(a), 0.0);
      }
    }
    vec2 mr = texture(uMR, vUv).gb;
    float rough = clamp(mr.x, 0.045, 1.0), metal = clamp(mr.y, 0.0, 1.0);
    // the visor (gold, metal) is near a mirror: the model's maps have it at 0.33 (its smudges stay rougher)
    float visor = uVisor * step(0.85, metal) * step(alb.b * 2.2, alb.r);
    rough = mix(rough, max(rough * 0.25, 0.045), visor);
    // regolith (or the meadow's dirt) on the boots and shins, thinning up the legs; it dulls the suit
    float dust = (1.0 - smoothstep(0.02, 0.55, vRest.y)) * (1.0 - metal);
    alb = mix(alb, uDust, dust * 0.35);
    rough = mix(rough, 0.92, dust * 0.5);
    float ao = 0.78 + 0.22 * smoothstep(0.3, 1.2, vRest.y); // (lower down, the legs shade each other)
    vec3 f0 = mix(vec3(0.04), alb, metal), dif = alb * (1.0 - metal);
    float nv = max(dot(n, V), 1e-3);
    float a = max(rough * rough, 0.002);
    vec3 R = reflect(-V, n);
    vec2 ab = envBRDF(rough, nv);
    vec3 envK = f0 * ab.x + ab.y;
    // the sun's highlight
    float nl = dot(n, uSun);
    vec3 H = normalize(uSun + V);
    float nh = max(dot(n, H), 0.0), vh = max(dot(V, H), 0.0), nlc = max(nl, 0.0);
    vec3 F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
    float vis = 0.5 / (nlc * (nv * (1.0 - a) + a) + nv * (nlc * (1.0 - a) + a) + 1e-4);
    vec3 spec = dGGX(nh, a) * vis * F * nlc;
    float up = dot(uUp, uSun), sunOn = uSunI * uSunVis * smoothstep(-0.03, 0.08, up);
    float sh = sunOn > 0.0 ? sunShadow(vPos, n) : 0.0;
    float under = underDome(vPos);
    vec3 col = vec3(0.0);
    float rU = dot(R, uUp), w = 0.04 + rough * 0.6;
    if (under < 0.999) {
      // Vesk: the sun and its shadows, the sunlit ground's glow from below, a black sky, the lamps; a little fill so a
      // figure in black shade still reads
      // (the suit's white is near 0.9: in the raw sun that's over bloom's threshold, so it's held to about 0.6 here,
      // as bright as anything lit gets without glowing; uWhite, by the figure)
      float sunK = 3.4 * sunOn * (0.025 + 0.975 * sh) * uWhite;
      float groundGlow = 0.14 * max(up, 0.0) * 3.4 * uSunI * uSunVis;
      vec3 env = vec3(groundGlow * 0.5) * (1.0 - smoothstep(-w, w, rU));
      vec3 o = dif * (nlc * sunK + groundGlow * (0.5 - 0.5 * dot(n, uUp)) * ao + uAmb * ao + uFill * (0.3 + 0.7 * nv) * ao);
      o += spec * sunK + envK * env * ao;
      o += lampLight(dif + f0 * 0.5, n, vPos);
      col = o;
    }
    if (under > 0.0) {
      // under the dome: the sun wrapped soft and warm, the sky's blue in the shade, warmth up off the grass; a sky and
      // a meadow to reflect, and the sky's light round the edges
      float wrap = smoothstep(-0.05, 0.5, nl) * sunOn * sh;
      if (wrap > 0.0) wrap *= cloudShade(domeLocal(vPos).xz);
      float hard = nlc * sunOn * sh;
      vec3 skyc = uSkyCol * (0.06 + 0.94 * uDay);
      vec3 grass = mix(uG4, uG2, 0.5) * (uSunTint * 3.4 * 0.6 * sunOn + skyc * 0.8) * 0.55;
      vec3 skyR = mix(uHaze, uSkyCol * 1.25, pow(clamp(rU, 0.0, 1.0), 0.6)) * (0.06 + 0.94 * uDay);
      // (below the horizon the far woods first, dark and a little hazed, the meadow only looking well down: a smooth
      // visor shows a horizon)
      vec3 woods = mix(uG4 * 0.4 * (uSunTint * 3.4 * 0.35 * sunOn + skyc * 0.6), uHaze * (0.06 + 0.94 * uDay), 0.3);
      vec3 ground = mix(grass, woods, smoothstep(-0.3 - w, -0.12, rU));
      vec3 env = mix(ground, skyR, smoothstep(-w * 0.5, w * 0.5, rU));
      vec3 d = dif * (uSunTint * 3.4 * wrap + skyc * (0.7 + 0.5 * (dot(n, uUp) * 0.5 + 0.5)) * ao + vec3(0.07, 0.09, 0.03) * ${K.toFixed(3)} * (1.0 - dot(n, uUp)) * 0.8 * uDay * ao);
      d += spec * uSunTint * 3.4 * hard + envK * env * ao;
      d += skyc * pow(1.0 - nv, 4.0) * 0.35 * ao * (1.0 - metal * 0.5);
      d += lampLight(dif + f0 * 0.5, n, vPos);
      col = mix(col, d, under);
    }
    // in a house's room: lit by its windows, its lamps and the light bounced round it (city/homes.ts)
    float inR = roomIn(vPos);
    if (inR > 0.0) {
      vec3 l = (uRoomInv * vec4(vPos, 1.0)).xyz;
      mat3 rm = mat3(uRoomInv);
      col = mix(col, roomLight(alb, l, normalize(rm * n), normalize(rm * V), 1.0 - rough, metal, ao * roomAO(l)), inR);
    }
    col = under > 0.0 && (inR < 0.5 || uRYou.w < 0.5) ? air(col, vPos, uSun) : col;
    // your magic's glow round your edges while you fly or cast (fx/magic.ts)
    gl_FragColor = vec4(col + uAura * pow(1.0 - nv, 3.0), 1.0);
  }`

export function suitMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...lampUniforms,
      ...shadowUniforms,
      ...airUniforms,
      ...roomUniforms,
      uSun: baseLight.uSun,
      uSunI: baseLight.uSunI,
      uUp: baseLight.uUp,
      uSunVis: { value: 1 },
      uAmb: { value: new THREE.Color(0.006, 0.006, 0.007) },
      uFill: { value: 0.035 },
      uDust: { value: new THREE.Color(0.32, 0.3, 0.27) },
      uVisor: { value: 1 },
      uWhite: { value: 0.66 },
      uHue: { value: 0 }, // (the townsfolk's colours: city/folk.ts)
      uAura: { value: new THREE.Color(0, 0, 0) },
      uMap: { value: null },
      uMR: { value: null },
      uNormalMap: { value: null },
    },
    vertexShader: SUIT_VERT,
    fragmentShader: SUIT_FRAG,
  })
}

// what drives the animation each frame (the walker's state; all in the base's frame)
export type Drive = {
  dt: number
  pos: THREE.Vector3 // the feet (shown: steps smoothed)
  yaw: number // the body's facing (0 faces -z)
  vel: THREE.Vector3
  grounded: boolean
  air: number // metres over the ground
  dip: number // metres sunk on landing
  lowG: boolean // Vesk's gravity, out on the surface: the long stride
  sprint: boolean
  look: number // where the eye looks, against the body (rad, + to the left)
  pitch: number // and up (rad)
  fly: number // 0..1: flying (the walker tilts the body; here the legs trail and the arms take a flier's pose)
  flyFast: number // 0..1: hovering .. flat out
  aim: number // 0..1: the right arm out to where you look (casting, or holding something by telekinesis)
  ground: (x: number, y: number, z: number) => number
}

type Foot = { at: THREE.Vector3; from: THREE.Vector3; to: THREE.Vector3; yaw: number; fromYaw: number; swing: boolean; t: number; side: number; dx: number; dz: number }

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _d = new THREE.Vector3()
const _x = new THREE.Vector3()
const _t = new THREE.Vector3()
const _s = new THREE.Vector3()
const _y = new THREE.Vector3()
const _z = new THREE.Vector3()
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()
const _qc = new THREE.Quaternion()
const _mb = new THREE.Matrix4()
const _eu = new THREE.Euler()
const TGT = [_a, _b]
const PITCH = new Float64Array(2)
const ss = THREE.MathUtils.smoothstep
const clamp = THREE.MathUtils.clamp
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export class Suit {
  readonly group = new THREE.Group()
  /** the model's mesh, once dressed */
  mesh: THREE.SkinnedMesh | null = null
  private holder: THREE.Group | null = null
  private isShown = true
  readonly material = suitMaterial()
  private readonly bones: THREE.Bone[] = []
  private readonly G = BONES.map(() => new THREE.Quaternion()) // our bones' turns, in the group's frame
  private rig: Rig | null = null
  // the figure's proportions (dress() takes them from the model): the hips' joints from the pelvis; each leg's thigh,
  // shin and reach; each ankle over its sole; the ankle to the ball of the foot and to the heel; the pelvis's height
  // at rest and standing; the feet apart from the middle
  private readonly hipAt = [new THREE.Vector3(-0.1, -0.06, 0), new THREE.Vector3(0.1, -0.06, 0)]
  private readonly L1 = [0.42, 0.42]
  private readonly L2 = [0.41, 0.41]
  private readonly reach = [0.826, 0.826]
  private readonly ankle = [0.09, 0.09]
  private toe = 0.19
  private heel = 0.08
  private pelvis0 = 0.98
  private hip0 = 0.965
  private stance = 0.11
  private readonly toeBend = [0, 0]
  // the gait
  private phase = 0
  private moving = false
  private speed = 0
  private run = 0
  private lean = 0
  private bank = 0
  private lastYaw = 0
  private turn = 0
  private airPose = 0
  private wasGrounded = true
  private idleT = 0
  private stepper = -1 // which foot is taking a step while standing
  private time = 0
  private readonly feet: Foot[] = [0, 1].map(i => ({ at: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), yaw: 0, fromYaw: 0, swing: false, t: 0, side: i ? 1 : -1, dx: 0, dz: -1 }))
  private started = false
  /** how far the hips are over (+) or under (-) where they'd stand: the first-person eye follows it */
  bob = 0
  onPlant: (strength: number) => void = () => {}

  constructor() {
    for (const [name, parent, o] of BONES) {
      const b = new THREE.Bone()
      b.name = name
      b.position.set(...o)
      this.bones.push(b)
      if (parent >= 0) this.bones[parent].add(b)
    }
    this.group.add(this.bones[0])
  }

  /** Put the model on: our skeleton takes its proportions, and its bones are driven by ours from now on. Dressing
   * again (another figure) puts the last one away for good: its mesh and maps are freed. */
  dress(model: { scene: THREE.Object3D }, look: { visor: number; white: number } = { visor: 1, white: 0.66 }) {
    if (this.holder) {
      this.group.remove(this.holder)
      const u = this.material.uniforms
      for (const t of [u.uMap.value, u.uMR.value, u.uNormalMap.value] as (THREE.Texture | null)[]) t?.dispose()
      this.mesh?.geometry.dispose()
      this.mesh?.skeleton.dispose()
      this.holder = null
      this.mesh = null
      this.rig = null
    }
    const holder = new THREE.Group()
    holder.rotation.y = Math.PI // (it faces +z)
    holder.add(model.scene)
    holder.updateMatrixWorld(true)
    let mesh: THREE.SkinnedMesh | null = null
    model.scene.traverse(o => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh
    })
    if (!mesh) throw new Error('suit: the model has no skinned mesh')
    const m: THREE.SkinnedMesh = mesh
    const bone = (n: string) => {
      const b = model.scene.getObjectByName(n) as THREE.Bone | undefined
      if (!b?.isBone) throw new Error(`suit: the model has no bone ${n}`)
      return b
    }
    // (everything at rest, in the group's frame: the holder is the root here)
    const at = (n: string, out = new THREE.Vector3()) => out.setFromMatrixPosition(bone(n).matrixWorld)
    const turn = (o: THREE.Object3D, out = new THREE.Quaternion()) => (o.matrixWorld.decompose(_t, out, _s), out)

    // our proportions from its
    const hips = at('Hips')
    this.pelvis0 = hips.y
    this.bones[J.pelvis].position.copy(hips)
    let hip0 = Infinity, toe = 0, wide = 0
    for (const [i, [side]] of SIDES.entries()) {
      const up = at(side + 'UpLeg'), knee = at(side + 'Leg'), ank = at(side + 'Foot'), ball = at(side + 'ToeBase')
      this.hipAt[i].subVectors(up, hips)
      this.L1[i] = up.distanceTo(knee)
      this.L2[i] = knee.distanceTo(ank)
      this.reach[i] = 0.995 * (this.L1[i] + this.L2[i])
      this.ankle[i] = ank.y
      toe += 0.5 * Math.hypot(ball.x - ank.x, ball.z - ank.z)
      wide += 0.5 * Math.abs(this.hipAt[i].x)
      hip0 = Math.min(hip0, ank.y + 0.975 * (this.L1[i] + this.L2[i]) - this.hipAt[i].y)
      const [thigh, shin, foot] = i ? [J.thighR, J.shinR, J.footR] : [J.thighL, J.shinL, J.footL]
      this.bones[thigh].position.copy(this.hipAt[i])
      this.bones[shin].position.set(0, -this.L1[i], 0)
      this.bones[foot].position.set(0, -this.L2[i], 0)
    }
    this.hip0 = hip0
    this.toe = toe
    this.heel = 0.6 * toe
    this.stance = 0.92 * wide

    // its bones in order from the hips, each with what turns it: ours (and the model's rest turn, its bone first
    // turned to point the way ours does at rest), or its parent (and its own turn at rest)
    const arm = bone('Hips').parent!
    const list: RigBone[] = []
    const index = new Map<THREE.Object3D, number>()
    const down = new THREE.Vector3(0, -1, 0)
    const footPre: THREE.Quaternion[] = []
    bone('Hips').traverse(o => {
      const b = o as THREE.Bone
      if (!b.isBone) return
      const drive = DRIVEN[b.name] ?? -1
      const pre = new THREE.Quaternion()
      if (drive >= 0) {
        const align = new THREE.Quaternion()
        const child = ALIGN[b.name]
        if (child) align.setFromUnitVectors(at(child).sub(at(b.name)).normalize(), down)
        else if (b.name.endsWith('Hand')) {
          // (the hand keeps its rest set against the forearm)
          const fore = b.name.replace('Hand', 'ForeArm')
          align.setFromUnitVectors(at(b.name).sub(at(fore)).normalize(), down)
        } else if (b.name.endsWith('Foot')) {
          // (flat as it stands, turned out less)
          const s = b.name.startsWith('Left') ? -1 : 1
          const f = at(b.name.replace('Foot', 'ToeBase')).sub(at(b.name)).setY(0).normalize()
          align.setFromUnitVectors(f, _a.set(s * Math.sin(TOE_OUT), 0, -Math.cos(TOE_OUT)))
        }
        pre.copy(align).multiply(turn(b))
      } else pre.copy(b.quaternion)
      const toe = b.name === 'LeftToeBase' ? 0 : b.name === 'RightToeBase' ? 1 : -1
      index.set(b, list.length)
      list.push({ bone: b, parent: index.get(b.parent!) ?? -1, drive, pre, toe, w: new THREE.Quaternion() })
      if (b.name.endsWith('Foot')) footPre[b.name.startsWith('Left') ? 0 : 1] = pre
    })
    this.rig = { list, armQ: turn(arm), armInv: arm.matrixWorld.clone().invert(), footPre }

    // the mesh: our material on its maps, never culled (it's always near the eye when shown), casting a shadow
    const old = m.material as THREE.MeshStandardMaterial
    const u = this.material.uniforms
    u.uMap.value = old.map
    u.uMR.value = old.metalnessMap ?? old.roughnessMap
    u.uNormalMap.value = old.normalMap
    u.uVisor.value = look.visor
    u.uWhite.value = look.white
    for (const t of [old.map, old.metalnessMap, old.normalMap]) if (t) t.anisotropy = 4
    old.dispose()
    m.material = this.material
    m.frustumCulled = false
    m.layers.enable(CASTER)
    this.mesh = m
    this.holder = holder
    holder.updateMatrixWorld(true)
    this.group.add(holder)
    this.shown = this.isShown
    this.retarget()
  }

  // turn the model's bones to match ours
  private retarget() {
    const rig = this.rig
    if (!rig) return
    const B = this.bones, G = this.G
    for (let i = 0; i < B.length; i++) {
      const p = BONES[i][1]
      if (p < 0) G[i].copy(B[i].quaternion)
      else G[i].multiplyQuaternions(G[p], B[i].quaternion)
    }
    for (const r of rig.list) {
      const parent = r.parent < 0 ? rig.armQ : rig.list[r.parent].w
      if (r.drive >= 0) r.w.multiplyQuaternions(G[r.drive], r.pre)
      else if (r.toe >= 0 && this.toeBend[r.toe] > 0) {
        // (a toe stays flat on the ground as the heel comes up)
        const f = r.toe ? J.footR : J.footL
        r.w.copy(G[f]).multiply(_qa.setFromAxisAngle(_x.set(1, 0, 0), this.toeBend[r.toe])).multiply(rig.footPre[r.toe]).multiply(r.pre)
      } else r.w.multiplyQuaternions(parent, r.pre)
      r.bone.quaternion.copy(parent).invert().multiply(r.w)
    }
    // the hips' place
    rig.list[0].bone.position.copy(B[J.pelvis].position).applyQuaternion(G[J.root]).add(B[J.root].position).applyMatrix4(rig.armInv)
  }

  /** Where the right hand's palm is, in the group's parent's frame (the base's): spells come from it. */
  hand(out: THREE.Vector3) {
    out.set(0, -0.09, -0.02)
    for (let b: THREE.Object3D | null = this.bones[J.handR]; b && b !== this.group; b = b.parent) b.updateMatrix(), out.applyMatrix4(b.matrix)
    this.group.updateMatrix()
    return out.applyMatrix4(this.group.matrix).multiplyScalar(this.group.parent?.scale.x ?? 1) // (a giant: under a parent scaled up)
  }

  /** Stand afresh where the walker is put (feet under the hips). */
  reset() {
    this.started = false
    this.moving = false
    this.stepper = -1
    this.airPose = 0
    this.wasGrounded = true
    for (const f of this.feet) f.swing = false
  }

  /** In first person you don't see yourself, but you still cast a shadow. */
  set shown(v: boolean) {
    this.isShown = v
    if (!this.mesh) return
    if (v) this.mesh.layers.enable(0)
    else this.mesh.layers.disable(0)
  }

  /** Lit as indoors (no sun, the hab's ambient) or out. */
  indoors(inside: boolean) {
    const u = this.material.uniforms
    u.uSunVis.value = inside ? 0 : 1
    ;(u.uAmb.value as THREE.Color).setScalar(inside ? 0.02 : 0.006)
  }

  // where foot i would stand, under the hips, at body position p facing yaw (base frame)
  private home(i: number, p: THREE.Vector3, yaw: number, out: THREE.Vector3, w = this.stance) {
    const s = this.feet[i].side
    return out.set(p.x + Math.cos(yaw) * s * w, p.y, p.z - Math.sin(yaw) * s * w)
  }

  animate(d: Drive) {
    const dt = Math.min(d.dt, 0.05)
    this.time += dt
    const B = this.bones
    const p = d.pos
    const vx = d.vel.x, vz = d.vel.z
    const sp = Math.hypot(vx, vz)
    if (!this.started) {
      this.started = true
      for (let i = 0; i < 2; i++) {
        const f = this.feet[i]
        this.home(i, p, d.yaw, f.at)
        f.at.y = d.ground(f.at.x, p.y + 0.5, f.at.z)
        f.yaw = d.yaw
      }
      this.lastYaw = d.yaw
    }
    this.speed += (sp - this.speed) * ease(dt, 10)
    const v = this.speed
    this.turn += (wrap(d.yaw - this.lastYaw) / Math.max(dt, 1e-4) - this.turn) * ease(dt, 6)
    this.lastYaw = d.yaw
    this.run += ((v > 2.6 ? 1 : v < 2.0 ? 0 : this.run) - this.run) * ease(dt, 5)
    const r = this.run
    const lowG = d.lowG ? 1 : 0
    // cadence (strides a second) and the share of each stride a foot is down: about as people walk and run (a walk's
    // foot is down 60% of the stride, a run's a quarter, a sprint's a fifth), a little slower and more in the air on Vesk
    const cad = THREE.MathUtils.lerp(0.75 + 0.2 * v, (1.3 + 0.06 * v) * (1 - 0.1 * lowG), r)
    const duty = THREE.MathUtils.lerp(0.6, Math.max(0.2, 0.34 - 0.018 * v) * (1 - 0.08 * lowG), r)
    const stride = v / Math.max(cad, 0.3)
    const fx = -Math.sin(d.yaw), fz = -Math.cos(d.yaw) // forward
    const rx = Math.cos(d.yaw), rz = -Math.sin(d.yaw) // right

    // -- the feet
    const grounded = d.grounded && d.air < 0.12
    if (grounded && !this.wasGrounded) {
      // landing: both feet come down where they are
      for (let i = 0; i < 2; i++) {
        const f = this.feet[i]
        this.footWorld(i, f.at)
        f.at.y = d.ground(f.at.x, p.y + 0.5, f.at.z)
        f.yaw = d.yaw
        f.swing = false
      }
      this.onPlant(Math.min(1, 0.4 + d.dip * 3))
      this.moving = false
      this.stepper = -1
    }
    this.wasGrounded = grounded
    this.airPose += ((grounded ? 0 : 1) - this.airPose) * ease(dt, grounded ? 14 : 5)
    if (grounded) {
      const go = v > (this.moving ? 0.22 : 0.45)
      if (go && !this.moving) {
        // set off: the foot that's furthest behind, along the way you're going, swings first
        this.moving = true
        this.stepper = -1
        const ux = sp > 0.05 ? vx / sp : fx, uz = sp > 0.05 ? vz / sp : fz
        const a0 = (this.feet[0].at.x - p.x) * ux + (this.feet[0].at.z - p.z) * uz
        const a1 = (this.feet[1].at.x - p.x) * ux + (this.feet[1].at.z - p.z) * uz
        const first = a0 < a1 ? 0 : 1
        this.phase = (duty - first * 0.5 + 1.001) % 1
        for (const f of this.feet)
          if (f.swing) {
            // (a step in place cut short: down where it's got to)
            f.at.lerpVectors(f.from, f.to, f.t * f.t * (3 - 2 * f.t))
            f.at.y = d.ground(f.at.x, p.y + 0.5, f.at.z)
            f.swing = false
          }
      }
      const anySwing = this.feet[0].swing || this.feet[1].swing
      if (this.moving && !go && !anySwing) this.moving = false
      if (this.moving || anySwing) {
        // the cycle runs on while moving, or to finish a step after stopping
        if (this.stepper < 0) {
          this.phase = (this.phase + Math.max(cad, this.moving ? 0 : 1.3) * dt) % 1
          for (let i = 0; i < 2; i++) this.gaitFoot(i, d, duty, Math.max(cad, 1.3), stride, ss(v, 0.1, 1.2))
        }
      }
      if (!this.moving) this.standing(d, dt)
    }
    // the hips: down to let the stride reach, up and down with it, side to side over the foot that's down
    const ph = this.phase * Math.PI * 2
    const amt = ss(v, 0.1, 1.2)
    const walkBob = 0.014 * Math.cos(2 * (ph - duty * Math.PI))
    const runBob = -(0.035 + 0.03 * lowG) * Math.cos(2 * (ph - duty * Math.PI))
    const hipRest = this.hip0 - 0.03 * amt - 0.03 * r + THREE.MathUtils.lerp(walkBob, runBob, r) * amt
    let hipY = hipRest
    // breathing, and a slow shift of weight, standing
    const still = 1 - amt
    hipY += still * 0.004 * Math.sin(this.time * 1.7)
    // the feet's targets, in the root's frame (the body's: x right, y up from the feet, z back)
    const tgt = TGT, pitchF = PITCH
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i]
      pitchF[i] = this.footPitch(i, duty, amt)
      this.footTarget(i, d, pitchF[i], tgt[i])
      tgt[i].y += this.ankle[i]
      this.toeBend[i] = !f.swing && grounded && pitchF[i] > 0 ? pitchF[i] : 0
      if (!f.swing && grounded) {
        // (the hips come down so the leg can reach)
        const hx = tgt[i].x - this.hipAt[i].x, hz = tgt[i].z - this.hipAt[i].z, R = this.reach[i]
        const h2 = hx * hx + hz * hz
        if (h2 < R * R) hipY = Math.min(hipY, tgt[i].y + Math.sqrt(R * R - h2) - this.hipAt[i].y - 0.004)
      }
    }
    // (but no more than a few centimetres: past that the foot's already leaving the ground, and it's let go)
    hipY = Math.max(hipY, hipRest - 0.06) - Math.min(d.dip, 0.3) * 0.85
    // in the air: knees up, one leg ahead, arms out
    const ap = this.airPose
    if (ap > 0.001) {
      for (let i = 0; i < 2; i++) {
        const s = this.feet[i].side
        _c.set(s * 0.12, this.pelvis0 + this.hipAt[i].y - 0.87 * (this.L1[i] + this.L2[i]) + 0.12 * ap, (i ? 0.12 : -0.16) * ap)
        tgt[i].lerp(_c, ap)
        pitchF[i] = THREE.MathUtils.lerp(pitchF[i], i ? 0.5 : -0.1, ap)
      }
      hipY = THREE.MathUtils.lerp(hipY, this.pelvis0 - 0.005, ap)
      this.toeBend[0] = this.toeBend[1] = 0
    }
    // flying: the legs hang together and trail as the body tips forward, toes pointed, the left knee a little bent
    const fl = d.fly, fast = d.flyFast
    if (fl > 0.001) {
      for (let i = 0; i < 2; i++) {
        const s = this.feet[i].side, L = this.L1[i] + this.L2[i], bent = i ? 0.05 : 0.3 - 0.12 * fast
        _c.set(s * 0.07, this.pelvis0 + this.hipAt[i].y - (0.99 - bent * 0.4) * L + 0.01 * Math.sin(this.time * 2.3 + i * 2), 0.03 + bent * 0.45)
        tgt[i].lerp(_c, fl)
        pitchF[i] = THREE.MathUtils.lerp(pitchF[i], 0.8, fl)
      }
      hipY = THREE.MathUtils.lerp(hipY, this.pelvis0, fl)
      this.toeBend[0] = this.toeBend[1] = 0
    }
    this.bob = hipY - this.hip0
    // (over the foot that's down: the left's mid-stance is at duty/2)
    const mid = Math.cos(ph - duty * Math.PI)
    const sway = -0.022 * mid * amt * (1 - 0.6 * r) + still * 0.012 * Math.sin(this.time * 0.6)
    // the hips turn with the legs, the arms against them: both from how far apart the feet are (+: the left behind)
    const spread = clamp(tgt[0].z - tgt[1].z, -1.4, 1.4)
    // lean into speed (forward) and into turns (sideways)
    const wantLean = clamp(0.02 + 0.026 * v + (d.sprint ? 0.06 : 0) * r, -0.1, 0.32) * (1 - fl)
    this.lean += (wantLean - this.lean) * ease(dt, 4)
    this.bank += (clamp(this.turn * v * 0.035, -0.3, 0.3) - this.bank) * ease(dt, 5)
    B[J.root].rotation.set(0, 0, this.bank * ss(v, 1, 3))
    const hipYaw = clamp(0.22 * spread, -0.22, 0.22) * (1 - 0.3 * r)
    const pel = B[J.pelvis]
    pel.position.set(sway, hipY, 0.03 * this.lean)
    pel.rotation.set(-this.lean * 0.45, hipYaw, -0.04 * mid * amt * (1 - 0.5 * r), 'YXZ')
    pel.updateMatrix()
    B[J.root].updateMatrix()
    // two-bone IK, in the pelvis's frame
    _qa.setFromEuler(_eu.set(0, 0, -B[J.root].rotation.z)) // the root's roll, undone
    _qb.copy(pel.quaternion).invert()
    for (let i = 0; i < 2; i++) {
      const T = tgt[i].applyQuaternion(_qa).sub(pel.position).applyQuaternion(_qb)
      const thigh = B[i ? J.thighR : J.thighL], shin = B[i ? J.shinR : J.shinL], foot = B[i ? J.footR : J.footL]
      const hip = this.hipAt[i], L1 = this.L1[i], L2 = this.L2[i]
      const dv = _c.copy(T).sub(hip)
      let len = dv.length()
      if (len < 1e-4) dv.set(0, -1, 0), (len = 1)
      const dist = clamp(len, 0.2, this.reach[i])
      dv.multiplyScalar(1 / len)
      const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1)
      const cosK = clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1)
      const bend = Math.PI - Math.acos(cosK)
      // the knee goes forward (and a touch out)
      _d.set(this.feet[i].side * 0.12, 0, -1)
      _d.addScaledVector(dv, -_d.dot(dv)).normalize()
      const sa = Math.sqrt(1 - cosA * cosA)
      const thighDir = _x.copy(dv).multiplyScalar(cosA).addScaledVector(_d, sa)
      // the thigh's frame: y back up the thigh, z behind the knee
      _y.copy(thighDir).negate()
      _z.copy(_d).addScaledVector(thighDir, -_d.dot(thighDir)).normalize().negate()
      const X = _d.crossVectors(_y, _z)
      _mb.makeBasis(X, _y, _z)
      thigh.quaternion.setFromRotationMatrix(_mb)
      shin.quaternion.setFromAxisAngle(_c.set(1, 0, 0), -bend)
      // the foot: its own heading (planted, it keeps the one it came down with) and its roll, back in the shin's frame
      const relYaw = clamp(wrap(this.feet[i].yaw - d.yaw), -0.7, 0.7) * (1 - ap)
      _qc.setFromEuler(_eu.set(-pitchF[i], relYaw, 0, 'YXZ'))
      _qc.premultiply(_qa).premultiply(_qb) // (into the pelvis's frame)
      foot.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert().multiply(_qc)
    }
    // -- the upper body: the chest turns against the hips, the arms swing against the legs
    const twist = -hipYaw * 0.9
    const breath = Math.sin(this.time * 1.7)
    // (rotation about x: + tips back, so the lean forward is -)
    B[J.spine].rotation.set(-this.lean * 0.4 - 0.01 * breath * still, twist * 0.5, 0, 'YXZ')
    B[J.chest].rotation.set(-this.lean * 0.35 - 0.015 * breath * still + 0.1 * ap, twist * 0.5 + clamp(d.look, -0.9, 0.9) * 0.2, 0, 'YXZ')
    const headYaw = clamp(d.look * 0.8 - twist, -1.0, 1.0), headPitch = clamp(d.pitch * 0.55 + this.lean, -0.5, 0.7)
    B[J.neck].rotation.set(headPitch * 0.4, headYaw * 0.4, -this.bank * 0.3, 'YXZ')
    B[J.head].rotation.set(headPitch * 0.6, headYaw * 0.6, 0, 'YXZ')
    const armA = (0.45 + 0.25 * r) * (d.sprint ? 1.2 : 1)
    const elbow = THREE.MathUtils.lerp(0.34, 1.45, r * amt) + still * 0.12
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1
      const sw = clamp((i ? -1 : 1) * spread * armA, -1.1, 1.1) // (each arm forward as its own leg goes back)
      const arm = B[i ? J.armR : J.armL], fore = B[i ? J.foreR : J.foreL], hand = B[i ? J.handR : J.handL]
      const abd = 0.27 + 0.05 * r + 0.5 * ap + still * 0.01 * breath // (out past the suit's hips and thigh pockets)
      arm.rotation.set(sw + 0.05 + 0.25 * ap + this.lean * 1.0, -s * 0.08 * r, s * abd, 'XYZ')
      fore.rotation.set(elbow + Math.max(0, sw) * 0.35 * (1 - r) + 0.3 * ap, 0, 0)
      hand.rotation.set(0.1 + 0.15 * r, s * 0.1, 0)
      if (fl > 0.001) {
        // hovering: arms a little out and forward, treading the air; flat out: the right fist ahead, the left along
        // the side
        const lead = i === 1, bob = 0.07 * Math.sin(this.time * 2.2 + i * 1.3) * (1 - fast)
        const ax = THREE.MathUtils.lerp(0.3 + bob, lead ? 2.85 : -0.2, fast), az = THREE.MathUtils.lerp(0.6, lead ? 0.1 : 0.14, fast)
        const fx = THREE.MathUtils.lerp(0.55, lead ? 0.05 : 0.15, fast)
        arm.rotation.set(THREE.MathUtils.lerp(arm.rotation.x, ax, fl), THREE.MathUtils.lerp(arm.rotation.y, 0, fl), THREE.MathUtils.lerp(arm.rotation.z, s * az, fl), 'XYZ')
        fore.rotation.x = THREE.MathUtils.lerp(fore.rotation.x, fx, fl)
        hand.rotation.x = THREE.MathUtils.lerp(hand.rotation.x, lead ? -0.1 : 0.2, fl)
      }
      if (i === 1 && d.aim > 0.001) {
        // the right arm out to where you look, the palm open toward it
        const a = d.aim, chestUp = -(-this.lean * 0.75 + 0.1 * ap)
        arm.rotation.set(THREE.MathUtils.lerp(arm.rotation.x, 1.5 + clamp(d.pitch, -0.9, 1.0) * 0.95 + chestUp, a), THREE.MathUtils.lerp(arm.rotation.y, 0.25, a), THREE.MathUtils.lerp(arm.rotation.z, 0.12, a), 'XYZ')
        fore.rotation.x = THREE.MathUtils.lerp(fore.rotation.x, 0.1, a)
        hand.rotation.set(THREE.MathUtils.lerp(hand.rotation.x, -0.55, a), 0, 0)
      }
    }
    this.retarget()
  }

  // foot i's place in the world now (from its bones, before this frame's pose)
  private footWorld(i: number, out: THREE.Vector3) {
    this.bones[i ? J.footR : J.footL].getWorldPosition(out)
    out.y -= this.ankle[i]
    // (from the world to the base's frame: the suit's group is in the base's frame)
    const parent = this.group.parent
    if (parent) parent.worldToLocal(out)
    return out
  }

  // a foot's part in the gait: planted for its stance, swung for the rest to where it'll land
  private gaitFoot(i: number, d: Drive, duty: number, cad: number, stride: number, amt: number) {
    const f = this.feet[i]
    const phi = (this.phase + i * 0.5) % 1
    const inStance = phi < duty
    const sp = Math.hypot(d.vel.x, d.vel.z)
    if (inStance && f.swing) {
      // down, heading the way you're going
      f.swing = false
      f.at.copy(f.to)
      f.yaw = d.yaw
      if (sp > 0.2) (f.dx = d.vel.x / sp), (f.dz = d.vel.z / sp)
      else (f.dx = -Math.sin(d.yaw)), (f.dz = -Math.cos(d.yaw))
      this.onPlant(Math.min(1, 0.25 + this.speed / 5))
    } else if (!inStance && !f.swing) {
      // up, from where it had rolled to over its toe
      f.swing = true
      const pe = 0.5 * amt, A = this.ankle[i], fw = this.toe * (1 - Math.cos(pe)) + A * Math.sin(pe)
      f.from.set(f.at.x + f.dx * fw, f.at.y + this.toe * Math.sin(pe) + A * (Math.cos(pe) - 1), f.at.z + f.dz * fw)
      f.fromYaw = f.yaw
    }
    if (f.swing) {
      f.t = (phi - duty) / (1 - duty)
      // where it'll land: where the body will be then, a little under half its stance ahead (the rest is behind, the
      // heel up, rolling over the toe), under its hip
      const left = (1 - phi) / cad
      const yawThen = d.yaw + this.turn * left * 0.8
      const half = 0.45 * Math.max(0, duty * stride - 0.066 * amt)
      const ux = sp > 0.05 ? d.vel.x / sp : 0, uz = sp > 0.05 ? d.vel.z / sp : 0
      this.home(i, _c.set(d.pos.x + d.vel.x * left + ux * half, d.pos.y, d.pos.z + d.vel.z * left + uz * half), yawThen, f.to, this.stance - 0.03 * this.run)
      f.to.y = d.ground(f.to.x, d.pos.y + 0.6, f.to.z)
    }
  }

  // standing: feet stay put, and step back under you if you've turned or shuffled away from them
  private standing(d: Drive, dt: number) {
    this.idleT += dt
    if (this.stepper >= 0) {
      const f = this.feet[this.stepper]
      f.t = Math.min(1, f.t + dt / 0.26)
      this.home(this.stepper, d.pos, d.yaw, f.to)
      f.to.y = d.ground(f.to.x, d.pos.y + 0.6, f.to.z)
      if (f.t >= 1) {
        f.swing = false
        f.at.copy(f.to)
        f.yaw = d.yaw
        this.onPlant(0.15)
        this.stepper = -1
      }
      return
    }
    if (this.feet[0].swing || this.feet[1].swing) return
    let worst = -1, most = 0
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i]
      this.home(i, d.pos, d.yaw, _c)
      const off = Math.hypot(f.at.x - _c.x, f.at.z - _c.z) + Math.abs(wrap(f.yaw - d.yaw)) * 0.3
      if (off > most) (most = off), (worst = i)
    }
    if (most > 0.24 || (most > 0.08 && this.idleT > 0.5 && this.speed < 0.05)) {
      const f = this.feet[worst]
      f.swing = true
      f.t = 0
      f.from.copy(f.at)
      f.fromYaw = f.yaw
      this.stepper = worst
      this.idleT = 0
    }
  }

  // foot i's ankle target (over the ground: the ankle's own height is added after), in the root's frame. A planted
  // foot rocks: back on its heel as it lands, forward over its toe as it leaves, the ankle carried with it.
  private footTarget(i: number, d: Drive, pitch: number, out: THREE.Vector3) {
    const f = this.feet[i]
    if (!f.swing) {
      out.copy(f.at)
      const A = this.ankle[i], T = this.toe, H = this.heel
      if (pitch > 0) {
        const fw = T * (1 - Math.cos(pitch)) + A * Math.sin(pitch)
        out.x += f.dx * fw
        out.z += f.dz * fw
        out.y += T * Math.sin(pitch) + A * (Math.cos(pitch) - 1)
      } else if (pitch < 0) {
        const fw = H * (Math.cos(pitch) - 1) - A * Math.sin(-pitch)
        out.x += f.dx * fw
        out.z += f.dz * fw
        out.y += H * Math.sin(-pitch) + A * (Math.cos(pitch) - 1)
      }
    } else {
      const t = f.t, e = t * t * (3 - 2 * t)
      out.lerpVectors(f.from, f.to, e)
      const run = this.run, lift = (0.07 + 0.1 * run + 0.05 * run * (d.lowG ? 1 : 0)) * Math.sin(Math.PI * Math.pow(t, 0.8)) * (this.stepper >= 0 ? 0.6 : 1)
      out.y += lift
      // (a running foot kicks back and up as it leaves the ground)
      if (run > 0 && this.stepper < 0) {
        const k = Math.sin(Math.PI * Math.min(1, t * 1.6)) * 0.12 * run
        out.x += Math.sin(d.yaw) * k
        out.z += Math.cos(d.yaw) * k
      }
    }
    // to the body's frame
    out.sub(d.pos)
    const c = Math.cos(d.yaw), s = Math.sin(d.yaw)
    const x = out.x * c - out.z * s, z = out.x * s + out.z * c
    out.x = x
    out.z = z
    return out
  }

  // a foot's pitch (+: toe down): heel first, flat, up onto the toe, the toe trailing, the toe up to land
  private footPitch(i: number, duty: number, amt: number) {
    const f = this.feet[i]
    if (this.stepper === i) return 0.15 * Math.sin(Math.PI * f.t)
    if (!this.moving && !f.swing) return 0
    const phi = (this.phase + i * 0.5) % 1
    if (!f.swing) {
      const t = phi / duty
      return (-0.22 * (1 - ss(t, 0, 0.22)) * (1 - this.run * 0.7) + 0.5 * ss(t, 0.55, 1)) * amt
    }
    return THREE.MathUtils.lerp(0.55, -0.18 * (1 - this.run * 0.5), ss(f.t, 0.05, 0.85)) * amt
  }
}
