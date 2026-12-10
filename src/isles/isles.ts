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
import { POND, SPAWN, STREAM, bakeMap, boxes, discs, groundY } from './shape'
import { buildLand, isleMaterial } from './land'
import { buildVillage } from './village'
import { buildFlora } from './flora'
import { REFLECT, buildWater } from './water'
import { buildSky } from './sky'
import { buildLife } from './life'

// The Isles (AGENTS.md "The Isles"): `?isles` in the URL. A village on a rock afloat over a sea of cloud, an hour
// before sunset, to walk round as one of the five figures (or fly: F). Its own small loop, on the game's renderer and
// frame (view.ts): the camera stays at the origin and `root` moves, as everywhere else.

const $ = (id: string) => document.getElementById(id)!
const G = 7 // m/s²: a little lighter than home, for long, easy jumps

export async function startIsles(say: (s: string) => Promise<void>) {
  dusk()
  await say('Raising the isles…')
  const map = bakeMap()
  const solid = isleMaterial(map), both = isleMaterial(map, THREE.DoubleSide)
  const land = buildLand(solid)
  await say('Building the village…')
  const v = buildVillage()
  const village = v.kit.mesh(solid), cloth = v.cloth.mesh(both)
  await say('Sowing the meadow…')
  const flora = buildFlora(map, v)
  const water = buildWater(map)
  const sky = buildSky()
  const life = buildLife()
  root.add(land.near, land.far, village, cloth, flora.group, water.pond, water.falls, sky.sea, sky.cloud, sky.beams, life.group)
  scene.add(sky.dome)
  castShadows(land.near)
  castShadows(village)
  castShadows(cloth)
  // (what the pond's mirror sees)
  for (const m of [village, cloth, land.far, flora.leaves]) m.layers.enable(REFLECT)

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
  const walkWorld: WalkWorld = { g: G, groundY, cistern: nowhere, extra: [], boxes, more: discs, rocks: { discs: [], count: 0 }, pressurised: false, levels: v.levels, jump: 4.6 }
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
  $('title').innerHTML = '<b>THE ISLES</b><span>above the clouds · an hour before sunset</span>'
  const kbd = (s: string) => `<kbd>${s}</kbd>`
  $('help').innerHTML = `<div>${kbd('W A S D')}walk &nbsp;${kbd('⇧')}run &nbsp;${kbd('Space')}jump &nbsp;${kbd('F')}fly (${kbd('Space')} up, ${kbd('C')} down)</div><div>${kbd('Tab')}someone else &nbsp;${kbd('V')}first / third person &nbsp;${kbd('H')}hide this &nbsp;${kbd('P')}performance &nbsp;${kbd('Esc')}free the mouse</div>`
  $('loading').classList.add('gone')
  const pause = $('pause')
  const controls = new Controls(renderer.domElement)
  controls.onLock = locked => pause.classList.toggle('off', locked)
  pause.addEventListener('click', () => controls.lock())
  renderer.domElement.addEventListener('click', () => controls.lock())
  let busy = false
  addEventListener('keydown', e => {
    if (e.code === 'Space') walkInput.jump = true
    if (e.code === 'KeyF') walker.toggleFly()
    if (e.code === 'KeyV') walker.toggleView()
    if (e.code === 'KeyH') document.body.classList.toggle('clean')
    if (e.code === 'KeyP') document.body.classList.toggle('perf')
    if (e.code === 'Tab' && !busy) {
      busy = true
      who = (who + 1) % CAST.length
      remember(who)
      dress(who).finally(() => (busy = false))
    }
  })
  const perf = new Perf(renderer)
  Object.assign(window, { renderer, scene, walker, perf, quality, isles: { land, village, flora, water, sky, life, lamps } })

  // ---- the frame
  const look = { x: 0, y: 0 }
  const view = new THREE.Frustum(), _m = new THREE.Matrix4(), fwd = new THREE.Vector3(), _s = new THREE.Vector2()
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
    walker.update(walkInput, dt, walkWorld)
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
    lamps.update(true, view)
    flora.update(camWorld)
    sky.sort(camWorld)
    renderer.getDrawingBufferSize(_s)
    life.uniforms.uViewH.value = _s.y

    finish.uniforms.toneMappingExposure.value = 1.0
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
