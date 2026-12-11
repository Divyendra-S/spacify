// Mixamo's clips (FBX, without skin, 30 fps, all on one character; LICENSES/mixamo.txt) made into
// src/isles/people/moves.bin, the motion that people/suit.ts plays (AGENTS.md "The figure"):
//   node scripts/moves.mjs <folder of the .fbx files>
// Each bone's turn, every frame, in the figure's frame (facing -z), and the hips' place in hip heights (the hips stand
// 1 high at rest). A loop is turned to run along -z, its drift taken out (its speed kept: hip heights a second), and
// started as the left heel strikes. The character's own rest pose goes in too: suit.ts lines it up with each figure's.
import fs from 'fs'
import path from 'path'
import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'

// [our name, Mixamo's file (its name), a loop?, { from, to: the part of it kept (s); air: the hips carried so the lower
// foot stays at the ground's height, in place (the walker moves the body through the air, not the clip); grip: the
// hands' height (hip heights) at frame `at` (0, or -1 the last), the clip raised or lowered to it (hanging: the walker
// puts the hands on the edge); side: a loop that goes sideways (a shimmy), its drift taken out but not turned; still: a
// one-off's drift (along the ground, up or down) taken out evenly: the walker carries the body, as far as the hold is;
// slide: its drift along the ground taken out evenly, the height kept (a fall ends low), and how far it went kept as
// `mx`, `mz` (hip heights): the game carries the body that far over the clip (isles/combat.ts); hit: which of the
// limbs lands a blow ('hand', 'foot', 'knee', 'head', 'any'): `hit` is when it reaches out furthest from the hips' start
// (s, in the clip) and `reach` how far (hip heights) }]
// Every one-off keeps where its hips began, `ox`, `oz` (hip heights, facing -z): a pair's two clips (an attacker's and
// a victim's, made together) are lined up by them.
const CLIPS = JSON.parse(fs.readFileSync(new URL('./moves.json', import.meta.url), 'utf8'))

// Mixamo's bones -> the figures' (LICENSES/quaternius.txt)
const MAP = { Hips: 'Hips', Spine: 'Spine02', Spine1: 'Spine01', Spine2: 'Spine', Neck: 'neck', Head: 'Head' }
for (const [s, k] of [['Left', 'l'], ['Right', 'r']]) {
  for (const b of ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase']) MAP[s + b] = s + b
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (let i = 1; i <= 3; i++) MAP[`${s}Hand${f}${i}`] = `${f.toLowerCase()}_0${i}_${k}`
}
const NAMES = Object.values(MAP)
// the limbs that land a blow, by kind (opt.hit)
const LIMBS = { hand: ['LeftHand', 'RightHand'], foot: ['LeftFoot', 'RightFoot'], knee: ['LeftLeg', 'RightLeg'], head: ['Head'] }
LIMBS.any = [...LIMBS.hand, ...LIMBS.foot, ...LIMBS.knee]
const B = NAMES.length + 1 // (and the hips' place)
const FPS = 30

const dir = process.argv[2]
const out = new URL('../src/isles/people/moves.bin', import.meta.url)
const loader = new FBXLoader()
const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3()

function load(file) {
  const buf = fs.readFileSync(path.join(dir, file + '.fbx'))
  const obj = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '')
  const holder = new THREE.Group()
  holder.rotation.y = Math.PI // (Mixamo's face +z)
  holder.add(obj)
  const bones = {}
  obj.traverse(o => {
    const n = MAP[o.name.replace(/^mixamorig\d*:?/, '')]
    if (o.isBone && n) bones[n] = o
  })
  for (const n of NAMES) if (!bones[n]) throw new Error(`${file}: no ${n}`)
  return { obj, holder, bones, clip: obj.animations[0] }
}
// every mapped bone's turn and place now, the places in hip heights
function pose({ holder, bones }, h) {
  holder.updateMatrixWorld(true)
  const f = new Float32Array(B * 4)
  NAMES.forEach((n, i) => {
    bones[n].matrixWorld.decompose(_p, _q, _s)
    f.set([_q.x, _q.y, _q.z, _q.w], i * 4)
    if (n === 'Hips') f.set([_p.x / h, _p.y / h, _p.z / h, 0], (B - 1) * 4)
  })
  return f
}
// the rest pose, from the first file before it plays
const first = load(CLIPS[0][1])
first.holder.updateMatrixWorld(true)
const H = first.bones.Hips.getWorldPosition(new THREE.Vector3()).y
const rest = []
for (const n of NAMES) {
  first.bones[n].matrixWorld.decompose(_p, _q, _s)
  rest.push(..._q.toArray().map(v => +v.toFixed(5)), ...[_p.x / H, _p.y / H, _p.z / H].map(v => +v.toFixed(5)))
}

