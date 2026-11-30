import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { SKY_DIST, SUN_DIR, bakeSky, brightStars, sunSprite } from './sky'
import { aurelia, bakeAurelia, gasGiant, moon } from './bodies'
import { belt } from './asteroids'
import { dust } from './dust'
import { STYLES, Ship } from './ship'
import { BOOST, CRUISE, Director, avoid, integrate, steerToward, tour } from './flight'
import { adaptive, finishPass, tameBloom } from './post'

// A zero-length normal made unit length is NaN, and bloom would spread that pixel into a black square: guard three's
// own shaders (as the game does).
THREE.ShaderChunk.common += '\nvec3 normalizeSafe( vec3 v ) { float l = dot( v, v ); return l > 1e-24 ? v * inversesqrt( l ) : vec3( 0.0, 0.0, 1.0 ); }\n'
THREE.ShaderChunk.normal_vertex = THREE.ShaderChunk.normal_vertex.replace('vNormal = normalize( transformedNormal );', 'vNormal = normalizeSafe( transformedNormal );')
THREE.ShaderChunk.normal_fragment_begin = THREE.ShaderChunk.normal_fragment_begin.replace('vec3 normal = normalize( vNormal );', 'vec3 normal = normalizeSafe( vNormal );')

const $ = (id: string) => document.getElementById(id)!
const frame = () => new Promise<void>(r => requestAnimationFrame(() => r()))
const say = async (s: string) => {
  $('loadtext').textContent = s
  await frame()
  await frame()
}

// No multisampling (FXAA does the edges; on Metal a multisampled half-float buffer flickers black). Logarithmic depth:
// the scene runs from a ship's canopy a metre away to a gas giant twenty thousand out.
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', logarithmicDepthBuffer: true })
renderer.setSize(innerWidth, innerHeight)
renderer.info.autoReset = false // count the whole frame's draws, not just the last pass's
document.body.prepend(renderer.domElement)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 200000)

// ---- the system, baked and built
const S = SUN_DIR
const T = new THREE.Vector3().crossVectors(S, new THREE.Vector3(0, 1, 0)).normalize()
const U = new THREE.Vector3().crossVectors(T, S).normalize()
const place = (s: number, t: number, u: number) => S.clone().multiplyScalar(s).addScaledVector(T, t).addScaledVector(U, u)

await say('Painting the sky…')
const sky = bakeSky(renderer)
scene.background = sky.texture
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromCubemap(sky.texture).texture
scene.environmentIntensity = 0.8
pmrem.dispose()

const skyGroup = new THREE.Group() // rides with the camera: infinitely far
const stars = brightStars()
const sun = sunSprite()
sun.position.copy(S).multiplyScalar(SKY_DIST)
skyGroup.add(stars, sun)
scene.add(skyGroup)

await say('Raising continents…')
const planet = aurelia(bakeAurelia(renderer), 600)
scene.add(planet.group)

await say('Cratering the moon…')
const vesk = moon(renderer, 110)
vesk.mesh.position.copy(place(500, -1450, 420))
scene.add(vesk.mesh)

await say('Banding the giant…')
const giant = gasGiant(renderer, 2600)
giant.group.position.copy(place(-5200, 9800, 2600).add(new THREE.Vector3(0, 0, 0)))
scene.add(giant.group)

await say('Scattering the belt…')
const rocks = belt(new THREE.Vector3(), 1180, 1560, 2800)
scene.add(rocks.group)

const sunLight = new THREE.DirectionalLight(0xfff2e2, 3.2)
sunLight.position.copy(S)
const shine = new THREE.DirectionalLight(0x5a8cd0, 0) // light off the planet's day side
const fill = new THREE.DirectionalLight(0x9fb4d8, 0.75) // from the camera: ships never go to pure silhouette
scene.add(sunLight, shine, fill, new THREE.AmbientLight(0x1a2238, 0.4))

const ships = STYLES.map(s => new Ship(s))
const [hero, ...wings] = ships
for (const s of ships) {
  scene.add(s.group)
  for (const t of s.trails) scene.add(t.mesh)
}
const SLOTS = [new THREE.Vector3(-11, -2, 9), new THREE.Vector3(12, 1.5, 13)]
const route = tour(S, vesk.mesh.position)
let wp = 0
{
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(route[0], route[1], new THREE.Vector3(0, 1, 0)))
  hero.place(route[0], q)
  hero.velocity.set(0, 0, -CRUISE).applyQuaternion(q)
  wings.forEach((w, i) => {
    w.place(SLOTS[i].clone().applyQuaternion(q).add(route[0]), q)
    w.velocity.copy(hero.velocity)
  })
}
const motes = dust()
scene.add(motes.lines)

