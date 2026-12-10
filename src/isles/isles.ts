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
import { SUN, dusk } from './look'
import { JETTY, POND, SPAWN, STREAM, bakeMap, boxes, discs, groundY } from './shape'
import type { Level } from '../people/walker'
import { buildLand, isleMaterial } from './land'
import { buildVillage } from './village'
import { buildFlora } from './flora'
import { REFLECT, buildWater } from './water'
import { buildSky } from './sky'
import { buildLife } from './life'
import { nightPalette, setNight } from './night'

// The Isles (AGENTS.md "The Isles"): `?isles` in the URL. A village on a rock afloat over a sea of cloud, an hour
// before sunset, to walk round as one of the five figures (or fly: F). Its own small loop, on the game's renderer and
// frame (view.ts): the camera stays at the origin and `root` moves, as everywhere else.

const $ = (id: string) => document.getElementById(id)!
const G = 7 // m/s²: a little lighter than home, for long, easy jumps

export async function startIsles(say: (s: string) => Promise<void>) {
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
  const life = buildLife(v.glows)
  root.add(land.near, land.far, village, cloth, sails, boat, ...orrery, flora.group, water.pond, water.falls, sky.sea, sky.cloud, sky.beams, sky.sweep, life.group)
  scene.add(sky.dome)
  castShadows(land.near)
  castShadows(village)
  castShadows(cloth)
  castShadows(sails)
  castShadows(boat)
  // (what the pond's mirror sees)
  for (const m of [village, cloth, land.far, flora.leaves, boat]) m.layers.enable(REFLECT)

  const lamps = new Lamps()
  for (const l of v.lamps) lamps.add(root, l.p, l.color, l.intensity, l.reach)
  const shadows = new Shadows(SUN)
  shadows.warm(renderer)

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
  }
  await dress(who)
  const start = () => walker.place(new THREE.Vector3(SPAWN.x, groundY(SPAWN.x, 0, SPAWN.z) + 0.05, SPAWN.z), SPAWN.yaw)
  start()
  const nowhere = { walls: [], discs: [], floors: [], holes: [] } as unknown as Cistern
  const walkWorld: WalkWorld = { g: G, groundY, cistern: nowhere, extra: [], boxes, more: discs, rocks: { discs: [], count: 0 }, pressurised: false, levels: v.levels, rings: v.rings, ceils: v.ceils, jump: 4.6 }
  const walkInput: WalkInput = { fwd: 0, right: 0, fast: false, slow: false, jump: false, hold: false, look: new THREE.Vector2() }

  // ---- warm every program against the frame's own target (AGENTS.md: nothing compiles after load), then one frame
  await say('Warming up the shaders…')
  const camWorld = new THREE.Vector3(), camQuat = new THREE.Quaternion()
  walker.update(walkInput, 1 / 60, walkWorld)
  walker.camera(camWorld, camQuat)
  root.position.copy(camWorld).negate()
  camera.quaternion.copy(camQuat)
  scene.updateMatrixWorld()
  renderer.setRenderTarget(composer.readBuffer)
  await renderer.compileAsync(scene, camera)
  renderer.setRenderTarget(null)
  composer.render(0)

  // ---- the page
  $('loadtext').textContent = ''
  const titled = (night: boolean) => ($('title').innerHTML = `<b>THE ISLES</b><span>above the clouds · ${night ? 'a clear night' : 'an hour before sunset'}</span>`)
  titled(false)
  // day and night: N, or the button (top right)
  let nightTo = 0, nightK = 0
  const nightBtn = document.createElement('button')
  nightBtn.id = 'nightbtn'
  nightBtn.className = 'hud'
  const label = () => (nightBtn.innerHTML = nightTo ? '☀ Day <kbd>N</kbd>' : '☾ Night <kbd>N</kbd>')
  const toggleNight = () => ((nightTo = 1 - nightTo), label(), titled(!!nightTo))
  label()
  nightBtn.addEventListener('click', e => (e.stopPropagation(), toggleNight()))
  document.body.appendChild(nightBtn)
  const kbd = (s: string) => `<kbd>${s}</kbd>`
  $('help').innerHTML = `<div>${kbd('W A S D')}walk &nbsp;${kbd('⇧')}run &nbsp;${kbd('Space')}jump &nbsp;${kbd('F')}fly (${kbd('Space')} up, ${kbd('C')} down)</div><div>${kbd('Tab')}someone else &nbsp;${kbd('V')}first / third person &nbsp;${kbd('E')}boat &nbsp;${kbd('N')}night / day &nbsp;${kbd('H')}hide this &nbsp;${kbd('P')}performance &nbsp;${kbd('Esc')}free the mouse</div>`
  $('loading').classList.add('gone')
  const pause = $('pause')
  const controls = new Controls(renderer.domElement)
  controls.onLock = locked => pause.classList.toggle('off', locked)
  pause.addEventListener('click', () => controls.lock())
  renderer.domElement.addEventListener('click', () => controls.lock())
  // ---- the boat: E by it gets you in (you stand in it; W/S row, A/D turn), E again puts you ashore
  const W = water.level, BOAT_Y = W + 0.42
  const rowing = { x: v.boatAt.x, z: v.boatAt.z, h: v.boatAt.h, v: 0, w: 0, aboard: false }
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
    } else if (nearBoat()) {
      walker.place(new THREE.Vector3(rowing.x, deck.y + 0.05, rowing.z), Math.atan2(-Math.cos(rowing.h), -Math.sin(rowing.h)))
      if (walker.flying) walker.toggleFly()
      rowing.aboard = true
    }
  }
  const prompt = $('prompt')
  let busy = false
  addEventListener('keydown', e => {
    if (e.code === 'KeyE') boatKey()
    if (e.code === 'Space') walkInput.jump = true
    if (e.code === 'KeyF') walker.toggleFly()
    if (e.code === 'KeyV') walker.toggleView()
    if (e.code === 'KeyH') document.body.classList.toggle('clean')
    if (e.code === 'KeyP') document.body.classList.toggle('perf')
    if (e.code === 'KeyN') toggleNight()
    if (e.code === 'Tab' && !busy) {
      busy = true
      who = (who + 1) % CAST.length
      remember(who)
      dress(who).finally(() => (busy = false))
    }
  })
  const perf = new Perf(renderer)
  Object.assign(window, { renderer, scene, walker, perf, quality, isles: { land, village, flora, water, sky, life, lamps, groundY, toggleNight } })

  // ---- the frame
  const look = { x: 0, y: 0 }
  const view = new THREE.Frustum(), _m = new THREE.Matrix4(), fwd = new THREE.Vector3(), _s = new THREE.Vector2()
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3()
  let promptOn = 0, towerEye = false
  const flash = $('flash')
  let last = 0, frames = 0, ripT = 0, wasIn = false, wasGrounded = true, fpsT = 0, fpsN = 0
  renderer.setAnimationLoop(t => {
    // at most 60 frames a second (a 120 Hz screen would draw twice as often for nothing)
    if (last && t - last < 10) return
    if (last) quality.tick(t - last), perf.frame(t - last)
    if (++frames === 90) perf.arm()
    const dt = last ? Math.min((t - last) / 1000, 0.05) : 1 / 60
    last = t
    const time = t / 1000

    // you
    const k = (c: string) => controls.down(c)
    walkInput.fwd = k('KeyW') - k('KeyS') + k('ArrowUp') - k('ArrowDown')
    walkInput.right = k('KeyD') - k('KeyA') + k('ArrowRight') - k('ArrowLeft')
    walkInput.fast = controls.shift
    walkInput.hold = k('Space') > 0
    walkInput.slow = k('KeyC') > 0
    controls.take(look)
    walkInput.look.x += look.x
    walkInput.look.y += look.y
    // rowing: the keys row the boat, not you; the boat carries you
    if (rowing.aboard) {
      const ox = rowing.x, oz = rowing.z, oh = rowing.h
      rowing.v += (walkInput.fwd * (walkInput.fast ? 3.6 : 2.4) - rowing.v) * Math.min(1, dt * 0.9)
      rowing.w += (-walkInput.right * 0.9 - rowing.w) * Math.min(1, dt * 2.5)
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
    const say = rowing.aboard ? 2 : nearBoat() ? 1 : 0
    if (say !== promptOn) (prompt.innerHTML = ['', '<kbd>E</kbd> get in the boat', '<kbd>W</kbd><kbd>S</kbd> row &nbsp;<kbd>A</kbd><kbd>D</kbd> turn &nbsp;<kbd>E</kbd> ashore'][say]), (promptOn = say)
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
    if (inWater && ((!wasGrounded && walker.grounded) || !wasIn)) water.ripple(p.x, p.z, 1.3, time)
    else if (inWater && speed > 0.4 && (ripT -= dt) < 0) (ripT = 0.32), water.ripple(p.x, p.z, 0.75, time)
    wasIn = inWater
    wasGrounded = walker.grounded

    // the camera: it stays at the origin, the world moves
    walker.camera(camWorld, camQuat, dt)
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
    u.uPush.value.set(p.x, p.z, 0.9, walker.grounded ? 1.1 : 0)
    // night falling (or day coming), over three seconds: the light turns, the colours slide (night.ts)
    if (nightK !== nightTo) {
      nightK = nightTo ? Math.min(1, nightK + dt / 3) : Math.max(0, nightK - dt / 3)
      setNight(nightK * nightK * (3 - 2 * nightK))
      shadows.aim()
    }
    // the mill's sails and the lighthouse's lamp, going round
    sails.matrix.compose(v.hub, _q.setFromEuler(_e.set(0, v.hubYaw, -time * 0.35, 'YXZ')), one)
    sky.sweep.rotation.y = -time * 0.45
    // the boat on the water, rocking; the armillary sphere's rings, turning
    boat.matrix.compose(_v.set(rowing.x, BOAT_Y + Math.sin(time * 1.3) * 0.025, rowing.z), _q.setFromEuler(_e.set(Math.sin(time * 0.9) * 0.025, -rowing.h, Math.sin(time * 1.1 + 1) * 0.02 + rowing.w * 0.05, 'YXZ')), one)
    for (let i = 0; i < 3; i++) orrery[i].matrix.compose(v.orreryAt, _q.setFromEuler(_e.set(time * (0.11 + 0.07 * i), time * (0.23 - 0.05 * i), i * 0.6)), one)
    water.swim(dt, time, walker.pos)
    lamps.update(true, view)
    flora.update(camWorld)
    sky.sort(camWorld)
    renderer.getDrawingBufferSize(_s)
    life.uniforms.uViewH.value = _s.y

    finish.uniforms.toneMappingExposure.value = 1.0 + 0.35 * nightK
    finish.uniforms.uLook.value = 1
    finish.uniforms.sunSeen.value = 0
    finish.uniforms.tDepth.value = composer.readBuffer.depthTexture
    finish.uniforms.uTexel.value.set(1 / composer.readBuffer.width, 1 / composer.readBuffer.height)
    finish.uniforms.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5])
    finish.uniforms.uNearFar.value.set(camera.near, camera.far)
    finish.uniforms.time.value = time % 100
    finish.uniforms.aspect.value = innerWidth / innerHeight
    bloom.threshold = 2.2 * K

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