const head = { fps: FPS, bones: NAMES, rest, clips: [] }
const frames = []
let total = 0
const ANKLE = rest[NAMES.indexOf('LeftFoot') * 7 + 5]
for (const [name, file, loop, opt = {}] of CLIPS) {
  const c = load(file)
  const mixer = new THREE.AnimationMixer(c.obj)
  mixer.clipAction(c.clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true // (so its end is its end, not its start again)
  const t0 = opt.from ?? 0, n = Math.round(((opt.to ?? c.clip.duration) - t0) * FPS) + 1
  let fr = []
  for (let i = 0; i < n; i++) {
    mixer.setTime(t0 + i / FPS)
    const f = pose(c, H)
    if (opt.air) {
      const k = (B - 1) * 4, low = Math.min(c.bones.LeftFoot.getWorldPosition(_p).y, c.bones.RightFoot.getWorldPosition(_s).y) / H
      f[k + 1] -= low - ANKLE
      if (fr.length) (f[k] = fr[0][k]), (f[k + 2] = fr[0][k + 2])
    }
    // (the feet's places, for the loop's start and the right heel's strike)
    f.lz = c.bones.LeftFoot.getWorldPosition(_p).z / H - f[(B - 1) * 4 + 2]
    f.rz = c.bones.RightFoot.getWorldPosition(_p).z / H - f[(B - 1) * 4 + 2]
    f.hy = (c.bones.LeftHand.getWorldPosition(_p).y + c.bones.RightHand.getWorldPosition(_s).y) / 2 / H
    // (how far out the striking limbs are, along the ground, from where the hips began)
    if (opt.hit) {
      const k = (B - 1) * 4, x0 = fr.length ? fr[0].x0 : f[k], z0 = fr.length ? fr[0].z0 : f[k + 2]
      f.x0 = x0
      f.z0 = z0
      let far = 0
      for (const b of LIMBS[opt.hit]) {
        c.bones[b].getWorldPosition(_p)
        far = Math.max(far, Math.hypot(_p.x / H - x0, _p.z / H - z0))
      }
      f.far = far
    }
    fr.push(f)
  }
  let speed = 0, right = 0.5, extra = {}
  if (!loop) {
    // (a one-off starts with the hips over where it's put, along the ground)
    const k = (B - 1) * 4, x0 = fr[0][k], z0 = fr[0][k + 2]
    extra = { ox: +x0.toFixed(4), oz: +z0.toFixed(4) }
    if (opt.hit) {
      let best = 0
      fr.forEach((f, i) => f.far > fr[best].far && (best = i))
      Object.assign(extra, { hit: +(best / FPS).toFixed(3), reach: +fr[best].far.toFixed(3) })
    }
    for (const f of fr) (f[k] -= x0), (f[k + 2] -= z0)
    const n1 = fr.length - 1, dx = fr[n1][k] / n1, dy = (fr[n1][k + 1] - fr[0][k + 1]) / n1, dz = fr[n1][k + 2] / n1
    if (opt.still) fr.forEach((f, i) => ((f[k] -= dx * i), (f[k + 1] -= dy * i), (f[k + 2] -= dz * i)))
    if (opt.slide) {
      fr.forEach((f, i) => ((f[k] -= dx * i), (f[k + 2] -= dz * i)))
      Object.assign(extra, { mx: +(dx * n1).toFixed(4), mz: +(dz * n1).toFixed(4) })
    }
  }
  if (loop) {
    // the last frame is the first again, a stride on: the drift over the loop is its speed, turned to -z, taken out
    const hp = k => fr[k].subarray((B - 1) * 4, B * 4)
    const m = fr.length - 1, T = m / FPS
    const dx = hp(m)[0] - hp(0)[0], dz = hp(m)[2] - hp(0)[2]
    speed = Math.hypot(dx, dz) / T
    if (speed > 0.1 && opt.side) fr.forEach((f, k) => ((f[(B - 1) * 4] -= dx * (k / m)), (f[(B - 1) * 4 + 2] -= dz * (k / m))))
    else if (speed > 0.1) {
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(-dx, -dz))
      for (const f of fr) {
        for (let b = 0; b < B - 1; b++) _q.fromArray(f, b * 4).premultiply(turn).toArray(f, b * 4)
        _p.fromArray(f, (B - 1) * 4).applyQuaternion(turn).toArray(f, (B - 1) * 4)
      }
      fr.forEach((f, k) => (f[(B - 1) * 4 + 2] += speed * (k / FPS)))
    } else speed = 0
    fr = fr.slice(0, m)
    // (centred on the hips' mean, along the ground)
    let mx = 0, mz = 0
    for (const f of fr) (mx += f[(B - 1) * 4] / m), (mz += f[(B - 1) * 4 + 2] / m)
    for (const f of fr) (f[(B - 1) * 4] -= mx), (f[(B - 1) * 4 + 2] -= mz)
    if (speed > 0 && !opt.side) {
      // started as the left heel strikes (the left foot furthest ahead), and where the right's strikes
      let s = 0, r = 0
      fr.forEach((f, k) => {
        if (f.lz < fr[s].lz) s = k
        if (f.rz < fr[r].rz) r = k
      })
      fr = [...fr.slice(s), ...fr.slice(0, s)]
      right = (((r - s) % m) + m) % m / m
    }
  }
  if (opt.grip !== undefined) {
    const f0 = fr.at(opt.at ?? 0), dy = opt.grip - f0.hy
    for (const f of fr) f[(B - 1) * 4 + 1] += dy
  }
  head.clips.push({ name, at: total, n: fr.length, loop: !!loop, speed: +speed.toFixed(4), right: +right.toFixed(3), ...extra })
  frames.push(...fr)
  total += fr.length
  console.log(name.padEnd(12), file.padEnd(16), `${fr.length} frames`, loop ? `loop, ${(speed * 0.95).toFixed(2)} m/s at 0.95 m hips, right heel at ${right.toFixed(2)}` : JSON.stringify(extra))
}

// quantized: turns to 1/32767, places to 1/2048 of a hip height
const data = new Int16Array(total * B * 4)
frames.forEach((f, k) => {
  for (let i = 0; i < B * 4; i++) data[k * B * 4 + i] = Math.round(THREE.MathUtils.clamp(i < (B - 1) * 4 ? f[i] * 32767 : f[i] * 2048, -32767, 32767))
})
const json = Buffer.from(JSON.stringify(head))
const pad = (4 - ((4 + json.length) % 4)) % 4
fs.writeFileSync(out, Buffer.concat([Buffer.from(new Uint32Array([json.length + pad]).buffer), json, Buffer.alloc(pad, 32), Buffer.from(data.buffer)]))
console.log(`${total} frames, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`)
