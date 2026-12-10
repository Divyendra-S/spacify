import * as THREE from 'three'
import { bloom, camera, composer, finish, quality, renderer, root, scene } from '../view'
import { K, airUniforms } from '../city/air'
import { Lamps } from '../render/lamps'
import { Shadows, castShadows } from '../render/shadows'
import { Walker, type WalkInput, type WalkWorld } from '../people/walker'
import { CAST, castIndex, remember } from '../people/cast'
import { loadSuitModel } from '../people/suit'
import type { Cistern } from '../base/cistern'
import { Controls } from '../input'
import { Perf } from '../perf'
import { sound } from '../audio/sound'
import { loadFolk, type Person } from '../city/folk'
import { Fireworks, Sparks } from '../fx/fireworks'
import { SUN, dusk } from './look'
import { BRIDGES, FIRE, JETTY, MARKET_SQ, PLAZA, POND, SCOPE, SPAWN, STREAM, TENT, bakeMap, boxes, deckAt, discs, groundY, mapAt } from './shape'
import type { Level } from '../people/walker'
import { Kit, S, buildLand, isleMaterial } from './land'
import { buildVillage } from './village'
import { buildFlora } from './flora'
import { REFLECT, buildWater } from './water'
import { buildSky } from './sky'
import { buildLife } from './life'
import { MOON, PLANET, nightPalette, nightUniforms, setNight } from './night'
import { IsleFolk } from './folk'
import { buildRain } from './rain'

// The Isles (AGENTS.md "The Isles"): `?isles` in the URL. A village on a rock afloat over a sea of cloud, an hour
// before sunset, to walk round as one of the five figures (or fly: F). Its own small loop, on the game's renderer and
// frame (view.ts): the camera stays at the origin and `root` moves, as everywhere else.

