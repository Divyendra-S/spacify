import * as THREE from 'three'
import { SKY_DIST, SUN_DIR, bakeSky, brightStars, sunSprite } from './sky'
import { aurelia as aureliaMesh, bakeAurelia, bakeVesk } from './bodies'
import { belt } from './asteroids'
import { dust } from './dust'
import { STYLES, Ship } from './ship'
import { Terrain } from './terrain/terrain'
import { Scatter } from './terrain/scatter'
import { Boulders } from './terrain/boulders'
import { detailTexture } from './render/detail'
import { Cistern } from './base/cistern'
import { Walker } from './people/walker'
import { loadSuitModel } from './people/suit'
import { CAST, castIndex } from './people/cast'
import { Magic } from './fx/magic'
import { Plume } from './fx/plume'
import { buildProps } from './story/props'
import { buildTown } from './city/town'
import { Homes } from './city/homes'
import { Play } from './city/play'
import { Fireworks } from './fx/fireworks'
import { Folk, loadFolk } from './city/folk'
import { Jobs } from './city/jobs'
import { gardenMap, meadowMap, reliefMap } from './city/garden'
import { buildMeadow } from './city/grass'
import { DOME, GATE, GATES, airUniforms } from './city/air'
import { GLINT_R, buildCinder, cinderSky, mouthMaterial } from './space/glint'
import { TOWN } from './base/layout'
import type { Box, Disc } from './base/cistern'
import { chooseSite, updateSystem } from './space/system'
import { clock } from './space/clock'
import { AURELIA, VESK } from './space/units'
import { renderer, root, scene } from './view'
import { Shadows, castAsOne, castShadows } from './render/shadows'

// Everything in the system, baked and built once at load (AGENTS.md: materials made now, compiled before the loading
// screen goes; things that show up later are here already, hidden).