// ---- the frame: scene into an HDR buffer, bloom, the lens and grade, FXAA to the screen
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 0 }))
composer.addPass(new RenderPass(scene, camera))
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.45, 2.2)
tameBloom(bloom)
composer.addPass(bloom)
const finish = finishPass(1.0)
composer.addPass(finish)
composer.addPass(new FXAAPass())
const quality = adaptive(renderer, composer)
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  quality.resize()
})

// ---- controls
const director = new Director(camera)
let manual = false
const keys = new Set<string>()
const mouse = new THREE.Vector2()
addEventListener('keydown', e => {
  keys.add(e.code)
  if (e.code === 'KeyF') {
    manual = !manual
    director.auto = !manual
    director.cut('chase')
    document.body.classList.toggle('manual', manual)
  }
  if (e.code === 'KeyV') director.cut()
  if (e.code === 'KeyH') document.body.classList.toggle('clean')
})
addEventListener('keyup', e => keys.delete(e.code))
addEventListener('blur', () => keys.clear())
addEventListener('pointermove', e => mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1))
addEventListener('pointerleave', () => mouse.set(0, 0))

// For checking shots: view(from, at) freezes the camera there (view() lets it go again).
let frozen: { from: THREE.Vector3; at: THREE.Vector3 } | undefined
const view = (from?: number[], at?: number[]) => {
  frozen = from && at ? { from: new THREE.Vector3(...from), at: new THREE.Vector3(...at) } : undefined
}
// and closeup([x, y, z]): stop everything, camera at that offset from the hero (in its own frame), looking at it
let paused = false
const closeup = (off: number[]) => {
  paused = true
  view(new THREE.Vector3(...off).applyQuaternion(hero.quaternion).add(hero.position).toArray(), hero.position.toArray())
}
Object.assign(window, { closeup, bloom, finish, renderer, scene, camera, composer, quality, director, hero, view, planet, place, S, T, U })

await say('Warming up the shaders…')
await renderer.compileAsync(scene, camera)
$('loading').classList.add('gone')

const spinWant = new THREE.Vector3()
const tmp = new THREE.Vector3()
const tmp2 = new THREE.Vector3()
const fwd = new THREE.Vector3()
const sunAt = new THREE.Vector3()
let throttle = 1
let boost = 0
let sunSeen = 0
let last = 0
let fpsT = 0, fpsN = 0
const stats = $('stats'), mode = $('mode')
let modeText = ''

// How much of the sun is in view (for the lens): on screen, and not behind a planet.
function sunVisibility() {
  fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
  if (fwd.dot(S) < 0.2) return 0
  sunAt.copy(camera.position).addScaledVector(S, SKY_DIST).project(camera)
  if (Math.abs(sunAt.x) > 1.15 || Math.abs(sunAt.y) > 1.15) return 0
  let seen = THREE.MathUtils.smoothstep(1.15 - Math.max(Math.abs(sunAt.x), Math.abs(sunAt.y)), 0, 0.25)
  const block = (c: THREE.Vector3, r: number) => {
    tmp.copy(c).sub(camera.position)
    const t = tmp.dot(S)
    if (t <= 0) return 1
    const miss = Math.sqrt(Math.max(tmp.lengthSq() - t * t, 0))
    return THREE.MathUtils.smoothstep(miss, r * 0.995, r * 1.03)
  }
  seen *= block(planet.group.position, planet.radius) * block(vesk.mesh.position, vesk.radius) * block(giant.group.position, giant.radius)
  return seen
}

