import * as THREE from 'three'
import { bloom, camera, composer, finish, quality, renderer, root, scene } from '../view'
import { K, airUniforms } from '../city/air'
import { Lamps } from '../render/lamps'
import { Shadows, castShadows } from '../render/shadows'
import { Walker, type WalkInput, type WalkWorld } from '../people/walker'
import { Suit, loadSuitModel } from '../people/suit'
import { loadMoves } from '../people/moves'
import type { Cistern } from '../base/cistern'
import { Controls } from '../input'
import { Perf } from '../perf'
import { sound } from '../audio/sound'
import { type Person } from '../city/folk'
import { Fireworks, Sparks } from '../fx/fireworks'
import { SUN, dusk, isleUniforms } from './look'
import { BARGE, BRIDGES, FAR, FROST, GROVE, HALO, HAVEN, JETTY, LAKE, LAKE_W, OUTFLOW, POND, REGIONS, SCOPE, SKIES, SPOUT, SQUARES, STARS, STREAM, TENT, bakeMap, boxes, deckAt, discs, groundY, inIsle, mapAt, regionOf, useRegion, type Region } from './shape'
import type { Level } from '../people/walker'
import { Kit, S, buildLand, isleMaterial } from './land'
import { buildVillage } from './village'
import { buildFlora } from './flora'
import { REFLECT, buildWater } from './water'
import { buildSky } from './sky'
import { buildLife } from './life'
import { MOON, PLANET, nightPalette, nightUniforms, setMood, setNight } from './night'
import { ISLE_CAST as CAST, IsleFolk, isleCastIndex, loadIsleFolk, rememberIsle } from './folk'
import { buildRain } from './rain'
import { makeAtlas } from './atlas'
import { Spells } from './spells'
import { Watch } from './watch'
import { Combat, MAGIC, WEAPONS } from './combat'
import { Missions } from './missions'
import { Heist } from './heist'
import type { Topic } from './talk'

// The Isles (AGENTS.md "The Isles"): `?isles` in the URL. A village on a rock afloat over a sea of cloud, an hour
// before sunset, to walk round as one of the five figures (or fly: F). Its own small loop, on the game's renderer and
// frame (view.ts): the camera stays at the origin and `root` moves, as everywhere else.

const $ = (id: string) => document.getElementById(id)!
const G = 7 // m/s²: a little lighter than home, for long, easy jumps
const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const FW_SPOTS = [GROVE, STARS, ...FAR.slice(1, 6), SKIES[1]]