export async function buildWorld(say: (s: string) => Promise<void>) {
  // (your figure's model is the one file loaded: start it now, while the rest is built; whoever you were last)
  const who = castIndex()
  const suitModel = loadSuitModel(CAST[who].url).catch(e => (console.error('the figure model failed to load:', e), null))
  const folkModels = loadFolk() // (the townsfolk's: city/folk.ts)
  updateSystem(clock.t)
  const S = SUN_DIR

  await say('Painting the sky…')
  const sky = bakeSky(renderer)
  scene.background = sky.texture
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromCubemap(sky.texture).texture
  scene.environmentIntensity = 0.8
  pmrem.dispose()
  // Orun, the outer planet: 62 million km out, a steady amber point (its old place in the sky as the backdrop giant
  // was physically impossible next to a separate planet, PLAN.md §3).
  const T = new THREE.Vector3().crossVectors(S, new THREE.Vector3(0, 1, 0)).normalize()
  const orunDir = new THREE.Vector3().copy(T).multiplyScalar(0.85).addScaledVector(S, -0.35).add(new THREE.Vector3(0, 0.28, 0)).normalize()
  const skyGroup = new THREE.Group() // camera-relative: the camera is always at the origin
  const stars = brightStars([{ dir: orunDir, color: new THREE.Color(9, 7, 4.5), size: 2.6 }])
  const sun = sunSprite()
  sun.position.copy(S).multiplyScalar(SKY_DIST)
  skyGroup.add(stars, sun)
  scene.add(skyGroup)

  await say('Raising continents…')
  const planet = aureliaMesh(bakeAurelia(renderer), AURELIA.radius)
  root.add(planet.group)

  await say('Cratering Vesk…')
  const veskBake = bakeVesk(renderer)
  const site = chooseSite()
  const detail = detailTexture()
  const terrain = new Terrain(renderer, { radius: VESK.radius, relief: VESK.relief, site }, veskBake, detail)
  scene.add(terrain.mesh)
  const scatter = new Scatter(terrain) // rocks on it, near the eye
  scene.add(scatter.mesh)

  await say('Scattering the Shoals…')
  const rocks = belt(new THREE.Vector3(), 1180e3, 1560e3, 2800)
  root.add(rocks.group)

  // AGENTS.md: these lights and no others, ever (adding one recompiles every material)
  const sunLight = new THREE.DirectionalLight(0xfff2e2, 3.2)
  sunLight.position.copy(S)
  const shine = new THREE.DirectionalLight(0x5a8cd0, 0) // light off Aurelia's day side
  const fill = new THREE.DirectionalLight(0x9fb4d8, 0.75) // from the camera: ships never go to pure silhouette
  const ambient = new THREE.AmbientLight(0x1a2238, 0.4)
  scene.add(sunLight, shine, fill, ambient)

  await say('Building the Cistern…')
  // Vesk's frame, and the base's frame inside it (x east, y up, z south)
  const veskGroup = new THREE.Group()
  root.add(veskGroup)
  const baseGroup = new THREE.Group()
  baseGroup.position.fromArray(site.origin)
  const e = new THREE.Vector3().fromArray(site.east), u = new THREE.Vector3().fromArray(site.up), s = new THREE.Vector3().fromArray(site.south)
  baseGroup.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(e, u, s))
  veskGroup.add(baseGroup)
  const cistern = new Cistern(detail)
  baseGroup.add(cistern.group)
  cistern.interior.visible = false
  // the ground under a base-frame point (base-frame y), for placing things at load
  const _g = new THREE.Vector3(), origin = baseGroup.position
  const groundY = (x: number, y: number, z: number) => {
    _g.set(x, y, z).applyQuaternion(baseGroup.quaternion).add(origin)
    _g.setLength(terrain.heightAt(_g.x, _g.y, _g.z))
    return _g.sub(origin).dot(u)
  }
  const props = buildProps(baseGroup, detail, cistern.lamps, groundY)

  await say('Lighting Vesk Station…')
  // the old town's frame: on its levelled ground, upright for the moon there (1° off the Cistern's)
  const o = new THREE.Vector3().fromArray(site.origin), rSite = o.length()
  const st = site.stamps.find(s => s.kind === 'flat' && s.x === TOWN.x)
  const tDir = o.clone().addScaledVector(e, TOWN.x).addScaledVector(s, TOWN.z).normalize()
  const tP = tDir.clone().multiplyScalar(rSite + (st && st.kind === 'flat' ? (st.h ?? 0) : 0)).sub(o)
  const townPos = new THREE.Vector3(tP.dot(e), tP.dot(u), tP.dot(s))
  const townQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(tDir.dot(e), tDir.dot(u), tDir.dot(s)))
  const town = buildTown(baseGroup, townPos, townQuat, detail, cistern.lamps)
  // (under the dome the ground's level and paved or grown over: its tiles needn't be finer than 2.6 m)
  terrain.flat = { dir: tDir.clone(), ang: (DOME.r - 6) / rSite, wall: (DOME.r + 1.5) / rSite, level: 11 }
  // (and from inside it, the ground outside shows only through the gates: their outer mouths, in Vesk's frame)
  terrain.windows = GATES.map(g => {
    const out = Math.abs(g.x) > Math.abs(g.z) ? new THREE.Vector3(Math.sign(g.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(g.z))
    const b = new THREE.Vector3(g.x, GATE.h / 2, g.z).addScaledVector(out, GATE.len / 2).applyQuaternion(townQuat).add(townPos)
    return { at: o.clone().addScaledVector(e, b.x).addScaledVector(u, b.y).addScaledVector(s, b.z), r: Math.hypot(GATE.half, GATE.h / 2) + 0.5 }
  })
  airUniforms.uMeadow.value = meadowMap()
  airUniforms.uRelief.value = reliefMap()
  airUniforms.uGarden.value = gardenMap({ houses: town.garden.houses, parks: town.garden.parks, lines: town.lines, pitch: town.garden.pitch })
  const meadow = buildMeadow(town.group) // (shown only under the dome: game.ts)
  meadow.visible = false
  // the houses' doors and rooms, the things to throw about, the pitch and the trampolines, the fireworks (the town's
  // frame; the walker's colliders in the Cistern's)
  const townUp = new THREE.Vector3(0, 1, 0).applyQuaternion(townQuat)
  const toBase = (p: THREE.Vector3) => p.applyQuaternion(townQuat).add(townPos)
  const pitch = town.garden.pitch!
  // eslint-disable-next-line prefer-const
  let play: Play
  const homes = new Homes(town.garden.houses.map(h => h.info), town.group, town.litWin, toBase, townUp, (s, i) => play.spawn(s, i), i => play.clearHouse(i), town.boxes)
  play = new Play(town.group, homes.material, town.ground, town.boxes, town.discs, homes, toBase, townUp, town.garden, { x0: pitch[0], z0: pitch[1], x1: pitch[2], z1: pitch[3] })
  const fireworks = new Fireworks(town.group, cistern.lamps)
  // the townsfolk, and the jobs some of them have for you
  const jobs = new Jobs(town.group, town.ground, play, fireworks, pitch, town.garden.houses)
  const folk = new Folk(town.group, await folkModels, jobs.givers.map(g => g.spec), town.ground, town.boxes, town.discs, town.lines)
  jobs.attach(folk)
  // your magic's light (fx/magic.ts), in the base's frame like you
  const magic = new Magic(baseGroup, cistern.lamps)
  magic.colours(CAST[who].aura, CAST[who].aura2)
  // its walls for walking, in the Cistern's frame (the 1° tilt is too small to matter to a box)
  const c = new THREE.Vector3()
  const townBoxes: Box[] = town.boxes.map(b => {
    c.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2).applyQuaternion(townQuat).add(townPos)
    const hx = (b.x1 - b.x0) / 2, hy = (b.y1 - b.y0) / 2, hz = (b.z1 - b.z0) / 2
    return { x0: c.x - hx, x1: c.x + hx, y0: c.y - hy, y1: c.y + hy, z0: c.z - hz, z1: c.z + hz, on: b.on }
  })
  const townDiscs: Disc[] = town.discs.map(d => {
    c.set(d.x, (d.y0 + d.y1) / 2, d.z).applyQuaternion(townQuat).add(townPos)
    const hy = (d.y1 - d.y0) / 2
    return { x: c.x, z: c.z, r: d.r, y0: c.y - hy, y1: c.y + hy }
  })
  townDiscs.push(...play.walkDiscs)
  const townPads = town.pads.map(p => p.clone().applyQuaternion(townQuat).add(townPos))
  // boulders round you, kept off the Cistern's apron and the town (the moon's centre, in the base's frame, for their up)
  const boulders = new Boulders(scatter, [[30, 20, 150], [townPos.x, townPos.z, 470]], origin.clone().negate().applyQuaternion(baseGroup.quaternion.clone().invert()))
  baseGroup.add(boulders.group)
  const walker = new Walker()
  const model = await suitModel
  if (model) walker.suit.dress(model, CAST[who])
  baseGroup.add(walker.suit.group)
  walker.suit.group.visible = false

  const ships = STYLES.map(st => new Ship(st))
  for (const sh of ships) {
    root.add(sh.group)
    for (const t of sh.trails) scene.add(t.mesh)
    sh.setGear(true) // compile the gear now
  }
  await say('Opening the Glint…')
  // the near mouth (its sky is Cinder's, turned and bent), and the far side, out past everything
  const farSky = cinderSky(renderer)
  const twist = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(1.9))
  const glint = new THREE.Mesh(new THREE.SphereGeometry(GLINT_R, 64, 32), mouthMaterial(farSky, twist, new THREE.Vector3(1, 0.85, 0.7)))
  root.add(glint)
  const cinder = buildCinder(sky.texture)
  root.add(cinder.group)

  const plume = new Plume()
  scene.add(plume.mesh)
  const motes = dust()
  scene.add(motes.lines)

  // the sun's shadows: what casts them (the ground does too), and the shadow pass's programs compiled now
  const shadows = new Shadows(S)
  shadows.addGround(terrain.depthMesh(), terrain.castFor)
  shadows.addGround(scatter.depth, scatter.castFor)
  shadows.addGround(town.trees.shadow, town.trees.castFor)
  castShadows(cistern.exterior)
  castShadows(town.group, m => m.userData.noShadow === true)
  castShadows(boulders.group)
  castShadows(props.group, m => m === props.gateMesh)
  castShadows(walker.suit.group)
  for (const sh of ships) castAsOne(sh.group)
  shadows.warm(renderer)

  return { shadows, scatter, boulders, glint, cinder, farSky, homeSky: sky.texture, planet, terrain, rocks, sky: { group: skyGroup, stars, sun }, lights: { sunLight, shine, fill, ambient }, veskGroup, baseGroup, site, cistern, props, town, townBoxes, townDiscs, townPads, townPos, townQuat, townUp, homes, play, fireworks, magic, who, folk, jobs, meadow, walker, ships, plume, motes, detail }
}

export type World = Awaited<ReturnType<typeof buildWorld>>