renderer.setAnimationLoop(t => {
  // at most 60 frames a second, as in the game: a 120 Hz screen would otherwise draw twice as often for nothing
  if (last && t - last < 10) return
  if (last) quality.tick(t - last)
  const dt = paused ? 0 : last ? Math.min((t - last) / 1000, 0.05) : 1 / 60
  last = t
  const time = t / 1000

  // the hero: the tour, or you
  let speed = CRUISE
  if (manual) {
    const dead = (v: number) => (Math.abs(v) < 0.06 ? 0 : (v - Math.sign(v) * 0.06) / 0.94)
    if (keys.has('KeyW')) throttle = Math.min(1.6, throttle + dt * 0.6)
    if (keys.has('KeyS')) throttle = Math.max(0.15, throttle - dt * 0.6)
    const roll = (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0)
    spinWant.set(dead(mouse.y) * 1.1, -dead(mouse.x) * 1.1, roll * 1.8)
    boost += ((keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0) - boost) * (1 - Math.exp(-dt * 3))
    speed = CRUISE * throttle + (BOOST - CRUISE) * boost
  } else {
    if (hero.position.distanceTo(route[wp]) < 160) wp = (wp + 1) % route.length
    steerToward(hero, route[wp], spinWant, 1.6)
    throttle = 1
    boost += (0 - boost) * (1 - Math.exp(-dt * 2))
    speed = CRUISE
  }
  hero.throttle = speed / CRUISE * 0.6 + boost * 0.6
  integrate(hero, spinWant, speed, dt)

  // wingmen hold their slots
  fwd.set(0, 0, -1).applyQuaternion(hero.quaternion)
  wings.forEach((w, i) => {
    const slot = tmp.copy(SLOTS[i]).applyQuaternion(hero.quaternion).add(hero.position)
    const behind = tmp2.copy(slot).sub(w.position).dot(fwd)
    steerToward(w, slot.addScaledVector(fwd, 40), spinWant, 1.8)
    const ws = speed + THREE.MathUtils.clamp(behind * 1.5, -40, 120)
    w.throttle = hero.throttle
    integrate(w, spinWant, ws, dt)
  })
  for (const s of ships) {
    avoid(s, planet.group.position, planet.radius + 22)
    avoid(s, vesk.mesh.position, vesk.radius + 12)
    s.animate(time)
  }

  // the world
  planet.update(dt, camera, S)
  vesk.update(dt, S)
  giant.update(camera, S)
  rocks.update(dt)
  director.update(hero, dt, boost)
  if (frozen) {
    camera.position.copy(frozen.from)
    camera.up.set(0, 1, 0)
    camera.lookAt(frozen.at)
  }
  camera.fov += (62 + boost * 14 - camera.fov) * (1 - Math.exp(-dt * 3))
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  planet.update(0, camera, S) // again, with the camera where it now is
  giant.update(camera, S)
  skyGroup.position.copy(camera.position)
  sun.quaternion.copy(camera.quaternion)
  ;(stars.material as THREE.ShaderMaterial).uniforms.pixelRatio.value = quality.ratio
  ;(stars.material as THREE.ShaderMaterial).uniforms.time.value = time
  ;(sun.material as THREE.ShaderMaterial).uniforms.time.value = time
  motes.update(camera, hero.velocity)

  // light off the planet onto the ships: bright when it's the day side below you, gone at night
  tmp.copy(hero.position).sub(planet.group.position)
  const d = tmp.length()
  tmp.divideScalar(d)
  shine.position.copy(tmp).negate()
  shine.intensity = Math.max(0, tmp.dot(S) * 0.8 + 0.15) * Math.min(1, (planet.radius / d) ** 2 * 2.5) * 1.6

  fill.position.copy(camera.position).sub(hero.position).normalize()

  // the lens
  sunSeen += (sunVisibility() - sunSeen) * (1 - Math.exp(-dt * 10))
  finish.uniforms.sun.value.set(sunAt.x * 0.5 + 0.5, sunAt.y * 0.5 + 0.5)
  finish.uniforms.sunSeen.value = sunSeen
  finish.uniforms.time.value = time % 100
  finish.uniforms.aspect.value = innerWidth / innerHeight

  renderer.info.reset()
  composer.render(dt)

  fpsN++
  fpsT += dt
  if (fpsT > 0.5) {
    stats.textContent = `${Math.round(fpsN / fpsT)} fps · ${quality.ratio.toFixed(2)}x · ${renderer.info.render.calls} draws`
    fpsN = fpsT = 0
  }
  const m = `${manual ? 'flying · ' + Math.round(hero.velocity.length() / 5) * 5 + ' m/s' : 'tour'} · ${director.shot} cam`
  if (m !== modeText) mode.textContent = modeText = m
})