export async function startIsles(say: (s: string) => Promise<void>) {
  const folkModels = loadIsleFolk() // (about 12 MB: start it first)
  // how everyone moves: motion-captured clips (people/moves.ts); without them, the gait drawn in code
  const moves = loadMoves(new URL('./people/moves.bin', import.meta.url).href).catch(e => (console.error('the clips failed to load:', e), null))
  dusk()
  nightPalette(renderer)
  await say('Raising the isles…')
  for (const r of REGIONS) bakeMap(r)
  useRegion(REGIONS[0])
  const solid = isleMaterial(), both = isleMaterial(THREE.DoubleSide)
  const land = buildLand(solid)
  await say('Building the village…')
  const v = buildVillage()
  // (each region's own meshes: the village's first)
  const villages = v.kits.map(k => k.mesh(solid)), cloths = v.cloths.map(k => k.mesh(both))
  const village = villages[0], cloth = cloths[0], sails = v.sails.mesh(both), boat = v.boat.mesh(both)
  const orrery = v.orrery.map(k => k.mesh(both))
  const ship = v.ship.mesh(both)
  ship.matrixAutoUpdate = false
  await say('Sowing the meadow…')
  const flora = buildFlora(v)
  const water = buildWater()
  const sky = buildSky(v.beacon)
  const life = buildLife(v.glows, [v.fireAt, ...v.fires])
  const rain = buildRain()
  const lands = land.regions
  root.add(land.far, ...lands.map(r => r.near), ...villages, ...cloths, sails, boat, ship, ...orrery, flora.group, water.pond, water.lake, water.falls, sky.sea, sky.cloud, sky.beams, sky.sweep, life.group)
  scene.add(sky.dome, rain)
  for (const m of [...lands.map(r => r.near), ...villages, ...cloths, sails, boat, ship]) castShadows(m)
  // (what the mirror sees: by the pond, the village; by Mirrormere, its own; swapped as you cross over)
  const pondSees = [village, cloth, boat], lakeSees = [villages[3], cloths[3], land.regions[3].near]
  for (const m of [...pondSees, land.far, flora.leaves, water.falls.children[0]]) m.layers.enable(REFLECT)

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
  // the fires' light, flickering
  let flick = 1
  const fires = [v.fireAt, ...v.fires]
  for (const f of fires) lamps.add(root, f.clone().setY(f.y + 0.8), new THREE.Color(1.0, 0.5, 0.2), 2.4, 12, () => flick)
  const shadows = new Shadows(SUN)
  shadows.warm(renderer)
  // the fire's embers, and fireworks over the lake at night (fx/fireworks.ts: the town's)
  const embers = new Sparks(root, 1024)
  const mist = new Sparks(root, 2048) // (the spray and mist off Mirrormere's falls, its spout, a splash; not mirrored: dim and additive, it'd read as dark)
  const fireworks = new Fireworks(root, lamps)
  embers.points.layers.enable(REFLECT)
  fireworks.sparks.points.layers.enable(REFLECT)

  // ---- the people
  await say('Waking the village…')
  Suit.moves = await moves
  const folk = new IsleFolk(root, await folkModels)
  for (const p of folk.people) p.suit.mesh?.layers.enable(REFLECT)

  // ---- you
  await say('Waking up…')
  const walker = new Walker()
  // (you under a group scaled by how big you are: the giant and the pixie, spells.ts)
  const scaler = new THREE.Group()
  root.add(scaler)
  scaler.add(walker.suit.group)
  let who = isleCastIndex()
  const dress = async (i: number) => {
    const model = await loadSuitModel(CAST[i].url).catch(e => (console.error('the figure model failed to load:', e), null))
    if (!model) return
    walker.suit.dress(model, CAST[i])
    walker.suit.mesh?.layers.enable(REFLECT)
    ;(walker.suit.material.uniforms.uDust.value as THREE.Color).setRGB(0.24, 0.3, 0.14) // (grass on the boots, not dust)
    folk.you = CAST[i].id
  }
  await dress(who)
  // (where you come in: the start of a region's way in)
  const goTo = (r: Region) => walker.place(new THREE.Vector3(r.spawn.x, groundY(r.spawn.x, 0, r.spawn.z) + 0.05, r.spawn.z), r.spawn.yaw)
  const start = () => goTo(regionOf(walker.pos.x, walker.pos.z))
  goTo(REGIONS[0])
  const nowhere = { walls: [], discs: [], floors: [], holes: [] } as unknown as Cistern
  const walkWorld: WalkWorld = { g: G, groundY, cistern: nowhere, extra: [], boxes, more: discs, rocks: { discs: [], count: 0 }, pressurised: false, levels: v.levels, rings: v.rings, ceils: v.ceils, jump: 4.6, climb: true }
  const walkInput: WalkInput = { fwd: 0, right: 0, fast: false, slow: false, jump: false, hold: false, look: new THREE.Vector2() }
  // your magic (spells.ts): the bar of spells, a click casts; Q blinks, X slams
  const spells = new Spells(root, lamps, solid, walker, walkWorld, folk, water.level, (x, z, s) => water.ripple(x, z, s, now))
  spells.magic.colours(CAST[who].aura, CAST[who].aura2)
  walker.onSlam = v => spells.slammed(Math.min(1, v / 24))
  spells.say('<b>1–6</b> picks what you fight with (<b>6</b>: magic, its spells on the wheel) · <b>J</b> the journal', 8)

  // ---- warm every program against the frame's own target (AGENTS.md: nothing compiles after load), then one frame:
  // what's hidden until it's needed is shown for it (three compiles only what's visible)
  await say('Warming up the shaders…')
  const camWorld = new THREE.Vector3(), camQuat = new THREE.Quaternion()
  let held: THREE.Vector3[] | null = null // (isles.view(from, at): the camera held there, for a look at something)
  walker.update(walkInput, 1 / 60, walkWorld)
  walker.camera(camWorld, camQuat)
  root.position.copy(camWorld).negate()
  camera.quaternion.copy(camQuat)
  const later = [koi, rod, line, float, rain, embers.points, mist.points, fireworks.sparks.points]
  for (const m of later) m.visible = true
  folk.warm(true)
  spells.warm(true)
  scene.updateMatrixWorld()
  renderer.setRenderTarget(composer.readBuffer)
  await renderer.compileAsync(scene, camera)
  renderer.setRenderTarget(null)
  // (and every region's map and meshes go to the GPU now, not the first time you travel there)
  for (const r of REGIONS) renderer.initTexture(r.tex!)
  const everywhere = [...lands.map(l => l.near), ...villages, ...cloths, ship, water.lake]
  for (const m of everywhere) (m.visible = true), (m.frustumCulled = false)
  composer.render(0)
  for (const m of everywhere) m.frustumCulled = true
  for (const m of later) m.visible = false
  folk.warm(false)
  spells.warm(false)

  // ---- the page
  $('loadtext').textContent = ''
  // each region a world of its own (AGENTS.md "The Isles"): only the one you're in is drawn (its meshes shown, and the
  // draws they share told by uHere), under its own day (night.ts' setMood); between them, a wall of cloud
  let here = REGIONS[0]
  const own: THREE.Object3D[][] = REGIONS.map((r, i) => [lands.find(l => l.region === r)!.near, villages[i], cloths[i]])
  own[0].push(sails, boat, ...orrery, water.pond, sky.sweep, sky.beams)
  own[3].push(water.lake)
  own.forEach((ms, k) => ms.forEach(m => (m.visible = k === 0)))
  const DAYS = ['an hour before sunset', 'a cold clear morning', 'a bright afternoon', 'noon on the lagoon']
  const HELLO = ['the village above the clouds', 'snow, a lodge round its fire and a hot spring, under the peak', 'a harbour town of airships', 'a lagoon of houseboats under the falls']
  const veil = $('veil')
  let veilK = 0
  const hour = () => (rainTo ? 'a shower' : nightK > 0.75 ? 'a clear night' : nightK > 0.2 ? 'sunset' : DAYS[REGIONS.indexOf(here)])
  let titleWas = ''
  const titled = () => {
    const t = hour()
    if (t + here.id !== titleWas) (titleWas = t + here.id), ($('title').innerHTML = `<b>${here.name.toUpperCase()}</b><span>the isles · ${t}</span>`)
  }
  // day and night (N), a shower (R), the hours going by (T): buttons, top right
  let nightTo = 0, nightK = 0, rainTo = 0, rainK = 0, rainT = 0, bow = 0, cycle = false, cycleT = 0
  const light = () => (setNight(cycle ? nightK : nightK * nightK * (3 - 2 * nightK), rainK), shadows.aim())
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
  $('help').innerHTML = `<div>${kbd('W A S D')}walk &nbsp;${kbd('⇧')}run, climb &nbsp;${kbd('Space')}jump &nbsp;${kbd('C')}carefully &nbsp;${kbd('F')}fly &nbsp;${kbd('E')}talk, take, search &nbsp;${kbd('J')}journal &nbsp;${kbd('M')}map</div><div>${kbd('1')}–${kbd('6')} or the wheel: fists, blade, sword, knives, smoke, magic &nbsp;click: strike &nbsp;right-click: counter (white) · kick &nbsp;${kbd('Space')} in a fight: jump back (orange) &nbsp;${kbd('Z')}sense &nbsp;${kbd('Q')}blink &nbsp;${kbd('X')}slam</div><div>${kbd('Tab')}someone else &nbsp;${kbd('V')}first / third person &nbsp;${kbd('N')}night &nbsp;${kbd('R')}rain &nbsp;${kbd('T')}time passes &nbsp;${kbd('K')}sound &nbsp;${kbd('H')}hide this &nbsp;${kbd('P')}performance &nbsp;${kbd('Esc')}free the mouse</div>`
  $('loading').classList.add('gone')
  const pause = $('pause')
  const controls = new Controls(renderer.domElement)
  controls.onLock = locked => pause.classList.toggle('off', locked)
  pause.addEventListener('click', () => controls.lock())
  renderer.domElement.addEventListener('click', () => {
    if (controls.locked && !scope.on && !talkWith && !combat.click(walker)) spells.cast()
    controls.lock()
  })
  // (a right-click: a counter as a blow comes, else a kick: combat.ts)
  renderer.domElement.addEventListener('mousedown', e => e.button === 2 && controls.locked && !talkWith && combat.rclick(walker))
  renderer.domElement.addEventListener('contextmenu', e => e.preventDefault())
  // (the wheel: what you carry; with magic out, which spell)
  addEventListener('wheel', e => controls.locked && !scope.on && (combat.weapon === MAGIC ? spells.pick(spells.sel + Math.sign(e.deltaY)) : combat.pick((combat.weapon + Math.sign(e.deltaY) + WEAPONS.length) % WEAPONS.length)))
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
    if (SQUARES.some(q => Math.hypot(p.x - q.x, p.z - q.z) < q.r) || mapAt(p.x, p.z, _map)[1] > 0.6) return 2
    return 0
  }
  const _map = [0, 0, 0, 0]
  walker.onStep = st => sound.footstep(stepKind(), st)
  let landV = 0 // how fast you came down, this frame
  walker.onLand = v => (sound.land(v * 0.5), (landV = v), spells.landed(v))
  // a long fall hurts and a longer one kills (you wake where you came in), unless you go on into a roll (⇧) or come
  // down in deep water; you heal after a few seconds. Hurt, the screen's edge reddens.
  const hurt = $('hurt')
  let hp = 100, hurtK = 0, hurtShown = 0, calmT = 0, flewT = 0
  const hurtBy = (n: number, why: string) => {
    hp -= n
    calmT = 3
    hurtK = Math.min(1, 0.4 + n / 70)
    spells.magic.shake = Math.max(spells.magic.shake, 0.2 + n / 200)
    if (hp > 0) return
    hp = 100
    hurtK = 0
    heist.lose()
    start()
    watch.reset()
    flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1600, easing: 'ease-out' })
    tell(why)
  }
  // the watch: its guards see you, come to look, chase (watch.ts); the fights, yours and theirs (combat.ts)
  const watch = new Watch(folk, v.rings, boxes)
  spells.onCast = i => watch.uproar(i)
  // (swords: the guards', and yours in a fight)
  const sword = new Kit()
  sword.add(new THREE.BoxGeometry(0.045, 0.72, 0.01), new THREE.Matrix4().makeTranslation(0, 0.48, 0), S.iron, 0xd8dce2)
  sword.add(new THREE.BoxGeometry(0.2, 0.028, 0.04), new THREE.Matrix4().makeTranslation(0, 0.11, 0), S.iron, 0x8a6a34)
  sword.add(new THREE.CylinderGeometry(0.017, 0.017, 0.2, 6), null, S.wood, 0x3a2618)
  sword.add(new THREE.SphereGeometry(0.026, 6, 4), new THREE.Matrix4().makeTranslation(0, -0.11, 0), S.iron, 0x8a6a34)
  const swordGeo = sword.mesh(solid).geometry
  // (the wrist blade, short; a throwing knife)
  const blade = new Kit()
  blade.add(new THREE.BoxGeometry(0.028, 0.26, 0.008), new THREE.Matrix4().makeTranslation(0, 0.16, 0), S.iron, 0xe4e8ee)
  blade.add(new THREE.BoxGeometry(0.05, 0.05, 0.035), null, S.iron, 0x4a4038)
  const bladeGeo = blade.mesh(solid).geometry
  const knife = new Kit()
  knife.add(new THREE.BoxGeometry(0.03, 0.01, 0.2), new THREE.Matrix4().makeTranslation(0, 0, -0.1), S.iron, 0xe4e8ee)
  knife.add(new THREE.BoxGeometry(0.022, 0.022, 0.1), new THREE.Matrix4().makeTranslation(0, 0, 0.05), S.wood, 0x3a2618)
  const combat = new Combat(folk, watch, spells.magic.sparks, spells.magic, root, knife.mesh(solid))
  watch.combat = combat
  combat.arm(() => new THREE.Mesh(swordGeo, solid), () => new THREE.Mesh(bladeGeo, solid))
  combat.onHurt = n => hurtBy(n, 'You were beaten. Fight with your back to a wall, counter the white flashes, and jump back from the orange.')
  combat.onTip = s => spells.say(s, 8)
  combat.onPick = w => document.body.classList.toggle('magic', w === MAGIC)
  document.body.classList.toggle('magic', combat.weapon === MAGIC)
  // the heists: Haven's key and shard, purses, the village built up with them; Frostpeak's and Mirrormere's shards
  // behind their wards and champions; the stone made whole (heist.ts)
  const heist = new Heist(folk, watch, boxes, solid)
  heist.onSay = (s, t) => spells.say(s, t)
  heist.onWhole = () => {
    for (let k = 0; k < 6; k++) fireworks.launch((Math.random() - 0.5) * 40, 2, (Math.random() - 0.5) * 40)
    fireworks.salute(0, 2, 2)
  }
  combat.onLoot = n => ((heist.carried += n), spells.say(`${n} coins (banked when you're home)`, 3))
  // what to do: the opening card, Dorran's lessons and contracts, the marker, the journal (missions.ts)
  const missions = new Missions(heist, combat, folk, (s, t) => spells.say(s, t))
  own[0].push(heist.home)
  for (const id of ['haven', 'frost', 'lake'] as const) own[REGIONS.findIndex(r => r.id === id)].push(heist[id])
  for (const g of [heist.home, heist.haven, heist.frost, heist.lake]) root.add(g), castShadows(g)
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

  // ---- the people talk: a line over the speaker's head (a few at once: they talk to each other)
  const bubbles = Array.from({ length: 4 }, () => {
    const el = document.createElement('div')
    el.className = 'hud bubble'
    document.body.appendChild(el)
    return { el, by: null as Person | null, t: 0, on: false, x: -1, y: -1 }
  })
  folk.onSay = (p, s) => {
    const b = bubbles.find(b => b.by === p) ?? bubbles.reduce((a, b) => (b.t < a.t ? b : a))
    b.by = p
    b.t = 2.4 + s.length * 0.05
    b.el.innerHTML = `<b>${p.name}</b>${s}`
  }
  // and E opens a talk with one: who they are, what they say; replies to pick (1–5), or type your own
  const talk = document.createElement('div')
  talk.id = 'talk'
  talk.className = 'hud'
  talk.innerHTML = '<b></b><span></span><i></i><p></p><div class="tk-opts"></div><input maxlength="140" placeholder="Type to say something, Enter to say it · E or Esc to leave">'
  document.body.appendChild(talk)
  const [tkName, tkRole, tkYou, tkLine, tkOpts] = [...talk.children] as HTMLElement[], tkIn = talk.querySelector('input')!
  const REPLIES: [Topic, string][] = [['who', 'Who are you?'], ['job', 'What do you do?'], ['around', "What's there to see?"], ['news', 'Any news?'], ['bye', 'Goodbye']]
  let talkWith: Person | null = null
  const closeTalk = () => {
    talkWith = null
    folk.talkTo(null)
    talk.classList.remove('on')
    tkIn.blur()
  }
  const reply = (q: string, said = '') => {
    if (!talkWith) return
    const a = folk.answer(talkWith, q)
    tkYou.textContent = said && `You: ${said}`
    tkLine.textContent = a.line
    if (a.bye) setTimeout(() => talkWith && closeTalk(), 1400)
  }
  const openTalk = (p: Person) => {
    talkWith = p
    folk.talkTo(p)
    tkName.textContent = p.name
    tkRole.textContent = folk.role(p)
    reply('hello')
    tkIn.value = ''
    talk.classList.add('on')
    document.exitPointerLock?.()
  }
  REPLIES.forEach(([t, s], i) => {
    const b = document.createElement('button')
    b.className = 'isbtn'
    b.innerHTML = `${s}<kbd>${i + 1}</kbd>`
    b.addEventListener('click', () => reply(t, s))
    tkOpts.appendChild(b)
  })
  tkIn.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Escape') closeTalk()
    if (e.key === 'Enter' && tkIn.value.trim()) reply(tkIn.value, tkIn.value.trim()), (tkIn.value = '')
  })

  const flash = $('flash')
  spells.onFlash = k => flash.animate([{ opacity: k }, { opacity: 0 }], { duration: 350, easing: 'ease-out' })
  // ---- the map, and travel: to a stop, out of the boat and off the telescope, the screen flashing
  const atlas = makeAtlas(s => {
    if (heist.carrying && watch.chased) return tell('Not while the watch is after you: lose them first.')
    if (rowing.aboard) rowing.aboard = false
    if (scope.on) scopeKey()
    if (walker.flying) walker.toggleFly()
    walker.place(new THREE.Vector3(s.x, groundY(s.x, 0, s.z) + 0.05, s.z), s.yaw)
    flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1400, easing: 'ease-out' })
  })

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
    // (the opening card: Enter, Space or Esc begins)
    if (missions.cardOpen) {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape' || e.code === 'KeyE') missions.closeCard()
      return
    }
    if (e.code === 'KeyJ' || (e.code === 'Escape' && missions.journalOpen)) return missions.toggleJournal()
    // (talking: E or Esc leaves, 1–5 reply, a letter starts typing)
    if (talkWith) {
      if (e.code === 'KeyE' || e.code === 'Escape') closeTalk()
      else if (/^Digit[1-5]$/.test(e.code)) reply(...REPLIES[+e.code[5] - 1])
      else if (/^Key[A-Z]$/.test(e.code)) tkIn.focus()
      return
    }
    if (e.code === 'KeyE') {
      if (scope.on) scopeKey()
      else if (rowing.aboard || nearBoat()) boatKey()
      else if (nearScope()) scopeKey()
      else if (!combat.loot(walker) && !missions.use(walker) && !heist.use(walker)) {
        const p = !combat.fighting && folk.nearest(walker.pos, fwdFlat.set(-Math.sin(walker.camYaw), 0, -Math.cos(walker.camYaw)))
        if (p) openTalk(p)
      }
    }
    if (e.code === 'KeyQ' && !scope.on) fish.state || canFish() ? fishKey() : spells.blink()
    if (e.code === 'KeyX' && !scope.on) spells.slam()
    if (e.code === 'KeyZ') watch.sense()
    if (e.code === 'Space' && (e.repeat || !combat.dodge(walker))) walkInput.jump = true
    if (e.code === 'KeyF' && !scope.on) walker.toggleFly()
    if (e.code === 'KeyV') walker.toggleView()
    if (e.code === 'KeyH') document.body.classList.toggle('clean')
    if (e.code === 'KeyP') document.body.classList.toggle('perf')
    if (e.code === 'KeyK') sound.toggleMute()
    if (e.code === 'KeyM') atlas.toggle()
    if (atlas.open && /^Digit[0-9]$/.test(e.code)) atlas.go((Number(e.code[5]) + 9) % 10)
    else if (/^Digit[1-6]$/.test(e.code)) combat.pick(Number(e.code[5]) - 1)
    if (e.code === 'KeyN' || e.code === 'KeyR' || e.code === 'KeyT') act(e.code)
    if (scope.on && (e.code === 'KeyA' || e.code === 'KeyD') && nightK > 0.6) (scope.target = 1 - scope.target), (scope.yaw = scope.pitch = 0)
    if (e.code === 'Tab' && !busy) {
      busy = true
      who = (who + 1) % CAST.length
      rememberIsle(who)
      dress(who).finally(() => ((busy = false), spells.magic.colours(CAST[who].aura, CAST[who].aura2)))
    }
  })
  const perf = new Perf(renderer)
  Object.assign(window, { renderer, scene, walker, perf, quality, spells, isles: { land, village, flora, water, lake: water.lake, sky, life, lamps, groundY, folk, watch, heist, combat, missions, fireworks, toggleNight: () => act('KeyN'), rain: () => act('KeyR'), cycle: () => act('KeyT'), scope: () => scopeKey(), fish: () => fishKey(), hour: (h: number) => ((cycle = false), (nightTo = nightK = h), labels()), view: (from?: number[], at?: number[]) => void (held = from && at ? [new THREE.Vector3(...from), new THREE.Vector3(...at)] : null) } })

  // ---- the frame
  const look = { x: 0, y: 0 }
  const view = new THREE.Frustum(), _m = new THREE.Matrix4(), fwd = new THREE.Vector3(), _s = new THREE.Vector2()
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3()
  const UP = new THREE.Vector3(0, 1, 0), _zero = new THREE.Vector3()
  const EMBER = new THREE.Color(1.0, 0.42, 0.1), STEAM = new THREE.Color(0.9, 0.93, 1.0), SPRAY = new THREE.Color(0.75, 0.9, 1.0)
  let promptOn = '', towerEye = false, fov = camera.fov
  const spout = { on: false, t: 0, T: 0, vy: 0, p0: new THREE.Vector3(), p1: new THREE.Vector3() }
  const feet = (water.lake.material as THREE.ShaderMaterial).uniforms.uFoot.value as THREE.Vector4[]
  const BAND_BARGE = { x: BARGE.x0 + 3, z: BARGE.z1 - 3 }
  const TEMPLE = FAR.find(s => s.ruin === 'temple')!
  let gateSide = 0
  let startedAt = performance.now() / 1000
  const FROST_C = REGIONS[1]
  // the airship that goes round the regions: a loop through the three, high over the clouds
  const route = new THREE.CatmullRomCurve3([[120, 110, 160], [HAVEN.x - 100, 100, HAVEN.z - 150], [HAVEN.x + 180, 110, HAVEN.z + 20], [HAVEN.x + 20, 120, HAVEN.z + 200], [250, 140, 520], [-350, 130, 300], [FROST.x - 100, 150, FROST.z + 260], [FROST.x - 230, 170, FROST.z - 60], [FROST.x + 20, 180, FROST.z - 260], [-150, 140, -300]].map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal')
  const routeLen = route.getLength(), _tan = new THREE.Vector3()
  let last = 0, wtime = 0, frames = 0, ripT = 0, wasIn = false, wasGrounded = true, fpsT = 0, fpsN = 0, emberN = 0, fwT = 6, leapT = 6, lastSky = -1
  const leap = { on: false, i: 0, t: 0, x: 0, z: 0, h: 0 }
  renderer.setAnimationLoop(t => {
    // at most 60 frames a second (a 120 Hz screen would draw twice as often for nothing)
    if (last && t - last < 10) return
    if (last) quality.tick(t - last), perf.frame(t - last)
    if (++frames === 90) perf.arm()
    const real = last ? Math.min((t - last) / 1000, 0.05) : 1 / 60
    // (a blow landing holds the world a few hundredths of a second; a kill slows it: combat.ts)
    const dt = real * combat.timeScale(real)
    last = t
    const time = t / 1000
    // the world's clock: it stands while time is stopped (spells.ts' Time Stop); yours, `time` and `dt`, doesn't
    const wdt = spells.still > 0 ? 0 : dt
    wtime += wdt
    now = wtime

    // you
    const k = (c: string) => controls.down(c)
    walkInput.fwd = k('KeyW') - k('KeyS') + k('ArrowUp') - k('ArrowDown')
    walkInput.right = k('KeyD') - k('KeyA') + k('ArrowRight') - k('ArrowLeft')
    walkInput.fast = controls.shift
    walkInput.hold = k('Space') > 0
    walkInput.slow = k('KeyC') > 0
    controls.take(look)
    if (talkWith) {
      // (in a talk you stand still; walk off, or they're carried off, and it ends)
      walkInput.fwd = walkInput.right = 0
      walkInput.jump = walkInput.hold = false
      if (Math.hypot(talkWith.pos.x - walker.pos.x, talkWith.pos.z - walker.pos.z) > 5) closeTalk()
    }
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
      if (Math.abs(rowing.v) > 0.35 && (ripT -= dt) < 0) (ripT = 0.28), water.ripple(rowing.x - Math.cos(rowing.h) * 1.4, rowing.z - Math.sin(rowing.h) * 1.4, 0.6, wtime)
    }
    deck.cx = rowing.x
    deck.cz = rowing.z
    walker.update(walkInput, dt, walkWorld)
    scaler.scale.setScalar(walker.size)
    if (rowing.aboard && Math.hypot(walker.pos.x - rowing.x, walker.pos.z - rowing.z) > 1.6) rowing.aboard = false // (jumped out)
    spells.update(dt, camWorld, fwd)
    // in the lighthouse, you see through your own eyes (the camera's arm has no room)
    const tw = v.tower, inTower = Math.hypot(walker.pos.x - tw.x, walker.pos.z - tw.z) < 2.2 && walker.pos.y > tw.y - 0.5 && walker.pos.y < tw.y + 13.1
    if (inTower && !walker.firstPerson) (walker.firstPerson = true), (towerEye = true)
    else if (!inTower && towerEye) (walker.firstPerson = false), (towerEye = false)
    // off the edge and into the clouds: back where you came in
    if (walker.pos.y < -70) {
      heist.lose()
      start()
      flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1600, easing: 'ease-out' })
    }
    // Mirrormere's spout: step in and it throws you up onto the isle over it (a set arc: up, over, down onto its top)
    const p = walker.pos
    if (!spout.on && !walker.flying && Math.hypot(p.x - SPOUT.x, p.z - SPOUT.z) < 2.2 && p.y < LAKE_W + 1.5) {
      const s = SPOUT.to, a = Math.atan2(SPOUT.z - s.z, SPOUT.x - s.x), tx = s.x + Math.cos(a) * s.r * 0.3, tz = s.z + Math.sin(a) * s.r * 0.3
      spout.p0.copy(p)
      spout.p1.set(tx, groundY(tx, 999, tz), tz)
      spout.vy = Math.sqrt(2 * G * (spout.p1.y + 7 - p.y))
      spout.T = spout.vy / G + Math.sqrt(14 / G)
      spout.t = 0
      spout.on = true
      sound.whoosh(1)
      sound.splash(0.9)
      water.ripple(p.x, p.z, 1.5, wtime)
    }
    if (spout.on) {
      const k = Math.min((spout.t += dt), spout.T), f = k / spout.T
      p.set(spout.p0.x + (spout.p1.x - spout.p0.x) * f, spout.p0.y + spout.vy * k - 0.5 * G * k * k, spout.p0.z + (spout.p1.z - spout.p0.z) * f)
      walker.vel.set((spout.p1.x - spout.p0.x) / spout.T, spout.vy - G * k, (spout.p1.z - spout.p0.z) / spout.T)
      if (k >= spout.T || walker.flying) spout.on = false
      if (spout.t < 1.2) for (let i = 0; i < 3; i++) mist.spark(p.x + (Math.random() - 0.5) * 0.8, p.y - 0.5, p.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.5, -2 - Math.random() * 3, (Math.random() - 0.5) * 1.5, 1.2, 0.06 + Math.random() * 0.05, 1, SPRAY, 0.9)
    }
    // wading: rings round your feet as you go, and a splash as you land in it (a big one, from high up)
    const level = inIsle(LAKE, p.x, p.z) ? LAKE_W : water.level, deep = level - groundY(p.x, p.y, p.z)
    const inWater = deep > 0.03 && p.y < level + 0.15 && (level === LAKE_W || Math.hypot(p.x - POND.x, p.z - POND.z) < POND.r + 3 + Math.hypot(STREAM.x1 - POND.x, STREAM.z1 - POND.z))
    flewT = walker.flying ? 0.5 : flewT - dt
    const fell = landV / Math.sqrt(walker.size), hit = flewT > 0 || deep > 1.2 ? 0 : Math.max(0, fell - (walker.rolling ? 13.5 : 11)) * 25
    if (hit > 0) hurtBy(hit, 'That fall was too far. Keep going as you land and you roll out of it, or come down in deep water.')
    if ((calmT -= dt) < 0 && !combat.fighting) hp = Math.min(100, hp + 12 * dt)
    hurtK *= Math.exp(-dt * 1.2)
    const hk = Math.max(hurtK, (1 - hp / 100) * 0.75)
    if (Math.abs(hk - hurtShown) > 0.01 || (hk < 0.01 && hurtShown > 0)) hurt.style.opacity = (hurtShown = hk < 0.01 ? 0 : hk).toFixed(2)
    const speed = Math.hypot(walker.vel.x, walker.vel.z)
    if (inWater && ((!wasGrounded && walker.grounded) || !wasIn)) {
      const big = Math.min(1, landV / 18)
      water.ripple(p.x, p.z, 1.3 + big * 1.5, wtime)
      sound.splash(0.55 + big * 0.45)
      for (let i = 0; i < 40 * big; i++) {
        const a = Math.random() * 6.283, h = 1 + Math.random() * 3 * big
        mist.spark(p.x, level + 0.1, p.z, Math.cos(a) * h, 3 + Math.random() * 8 * big, Math.sin(a) * h, 1.0 + Math.random() * 0.6, 0.05 + Math.random() * 0.06, 1, SPRAY, 1)
      }
      landV = 0
    } else if (inWater && speed > 0.4 && (ripT -= dt) < 0) (ripT = 0.32), water.ripple(p.x, p.z, 0.75, wtime)
    wasIn = inWater
    wasGrounded = walker.grounded
    landV = 0

    // the hours: day and night, the shower and the rainbow after it
    if (cycle) {
      // (a day in four minutes: the evening, sunset, a night, then back up through the dusk to the evening)
      cycleT = (cycleT + wdt / 240) % 1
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
    if (skyKey !== lastSky) (lastSky = skyKey), light()
    titled()
    const night = nightUniforms.uNight.value

    // the camera: it stays at the origin, the world moves
    scope.k += ((scope.on ? 1 : 0) - scope.k) * Math.min(1, dt * 6)
    if (held) camWorld.copy(held[0]), camQuat.setFromRotationMatrix(_m.lookAt(held[0], held[1], _u.set(0, 1, 0)))
    else walker.camera(camWorld, camQuat, dt)
    if (spells.magic.shake > 0) camWorld.add(_u.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(spells.magic.shake * 2))
    // (your edges glow in your magic's colour as you fly or cast)
    ;(walker.suit.material.uniforms.uAura.value as THREE.Color).copy(spells.magic.aura).multiplyScalar((0.12 * (walker.flying ? 1 : 0) + 0.3 * walker.aim) * K * 0.7)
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
    const wantFov = scope.on ? (scope.target ? 8 : 15) : 62 + combat.fov
    if (fov !== wantFov) {
      fov += (wantFov - fov) * Math.min(1, dt * 5)
      if (Math.abs(fov - wantFov) < 0.02) fov = wantFov
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    scopeEl.style.opacity = String(scope.k > 0.02 ? Math.min(1, scope.k * 1.4) : 0)
    root.position.copy(camWorld).negate()
    // (the eye's region's map is the one read; each region's ground fine near, coarse from afar)
    const reg = regionOf(camWorld.x, camWorld.z)
    if (reg !== here) {
      here = reg
      const i = REGIONS.indexOf(reg)
      useRegion(reg)
      isleUniforms.uHere.value = i
      own.forEach((ms, k) => ms.forEach(m => (m.visible = k === i)))
      setMood(i)
      light()
      spells.say(`<b>${reg.name}</b> ${HELLO[i]}`, 4)
      for (const m of pondSees) m.layers[reg.id === 'lake' ? 'disable' : 'enable'](REFLECT)
      for (const m of lakeSees) m.layers[reg.id === 'lake' ? 'enable' : 'disable'](REFLECT)
    }
    // (the wall of cloud: the air thickens as you come up to it, and in it the view goes white; the next region is
    // swapped in there, unseen)
    {
      let d1 = Infinity, d2 = Infinity, a = here, b = here
      for (const r of REGIONS) {
        const d = Math.hypot(camWorld.x - r.x, camWorld.z - r.z)
        if (d < d1) (d2 = d1), (b = a), (d1 = d), (a = r)
        else if (d < d2) (d2 = d), (b = r)
      }
      const edge = (d2 * d2 - d1 * d1) / (2 * Math.hypot(a.x - b.x, a.z - b.z)), k = 1 - ss(3, 26, edge)
      if (Math.abs(k - veilK) > 0.004 || (k === 0) !== (veilK === 0)) (veilK = k), (veil.style.opacity = k.toFixed(3))
      airUniforms.uAirK.value = 0.0011 + 0.02 * (1 - ss(3, 90, edge)) ** 2
    }
    // the old temple's gate: walk through it and it takes you to one of the map's stops (never back to itself)
    {
      const side = walker.pos.z - TEMPLE.z
      if (Math.abs(walker.pos.x - TEMPLE.x) < 3 && Math.abs(side) < 1.2 && walker.pos.y < TEMPLE.y + 6) {
        if (gateSide && Math.sign(side) !== Math.sign(gateSide)) sound.blink(), atlas.go(Math.floor(Math.random() * 9))
        gateSide = side
      } else gateSide = 0
    }
    atlas.where.x = walker.pos.x
    atlas.where.z = walker.pos.z
    atlas.where.yaw = walker.camYaw
    camera.position.set(0, 0, 0)
    camera.quaternion.copy(camQuat)
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
    view.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)

    // the light, the air, what moves
    const u = airUniforms
    u.uNow.value = wtime
    u.uEye.value.copy(camWorld)
    u.uPush.value.set(p.x, p.z, 1.0, walker.grounded ? 1.2 : 0)
    // the mill's sails and the lighthouse's lamp, going round
    sails.matrix.compose(v.hub, _q.setFromEuler(_e.set(0, v.hubYaw, -wtime * 0.35, 'YXZ')), one)
    sky.sweep.rotation.y = -wtime * 0.45
    // the boat on the water, rocking; the armillary sphere's rings, turning
    boat.matrix.compose(_v.set(rowing.x, BOAT_Y + Math.sin(wtime * 1.3) * 0.025, rowing.z), _q.setFromEuler(_e.set(Math.sin(wtime * 0.9) * 0.025, -rowing.h, Math.sin(wtime * 1.1 + 1) * 0.02 + rowing.w * 0.05, 'YXZ')), one)
    for (let i = 0; i < 3; i++) orrery[i].matrix.compose(v.orreryAt, _q.setFromEuler(_e.set(wtime * (0.11 + 0.07 * i), wtime * (0.23 - 0.05 * i), i * 0.6)), one)
    water.swim(wdt, time, walker.pos)
    // the people
    folk.update(wdt, walker.pos, camWorld, fwd, nightK > 0.6)
    watch.update(wdt, walker, walkInput.slow, nightK, rainK, camera, camWorld)
    combat.update(wdt, walker, camera, camWorld, fwd)
    combat.setLife(hp)
    missions.update(dt, walker, camera, camWorld)
    heist.update(dt, walker, here === REGIONS[0], wtime, nightK)
    // the fire: its light flickering, its embers going up
    flick = 0.82 + 0.1 * Math.sin(wtime * 13.7) * Math.sin(wtime * 7.3 + 1) + 0.08 * Math.sin(wtime * 23.1)
    for (emberN += wdt * 22; emberN >= 1; emberN--) {
      for (const f of fires) {
        if (Math.abs(f.x - camWorld.x) + Math.abs(f.z - camWorld.z) > 160) continue
        const a = Math.random() * 6.283, r = Math.random() * 0.35
        embers.spark(f.x + Math.cos(a) * r, f.y + 0.3, f.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.8, 2.2 + Math.random() * 2.5, (Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 2.2, 0.035 + Math.random() * 0.025, 4, EMBER, 2.2 + Math.random() * 2.2)
      }
      // the hot spring's steam, curling up; the fountain's spray
      for (const st of v.steam) {
        if (Math.abs(st.x - camWorld.x) + Math.abs(st.z - camWorld.z) > 160) continue
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 4.2
        embers.spark(st.x + Math.cos(a) * r, st.y + 0.1, st.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.3, 0.5 + Math.random() * 0.4, (Math.random() - 0.5) * 0.3, 2.5 + Math.random() * 2, 0.45 + Math.random() * 0.35, 4, STEAM, (0.1 + Math.random() * 0.08) * (1 - 0.6 * night))
      }
      // Mirrormere's falls: mist boiling up where each lands, spray thrown out; the spout's jet
      if (here.id === 'lake') {
        for (let i = 0; i < 3; i++) {
          const f = feet[i]
          for (let k = 0; k < 2; k++) {
            const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * f.z * 1.2
            mist.spark(f.x + Math.cos(a) * r, LAKE_W + 0.3, f.y + Math.sin(a) * r, Math.cos(a) * 0.8, 0.6 + Math.random() * 1.2, Math.sin(a) * 0.8, 2.5 + Math.random() * 2, 0.9 + Math.random() * 0.9, 4, STEAM, (0.07 + Math.random() * 0.05) * (1 - 0.6 * night))
          }
          const a = Math.random() * 6.283, h = 2 + Math.random() * 3
          mist.spark(f.x + Math.cos(a) * f.z * 0.6, LAKE_W + 0.2, f.y + Math.sin(a) * f.z * 0.6, Math.cos(a) * h, 2.5 + Math.random() * 3.5, Math.sin(a) * h, 1.1 + Math.random() * 0.4, 0.05 + Math.random() * 0.04, 1, SPRAY, 0.8)
        }
        // (the Halo's round fall: mist boiling up all round its foot)
        for (let k = 0; k < 4; k++) {
          const a = Math.random() * 6.283, rr = HALO.R + 1.6 + (Math.random() - 0.5) * 2.5
          mist.spark(HALO.x + Math.cos(a) * rr, LAKE_W + 0.3, HALO.z + Math.sin(a) * rr, Math.cos(a) * 0.7, 0.6 + Math.random() * 1.4, Math.sin(a) * 0.7, 2.5 + Math.random() * 2, 1.0 + Math.random() * 1.0, 4, STEAM, (0.07 + Math.random() * 0.05) * (1 - 0.6 * night))
        }
        for (let k = 0; k < 4; k++) {
          const a = Math.random() * 6.283, h = Math.random() * 0.7
          mist.spark(SPOUT.x + Math.cos(a) * 0.4, LAKE_W + 0.1, SPOUT.z + Math.sin(a) * 0.4, Math.cos(a) * h, 9 + Math.random() * 5, Math.sin(a) * h, 1.6 + Math.random() * 0.5, 0.06 + Math.random() * 0.05, 1, SPRAY, 1.0)
        }
      }
      for (const sp of v.sprays) {
        if (Math.abs(sp.x - camWorld.x) + Math.abs(sp.z - camWorld.z) > 120) continue
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * 6.283, h = 0.9 + Math.random() * 0.5
          embers.spark(sp.x, sp.y, sp.z, Math.cos(a) * h, 2.0 + Math.random() * 0.8, Math.sin(a) * h, 0.9 + Math.random() * 0.3, 0.03 + Math.random() * 0.02, 1, SPRAY, 0.7 + Math.random() * 0.5)
        }
      }
    }
    // the airship, going round
    {
      const u = ((wtime * 16) / routeLen) % 1
      route.getPointAt(u, _v)
      route.getTangentAt(u, _tan)
      ship.matrix.compose(_v.setY(_v.y + Math.sin(wtime * 0.4) * 1.5), _q.setFromEuler(_e.set(0, Math.atan2(-_tan.z, _tan.x), Math.sin(wtime * 0.3) * 0.03, 'YXZ')), one)
    }
    embers.update(wdt, true)
    mist.update(wdt, true)
    // fireworks at night, far off: from the isles out on their own and the far ones, 200-600 m away, one now and
    // then (near, and often, they made the night busy and lit the whole village)
    if (nightK > 0.9 && rainK < 0.2 && (fwT -= wdt) < 0) {
      fwT = 5 + Math.random() * 9
      const s = FW_SPOTS[Math.floor(Math.random() * FW_SPOTS.length)]
      const fx = s.x + (Math.random() - 0.5) * s.r, fz = s.z + (Math.random() - 0.5) * s.r
      if (Math.random() < 0.06) fireworks.salute(fx, s.y, fz)
      else fireworks.launch(fx, s.y, fz)
    }
    fireworks.update(wdt)
    // a koi leaping now and then (one, hidden from the lake's shader while it's out)
    if (!leap.on && (leapT -= wdt) < 0 && fish.state !== 4) {
      leapT = 7 + Math.random() * 14
      const i = Math.floor(Math.random() * water.fish.length), f = water.fish[i]
      Object.assign(leap, { on: true, i, t: 0, x: f.x, z: f.z, h: f.h })
      water.hidden[i] = 1
      water.ripple(f.x, f.z, 0.9, wtime)
      if (Math.hypot(p.x - f.x, p.z - f.z) < 30) sound.splash(0.35)
    }
    if (leap.on) {
      const L = 1.1, s = (leap.t += wdt) / L
      if (s >= 1) {
        leap.on = false
        water.hidden[leap.i] = 0
        const ex = leap.x + Math.cos(leap.h) * 1.7, ez = leap.z + Math.sin(leap.h) * 1.7
        water.ripple(ex, ez, 1.0, wtime)
        if (Math.hypot(p.x - ex, p.z - ez) < 30) sound.splash(0.45)
        koi.visible = false
      } else {
        const d = s * 1.7, y = W - 0.15 + 4 * 0.95 * s * (1 - s), vy = 4 * 0.95 * (1 - 2 * s) / L, vx = 1.7 / L
        koi.visible = true
        koi.matrix.compose(_v.set(leap.x + Math.cos(leap.h) * d, y, leap.z + Math.sin(leap.h) * d), _q.setFromEuler(_e.set(0, -leap.h, Math.atan2(vy, vx) + Math.sin(wtime * 30) * 0.15, 'YXZ')), one)
      }
    }
    // fishing
    if (fish.state > 0 && fish.state < 4 && (!canFish() || Math.hypot(p.x - fish.from.x, p.z - fish.from.z) > 2.5)) (fish.state = 0), tell('The line came in.')
    let floatY = W + 0.02
    if (fish.state === 1 && (fish.t += dt) > 0.6) (fish.state = 2), (fish.t = 3 + Math.random() * 7), water.ripple(fish.x, fish.z, 0.45, wtime), sound.splash(0.1)
    else if (fish.state === 2) {
      floatY += Math.sin(wtime * 2.4) * 0.012
      if ((fish.t -= dt) < 0) (fish.state = 3), (fish.t = 1.3), water.ripple(fish.x, fish.z, 0.8, wtime), sound.bite()
      else if (Math.random() < dt * 0.4) water.ripple(fish.x + 0.1, fish.z, 0.2, wtime) // (a nibble)
    } else if (fish.state === 3) {
      floatY -= 0.08 + Math.sin(wtime * 20) * 0.03
      if ((fish.t -= dt) < 0) (fish.state = 2), (fish.t = 4 + Math.random() * 6), tell('It got away. Wait for the next bite.')
    } else if (fish.state === 4) {
      // (the koi, out of the water and up to you, then let go again)
      const s = Math.min(1, (fish.t += dt) / 0.9)
      walker.suit.hand(_w)
      koi.visible = true
      const x = fish.fx + (_w.x - fish.fx) * s, z = fish.fz + (_w.z - fish.fz) * s, y = W + (_w.y - W) * s + Math.sin(s * Math.PI) * 1.3
      koi.matrix.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, -Math.atan2(_w.z - fish.fz, _w.x - fish.fx), Math.sin(wtime * 25) * 0.4 + 0.3, 'YXZ')), one)
      if (s >= 1) {
        fish.state = 0
        fish.caught++
        koi.visible = false
        tell(`A koi! ${fish.caught === 1 ? 'Your first. ' : `That's ${fish.caught}. `}You let it go.`)
        sound.chime(fish.caught % 6)
        water.ripple(p.x - Math.sin(walker.yaw) * 1.2, p.z - Math.cos(walker.yaw) * 1.2, 0.8, wtime)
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
    // (and at Frostpeak, snow: always a little, a lot in a shower)
    const snowK = 1 - ss(175, 195, Math.hypot(camWorld.x - FROST_C.x, camWorld.z - FROST_C.z))
    ;(rain.material as THREE.ShaderMaterial).uniforms.uSnow.value = snowK
    rain.visible = (rainK > 0.01 || snowK > 0.01) && !indoors && !scope.on
    lamps.update(true, view)
    flora.update(camWorld)
    sky.sort(camWorld)
    renderer.getDrawingBufferSize(_s)
    life.uniforms.uViewH.value = _s.y

    // ---- sound: the air round you, the lake, the falls, the fire; music at the band's tent by day and the fire by night
    const above = p.y - groundY(p.x, p.y, p.z)
    const dLake = Math.min(Math.abs(Math.hypot(p.x - POND.x, p.z - POND.z) - POND.r), inIsle(LAKE, p.x, p.z) ? Math.abs(p.y - LAKE_W) * 2 : Infinity)
    let dFall = Math.min(Math.hypot(p.x - STREAM.x1, p.z - STREAM.z1), Math.hypot(p.x - OUTFLOW.x, p.z - OUTFLOW.z) * 0.7)
    for (let i = 0; i < 3; i++) dFall = Math.min(dFall, Math.hypot(p.x - feet[i].x, p.z - feet[i].y) * 0.8)
    dFall = Math.min(dFall, Math.abs(Math.hypot(p.x - HALO.x, p.z - HALO.z) - HALO.R) * 0.7)
    let dFire = Infinity
    for (const f of fires) dFire = Math.min(dFire, Math.hypot(p.x - f.x, p.z - f.z))
    const meadow = (1 - ss(4, 40, above)) * (indoors ? 0.25 : 1)
    sound.isles(0.25 + 0.15 * Math.sin(time * 0.07) * Math.sin(time * 0.031 + 1) + ss(5, 80, above) * 0.5 + rainK * 0.3, rowing.aboard ? 1 : (1 - ss(1, 12, dLake)) * (0.6 + 0.4 * Math.sin(time * 1.7) * Math.sin(time * 0.63)), 1 - ss(6, 50, dFall), (1 - ss(2, 22, dFire)) * (indoors ? 0.3 : 1), rainK * (indoors ? 0.35 : 1), night, meadow, 1 - ss(3, 25, dLake))
    sound.soar(walker.flying ? Math.min(1, Math.hypot(walker.vel.x, walker.vel.y, walker.vel.z) / 30) : 0)
    // (the band: by day at the tent, Haven's fountain and Mirrormere's barge; at night at the fires and the fountain)
    const dPlaza = Math.min(Math.hypot(p.x - HAVEN.x, p.z - HAVEN.z), nightK > 0.6 ? Infinity : Math.hypot(p.x - BAND_BARGE.x, p.z - BAND_BARGE.z))
    const band = nightK > 0.6 ? 1 - ss(3, 45, Math.min(dFire, dPlaza)) : 1 - ss(3, 30, Math.min(Math.hypot(p.x - TENT.x, p.z - TENT.z), dPlaza))
    sound.radio(band * 0.8 * (1 - rainK * 0.6), true)

    // ---- what's said, and what you can do here
    for (const b of bubbles) {
      b.t -= dt
      let show = false
      if (b.t > 0 && b.by && b.by !== talkWith) {
        b.by.head(_v).setY(_v.y + 0.25).sub(camWorld)
        const dist = _v.length()
        _v.project(camera)
        show = _v.z < 1 && dist < 40 && Math.abs(_v.x) < 1 && Math.abs(_v.y) < 1
        if (show) {
          const rx = Math.round(((_v.x + 1) / 2) * innerWidth), ry = Math.round(((1 - _v.y) / 2) * innerHeight)
          if (rx !== b.x || ry !== b.y) (b.x = rx), (b.y = ry), (b.el.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, calc(-100% - 8px))`)
        }
      }
      if (show !== b.on) (b.on = show), (b.el.style.display = show ? 'block' : 'none')
    }
    fish.msgT -= dt
    const sayNow = talkWith ? '' : fish.msgT > 0 ? fish.msg
      : combat.prompt ? combat.prompt
      : !atlas.used && missions.trained && here === REGIONS[0] && !combat.fighting && time - startedAt < 90 ? 'Past the walls of cloud are three more worlds: snowy Frostpeak (north-west), Haven (south-east) and Mirrormere (south-west). Fly there, or &nbsp;<kbd>M</kbd> map and travel'
      : scope.on ? (nightK > 0.6 ? `<kbd>A</kbd><kbd>D</kbd> ${scope.target ? 'the moon' : 'the ringed planet'} &nbsp;` : 'the ringed planet &nbsp;') + '<kbd>E</kbd> step back'
      : fish.state === 3 ? '<kbd>Q</kbd> strike!'
      : fish.state === 2 || fish.state === 1 ? 'waiting for a bite… &nbsp;<kbd>Q</kbd> reel in'
      : rowing.aboard ? '<kbd>W</kbd><kbd>S</kbd> row &nbsp;<kbd>A</kbd><kbd>D</kbd> turn &nbsp;<kbd>Q</kbd> fish &nbsp;<kbd>E</kbd> ashore'
      : nearBoat() ? (canFish() ? '<kbd>E</kbd> get in the boat &nbsp;<kbd>Q</kbd> cast a line' : '<kbd>E</kbd> get in the boat')
      : nearScope() ? '<kbd>E</kbd> look through the telescope'
      : canFish() ? '<kbd>Q</kbd> cast a line'
      : missions.prompt ? missions.prompt
      : heist.prompt ? heist.prompt
      : !combat.fighting && !missions.sparring && folk.nearest(walker.pos, fwdFlat.set(-Math.sin(walker.camYaw), 0, -Math.cos(walker.camYaw))) ? '<kbd>E</kbd> talk'
      : ''
    if (sayNow !== promptOn) (prompt.innerHTML = sayNow), (promptOn = sayNow)

    // ---- the finish: exposure up a little at night; light shafts from the sun through the gaps, by day
    // (at the telescope on the moon: stopped down, so its seas show)
    const moonScope = scope.on && scope.target ? scope.k : 0
    finish.uniforms.toneMappingExposure.value = (1.0 + 0.35 * night) * (1 - 0.72 * moonScope)
    sky.beams.visible = sky.sweep.visible = !scope.on && here === REGIONS[0]
    finish.uniforms.uLook.value = 1
    finish.uniforms.uSlow.value = spells.stillK // (time stopped: the colour drained)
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