const $ = (id: string) => document.getElementById(id)!
const G = 7 // m/s²: a little lighter than home, for long, easy jumps
const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export async function startIsles(say: (s: string) => Promise<void>) {
  const folkModels = loadFolk() // (about 9 MB: start it first)
  dusk()
  nightPalette(renderer)
  await say('Raising the isles…')
  const map = bakeMap()
  const solid = isleMaterial(map), both = isleMaterial(map, THREE.DoubleSide)
  const land = buildLand(solid)
  await say('Building the village…')
  const v = buildVillage()
  const village = v.kit.mesh(solid), cloth = v.cloth.mesh(both), sails = v.sails.mesh(both), boat = v.boat.mesh(both)
  const orrery = v.orrery.map(k => k.mesh(both))
  await say('Sowing the meadow…')
  const flora = buildFlora(map, v)
  const water = buildWater(map)
  const sky = buildSky(v.beacon)
  const life = buildLife(v.glows, v.fireAt)
  const rain = buildRain()
  root.add(land.near, land.far, village, cloth, sails, boat, ...orrery, flora.group, water.pond, water.falls, sky.sea, sky.cloud, sky.beams, sky.sweep, life.group)
  scene.add(sky.dome, rain)
  castShadows(land.near)
  castShadows(village)
  castShadows(cloth)
  castShadows(sails)
  castShadows(boat)
  // (what the pond's mirror sees)
  for (const m of [village, cloth, land.far, flora.leaves, boat]) m.layers.enable(REFLECT)

  // a koi out of the water (leaping, or caught), and the fishing tackle: a rod, its line, the float
  const koi = v.koi.mesh(both)
  const tackle = { rod: new Kit(), line: new Kit(), float: new Kit() }
  tackle.rod.add(new THREE.CylinderGeometry(0.006, 0.014, 1, 5).translate(0, 0.5, 0), null, S.wood, [0.45, 0.3, 0.18])
  tackle.line.add(new THREE.CylinderGeometry(0.0035, 0.0035, 1, 3).translate(0, 0.5, 0), null, S.plaster, [0.95, 0.95, 0.9])
  tackle.float.add(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), null, S.plaster, [1.0, 0.95, 0.9])
  tackle.float.add(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), null, S.plaster, [0.95, 0.12, 0.08])
  const rod = tackle.rod.mesh(solid), line = tackle.line.mesh(solid), float = tackle.float.mesh(solid)
  for (const m of [koi, rod, line, float]) (m.visible = false), (m.frustumCulled = false), root.add(m)
  koi.layers.enable(REFLECT)

  const lamps = new Lamps()
  for (const l of v.lamps) lamps.add(root, l.p, l.color, l.intensity, l.reach)
  // the fire's light, flickering
  let flick = 1
  lamps.add(root, v.fireAt.clone().setY(v.fireAt.y + 0.8), new THREE.Color(1.0, 0.52, 0.2), 3.4, 12, () => flick)
  const shadows = new Shadows(SUN)
  shadows.warm(renderer)
  // the fire's embers, and fireworks over the lake at night (fx/fireworks.ts: the town's)
  const embers = new Sparks(root, 1024)
  const fireworks = new Fireworks(root, lamps)
  embers.points.layers.enable(REFLECT)
  fireworks.sparks.points.layers.enable(REFLECT)

  // ---- the people
  await say('Waking the village…')
  const folk = new IsleFolk(root, await folkModels)
  for (const p of folk.people) p.suit.mesh?.layers.enable(REFLECT)

  // ---- you
  await say('Waking up…')
  const walker = new Walker()
  root.add(walker.suit.group)
  let who = castIndex()
  const dress = async (i: number) => {
    const model = await loadSuitModel(CAST[i].url).catch(e => (console.error('the figure model failed to load:', e), null))
    if (!model) return
    walker.suit.dress(model, CAST[i])
    walker.suit.mesh?.layers.enable(REFLECT)
    ;(walker.suit.material.uniforms.uDust.value as THREE.Color).setRGB(0.24, 0.3, 0.14) // (grass on the boots, not dust)
    folk.you = CAST[i].id
  }
  await dress(who)
  const start = () => walker.place(new THREE.Vector3(SPAWN.x, groundY(SPAWN.x, 0, SPAWN.z) + 0.05, SPAWN.z), SPAWN.yaw)
  start()
  const nowhere = { walls: [], discs: [], floors: [], holes: [] } as unknown as Cistern
  const walkWorld: WalkWorld = { g: G, groundY, cistern: nowhere, extra: [], boxes, more: discs, rocks: { discs: [], count: 0 }, pressurised: false, levels: v.levels, rings: v.rings, ceils: v.ceils, jump: 4.6 }
  const walkInput: WalkInput = { fwd: 0, right: 0, fast: false, slow: false, jump: false, hold: false, look: new THREE.Vector2() }

  // ---- warm every program against the frame's own target (AGENTS.md: nothing compiles after load), then one frame:
  // what's hidden until it's needed is shown for it (three compiles only what's visible)
  await say('Warming up the shaders…')
  const camWorld = new THREE.Vector3(), camQuat = new THREE.Quaternion()
  walker.update(walkInput, 1 / 60, walkWorld)
  walker.camera(camWorld, camQuat)
  root.position.copy(camWorld).negate()
  camera.quaternion.copy(camQuat)
  const later = [koi, rod, line, float, rain, embers.points, fireworks.sparks.points]
  for (const m of later) m.visible = true
  folk.warm(true)
  scene.updateMatrixWorld()
  renderer.setRenderTarget(composer.readBuffer)
  await renderer.compileAsync(scene, camera)
  renderer.setRenderTarget(null)
  composer.render(0)
  for (const m of later) m.visible = false
  folk.warm(false)

  // ---- the page
  $('loadtext').textContent = ''
  const hour = () => (rainTo ? 'a shower' : nightK > 0.75 ? 'a clear night' : nightK > 0.2 ? 'sunset' : 'an hour before sunset')
  let titleWas = ''
  const titled = () => {
    const t = hour()
    if (t !== titleWas) (titleWas = t), ($('title').innerHTML = `<b>THE ISLES</b><span>above the clouds · ${t}</span>`)
  }
  // day and night (N), a shower (R), the hours going by (T): buttons, top right
  let nightTo = 0, nightK = 0, rainTo = 0, rainK = 0, rainT = 0, bow = 0, cycle = false, cycleT = 0
  const bar = document.createElement('div')
  bar.id = 'isbtns'
  bar.className = 'hud'
  const button = (key: string) => {
    const b = document.createElement('button')
    b.className = 'isbtn'
    bar.appendChild(b)
    b.addEventListener('click', e => (e.stopPropagation(), act(key)))
    return b
  }
  const nightBtn = button('KeyN'), rainBtn = button('KeyR'), cycleBtn = button('KeyT')
  const labels = () => {
    nightBtn.innerHTML = nightTo ? '☀ Day <kbd>N</kbd>' : '☾ Night <kbd>N</kbd>'
    rainBtn.innerHTML = rainTo ? '☂ Stop the rain <kbd>R</kbd>' : '☂ Rain <kbd>R</kbd>'
    cycleBtn.innerHTML = cycle ? '⏸ Stop the clock <kbd>T</kbd>' : '◷ Let time pass <kbd>T</kbd>'
  }
  document.body.appendChild(bar)
  const kbd = (s: string) => `<kbd>${s}</kbd>`
  $('help').innerHTML = `<div>${kbd('W A S D')}walk &nbsp;${kbd('⇧')}run &nbsp;${kbd('Space')}jump &nbsp;${kbd('F')}fly (${kbd('Space')} up, ${kbd('C')} down) &nbsp;${kbd('E')}talk, boat, telescope &nbsp;${kbd('Q')}fish</div><div>${kbd('Tab')}someone else &nbsp;${kbd('V')}first / third person &nbsp;${kbd('N')}night &nbsp;${kbd('R')}rain &nbsp;${kbd('T')}time passes &nbsp;${kbd('M')}sound &nbsp;${kbd('H')}hide this &nbsp;${kbd('P')}performance &nbsp;${kbd('Esc')}free the mouse</div>`
  $('loading').classList.add('gone')
  const pause = $('pause')
  const controls = new Controls(renderer.domElement)
  controls.onLock = locked => pause.classList.toggle('off', locked)
  pause.addEventListener('click', () => controls.lock())
  renderer.domElement.addEventListener('click', () => controls.lock())
  // the telescope's view: a round eyepiece
  const scopeEl = document.createElement('div')
  scopeEl.id = 'scope'
  document.body.appendChild(scopeEl)

  // ---- sound: it starts with the first key or click (browsers ask for that)
  addEventListener('keydown', () => sound.start())
  addEventListener('pointerdown', () => sound.start())
  const stepKind = () => {
    const p = walker.pos, g = groundY(p.x, p.y, p.z)
    if (p.y - g > 0.04 || BRIDGES.some(b => deckAt(b, p.x, p.z) > -Infinity && Math.abs(deckAt(b, p.x, p.z) - p.y) < 0.3)) return 1
    if (Math.hypot(p.x - PLAZA.x, p.z - PLAZA.z) < PLAZA.r || Math.hypot(p.x - MARKET_SQ.x, p.z - MARKET_SQ.z) < MARKET_SQ.r || mapAt(p.x, p.z, _map)[1] > 0.6) return 2
    return 0
  }
  const _map = [0, 0, 0, 0]
  walker.onStep = st => sound.footstep(stepKind(), st)
  walker.onLand = v => sound.land(v * 0.5)
  walker.onJump = () => sound.jump()

  // ---- the boat: E by it gets you in (you stand in it; W/S row, A/D turn), E again puts you ashore
  const W = water.level, BOAT_Y = W + 0.42
  const rowing = { x: v.boatAt.x, z: v.boatAt.z, h: v.boatAt.h, v: 0, w: 0, aboard: false, stroke: 0 }
  const deck: Level = { x0: 0, x1: 0, z0: 0, z1: 0, cx: rowing.x, cz: rowing.z, r: 0.55, y: BOAT_Y - 0.36, gx: 0, gz: 0 }
  walkWorld.levels!.push(deck)
  const nearBoat = () => Math.hypot(walker.pos.x - rowing.x, walker.pos.z - rowing.z) < 2.6 && walker.pos.y < W + 2
  const boatKey = () => {
    if (rowing.aboard) {
      // ashore: onto the jetty if it's alongside, else the nearest bank
      const jx = rowing.x - JETTY.x, jz = rowing.z - JETTY.z, t = Math.max(0.5, Math.min(JETTY.len - 0.3, jx * JETTY.dx + jz * JETTY.dz))
      const px = JETTY.x + JETTY.dx * t, pz = JETTY.z + JETTY.dz * t
      if (Math.hypot(rowing.x - px, rowing.z - pz) < 3.2) walker.place(new THREE.Vector3(px, deck.y + 0.5, pz), walker.yaw)
      else {
        const ox = rowing.x - POND.x, oz = rowing.z - POND.z, od = Math.hypot(ox, oz) || 1, x = POND.x + (ox / od) * (POND.r + 1.2), z = POND.z + (oz / od) * (POND.r + 1.2)
        walker.place(new THREE.Vector3(x, groundY(x, 99, z) + 0.05, z), walker.yaw)
      }
      rowing.aboard = false
    } else {
      walker.place(new THREE.Vector3(rowing.x, deck.y + 0.05, rowing.z), Math.atan2(-Math.cos(rowing.h), -Math.sin(rowing.h)))
      if (walker.flying) walker.toggleFly()
      rowing.aboard = true
      sound.thud(1.5, true)
    }
  }

  // ---- the telescope, in the observatory: E at its eyepiece; the planet, or (at night) the moon
  const scope = { on: false, k: 0, target: 0, yaw: 0, pitch: 0 }
  const scopeTop = new THREE.Vector3(SCOPE.x, v.scopeEye.y + 11, SCOPE.z) // (the eye goes up the tube, out past the dome)
  const nearScope = () => Math.hypot(walker.pos.x - v.scopeEye.x, walker.pos.z - v.scopeEye.z) < 1.4 && Math.abs(walker.pos.y - v.scopeEye.y) < 1.5
  const scopeKey = () => {
    scope.on = !scope.on
    scope.yaw = scope.pitch = 0
    scope.target = nightK > 0.6 ? 1 : 0
    sound.click()
  }

  // ---- fishing: Q at the end of the jetty or in the boat casts; a bite pulls the float under; Q then to strike
  const JEND = { x: JETTY.x + JETTY.dx * (JETTY.len - 0.5), z: JETTY.z + JETTY.dz * (JETTY.len - 0.5) }
  const fish = { state: 0, t: 0, x: 0, z: 0, fx: 0, fz: 0, from: new THREE.Vector3(), caught: 0, msg: '', msgT: 0 } // state: 0 none, 1 flying out, 2 waiting, 3 bite, 4 reeling a fish in
  const canFish = () => rowing.aboard || (Math.hypot(walker.pos.x - JEND.x, walker.pos.z - JEND.z) < 1.6 && Math.abs(walker.pos.y - (W + 0.4)) < 0.6)
  const tell = (s: string) => ((fish.msg = s), (fish.msgT = 2.6))
  const fishKey = () => {
    if (fish.state === 0) {
      if (!canFish()) return
      // (out ahead of you, in the lake)
      const fx = -Math.sin(walker.yaw), fz = -Math.cos(walker.yaw)
      let x = walker.pos.x + fx * 5.5, z = walker.pos.z + fz * 5.5
      const ox = x - POND.x, oz = z - POND.z, od = Math.hypot(ox, oz), lim = POND.r - 1.5
      if (od > lim) (x = POND.x + (ox / od) * lim), (z = POND.z + (oz / od) * lim)
      Object.assign(fish, { state: 1, t: 0, x, z })
      fish.from.copy(walker.pos)
      sound.whoosh(0.15)
    } else if (fish.state === 3) {
      // struck in time: one's on
      fish.state = 4
      fish.t = 0
      fish.fx = fish.x
      fish.fz = fish.z
      water.ripple(fish.x, fish.z, 1.2, now)
      sound.splash(0.6)
    } else if (fish.state === 2) (fish.state = 0), tell('Reeled in.')
  }

  // ---- the people talk: E; their line over their head
  const bubble = $('bubble')
  let bubbleBy: Person | null = null, bubbleT = 0, bubbleOn = false, bx = -1, by = -1
  folk.onSay = (p, s) => {
    bubbleBy = p
    bubbleT = 2.4 + s.length * 0.05
    bubble.innerHTML = `<b>${p.name}</b>${s}`
  }

  // ---- keys
  const prompt = $('prompt')
  let busy = false, now = 0
  const fwdFlat = new THREE.Vector3()
  const act = (code: string) => {
    if (code === 'KeyN') (cycle = false), (nightTo = nightK > 0.5 ? 0 : 1)
    if (code === 'KeyR') (rainTo = 1 - rainTo), (rainT = 0)
    if (code === 'KeyT') (cycle = !cycle), (cycleT = nightK <= 0 ? 0 : nightK >= 1 ? 0.42 : 0.3 + 0.12 * nightK), (nightTo = nightK)
    labels()
  }
  labels()
  addEventListener('keydown', e => {
    if (e.code === 'KeyE') {
      if (scope.on) scopeKey()
      else if (rowing.aboard || nearBoat()) boatKey()
      else if (nearScope()) scopeKey()
      else {
        const p = folk.nearest(walker.pos, fwdFlat.set(-Math.sin(walker.camYaw), 0, -Math.cos(walker.camYaw)))
        if (p) folk.chat(p)
      }
    }
    if (e.code === 'KeyQ') fishKey()
    if (e.code === 'Space') walkInput.jump = true
    if (e.code === 'KeyF' && !scope.on) walker.toggleFly()
    if (e.code === 'KeyV') walker.toggleView()
    if (e.code === 'KeyH') document.body.classList.toggle('clean')
    if (e.code === 'KeyP') document.body.classList.toggle('perf')
    if (e.code === 'KeyM') sound.toggleMute()
    if (e.code === 'KeyN' || e.code === 'KeyR' || e.code === 'KeyT') act(e.code)
    if (scope.on && (e.code === 'KeyA' || e.code === 'KeyD') && nightK > 0.6) (scope.target = 1 - scope.target), (scope.yaw = scope.pitch = 0)
    if (e.code === 'Tab' && !busy) {
      busy = true
      who = (who + 1) % CAST.length
      remember(who)
      dress(who).finally(() => (busy = false))
    }
  })
  const perf = new Perf(renderer)
  Object.assign(window, { renderer, scene, walker, perf, quality, isles: { land, village, flora, water, sky, life, lamps, groundY, folk, fireworks, toggleNight: () => act('KeyN'), rain: () => act('KeyR'), cycle: () => act('KeyT'), scope: () => scopeKey(), fish: () => fishKey(), hour: (h: number) => ((cycle = false), (nightTo = nightK = h), labels()) } })

  // ---- the frame
  const look = { x: 0, y: 0 }
  const view = new THREE.Frustum(), _m = new THREE.Matrix4(), fwd = new THREE.Vector3(), _s = new THREE.Vector2()
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3()
  const UP = new THREE.Vector3(0, 1, 0), _zero = new THREE.Vector3()
  const EMBER = new THREE.Color(1.0, 0.42, 0.1)
  let promptOn = '', towerEye = false, fov = camera.fov
  const flash = $('flash')
  let last = 0, frames = 0, ripT = 0, wasIn = false, wasGrounded = true, fpsT = 0, fpsN = 0, emberN = 0, fwT = 6, leapT = 6, lastSky = -1
  const leap = { on: false, i: 0, t: 0, x: 0, z: 0, h: 0 }
  renderer.setAnimationLoop(t => {
    // at most 60 frames a second (a 120 Hz screen would draw twice as often for nothing)
    if (last && t - last < 10) return
    if (last) quality.tick(t - last), perf.frame(t - last)
    if (++frames === 90) perf.arm()
    const dt = last ? Math.min((t - last) / 1000, 0.05) : 1 / 60
    last = t
    const time = t / 1000
    now = time

    // you
    const k = (c: string) => controls.down(c)
    walkInput.fwd = k('KeyW') - k('KeyS') + k('ArrowUp') - k('ArrowDown')
    walkInput.right = k('KeyD') - k('KeyA') + k('ArrowRight') - k('ArrowLeft')
    walkInput.fast = controls.shift
    walkInput.hold = k('Space') > 0
    walkInput.slow = k('KeyC') > 0
    controls.take(look)
    if (scope.on) {
      // (at the eyepiece: the mouse moves the telescope a little, not you)
      scope.yaw = THREE.MathUtils.clamp(scope.yaw - look.x * 0.4, -0.25, 0.25)
      scope.pitch = THREE.MathUtils.clamp(scope.pitch - look.y * 0.4, -0.18, 0.18)
      walkInput.fwd = walkInput.right = 0
    } else {
      walkInput.look.x += look.x
      walkInput.look.y += look.y
    }
    // rowing: the keys row the boat, not you; the boat carries you
    if (rowing.aboard) {
      const ox = rowing.x, oz = rowing.z, oh = rowing.h
      rowing.v += (walkInput.fwd * (walkInput.fast ? 3.6 : 2.4) - rowing.v) * Math.min(1, dt * 0.9)
      rowing.w += (-walkInput.right * 0.9 - rowing.w) * Math.min(1, dt * 2.5)
      if (walkInput.fwd !== 0 && (rowing.stroke -= dt) < 0) (rowing.stroke = walkInput.fast ? 0.75 : 1.05), sound.splash(0.12)
      walkInput.fwd = walkInput.right = 0
      rowing.h += rowing.w * dt * (0.4 + 0.6 * Math.min(1, Math.abs(rowing.v) / 1.5 + 0.3))
      rowing.x += Math.cos(rowing.h) * rowing.v * dt
      rowing.z += Math.sin(rowing.h) * rowing.v * dt
      // (kept to the water, off the jetty)
      const cx = rowing.x - POND.x, cz = rowing.z - POND.z, cd = Math.hypot(cx, cz), lim = POND.r - 1.3
      if (cd > lim) (rowing.x = POND.x + (cx / cd) * lim), (rowing.z = POND.z + (cz / cd) * lim), (rowing.v *= 0.9)
      const jt = Math.max(0, Math.min(JETTY.len, (rowing.x - JETTY.x) * JETTY.dx + (rowing.z - JETTY.z) * JETTY.dz))
      const jx = rowing.x - JETTY.x - JETTY.dx * jt, jz = rowing.z - JETTY.z - JETTY.dz * jt, jd = Math.hypot(jx, jz)
      if (jd < JETTY.half + 0.85) (rowing.x += (jx / (jd || 1)) * (JETTY.half + 0.85 - jd)), (rowing.z += (jz / (jd || 1)) * (JETTY.half + 0.85 - jd))
      // (you, carried round with it)
      const dh = rowing.h - oh, rx = walker.pos.x - ox, rz = walker.pos.z - oz, c = Math.cos(dh), sn = Math.sin(dh)
      walker.pos.x = rowing.x + rx * c - rz * sn
      walker.pos.z = rowing.z + rx * sn + rz * c
      walker.yaw += -dh
      if (Math.abs(rowing.v) > 0.35 && (ripT -= dt) < 0) (ripT = 0.28), water.ripple(rowing.x - Math.cos(rowing.h) * 1.4, rowing.z - Math.sin(rowing.h) * 1.4, 0.6, time)
    }
    deck.cx = rowing.x
    deck.cz = rowing.z
    walker.update(walkInput, dt, walkWorld)
    if (rowing.aboard && Math.hypot(walker.pos.x - rowing.x, walker.pos.z - rowing.z) > 1.6) rowing.aboard = false // (jumped out)
    // in the lighthouse, you see through your own eyes (the camera's arm has no room)
    const tw = v.tower, inTower = Math.hypot(walker.pos.x - tw.x, walker.pos.z - tw.z) < 2.2 && walker.pos.y > tw.y - 0.5 && walker.pos.y < tw.y + 13.1
    if (inTower && !walker.firstPerson) (walker.firstPerson = true), (towerEye = true)
    else if (!inTower && towerEye) (walker.firstPerson = false), (towerEye = false)
    // off the edge and into the clouds: back where you came in
    if (walker.pos.y < -70) {
      start()
      flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1600, easing: 'ease-out' })
    }
    // wading: rings round your feet as you go, and a splash as you land in it
    const p = walker.pos, deep = water.level - groundY(p.x, p.y, p.z)
    const inWater = deep > 0.03 && p.y < water.level + 0.15 && Math.hypot(p.x - POND.x, p.z - POND.z) < POND.r + 3 + Math.hypot(STREAM.x1 - POND.x, STREAM.z1 - POND.z)
    const speed = Math.hypot(walker.vel.x, walker.vel.z)
    if (inWater && ((!wasGrounded && walker.grounded) || !wasIn)) water.ripple(p.x, p.z, 1.3, time), sound.splash(0.55)
    else if (inWater && speed > 0.4 && (ripT -= dt) < 0) (ripT = 0.32), water.ripple(p.x, p.z, 0.75, time)
    wasIn = inWater
    wasGrounded = walker.grounded

    // the hours: day and night, the shower and the rainbow after it
    if (cycle) {
      // (a day in four minutes: the evening, sunset, a night, then back up through the dusk to the evening)
      cycleT = (cycleT + dt / 240) % 1
      const c = cycleT
      nightTo = c < 0.3 ? 0 : c < 0.42 ? (c - 0.3) / 0.12 : c < 0.8 ? 1 : 1 - (c - 0.8) / 0.12
      nightTo = Math.max(0, Math.min(1, nightTo))
      nightK = nightTo
    } else if (nightK !== nightTo) nightK += THREE.MathUtils.clamp(nightTo - nightK, -dt / 4, dt / 4)
    if (rainTo) (rainT += dt) > 45 && ((rainTo = 0), labels())
    const rainWas = rainK
    rainK = rainTo ? Math.min(1, rainK + dt / 5) : Math.max(0, rainK - dt / 8)
    // (a rainbow when a shower clears, by day)
    if (rainWas > rainK && rainK < 0.5 && nightK < 0.3) bow = Math.min(1, bow + dt / 4)
    else bow = Math.max(0, bow - dt / (rainTo ? 2 : 50))
    nightUniforms.uBow.value = bow * (1 - ss(0.2, 0.4, nightK)) * (1 - rainK)
    const skyKey = nightK * 1000 + rainK
    if (skyKey !== lastSky) {
      lastSky = skyKey
      const kk = cycle ? nightK : nightK * nightK * (3 - 2 * nightK)
      setNight(kk, rainK)
      shadows.aim()
    }
    titled()
    const night = nightUniforms.uNight.value

    // the camera: it stays at the origin, the world moves
    scope.k += ((scope.on ? 1 : 0) - scope.k) * Math.min(1, dt * 6)
    walker.camera(camWorld, camQuat, dt)
    if (scope.on) {
      // (through the telescope: from up its tube, at the planet or the moon)
      const aim = scope.target ? MOON : PLANET
      _v.copy(aim).applyAxisAngle(UP, scope.yaw)
      _w.crossVectors(_v, UP).normalize()
      _v.applyAxisAngle(_w, scope.pitch).normalize()
      _m.lookAt(_zero, _v, UP)
      camQuat.setFromRotationMatrix(_m)
      camWorld.copy(scopeTop)
    }
    const wantFov = scope.on ? (scope.target ? 8 : 26) : 62
    if (fov !== wantFov) {
      fov += (wantFov - fov) * Math.min(1, dt * 5)
      if (Math.abs(fov - wantFov) < 0.02) fov = wantFov
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    scopeEl.style.opacity = String(scope.k > 0.02 ? Math.min(1, scope.k * 1.4) : 0)
    root.position.copy(camWorld).negate()
    camera.position.set(0, 0, 0)
    camera.quaternion.copy(camQuat)
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
    view.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)

    // the light, the air, what moves
    const u = airUniforms
    u.uNow.value = time
    u.uEye.value.copy(camWorld)
    u.uPush.value.set(p.x, p.z, 1.0, walker.grounded ? 1.2 : 0)
    // the mill's sails and the lighthouse's lamp, going round
    sails.matrix.compose(v.hub, _q.setFromEuler(_e.set(0, v.hubYaw, -time * 0.35, 'YXZ')), one)
    sky.sweep.rotation.y = -time * 0.45
    // the boat on the water, rocking; the armillary sphere's rings, turning
    boat.matrix.compose(_v.set(rowing.x, BOAT_Y + Math.sin(time * 1.3) * 0.025, rowing.z), _q.setFromEuler(_e.set(Math.sin(time * 0.9) * 0.025, -rowing.h, Math.sin(time * 1.1 + 1) * 0.02 + rowing.w * 0.05, 'YXZ')), one)
    for (let i = 0; i < 3; i++) orrery[i].matrix.compose(v.orreryAt, _q.setFromEuler(_e.set(time * (0.11 + 0.07 * i), time * (0.23 - 0.05 * i), i * 0.6)), one)
    water.swim(dt, time, walker.pos)
    // the people
    folk.update(dt, walker.pos, camWorld, fwd, nightK > 0.6)
    // the fire: its light flickering, its embers going up
    flick = 0.82 + 0.1 * Math.sin(time * 13.7) * Math.sin(time * 7.3 + 1) + 0.08 * Math.sin(time * 23.1)
    for (emberN += dt * 22; emberN >= 1; emberN--) {
      const a = Math.random() * 6.283, r = Math.random() * 0.35
      embers.spark(v.fireAt.x + Math.cos(a) * r, v.fireAt.y + 0.3, v.fireAt.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.8, 2.2 + Math.random() * 2.5, (Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 2.2, 0.045 + Math.random() * 0.03, 4, EMBER, 7 + Math.random() * 6)
    }
    embers.update(dt, true)
    // fireworks over the lake, at night (a shell every few seconds, now and then a flurry)
    if (nightK > 0.9 && rainK < 0.2 && (fwT -= dt) < 0) {
      fwT = 2.5 + Math.random() * 5
      const fx = POND.x + 4 + Math.random() * 4, fz = POND.z + 2 + Math.random() * 5
      if (Math.random() < 0.12) fireworks.salute(fx, W + 0.3, fz)
      else fireworks.launch(fx, W + 0.3, fz)
    }
    fireworks.update(dt)
    // a koi leaping now and then (one, hidden from the lake's shader while it's out)
    if (!leap.on && (leapT -= dt) < 0 && fish.state !== 4) {
      leapT = 7 + Math.random() * 14
      const i = Math.floor(Math.random() * water.fish.length), f = water.fish[i]
      Object.assign(leap, { on: true, i, t: 0, x: f.x, z: f.z, h: f.h })
      water.hidden[i] = 1
      water.ripple(f.x, f.z, 0.9, time)
      if (Math.hypot(p.x - f.x, p.z - f.z) < 30) sound.splash(0.35)
    }
    if (leap.on) {
      const L = 1.1, s = (leap.t += dt) / L
      if (s >= 1) {
        leap.on = false
        water.hidden[leap.i] = 0
        const ex = leap.x + Math.cos(leap.h) * 1.7, ez = leap.z + Math.sin(leap.h) * 1.7
        water.ripple(ex, ez, 1.0, time)
        if (Math.hypot(p.x - ex, p.z - ez) < 30) sound.splash(0.45)
        koi.visible = false
      } else {
        const d = s * 1.7, y = W - 0.15 + 4 * 0.95 * s * (1 - s), vy = 4 * 0.95 * (1 - 2 * s) / L, vx = 1.7 / L
        koi.visible = true
        koi.matrix.compose(_v.set(leap.x + Math.cos(leap.h) * d, y, leap.z + Math.sin(leap.h) * d), _q.setFromEuler(_e.set(0, -leap.h, Math.atan2(vy, vx) + Math.sin(time * 30) * 0.15, 'YXZ')), one)
      }
    }
    // fishing
    if (fish.state > 0 && fish.state < 4 && (!canFish() || Math.hypot(p.x - fish.from.x, p.z - fish.from.z) > 2.5)) (fish.state = 0), tell('The line came in.')
    let floatY = W + 0.02
    if (fish.state === 1 && (fish.t += dt) > 0.6) (fish.state = 2), (fish.t = 3 + Math.random() * 7), water.ripple(fish.x, fish.z, 0.45, time), sound.splash(0.1)
    else if (fish.state === 2) {
      floatY += Math.sin(time * 2.4) * 0.012
      if ((fish.t -= dt) < 0) (fish.state = 3), (fish.t = 1.3), water.ripple(fish.x, fish.z, 0.8, time), sound.bite()
      else if (Math.random() < dt * 0.4) water.ripple(fish.x + 0.1, fish.z, 0.2, time) // (a nibble)
    } else if (fish.state === 3) {
      floatY -= 0.08 + Math.sin(time * 20) * 0.03
      if ((fish.t -= dt) < 0) (fish.state = 2), (fish.t = 4 + Math.random() * 6), tell('It got away. Wait for the next bite.')
    } else if (fish.state === 4) {
      // (the koi, out of the water and up to you, then let go again)
      const s = Math.min(1, (fish.t += dt) / 0.9)
      walker.suit.hand(_w)
      koi.visible = true
      const x = fish.fx + (_w.x - fish.fx) * s, z = fish.fz + (_w.z - fish.fz) * s, y = W + (_w.y - W) * s + Math.sin(s * Math.PI) * 1.3
      koi.matrix.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, -Math.atan2(_w.z - fish.fz, _w.x - fish.fx), Math.sin(time * 25) * 0.4 + 0.3, 'YXZ')), one)
      if (s >= 1) {
        fish.state = 0
        fish.caught++
        koi.visible = false
        tell(`A koi! ${fish.caught === 1 ? 'Your first. ' : `That's ${fish.caught}. `}You let it go.`)
        sound.chime(fish.caught % 6)
        water.ripple(p.x - Math.sin(walker.yaw) * 1.2, p.z - Math.cos(walker.yaw) * 1.2, 0.8, time)
      }
    }
    // (the tackle: the rod from your hand, the line from its tip to the float)
    const tackleOn = fish.state > 0
    rod.visible = line.visible = float.visible = tackleOn && fish.state < 4
    if (tackleOn && fish.state < 4) {
      walker.suit.hand(_w)
      const fx = -Math.sin(walker.yaw), fz = -Math.cos(walker.yaw)
      _u.set(fx * 0.8, 0.6, fz * 0.8).normalize()
      rod.matrix.compose(_w, _q.setFromUnitVectors(UP, _u), _v.set(1, 2.1, 1))
      _w.addScaledVector(_u, 2.1) // (the tip)
      const fl = fish.state === 1 ? Math.min(1, fish.t / 0.6) : 1
      _v.set(_w.x + (fish.x - _w.x) * fl, fish.state === 1 ? _w.y + (floatY - _w.y) * fl + Math.sin(fl * Math.PI) * 1.5 : floatY, _w.z + (fish.z - _w.z) * fl)
      float.matrix.compose(_v, _q.identity(), one)
      _u.subVectors(_v, _w)
      const len = _u.length()
      line.matrix.compose(_w, _q.setFromUnitVectors(UP, _u.divideScalar(len || 1)), _v.set(1, len, 1))
    }

    // rain: the streaks round you (not indoors), drops on the lake
    let indoors = false
    for (const r of v.rings) if (Math.hypot(p.x - r.x, p.z - r.z) < r.r && p.y > (r.y0 ?? -1e9) && p.y < (r.top ?? 1e9)) indoors = true
    rain.visible = rainK > 0.01 && !indoors && !scope.on
    lamps.update(true, view)
    flora.update(camWorld)
    sky.sort(camWorld)
    renderer.getDrawingBufferSize(_s)
    life.uniforms.uViewH.value = _s.y

    // ---- sound: the air round you, the lake, the falls, the fire; music at the band's tent by day and the fire by night
    const above = p.y - groundY(p.x, p.y, p.z)
    const dLake = Math.abs(Math.hypot(p.x - POND.x, p.z - POND.z) - POND.r), dFire = Math.hypot(p.x - FIRE.x, p.z - FIRE.z)
    const meadow = (1 - ss(4, 40, above)) * (indoors ? 0.25 : 1)
    sound.isles(0.25 + 0.15 * Math.sin(time * 0.07) * Math.sin(time * 0.031 + 1) + ss(5, 80, above) * 0.5 + rainK * 0.3, rowing.aboard ? 1 : (1 - ss(1, 12, dLake)) * (0.6 + 0.4 * Math.sin(time * 1.7) * Math.sin(time * 0.63)), 1 - ss(6, 50, Math.hypot(p.x - STREAM.x1, p.z - STREAM.z1)), (1 - ss(2, 22, dFire)) * (indoors ? 0.3 : 1), rainK * (indoors ? 0.35 : 1), night, meadow, 1 - ss(3, 25, dLake))
    sound.soar(walker.flying ? Math.min(1, Math.hypot(walker.vel.x, walker.vel.y, walker.vel.z) / 30) : 0)
    const band = nightK > 0.6 ? 1 - ss(3, 45, dFire) : 1 - ss(3, 30, Math.hypot(p.x - TENT.x, p.z - TENT.z))
    sound.radio(band * 0.8 * (1 - rainK * 0.6), true)

    // ---- what's said, and what you can do here
    bubbleT -= dt
    let bubbleShow = false
    if (bubbleT > 0 && bubbleBy) {
      bubbleBy.head(_v).setY(_v.y + 0.25).sub(camWorld)
      const dist = _v.length()
      _v.project(camera)
      bubbleShow = _v.z < 1 && dist < 40 && Math.abs(_v.x) < 1 && Math.abs(_v.y) < 1
      if (bubbleShow) {
        const rx = Math.round(((_v.x + 1) / 2) * innerWidth), ry = Math.round(((1 - _v.y) / 2) * innerHeight)
        if (rx !== bx || ry !== by) (bx = rx), (by = ry), (bubble.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, calc(-100% - 8px))`)
      }
    }
    if (bubbleShow !== bubbleOn) (bubbleOn = bubbleShow), (bubble.style.display = bubbleShow ? 'block' : 'none')
    fish.msgT -= dt
    const sayNow = fish.msgT > 0 ? fish.msg
      : scope.on ? (nightK > 0.6 ? `<kbd>A</kbd><kbd>D</kbd> ${scope.target ? 'the moon' : 'the ringed planet'} &nbsp;` : 'the ringed planet &nbsp;') + '<kbd>E</kbd> step back'
      : fish.state === 3 ? '<kbd>Q</kbd> strike!'
      : fish.state === 2 || fish.state === 1 ? 'waiting for a bite… &nbsp;<kbd>Q</kbd> reel in'
      : rowing.aboard ? '<kbd>W</kbd><kbd>S</kbd> row &nbsp;<kbd>A</kbd><kbd>D</kbd> turn &nbsp;<kbd>Q</kbd> fish &nbsp;<kbd>E</kbd> ashore'
      : nearBoat() ? (canFish() ? '<kbd>E</kbd> get in the boat &nbsp;<kbd>Q</kbd> cast a line' : '<kbd>E</kbd> get in the boat')
      : nearScope() ? '<kbd>E</kbd> look through the telescope'
      : canFish() ? '<kbd>Q</kbd> cast a line'
      : folk.nearest(walker.pos, fwdFlat.set(-Math.sin(walker.camYaw), 0, -Math.cos(walker.camYaw))) ? '<kbd>E</kbd> talk'
      : ''
    if (sayNow !== promptOn) (prompt.innerHTML = sayNow), (promptOn = sayNow)

    // ---- the finish: exposure up a little at night; light shafts from the sun through the gaps, by day
    // (at the telescope on the moon: stopped down, so its seas show)
    const moonScope = scope.on && scope.target ? scope.k : 0
    finish.uniforms.toneMappingExposure.value = (1.0 + 0.35 * night) * (1 - 0.72 * moonScope)
    sky.beams.visible = sky.sweep.visible = !scope.on
    finish.uniforms.uLook.value = 1
    finish.uniforms.sunSeen.value = 0
    _v.copy(SUN).applyQuaternion(_q.copy(camera.quaternion).invert())
    const facing = -_v.z
    finish.uniforms.uRays.value = facing > -0.1 ? (1 - nightUniforms.uNight.value) * (1 - rainK) * ss(-0.1, 0.5, facing) * nightUniforms.uSunDisc.value * (scope.on ? 0 : 1) * 0.55 : 0
    if (facing > 0.01) finish.uniforms.sun.value.set(0.5 + (0.5 * _v.x) / -_v.z / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect), 0.5 + (0.5 * _v.y) / -_v.z / Math.tan((camera.fov * Math.PI) / 360))
    finish.uniforms.uRaysT.value = 1.5 * K
    ;(finish.uniforms.uRaysCol.value as THREE.Color).copy(airUniforms.uSunTint.value).multiplyScalar(1.6 * K)
    finish.uniforms.tDepth.value = composer.readBuffer.depthTexture
    finish.uniforms.uTexel.value.set(1 / composer.readBuffer.width, 1 / composer.readBuffer.height)
    finish.uniforms.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5])
    finish.uniforms.uNearFar.value.set(camera.near, camera.far)
    finish.uniforms.time.value = time % 100
    finish.uniforms.aspect.value = innerWidth / innerHeight
    bloom.threshold = 2.2 * K * (1 + 5 * moonScope)

    renderer.info.reset()
    shadows.render(renderer, scene, camWorld, fwd)
    water.reflect(renderer, scene, camera, camWorld, view)
    composer.render(dt)

    fpsN++
    if ((fpsT += dt) > 0.5) {
      $('stats').textContent = `${Math.round(fpsN / fpsT)} fps · ${quality.ratio.toFixed(2)}x · ${renderer.info.render.calls} draws`
      fpsN = fpsT = 0
    }
  })
}
