import * as THREE from 'three'
import { bloom, camera, composer, finish, quality, renderer, root, scene } from './view'
import type { World } from './world'
import { SKY_DIST, SUN_DIR } from './sky'
import { WARPS, clock, dateText } from './space/clock'
import { aurelia, system, updateSystem, vesk } from './space/system'
import { AURELIA, DOSE, VESK } from './space/units'
import { CRUISE, DV_FULL, Director, Pilot, SHOW_SPEED, TOUR_WARP, avoid, integrate, steerToward, tour, type Input } from './flight'
import { GEAR_H, HATCH } from './ship'
import { HAB, PAD } from './base/layout'
import { baseLight } from './render/lit'
import type { Box, Disc } from './base/cistern'
import { levelAt, type Level, type WalkInput, type WalkWorld } from './people/walker'
import { CAST, remember } from './people/cast'
import { loadSuitModel } from './people/suit'
import type { MagicFrame } from './fx/magic'
import type { HomeAction } from './city/homes'
import type { Target } from './city/play'
import type { Person } from './city/folk'
import { Hud, duration, km, mps } from './ui/hud'
import { Perf } from './perf'
import { SAVE_VERSION, load, save, type SaveData } from './save/save'
import { Controls } from './input'
import { MapView, type MapData } from './ui/map'
import { GRID } from './city/town'
import { DOME, DOME_R, GATE, GATES, K, airUniforms, updateAir } from './city/air'
import { updateMeadow } from './city/grass'
import { CINDER, CLOCK_RATE, GAP_R, GLINT_R, HOLE, glintAt, glintVel } from './space/glint'
import { sound } from './audio/sound'
import { GATE_N, GATE_R, ICE_N, WRECK } from './story/props'

// The game: one state machine over the tour (the graduation flight, a time-lapse), flying your ship, and walking.
// Every frame: advance the universe clock, move whatever you're driving, put the camera somewhere, shift the world so
// the camera is at the origin, then light and draw.

type Where = 'tour' | 'ship' | 'foot'

const S = SUN_DIR
const UP = new THREE.Vector3(0, 1, 0)
const SLOTS = [new THREE.Vector3(-11, -2, 9), new THREE.Vector3(12, 1.5, 13)]
const HOLD = new THREE.Vector3(0, 1500, 0) // the autopilot's stop, over the pad (base frame)

// per-frame scratch (AGENTS.md: nothing allocated per frame)
const camWorld = new THREE.Vector3()
const camQuat = new THREE.Quaternion()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _clr = new THREE.Vector3()
const _bld = new THREE.Vector3() // the rocks' cleared ground
const _c = new THREE.Vector3()
const _d = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _m = new THREE.Matrix4()
const _view = new THREE.Frustum()
const drag = new THREE.Vector3()
const shown = new THREE.Vector3()
const frameVel = new THREE.Vector3()
const holdWorld = new THREE.Vector3()
const sunAt = new THREE.Vector3()
const spinWant = new THREE.Vector3()
const glintPos = new THREE.Vector3()
const glintV = new THREE.Vector3()
const glintAp = new THREE.Vector3()
const ZERO = new THREE.Vector3()
const RISE = [4, 12, 30, 80, 200, 500] // m toward the sun: where the shade test looks for higher ground

export function startGame(w: World) {
  const { terrain, cistern, walker, ships, plume, motes, planet, rocks, lights, props } = w
  const [hero, ...wings] = ships
  const hud = new Hud()
  const perf = new Perf(renderer)
  const director = new Director(camera)
  const pilot = new Pilot(hero, { body: vesk, radiusAt: terrain.shape }, aurelia, AURELIA.radius + 22e3)

  // ---- the base's frame
  const baseOrigin = new THREE.Vector3().fromArray(w.site.origin) // Vesk frame
  const siteUp = new THREE.Vector3().fromArray(w.site.up)
  const baseQ = w.baseGroup.quaternion.clone() // base → Vesk
  const baseQInv = baseQ.clone().invert()
  const baseToWorld = (p: THREE.Vector3, out: THREE.Vector3) => vesk.toWorld(out.copy(p).applyQuaternion(baseQ).add(baseOrigin), out)
  const worldToBase = (p: THREE.Vector3, out: THREE.Vector3) => vesk.toBody(p, out).sub(baseOrigin).applyQuaternion(baseQInv)
  const baseQuatWorld = (out: THREE.Quaternion) => out.copy(vesk.quat).multiply(baseQ)
  const holdPoint = () => baseToWorld(HOLD, holdWorld)
  // ground height under a base-frame point (base frame y)
  const _g = new THREE.Vector3()
  const groundY = (x: number, y: number, z: number) => {
    _g.set(x, y, z).applyQuaternion(baseQ).add(baseOrigin)
    _g.setLength(terrain.heightAt(_g.x, _g.y, _g.z))
    return _g.sub(baseOrigin).dot(siteUp)
  }
  const shipDiscs: Disc[] = [0, 1, 2].map(() => ({ x: 0, z: 0, r: 1.25, y0: 0, y1: 0 }))
  const walkWorld: WalkWorld = { g: VESK.gravity, groundY, cistern, extra: [], boxes: w.townBoxes, more: w.townDiscs, rocks: w.boulders, pressurised: false, ring: { x: w.townPos.x, z: w.townPos.z, r: DOME.r, w: 0.75, gaps: GATES.map(g => g.a), gap: GATE.half - 0.35, top: w.townPos.y + DOME.wall + 4 } }
  // the old town's houses, the things in it to throw about, its fireworks (city/homes.ts, city/play.ts, fx/fireworks.ts):
  // they work in the town's frame
  const { homes, play, fireworks, magic, folk, jobs } = w
  // everything drawn that's outside a house's rooms (for the culling at the end of the frame): all but the room, the
  // doors, the loose things and you
  const outside: THREE.Object3D[] = [], hidden: THREE.Object3D[] = [], doorway = new THREE.Frustum()
  const indoorsToo = new Set<THREE.Object3D>([homes.room, homes.doors, play.group, w.walker.suit.group])
  const collect = (o: THREE.Object3D) => {
    if (indoorsToo.has(o)) return
    const r = o as THREE.Mesh & THREE.Points & THREE.Line & THREE.Sprite
    if (r.isMesh || r.isPoints || r.isLine || r.isSprite) outside.push(o)
    for (const c of o.children) collect(c)
  }
  collect(scene)
  const townQInv = w.townQuat.clone().invert()
  const toTown = (p: THREE.Vector3, out: THREE.Vector3) => out.copy(p).sub(w.townPos).applyQuaternion(townQInv)
  const townLevels: Level[] = []
  walkWorld.house = homes.boxes
  walkWorld.ceils = homes.ceils
  walkWorld.levels = townLevels
  const _tf = new THREE.Vector3() // your feet, the town's frame
  const _te = new THREE.Vector3() // your eye
  const _tv = new THREE.Vector3() // your velocity
  const _tl = new THREE.Vector3() // where you look
  const _tw = new THREE.Vector3() // which way you face
  const _tc = new THREE.Vector3() // the camera
  const _th = new THREE.Vector3() // where what you carry is held
  const _tr = new THREE.Vector3()
  let throwNow = false
  let sleepT = -1 // s into a sleep (-1: awake)
  let slept = false

  // ---- state
  let where: Where = 'tour'
  let warpWant = 0
  let dose = 0
  const seen = new Set<string>()
  let saved: SaveData | undefined
  load().then(d => {
    saved = d
    // (starting in the city keeps the credits you'd earned: the town's jobs pay into them)
    if (d?.credits && townStarted) credits = Math.max(credits, d.credits)
  })
  let townStarted = false
  const route = tour(S)
  let wp = 0
  let peel = -1 // wingmen: seconds since they broke away (-1: still in formation)
  let paused = false
  let frozen: { from: THREE.Vector3; at: THREE.Vector3; up: THREE.Vector3 } | undefined
  type Loc = ReturnType<typeof cistern.where>
  let loc: Loc = 'outside'
  let lastLoc: Loc = 'outside'
  let refuelled = false

  {
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(route[0], route[1], UP))
    hero.place(route[0], q)
    hero.velocity.set(0, 0, -CRUISE).applyQuaternion(q)
    hero.setGear(false)
    wings.forEach((s, i) => {
      s.place(SLOTS[i].clone().applyQuaternion(q).add(route[0]), q)
      s.velocity.copy(hero.velocity)
      s.setGear(false)
    })
  }

  const once = (key: string, fn: () => void) => {
    if (seen.has(key)) return
    seen.add(key)
    fn()
  }

  // ---- saving
  const snapshot = (): SaveData => ({
    v: SAVE_VERSION,
    t: clock.t,
    where: where === 'foot' ? 'foot' : 'ship',
    mode: pilot.mode === 'tour' || pilot.mode === 'auto' ? 'flight' : pilot.mode,
    landedPos: pilot.landedPos.toArray(),
    landedQuat: pilot.landedQuat.toArray(),
    pos: hero.position.toArray(),
    vel: hero.velocity.toArray(),
    quat: hero.quaternion.toArray(),
    dv: pilot.dv,
    walker: walker.pos.toArray(),
    yaw: walker.camYaw,
    dose,
    seen: [...seen],
    step,
    credits,
    ice: props.taken.flatMap((t, i) => (t ? [i] : [])),
    best,
  })
  const autosave = (why: string) => {
    saved = snapshot()
    save(saved).then(ok => ok && console.info(`[save] ${why}`))
  }

  // ---- moving between states
  const leaveTour = () => {
    where = 'ship'
    peel = 0
    director.auto = false
    director.cut('chase')
    pilot.mode = 'flight'
    pilot.setSpeed = CRUISE
    document.body.classList.add('manual')
    hud.show('start', false)
    hud.show('title', false)
  }

  const exitShip = (keep = true) => {
    worldToBase(_a.copy(HATCH).applyQuaternion(hero.quaternion).add(hero.position), _b)
    if (Math.hypot(_b.x, _b.z) > 4500) return hud.say('WREN', `You're ${km(Math.hypot(_b.x, _b.z))} from the Cistern, past where I can track your suit. Land closer.`)
    // the ship, as three discs to walk round
    worldToBase(hero.position, _c)
    _d.set(0, 0, -1).applyQuaternion(hero.quaternion)
    vesk.dirToBody(_d, _d).applyQuaternion(baseQInv)
    _d.y = 0
    _d.normalize()
    shipDiscs.forEach((s, i) => {
      s.x = _c.x + _d.x * (i - 1) * 3.2
      s.z = _c.z + _d.z * (i - 1) * 3.2
      s.y0 = _c.y - 4
      s.y1 = _c.y + 3
    })
    walkWorld.extra = shipDiscs
    _b.y = groundY(_b.x, _b.y + 2, _b.z)
    walker.place(_b, Math.atan2(_d.x, _d.z))
    where = 'foot'
    walker.suit.group.visible = true
    once('outside', () =>
      hud.say('WREN', 'Vesk pulls at 1.62 m/s²: Space throws you two metres up. Shift to run, mouse to look, E to use things.', 8),
    )
    if (keep) autosave('stepped out')
  }

  const board = () => {
    where = 'ship'
    walker.suit.group.visible = false
    walkWorld.extra = []
    director.cut('chase')
    document.body.classList.add('manual')
    autosave('boarded')
  }

  const quickStart = () => {
    leaveTour()
    peel = 99
    holdPoint()
    // level, nose east toward the hab (ship -z = base +x)
    const nose = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_a.set(0, 0, 1), _b.set(0, 1, 0), _d.set(-1, 0, 0)))
    hero.place(holdWorld, baseQuatWorld(_q).multiply(nose))
    vesk.surfaceVel(hero.position, hero.velocity)
    pilot.mode = 'hover'
    hero.setGear(true)
    hud.say('WREN', 'Holding 1.5 km over the Cistern pad. Hold C to come down (Shift for faster), W A S D to drift over it. Gear is down.', 9)
  }

  // Start in Vesk Station (title screen C, or ?town in the URL): on foot under the dome, just in from its west gate and
  // facing up the avenue, the ship parked on the landing field outside. Doesn't save until you do something.
  const townStart = () => {
    leaveTour()
    townStarted = true
    if (saved?.credits) credits = Math.max(credits, saved.credits)
    peel = 99
    // late morning at the town (the sun 48° up and climbing): at dawn every street is in the shade of its buildings
    let t = clock.t, prev = 1, best = t, bestE = -2
    for (let i = 0; i < 3000; i++, t += 300) {
      updateSystem(t)
      const e = _a.set(0, 1, 0).applyQuaternion(baseQuatWorld(_q)).dot(S)
      if (e > bestE) (bestE = e), (best = t)
      if (e > 0.74 && prev <= 0.74) {
        best = t
        break
      }
      prev = e
    }
    clock.t = best
    updateSystem(clock.t)
    // the fourth pad (the haulers have the first two, the shuttle the third), nose east toward the square
    const pads = w.town.pads
    _a.copy(pads[3] ?? pads[pads.length - 1]).applyQuaternion(w.townQuat).add(w.townPos).applyQuaternion(baseQ).add(baseOrigin)
    _a.normalize()
    _a.multiplyScalar(terrain.shape(_a.x, _a.y, _a.z) + GEAR_H + 0.15) // on the pad's top
    const nose = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_b.set(0, 0, 1), _c.set(0, 1, 0), _d.set(-1, 0, 0)))
    pilot.landAt(_a, _q.copy(baseQ).multiply(w.townQuat).multiply(nose))
    hud.say('WREN', "Welcome to Vesk Station: two thousand four hundred people, and under the dome the only grass on Vesk. Breathe it in. Your ship's on the field outside the west gate behind you; the Cistern is 1.8 km east. M for the map.", 10)
    exitShip(false)
    _a.set(-200, 0, 35).applyQuaternion(w.townQuat).add(w.townPos)
    _a.y = groundY(_a.x, _a.y + 2, _a.z)
    _b.set(1, 0, 0).applyQuaternion(w.townQuat)
    walker.place(_a, Math.atan2(-_b.x, -_b.z))
  }

  const restore = (d: SaveData) => {
    leaveTour()
    peel = 99
    clock.t = d.t
    updateSystem(clock.t)
    pilot.dv = d.dv
    dose = d.dose
    for (const k of d.seen) seen.add(k)
    step = (STEPS as readonly string[]).includes(d.step ?? '') ? (d.step as Step) : 'land'
    credits = d.credits ?? 0
    best = d.best ?? 0
    for (const i of d.ice ?? []) props.takeIce(i)
    showProps()
    if (_a.fromArray(d.pos).distanceTo(CINDER) < 1e9) setRealm('cinder')
    if (d.mode === 'landed') pilot.landAt(_a.fromArray(d.landedPos), _q.fromArray(d.landedQuat))
    else {
      hero.place(_a.fromArray(d.pos), _q.fromArray(d.quat))
      hero.velocity.fromArray(d.vel)
      pilot.mode = d.mode
      hero.setGear(d.mode === 'hover')
    }
    if (d.where === 'foot') {
      exitShip()
      walker.place(_a.fromArray(d.walker), d.yaw)
    }
    hud.say('', `Continuing: ${dateText(clock.t)}`, 4)
  }

  pilot.onEvent = (kind, speed) => {
    if (kind === 'landed') {
      worldToBase(hero.position, _a)
      const off = Math.hypot(_a.x, _a.z)
      sound.land(speed)
      if (off < PAD.r && step === 'land') {
        hud.say('WREN', "Down and safe; I'm refuelling you from the Cistern's tanks. Press E to step out. The airlock is east of the pad, past the blue lights, and I'm sixty metres down the lift.", 9)
        step = 'wren'
        showProps()
      }
      else hud.say('', `Landed at ${speed.toFixed(1)} m/s, ${km(off)} from the pad.`, 5)
      refuelled = false
      autosave('landed')
    } else if (kind === 'hard') sound.warn(), hud.say('', `Hard contact at ${speed.toFixed(1)} m/s: the gear threw you back up. Gentler (under 2.6 m/s down).`, 5)
    else if (kind === 'impact') hud.say('', `Ground contact at ${mps(speed)}. The hover computer has it.`, 5)
    else if (kind === 'arrived' && pilot.targetVel) hud.say('', realm === 'cinder' ? 'Holding off the far mouth.' : 'Holding station 1.5 km off the gap. Something is there.', 6)
    else if (kind === 'arrived') hud.say('WREN', 'Holding 1.5 km over the Cistern pad. Hold C to come down (Shift for faster). Gear is down.', 8)
  }


  // ---- the story: Act I's first jobs, one step at a time, each with an objective and a marker on your visor
  const STEPS = ['land', 'wren', 'kestrel', 'ice', 'survey', 'town', 'glint', 'cinder', 'free'] as const
  type Step = (typeof STEPS)[number]
  let step: Step = 'land'
  let credits = 0
  let best = 0 // s, the best survey run
  let gateNext = 0, gateT0 = -1, gateSide = 1
  const target = new THREE.Vector3() // base frame (or world, when targetWorld)
  let targetWorld = false
  const past = (s: Step) => STEPS.indexOf(step) >= STEPS.indexOf(s)
  const showProps = () => {
    props.wreck.visible = props.debris.visible = past('kestrel')
    props.core.visible = !past('ice')
    props.ice.visible = step === 'ice'
    props.gateMesh.visible = past('survey')
  }
  const advance = (s: Step) => {
    step = s
    showProps()
    autosave(s)
  }
  const pay = (n: number, why: string) => {
    credits += n
    hud.say('', `+${n} cr · ${why}`, 3)
    sound.chime(Math.min(6, Math.floor(n / 100)))
  }
  const nearestIce = (from: THREE.Vector3) => {
    let bi = -1, bd = Infinity
    for (let i = 0; i < ICE_N; i++) {
      if (props.taken[i]) continue
      const d = props.icePos[i].distanceToSquared(from)
      if (d < bd) (bd = d), (bi = i)
    }
    return bi
  }
  // the objective's text, with `target` set to where its marker goes (false: no marker)
  const objective = (): [string, boolean] => {
    const foot = where === 'foot'
    targetWorld = false
    if (realm === 'cinder') {
      targetWorld = true
      target.copy(CINDER)
      return [`Somewhere else · clock rate ${CLOCK_RATE.toFixed(2)}× · fly back out through the Glint`, true]
    }
    switch (step) {
      case 'land':
        target.set(0, 2, 0)
        if (foot) return ['Board your ship (E) and fly to the Cistern, 1.8 km east', true]
        return [pilot.mode === 'auto' ? 'Autopilot to the Cistern' : 'Fly to Vesk and land on the Cistern pad (T: autopilot · G: hover)', true]
      case 'wren':
        if (!foot) return target.set(31, 2, 0), ['Step out (E) and report to WREN, down in the Cistern', true]
        if (loc === 'outside' || (loc === 'lock' && cistern.outer.open > 0.5)) target.set(31, 2, 0)
        else if (loc === 'lock') target.set(HAB.lock + 3, 2, 0)
        else if (loc === 'hab') target.set(48.6, 2, 0)
        else target.set(43.5, -58, 4.5)
        return ['Report to WREN, 60 m down the lift', true]
      case 'kestrel':
        target.copy(WRECK).setY(WRECK.y + 3)
        return [foot ? "Pull KESTREL's flight recorder (E)" : 'Fly to the KESTREL crash site, land near it', true]
      case 'ice': {
        const i = nearestIce(foot ? walker.pos : worldToBase(hero.position, _d))
        if (i >= 0) target.copy(props.icePos[i])
        return [`Collect the ice cores · ${props.taken.filter(Boolean).length}/${ICE_N}`, i >= 0]
      }
      case 'survey':
        target.copy(props.gates[gateNext].pos)
        return [foot ? 'Board your ship: fly Neis\'s survey line' : gateNext === 0 ? 'Fly the survey line: through the first gate' : `Survey line · gate ${gateNext + 1}/${GATE_N} · ${(clock.real && gateT0 >= 0 ? performance.now() / 1000 - gateT0 : 0).toFixed(1)} s`, true]
      case 'town': {
        if (foot) {
          target.copy(w.townPos).setY(w.townPos.y + 3)
          return ['Walk into Vesk Station: the greenhouse dome in the square', true]
        }
        target.copy(w.townPads[2] ?? w.townPos).setY((w.townPads[2] ?? w.townPos).y + 3)
        return ['Land on Vesk Station\'s field, 1.8 km west', true]
      }
      case 'glint':
      case 'cinder':
        targetWorld = true
        target.copy(glintPos)
        if (foot) return ['Board your ship: the gap in the Shoals is 1,370 km out from Aurelia', true]
        return [seen.has('glint-seen') ? 'Fly into the Glint' : 'Fly to the gap in the Shoals (T: autopilot)', true]
      default:
        target.copy(props.gates[gateNext].pos)
        return [best ? `Free roam · survey line best ${best.toFixed(1)} s (fly gate 1 to race again)` : 'Free roam', false]
    }
  }
  // the survey line, flown in the ship: through the next gate, in order
  const gates = (now: number) => {
    if (!past('survey')) return
    worldToBase(hero.position, _a)
    const g = props.gates[gateNext]
    _b.subVectors(_a, g.pos)
    const side = _b.dot(g.normal)
    const radial = _b.addScaledVector(g.normal, -side).length()
    if (gateSide < 0 && side >= 0 && radial < GATE_R) {
      sound.gate()
      if (gateNext === 0) gateT0 = now
      gateNext++
      if (gateNext === GATE_N) {
        const t = now - gateT0
        const first = step === 'survey'
        if (!best || t < best) best = t
        pay(Math.max(150, Math.round(1600 - t * 7)), `survey line in ${t.toFixed(1)} s`)
        gateNext = 0
        gateT0 = -1
        if (first) {
          hud.say('NEIS', "Got it, clean data. And there's the gap again, from a second angle. It's real, and it's moving with the Shoals.", 8)
          hud.say('VARGA', "Then you've earned a night off. Fly over to Vesk Station, the old town 1.8 km west, and land on the field. First round's on the Combine.", 9)
          advance('town')
        }
      }
      props.paintGates(gateNext)
      gateSide = 1
      return
    }
    gateSide = side
  }

  // ---- input
  const controls = new Controls(renderer.domElement)
  const keys = controls.keys
  const look = { x: 0, y: 0 }
  const walkInput: WalkInput = { fwd: 0, right: 0, fast: false, slow: false, jump: false, hold: false, look: new THREE.Vector2() }
  const input: Input = { spin: new THREE.Vector3(), fwd: 0, right: 0, up: 0, yaw: 0, fast: false }
  const idle: Input = { spin: new THREE.Vector3(), fwd: 0, right: 0, up: 0, yaw: 0, fast: false }
  const k = (c: string) => (keys.has(c) ? 1 : 0)
  // the mouse is captured whenever you're playing (not in the opening tour); Esc lets it go and pauses the look
  const pauseEl = document.getElementById('pause')!
  const showPause = () => pauseEl.classList.toggle('off', where === 'tour' || controls.locked)
  controls.onLock = showPause
  addEventListener('keydown', () => sound.start())
  addEventListener('pointerdown', () => sound.start())
  document.addEventListener('visibilitychange', () => document.hidden && (sound.engine(0, 0, 0), sound.suit(false, 0), sound.hum(0), sound.hiss(0)))
  hud.onLine = who => who && sound.blip()
  walker.onStep = st => sound.step(loc === 'outside', st)
  walker.onLand = v => sound.land(v * 0.6)
  walker.onJump = () => sound.jump()
  walker.onBounce = (v, k) => sound.boing(v, k < 0.9)
  // (sounds under the dome carry through its air; outside it there's none)
  const ear = (p: THREE.Vector3, r: number) => domeIn * r / (r + p.distanceTo(_te))
  play.onHit = v => sound.thud(v)
  play.onGoal = (x, z) => {
    sound.cheer()
    fireworks.salute(x, w.town.ground(x, z) + 0.5, z)
    hud.say('', 'GOAL! (The ball comes back to the spot. The cart in the square has more fireworks.)', 5)
    jobs.goal()
  }
  // the townsfolk talk (a line over the speaker's head: the HUD, below), and their jobs pay
  let bubbleBy: Person | null = null
  let bubbleT = 0
  folk.you = CAST[w.who].id
  folk.onSay = (p, line) => {
    bubbleBy = p
    bubbleT = 2.2 + line.length * 0.05
    hud.html('bubble', `<b>${p.name}</b>${line}`)
  }
  jobs.onSay = (who, text, s) => hud.say(who, text, s)
  jobs.onPay = (n, why) => {
    pay(n, why)
    autosave('job')
  }
  fireworks.onLaunch = p => sound.whoosh(ear(p, 40))
  fireworks.onBurst = (p, size, crackle) => sound.boom(p.distanceTo(_te) / 343, ear(p, 70) * (0.6 + 0.4 * size), crackle)
  pauseEl.addEventListener('click', () => controls.lock())

  const interact = () => {
    if (where === 'ship') {
      if (pilot.mode === 'landed') exitShip()
      return
    }
    if (where !== 'foot') return
    const act = action()
    if (act === 'board') board()
    else if (act === 'outer' || act === 'inner') {
      cistern.request(act)
      sound.door()
      once('airlock', () => hud.say('WREN', 'Cycling. About ten seconds: one door shuts, the pumps match the pressure, the other opens.', 6))
    } else if (act === 'lift') cistern.callLift()
    else if (act === 'town') useTown()
    else if (act === 'wren') {
      if (step === 'wren') {
        hud.say('WREN', "Welcome to the Cistern. I keep the air, the water and the books down here, and I'll always tell you when I can't do something.", 8)
        hud.say('VARGA', "Ilse Varga, I run this rock. No time to unpack, pilot. Our survey drone KESTREL went down on the north-east rim last night with Dr. Neis's maps of the Shoals aboard. I want that recorder.", 11)
        hud.say('WREN', "It's 2.2 km out and marked on your visor. Take the ship, land beside it, and pull the recorder by hand.", 8)
        advance('kestrel')
      } else hud.say('WREN', "Air's good, water's low, the books are fine. Progress saved.", 5), autosave('WREN')
    } else if (act === 'recorder') {
      sound.reveal()
      hud.say('WREN', "Recorder's out, and Neis's maps are intact. Patching him through.", 6)
      hud.say('NEIS', "Pilot, Halvard Neis. Look at frame 4,112. There's a lane in the Shoals two kilometres wide with nothing in it. Rocks don't clear a gap on their own; small moons do that in Saturn's rings. Something heavy is keeping it clear, and I can't see it.", 13)
      hud.say('VARGA', "Science later. KESTREL came down in the rim's shadow, where there's ice that hasn't seen the sun in a billion years. WREN's tagged seven cores. Water is the one thing we can't fly in enough of.", 11)
      pay(250, 'KESTREL recovered')
      advance('ice')
    }
  }

  // what E does in the old town: put down what you carry; work a house's door, lights, radio or stove, or sleep in its
  // bed; pick something up; set off the fireworks
  const townAct = { kind: 'drop' as 'drop' | 'grab' | 'home' | 'fireworks' | 'talk', label: '' }
  let talkTo: Person | null = null
  let homeAct: HomeAction | null = null
  let grabT: Target | null = null
  const townAction = () => {
    if (Math.hypot(walker.pos.x - w.townPos.x, walker.pos.z - w.townPos.z) > 260 || sleepT >= 0) return null
    if (play.held) return (townAct.kind = 'drop'), (townAct.label = 'put it down &nbsp;·&nbsp; click: throw it'), townAct
    toTown(walker.pos, _tf)
    _tw.set(-Math.sin(walker.camYaw), 0, -Math.cos(walker.camYaw)).applyQuaternion(townQInv)
    camera.getWorldDirection(_tl).applyQuaternion(baseQuatWorld(_q).invert()).applyQuaternion(townQInv)
    _te.copy(_tf).y += 1.6
    talkTo = walker.flying || homes.inside ? null : folk.nearest(_tf, _tw)
    if (talkTo) return (townAct.kind = 'talk'), (townAct.label = `talk to ${talkTo.name}`), townAct
    homeAct = homes.action(_tf, _tw.x, _tw.z)
    grabT = play.aim(_tf, _te, _tl)
    if (homeAct && (!grabT || homeAct.d < grabT.d * 0.7)) return (townAct.kind = 'home'), (townAct.label = homeAct.label), townAct
    if (grabT) return (townAct.kind = 'grab'), (townAct.label = grabT.label), townAct
    if (_tf.distanceTo(play.launcher) < 3) return (townAct.kind = 'fireworks'), (townAct.label = fireworks.showing > 0 ? 'the show is on: look up' : 'light the fireworks'), townAct
    return null
  }
  const useTown = () => {
    if (!townAction()) return
    const k = townAct.kind
    if (k === 'drop') play.drop(), sound.thud(2, true)
    else if (k === 'grab' && grabT) play.grab(grabT), sound.thud(1.5, true)
    else if (k === 'talk' && talkTo) jobs.talk(talkTo) || folk.chat(talkTo)
    else if (k === 'fireworks' && fireworks.showing <= 0) {
      fireworks.show(play.launcher.x, play.launcher.y + 0.4, play.launcher.z)
      hud.say('', 'Fuse lit. Stand back and look up.', 4)
    } else if (k === 'home' && homeAct) {
      const h = homeAct.kind
      if (h === 'bed') {
        sleepT = 0
        hud.say('', 'You lie down. A Vesk day is eight Earth days long: you sleep through half of it.', 5)
      } else {
        if (h === 'door') sound.creak(homes.doorOpen(homes.active) < 0.5)
        else sound.click()
        homes.use(h)
      }
    }
  }

  // what E would do here, on foot
  const action = (): 'board' | 'outer' | 'inner' | 'lift' | 'wren' | 'recorder' | 'town' | undefined => {
    const p = walker.pos
    if (step === 'kestrel' && Math.hypot(p.x - WRECK.x, p.z - WRECK.z) < 6 && Math.abs(p.y - WRECK.y) < 5) return 'recorder'
    if (pilot.mode === 'landed') {
      worldToBase(_a.copy(HATCH).applyQuaternion(hero.quaternion).add(hero.position), _b)
      if (Math.hypot(p.x - _b.x, p.z - _b.z) < 2.6 && Math.abs(p.y - _b.y) < 3) return 'board'
    }
    if (loc === 'outside' && p.x > 28.5 && p.x < HAB.x0 && Math.abs(p.z) < 2) return cistern.outer.open > 0.5 ? undefined : 'outer'
    if (loc === 'lock') return cistern.outer.open > 0.5 ? 'inner' : 'outer'
    if (loc === 'hab' && p.x < HAB.lock + 2.2) return 'inner'
    if (loc === 'lift' || (loc === 'hab' && p.x > HAB.liftX - 1.8) || (loc === 'cave' && Math.hypot(p.x - 48.6, p.z) < 3.5)) return 'lift'
    if (loc === 'cave' && Math.hypot(p.x - 43.5, p.z - 4.5) < 2.6) return 'wren'
    return townAction() ? 'town' : undefined
  }

  addEventListener('keydown', e => {
    if (e.repeat) return
    if (where === 'tour') {
      if (e.code === 'KeyF' || e.code === 'KeyB' || e.code === 'KeyC' || (e.code === 'Enter' && saved)) controls.lock()
      if (e.code === 'KeyF') {
        leaveTour()
        once('graduation', () => hud.say('VARGA', 'Graduation\'s over, pilot. Vesk needs that ship more than the parade does. Press T: the autopilot will bring you to the Cistern.', 9))
      }
      if (e.code === 'KeyB') quickStart()
      if (e.code === 'KeyC') return townStart() // C is also "down" in hover: don't let this press reach it
      if (e.code === 'Enter' && saved) restore(saved)
    }
    if (e.code === 'KeyE') interact()
    if (e.code === 'KeyV') where === 'foot' ? walker.toggleView() : director.cut()
    if (e.code === 'KeyH') document.body.classList.toggle('clean')
    if (e.code === 'KeyN') sound.toggleMute()
    if (e.code === 'KeyM' && where !== 'tour') map.toggle(), drawMap()
    if (e.code === 'KeyP') document.body.classList.toggle('perf')
    if (e.code === 'Comma') warpWant = Math.max(0, warpWant - 1)
    if (e.code === 'Period') warpWant = Math.min(WARPS.length - 1, warpWant + 1)
    if (where === 'foot' && e.code === 'Space') walkInput.jump = true
    if (where === 'foot' && sleepT < 0) {
      if (e.code === 'KeyF') {
        if (loc !== 'outside') hud.say('', 'No room to fly in here.', 2)
        else walker.toggleFly() ? sound.lift() : sound.fling()
      }
      if (e.code === 'KeyR') castNow = true
      if (e.code === 'KeyG') telekinesis()
      if (e.code === 'KeyQ') blink()
      if (e.code === 'KeyX' && !walker.slam()) doSlam(0.5)
      if (e.code === 'KeyT') slowTime()
    }
    if (e.code === 'Tab' && where !== 'tour') summon()
    if (where === 'ship') {
      if (e.code === 'KeyX' && pilot.mode === 'flight') pilot.setSpeed = 0
      if (e.code === 'KeyT') {
        if (pilot.mode === 'auto') pilot.mode = 'flight'
        else if (pilot.mode === 'flight' || pilot.mode === 'hover') {
          if (realm === 'cinder') pilot.startAuto(() => glintAp.copy(CINDER).add(_ap.set(0, 0, 1500)), () => ZERO), hud.say('', 'Autopilot: to the far mouth.', 4)
          else if (step === 'glint' || step === 'cinder') {
            pilot.startAuto(glintApproach, out => glintVel(clock.t, out))
            hud.say('', 'Autopilot: to 1.5 km off the gap in the Shoals. Flip-and-burn, time warp as needed.', 5)
          } else {
            pilot.startAuto(holdPoint)
            hud.say('', `Autopilot: to 1.5 km over the Cistern. Flip-and-burn at 1.8 g, time warp as needed.`, 5)
          }
        }
      }
      if (e.code === 'KeyG') {
        if (pilot.mode === 'flight' && pilot.alt < 50e3 && pilot.vRel.length() < 600) pilot.mode = 'hover', hero.setGear(true)
        else if (pilot.mode === 'flight') hud.say('', 'Hover needs you within 50 km of the ground and under 600 m/s.', 4)
        else if (pilot.mode === 'hover') (pilot.mode = 'flight'), hero.setGear(false), (pilot.setSpeed = Math.max(20, pilot.vRel.length()))
      }
    }
  })
  renderer.domElement.addEventListener('click', () => {
    if (where === 'tour') return
    if (where === 'foot' && controls.locked) clickNow = true // (fling, throw, kick, or a bolt: see powers())
    controls.lock()
  })

  // console helpers (AGENTS.md): view(from, at) freezes the camera at world positions; closeup([x, y, z]) pauses with
  // the camera at that offset from the lead ship
  const view = (from?: number[], at?: number[], up = [0, 1, 0]) => {
    frozen = from && at ? { from: new THREE.Vector3(...from), at: new THREE.Vector3(...at), up: new THREE.Vector3(...up) } : undefined
    if (!frozen) paused = false
  }
  const closeup = (off: number[]) => {
    paused = true
    view(new THREE.Vector3(...off).applyQuaternion(hero.quaternion).add(hero.position).toArray(), hero.position.toArray())
  }
  Object.assign(window, { world: w, renderer, scene, root, camera, composer, quality, director, hero, pilot, walker, cistern, terrain, clock, perf, view, closeup, finish, controls, props, game: { get where() { return where }, quickStart, townStart, autosave, get step() { return step }, get credits() { return credits }, get gate() { return gateNext }, advance: (x: Step) => advance(x) } })

  // ---- the map (M), drawn at 10 Hz while open
  const map = new MapView()
  const xz = (v: THREE.Vector3) => ({ x: v.x, z: v.z })
  const drawMap = () => {
    if (!map.mode) return
    const foot = where === 'foot'
    let yaw = walker.camYaw
    const you = foot ? walker.pos.clone() : worldToBase(hero.position, new THREE.Vector3())
    if (!foot) {
      const f = vesk.dirToBody(new THREE.Vector3(0, 0, -1).applyQuaternion(hero.quaternion), new THREE.Vector3()).applyQuaternion(baseQInv)
      yaw = Math.atan2(-f.x, -f.z)
    }
    const d: MapData = {
      step,
      you: { x: you.x, z: you.z, yaw, ship: !foot },
      ship: foot ? xz(worldToBase(hero.position, new THREE.Vector3())) : undefined,
      target: markOn ? xz(target) : undefined,
      town: { x: w.townPos.x, z: w.townPos.z, cell: GRID.cell, radius: GRID.radius, street: GRID.street, boxes: w.town.boxes },
      wreck: past('kestrel') ? xz(props.wreck.position) : undefined,
      ice: step === 'ice' ? props.icePos.filter((_, i) => !props.taken[i]).map(xz) : [],
      gates: past('survey') ? props.gates.map(gt => xz(gt.pos)) : [],
      gateNext,
      wings: wings.filter(s => s.group.visible).map((s, i) => ({ ...xz(worldToBase(s.position, new THREE.Vector3())), name: i ? 'TEO' : 'REN' })),
      driver: { x: GRID.driver.x, z: GRID.driver.z, len: GRID.driver.len },
      sys: {
        you: xz(foot ? vesk.pos : hero.position),
        vesk: xz(vesk.pos),
        veskOrbit: vesk.pos.length(),
        aurelia: AURELIA.radius,
        belt: [1180e3, 1560e3],
        gap: GAP_R,
        glint: past('glint') ? xz(glintPos) : undefined,
        sun: { x: S.x / Math.hypot(S.x, S.z), z: S.z / Math.hypot(S.x, S.z) },
      },
    }
    map.draw(d, performance.now() / 1000)
  }

  // ---- the old town's houses, loose things and fireworks, each frame you're on foot near it (after the matrices)
  const townPlay = (dt: number) => {
    toTown(walker.pos, _tf)
    _te.copy(_tf).y += 1.6
    homes.update(dt, _tf, airUniforms.uDay.value)
    // (the walker's floors: the house you're at and the trampolines; it reads them next frame)
    townLevels.length = 0
    for (const l of homes.levels) townLevels.push(l)
    for (const l of play.walkLevels) townLevels.push(l)
    _tv.copy(walker.vel).applyQuaternion(townQInv)
    _tw.set(-Math.sin(walker.yaw), 0, -Math.cos(walker.yaw)).applyQuaternion(townQInv)
    _th.copy(_tf).addScaledVector(_tw, 0.7).y += 1.05
    play.update(dt, _tf, _tv, _th, Math.atan2(-_tw.x, -_tw.z))
    if (throwNow) {
      throwNow = false
      camera.getWorldDirection(_tl).applyQuaternion(baseQuatWorld(_q).invert()).applyQuaternion(townQInv)
      const held = !!play.held
      if (play.throw(_tl, _tv, _tf)) held ? sound.thud(3, true) : sound.kick(8)
    }
    // the townsfolk (they see you, and the camera's view decides who's posed) and the job under way
    toTown(camB, _tc)
    _tl.copy(lookB).applyQuaternion(townQInv)
    folk.update(dt, _tf, _tv, walker.flying, _tc, _tl)
    jobs.update(dt, _tf, play.held ?? play.lifted)
    // the radio, if one's on: loud in its room, muffled through the walls
    const rp = homes.radioPos(_tr)
    sound.radio(rp ? domeIn * (homes.inside ? 1 : 0.2 + 0.4 * homes.doorOpen(homes.active)) * 3 / (3 + rp.distanceTo(_te)) : 0)
  }

  // ---- your powers (fx/magic.ts; people/walker.ts flies, blinks and slams): F fly, click or R a bolt, G telekinesis,
  // Q blink, X slam, T slow time; and Tab is someone else (people/cast.ts)
  let clickNow = false
  let castNow = false
  let castWait = 0 // s till the next bolt
  let blinkWait = 0
  let armT = 0 // s the arm stays out after a cast or a fling
  let who = w.who
  let summoning = false
  let wasSlow = false
  let domeWasIn = false // were you inside the dome's glass last frame?
  const _pb = new THREE.Vector3(), _pd = new THREE.Vector3(), _pe = new THREE.Vector3(), _pt = new THREE.Vector3(), _pl = new THREE.Vector3()
  const camB = new THREE.Vector3() // the camera (base frame), before any shake
  const lookB = new THREE.Vector3(0, 0, -1) // where it looks
  const handB = new THREE.Vector3()
  const heldB = new THREE.Vector3()
  const DOME_Y = DOME.wall + DOME.h - DOME_R // the centre of the sphere the dome's glass is cut from (town frame)
  const fromTown = (p: THREE.Vector3, out: THREE.Vector3) => out.copy(p).applyQuaternion(w.townQuat).add(w.townPos)
  const byTown = (p: THREE.Vector3, r: number) => (p.x - w.townPos.x) ** 2 + (p.z - w.townPos.z) ** 2 < r * r
  const underGlass = (t: THREE.Vector3) => Math.hypot(t.x, t.z) < DOME.r && Math.hypot(t.x, t.y - DOME_Y, t.z) < DOME_R
  const inBox = (b: Box, p: THREE.Vector3) => !(b.on && !b.on()) && p.y > b.y0 && p.y < b.y1 && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1
  const inDisc = (c: Disc, p: THREE.Vector3) => p.y > c.y0 && p.y < c.y1 && (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < c.r * c.r
  // is a point (base frame) in something solid? (where a bolt stops; and where you're aiming)
  const solidAt = (p: THREE.Vector3) => {
    if (p.y < groundY(p.x, p.y, p.z)) return true
    for (const b of cistern.walls) if (inBox(b, p)) return true
    for (const b of w.townBoxes) if (inBox(b, p)) return true
    for (const b of homes.boxes) if (inBox(b, p)) return true
    for (const c of w.townDiscs) if (inDisc(c, p)) return true
    for (const c of cistern.discs) if (inDisc(c, p)) return true
    for (const c of walkWorld.extra) if (inDisc(c, p)) return true
    for (let i = 0; i < w.boulders.count; i++) if (inDisc(w.boulders.discs[i], p)) return true
    for (const c of homes.ceils) {
      const cy = levelAt(c, p.x, p.z)
      if (p.y > cy && p.y < cy + 0.5) return true
    }
    if (byTown(p, 330)) {
      toTown(p, _pl)
      if (underGlass(_pl) !== domeWasIn) return true // (the dome's glass, from whichever side you're on)
      if (play.hitAt(_pl, 0.12) || jobs.solid(_pl) || folk.hit(_pl)) return true
    }
    return false
  }
  // what's under the middle of the view: the first solid thing along it, or 90 m off
  const aimPoint = (out: THREE.Vector3) => {
    let t = 2
    while (t < 90 && !solidAt(out.copy(camB).addScaledVector(lookB, t))) t += 1.5
    return out.copy(camB).addScaledVector(lookB, t)
  }
  const magicFrame: MagicFrame = { hand: handB, aim: 0, held: null, look: lookB, fly: 0, feet: walker.pos, vel: walker.vel, hits: solidAt }
  magic.onHit = p => {
    const d = p.distanceTo(walker.pos)
    sound.pop(Math.min(1, 12 / (6 + d)))
    magic.shake = Math.max(magic.shake, 0.06 / (1 + d * 0.15))
    if (byTown(p, 330)) {
      play.blast(toTown(p, _pl), 5.5, 15)
      folk.blast(_pl, 6, 15)
      jobs.hit(_pl)
    }
  }
  const doSlam = (power: number) => {
    magic.slam(walker.pos, power)
    sound.slam(8 + power * 24)
    if (byTown(walker.pos, 300)) {
      play.blast(toTown(walker.pos, _pl), 8 + 6 * power, 14 + 12 * power)
      folk.blast(_pl, 9 + 6 * power, 14 + 12 * power)
    }
  }
  walker.onSlam = v => doSlam(Math.min(1, v / 24))
  const cast = () => {
    if (castWait > 0) return
    castWait = 0.16
    armT = 0.45
    walker.suit.hand(handB)
    _pd.copy(aimPoint(_pe)).sub(handB).normalize()
    if (_pd.dot(lookB) < 0.3) _pd.copy(lookB) // (aimed at something right in front of you: straight along the view)
    if (magic.cast(handB, _pd, walker.vel)) sound.zap()
  }
  const telekinesis = () => {
    if (play.lifted) return play.release()
    if (!byTown(walker.pos, 300)) return hud.say('', "Nothing loose out here to lift (in the old town: crates, barrels, chairs, balls…).", 4)
    const b = play.pick(toTown(camB, _pe), _pl.copy(lookB).applyQuaternion(townQInv), 45)
    // (only what you can see: nothing solid between it and the camera)
    let seen = !!b
    if (b) {
      fromTown(b.p, heldB)
      const d = camB.distanceTo(heldB)
      _pd.copy(heldB).sub(camB).divideScalar(d)
      for (let t = 0.5; seen && t < d - 1; t += 0.5) if (solidAt(_pe.copy(camB).addScaledVector(_pd, t))) seen = false
    }
    if (!b || !seen) return hud.say('', 'Look straight at something loose (a crate, a barrel, a chair, a ball) and press G.', 3)
    play.lift(b)
    sound.lift()
  }
  const fling = () => {
    const b = play.lifted
    if (!b) return
    fromTown(b.p, heldB)
    _pd.copy(aimPoint(_pe)).sub(heldB)
    if (_pd.lengthSq() < 1 || _pd.dot(lookB) < 0) _pd.copy(lookB)
    play.release(_pd.normalize().applyQuaternion(townQInv), 32)
    sound.fling()
    armT = 0.4
  }
  const blink = () => {
    if (blinkWait > 0) return
    if (walker.blink(24, _pb, _pd) < 0.8) return hud.say('', 'No room to blink that way.', 2)
    blinkWait = 0.45
    magic.blinked(_pb, _pd)
    sound.blink()
  }
  const slowTime = () => {
    const on = magic.slow <= 0
    magic.slowFor(on ? 8 : 0)
    sound.slowmo(on)
    wasSlow = on
  }
  // Tab: the next figure, loaded now (each is about 14 MB), its maps sent to the GPU at once rather than when first drawn
  const summon = async () => {
    if (summoning) return
    summoning = true
    const i = (who + 1) % CAST.length, c = CAST[i]
    hud.say('', `Summoning ${c.name}…`, 2)
    try {
      const m = await loadSuitModel(c.url)
      walker.suit.dress(m, c)
      walker.suit.reset()
      const u = walker.suit.material.uniforms
      for (const t of [u.uMap.value, u.uMR.value, u.uNormalMap.value] as (THREE.Texture | null)[]) if (t) renderer.initTexture(t)
      who = i
      remember(i)
      folk.you = c.id
      magic.colours(c.aura, c.aura2)
      if (where === 'foot') magic.blinked(walker.pos, walker.pos)
      sound.summon()
      hud.say('', `You're ${c.name} now. (Tab: someone else)`, 3)
    } catch (e) {
      console.error(e)
      hud.say('', `${c.name} wouldn't come.`, 3)
    }
    summoning = false
  }
  // flying: kept to your side of the dome's glass (2 m off it), over the wall's top (under it, the wall does that)
  const keepToDome = () => {
    if (!byTown(walker.pos, 300)) return void (domeWasIn = false)
    toTown(walker.pos, _pt)
    const dy = _pt.y - DOME_Y, d = Math.hypot(_pt.x, dy, _pt.z), lim = domeWasIn ? DOME_R - 2 : DOME_R + 2
    if (_pt.y > DOME.wall - 0.5 && (domeWasIn ? d > lim : d < lim)) {
      _pd.set(_pt.x / d, dy / d, _pt.z / d) // (out from the sphere's centre)
      fromTown(_pt.set(_pd.x * lim, DOME_Y + _pd.y * lim, _pd.z * lim), walker.pos)
      _pd.applyQuaternion(w.townQuat)
      const vn = walker.vel.dot(_pd)
      if (domeWasIn ? vn > 0 : vn < 0) walker.vel.addScaledVector(_pd, -vn)
    }
    domeWasIn = underGlass(toTown(walker.pos, _pt))
  }
  // each frame, after the camera's placed: what you're doing with your hands, and the magic's light
  const powers = (real: number, wdt: number) => {
    castWait = Math.max(0, castWait - real)
    blinkWait = Math.max(0, blinkWait - real)
    armT = Math.max(0, armT - real)
    const foot = where === 'foot' && sleepT < 0
    if (foot) once('powers', () => hud.say('', `You're ${CAST[who].name}, and you have magic: F fly · click a bolt · G lift things, click to fling · Q blink · X slam · T slow time · Tab someone else.`, 10))
    if (!foot) {
      clickNow = castNow = false
      if (play.lifted) play.release()
    }
    if (clickNow) {
      // a click: fling what you hold by telekinesis; throw what you carry, or kick the ball at your feet; else a bolt
      clickNow = false
      if (play.lifted) fling()
      else if (byTown(walker.pos, 300) && (play.held || play.kickable(toTown(walker.pos, _pt)))) throwNow = true
      else castNow = true
    }
    if (castNow) (castNow = false), cast()
    if (play.lifted) {
      // held in the middle of the view, 5 m past your chest and a little over it (so the beam's seen from the side, not
      // end on); let go if it's caught behind something
      const out = Math.max(_pe.set(walker.pos.x, walker.pos.y + 1.35, walker.pos.z).sub(camB).dot(lookB), 0) + 5
      _pe.copy(camB).addScaledVector(lookB, out)
      _pe.y += 0.6
      toTown(_pe, play.liftAt)
      if (!byTown(walker.pos, 300) || fromTown(play.lifted.p, heldB).distanceTo(_pe) > 14) play.release()
    }
    if (wasSlow && magic.slow <= 0) (wasSlow = false), sound.slowmo(false)
    walker.aim += ((foot && (armT > 0 || play.lifted) ? 1 : 0) - walker.aim) * (1 - Math.exp(-real * 12))
    walker.suit.hand(handB)
    magicFrame.aim = foot ? walker.aim : 0
    magicFrame.held = play.lifted ? fromTown(play.lifted.p, heldB) : null
    magicFrame.fly = foot && walker.flying ? 1 : 0
    magic.update(wdt, real, magicFrame)
    // your edges glow with it while you fly, cast or slow time
    const glow = foot ? 0.12 * magicFrame.fly + 0.3 * walker.aim + 0.25 * magic.slowK : 0
    ;(walker.suit.material.uniforms.uAura.value as THREE.Color).copy(magic.aura).multiplyScalar(glow * (domeIn > 0.5 ? K * 0.7 : 1))
    sound.soar(foot && walker.flying ? domeIn * Math.min(1, walker.vel.length() / 30) : 0)
  }

  // ---- the HUD's slow parts (10 Hz)
  let hudT = 0
  let helpKey = ''
  const helpFor = (): [string, string] => {
    const k = (s: string) => s.split(' ').map(x => `<kbd>${x}</kbd>`).join('')
    if (where === 'tour') return ['tour', `<div>${k('H')}hide all this &nbsp;${k('V')}next camera &nbsp;${k('P')}performance</div>`]
    if (where === 'foot')
      return walker.flying
        ? ['fly', `<div>${k('W A S D')}fly where you look &nbsp;${k('Space')}up &nbsp;${k('C')}down (on the ground: land) &nbsp;${k('⇧')}fast &nbsp;${k('F')}stop flying &nbsp;${k('X')}dive and slam</div><div>click: bolt &nbsp;${k('G')}lift · drop &nbsp;${k('Q')}blink &nbsp;${k('T')}slow time &nbsp;${k('Tab')}someone else &nbsp;${k('V')}first / third person</div>`]
        : ['foot', `<div>${k('W A S D')}walk &nbsp;${k('⇧')}run &nbsp;${k('Space')}jump (hold on a trampoline: higher) &nbsp;${k('E')}use · pick up &nbsp;click: throw · kick · bolt</div><div>${k('F')}fly &nbsp;${k('G')}lift (then click: fling) &nbsp;${k('Q')}blink &nbsp;${k('X')}slam &nbsp;${k('T')}slow time &nbsp;${k('Tab')}someone else &nbsp;${k('V')}first / third person &nbsp;${k('M')}map &nbsp;${k('Esc')}free the mouse</div>`]
    const m = pilot.mode
    if (m === 'landed') return ['landed', `<div>${k('Space')}lift off &nbsp;${k('E')}step out &nbsp;${k(', .')}time warp</div><div>${k('V')}camera &nbsp;${k('H')}hide HUD</div>`]
    if (m === 'hover')
      return ['hover', `<div>${k('W A S D')}drift &nbsp;${k('Space')}up &nbsp;${k('C')}down &nbsp;${k('⇧')}fast &nbsp;mouse: turn</div><div>${k('G')}flight mode &nbsp;${k('T')}autopilot &nbsp;${k('V')}camera &nbsp;${k('M')}map</div>`]
    if (m === 'auto') return ['auto', `<div>${k('T')}cancel autopilot &nbsp;${k('V')}camera</div>`]
    return ['flight', `<div>mouse: steer &nbsp;${k('W S')}speed &nbsp;${k('⇧')}boost &nbsp;${k('A D')}roll &nbsp;${k('X')}stop</div><div>${k('T')}autopilot &nbsp;${k('G')}hover (near the ground) &nbsp;${k(', .')}time warp &nbsp;${k('V')}camera &nbsp;${k('M')}map</div>`]
  }

  const slowHud = (warp: number) => {
    showPause()
    drawMap()
    townMark = false
    if (where === 'tour') hud.html('objective', '')
    else if (where === 'foot' && realm === 'home' && byTown(walker.pos, DOME.r + 15)) {
      // in the old town: its jobs (city/jobs.ts)
      const text = jobs.objective()
      markOn = townMark = jobs.marked
      hud.html('objective', `<b>${jobs.active ? 'JOB' : 'VESK STATION'}</b>${text}<span>${credits.toLocaleString()} cr</span>`)
    } else {
      const [text, on] = objective()
      markOn = on
      hud.html('objective', `<b>${step === 'free' ? 'FREE ROAM' : 'OBJECTIVE'}</b>${text}<span>${credits.toLocaleString()} cr</span>`)
    }
    const [key, html] = helpFor()
    if (key !== helpKey) (helpKey = key), hud.html('help', html)
    if (where === 'tour') {
      hud.html('start', `<div>graduation flight over Aurelia · time-lapse ×${TOUR_WARP}</div><div><kbd>F</kbd>take the stick &nbsp; <kbd>B</kbd>begin over the Cistern &nbsp; <kbd>C</kbd>start in the city${saved ? ' &nbsp; <kbd>Enter</kbd>continue' : ''}</div>`)
      hud.text('readout', '')
      hud.text('mode', `tour · ${director.shot} cam`)
    } else if (where === 'ship') {
      const vr = pilot.vRel.length()
      worldToBase(hero.position, _a)
      _b.copy(hero.position).sub(vesk.pos).normalize()
      const vs = pilot.vRel.dot(_b)
      const lines = [
        `SPEED  ${mps(vr).padEnd(11)}${pilot.mode === 'flight' ? `set ${mps(pilot.setSpeed)}` : ''}`,
        `ALT    ${pilot.alt < 200e3 ? km(pilot.alt) : km(hero.position.distanceTo(vesk.pos)) + ' to Vesk'}`,
        pilot.alt < 50e3 ? `V/S    ${mps(vs)}` : '',
        `Δv     ${mps(pilot.dv)}`,
        `WARP   ×${warp}${pilot.mode === 'auto' ? ' (auto)' : ''}${pilot.mode === 'auto' ? `   ETA ${duration(pilot.eta())}` : ''}`,
        `DOSE   ${dose.toFixed(3)} mSv`,
      ]
      hud.text('readout', lines.filter(Boolean).join('\n'))
      hud.text('mode', `${pilot.mode === 'auto' ? 'autopilot' : pilot.mode} · ${director.shot} cam`)
    } else {
      const v = Math.hypot(walker.vel.x, walker.vel.z)
      const place = { outside: 'outside', lock: `airlock · ${Math.round(cistern.pressure)} kPa`, hab: 'surface hab', lift: `lift · ${Math.round(walker.pos.y - HAB.floor)} m`, cave: 'the Cistern' }[loc]
      const lines = [`ON FOOT · ${place}`, `GAIT   ${walker.gait} · Froude ${walker.froude.toFixed(2)}`, `SPEED  ${mps(v)}`, `DOSE   ${dose.toFixed(3)} mSv`]
      hud.text('readout', lines.join('\n'))
      hud.text('mode', walker.firstPerson ? 'first person' : 'third person')
    }
    // the clock, and the sun as the Cistern sees it
    _a.set(0, 1, 0).applyQuaternion(baseQuatWorld(_q))
    const el = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_a.dot(S), -1, 1)))
    hud.text('clock', `${dateText(clock.t)} · Cistern sun ${el >= 0 ? '+' : ''}${el.toFixed(0)}°`)
    // what E does
    const act = where === 'foot' ? action() : where === 'ship' && pilot.mode === 'landed' ? 'exit' : undefined
    const label = { board: 'board the ship', outer: 'cycle the airlock (out)', inner: 'cycle the airlock (in)', lift: cistern.liftMoving ? 'lift moving…' : 'ride the lift', wren: 'talk to WREN', exit: 'step out', recorder: "pull KESTREL's recorder", town: townAct.label }
    hud.html('prompt', act ? `<kbd>E</kbd>${label[act]}` : '')
    // the perf overlay
    if (document.body.classList.contains('perf')) {
      const r = perf.report() as Record<string, number>
      hud.text('perf', `fps ${r.fps}  p99 ${r.p99} ms  max ${r.max}\nover 17 ms: ${r.over17}/${r.frames}\ndraws ${r.draws}  tris ${(r.triangles / 1e6).toFixed(2)}M\nprograms ${r.programs}  textures ${r.textures}\nterrain tiles ${terrain.stats.tiles} (L${terrain.stats.level}) · building ${terrain.stats.building}`)
    }
  }

  // How much of the sun is in view (for the lens): on screen, and not behind a body. Camera-relative.
  const fwd = new THREE.Vector3()
  const block = (c: THREE.Vector3, r: number) => {
    _d.copy(c).sub(camWorld)
    const t = _d.dot(S)
    if (t <= 0) return 1
    const miss = Math.sqrt(Math.max(_d.lengthSq() - t * t, 0))
    return THREE.MathUtils.smoothstep(miss, r * 0.995, r * 1.03)
  }
  const sunVisibility = (enclosed: boolean) => {
    if (enclosed) return 0
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
    if (fwd.dot(S) < 0.2) return 0
    sunAt.copy(S).multiplyScalar(SKY_DIST).project(camera)
    if (Math.abs(sunAt.x) > 1.15 || Math.abs(sunAt.y) > 1.15) return 0
    const seenAmt = THREE.MathUtils.smoothstep(1.15 - Math.max(Math.abs(sunAt.x), Math.abs(sunAt.y)), 0, 0.25)
    return seenAmt * block(aurelia.pos, AURELIA.radius) * block(vesk.pos, VESK.radius * 0.995)
  }

  // the sun's height over the local horizon at a world point near Vesk (1 well up, 0 set)
  const sunUp = (p: THREE.Vector3) => {
    _d.copy(p).sub(vesk.pos).normalize()
    return THREE.MathUtils.smoothstep(_d.dot(S), -0.03, 0.05)
  }

  // Is a point (base frame) in the sun's shadow: behind one of the old town's walls or domes, or a rise in the ground
  // toward the sun? (For your eyes' adaptation: 10 times a second, ~170 boxes and a few ground samples.)
  const _eye = new THREE.Vector3()
  let slab0 = 0, slab1 = 0
  const slab = (o: number, d: number, lo: number, hi: number) => {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) slab0 = Infinity
      return
    }
    const a = (lo - o) / d, c = (hi - o) / d
    slab0 = Math.max(slab0, Math.min(a, c))
    slab1 = Math.min(slab1, Math.max(a, c))
  }
  const _sun = new THREE.Vector3()
  const inShade = (p: THREE.Vector3) => {
    _sun.copy(S).applyQuaternion(baseQuatWorld(_q).invert())
    if (_sun.y <= 0) return true
    const dx = _sun.x, dy = _sun.y, dz = _sun.z
    for (const b of w.townBoxes) {
      // slab test along the ray toward the sun
      slab0 = 0
      slab1 = 3000
      slab(p.x, dx, b.x0, b.x1)
      slab(p.y, dy, b.y0, b.y1)
      slab(p.z, dz, b.z0, b.z1)
      if (slab0 <= slab1) return true
    }
    for (const c of w.townDiscs) {
      // closest approach of the ray to the cylinder's axis, in plan
      const h = Math.hypot(dx, dz)
      if (h < 1e-6) continue
      const ex = c.x - p.x, ez = c.z - p.z
      const t = (ex * dx + ez * dz) / (h * h)
      if (t < 0) continue
      const mx = p.x + dx * t - c.x, mz = p.z + dz * t - c.z
      if (mx * mx + mz * mz > c.r * c.r) continue
      const y = p.y + dy * t
      if (y > c.y0 && y < c.y1) return true
    }
    for (const t of RISE) if (groundY(p.x + dx * t, p.y + dy * t, p.z + dz * t) > p.y + dy * t) return true
    return false
  }

  // ---- Ren and Teo, flying patrol circuits over the Cistern and the old town (kinematic, in the base frame)
  const PATROL = [
    { cx: -1300, cz: -300, r: 1900, h: 650, v: 150, dir: 1 },
    { cx: -800, cz: 400, r: 2700, h: 950, v: 190, dir: -1 },
  ]
  const CHATTER: [string, string][] = [
    ['REN', 'Look who finally made it to Vesk. Teo and I have been flying circles over the Cistern for an hour.'],
    ['TEO', "It's called a patrol, Ren. Welcome down, hotshot. Try not to land on WREN."],
    ['REN', "If you get bored, the old town's lights are two kilometres west of the pad. Two thousand people under two metres of dirt, complaining about all of it."],
    ['TEO', "Neis keeps asking us to fly the gap in the Shoals. I keep telling him the Combine doesn't pay for ghosts."],
    ['REN', 'Do you ever look at the Shoals at night and think one of the stars is in the wrong place?'],
  ]
  let chatT = 25, chatN = 0
  const _pq = new THREE.Quaternion()
  const patrol = (dt: number) => {
    worldToBase(camWorld, _a)
    const near = _a.lengthSq() < 80e3 * 80e3
    for (let i = 0; i < wings.length; i++) {
      const s = wings[i], P = PATROL[i]
      s.group.visible = near
      for (const tr of s.trails) tr.mesh.visible = false
      if (!near) continue
      const ang = (P.dir * P.v * clock.t) / P.r + i * 2.1
      _a.set(P.cx + Math.cos(ang) * P.r, P.h + 60 * Math.sin(ang * 3), P.cz + Math.sin(ang) * P.r)
      baseToWorld(_a, s.position)
      // nose along the circle, banked into it
      _b.set(-Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(P.dir) // forward
      _c.set(P.cx - _a.x, 0, P.cz - _a.z).normalize().multiplyScalar(0.32).add(UP).normalize() // up, leaning in
      _d.copy(_b).negate() // back (+z)
      const right = _a.crossVectors(_c, _d).normalize()
      _c.crossVectors(_d, right)
      _pq.setFromRotationMatrix(_m.makeBasis(right, _c, _d))
      s.quaternion.copy(baseQuatWorld(_q)).multiply(_pq)
      vesk.surfaceVel(s.position, s.velocity).add(_b.applyQuaternion(_q).multiplyScalar(P.v))
      s.throttle = 0.9
      s.belly = 0
    }
    // the radio, now and then, while you're near the Cistern
    if (near && where !== 'tour' && chatN < CHATTER.length && (chatT -= dt) < 0) {
      chatT = 70
      hud.say(...CHATTER[chatN++], 8)
    }
  }

  // ---- the Glint: the near mouth rides round with the Shoals; fly in and you come out at Cinder
  let realm: 'home' | 'cinder' = 'home'
  let away = 0 // real seconds at Cinder, this trip
  let grace = 0 // s after coming through, before a mouth can take you again
  const _ap = new THREE.Vector3()
  const glintApproach = () => {
    glintAt(clock.t, glintAp)
    return glintAp.addScaledVector(_ap.copy(glintAp).normalize(), 1500)
  }
  // near the Glint (or at Cinder) the flight computer flies relative to it, not to Vesk
  pilot.local = (p, out) => (realm === 'cinder' ? (out.set(0, 0, 0), true) : p.distanceTo(glintPos) < 60e3 ? (glintVel(clock.t, out), true) : false)
  const flash = document.getElementById('flash')!
  // what's shown, and where the light comes from, on each side
  const setRealm = (to: 'home' | 'cinder') => {
    realm = to
    const home = to === 'home'
    planet.group.visible = rocks.group.visible = w.veskGroup.visible = w.sky.group.visible = w.glint.visible = home
    w.cinder.group.visible = !home
    scene.background = home ? w.homeSky : w.farSky
    lights.sunLight.color.set(home ? 0xfff2e2 : 0xffc88a)
    lights.sunLight.position.copy(home ? S : _d.copy(HOLE).normalize())
  }
  const travel = (to: 'home' | 'cinder') => {
    const from = realm === 'home' ? glintPos : CINDER, into = to === 'home' ? glintPos : CINDER
    const vFrom = realm === 'home' ? glintVel(clock.t, glintV) : ZERO
    const vRel = _a.copy(hero.velocity).sub(vFrom)
    const dir = _b.copy(vRel.lengthSq() > 1 ? vRel : _c.copy(hero.position).sub(from)).normalize()
    hero.position.copy(into).addScaledVector(dir, GLINT_R + 90)
    hero.velocity.copy(vRel).add(to === 'home' ? glintVel(clock.t, _c) : ZERO)
    grace = 3
    flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 2200, easing: 'ease-out' })
    sound.reveal()
    setRealm(to)
    const home = to === 'home'
    if (!home) {
      away = 0
      if (step !== 'cinder' && step !== 'free') advance('cinder')
      once('cinder', () => {
        hud.say('', "SHIP · No stars I know. Clock rate 0.95 of Aurelia standard. Position: unknown.", 7)
        hud.say('', 'SHIP · Gravitational source 290,000 km off, about ten million suns. It is not emitting anything. Its disk is.', 8)
        hud.say('', 'SHIP · Structures 1.6 km off. Not ours.', 6)
      })
    } else if (step === 'cinder') {
      const ship = away * CLOCK_RATE
      hud.say('VARGA', `You were gone ${duration(away)}. WREN's clock agrees. Yours says ${duration(ship)}.`, 8)
      hud.say('NEIS', "Five percent slow. Its far mouth sits deep in that hole's well. Ilse, it's a door, and it's a clock. Someone built this.", 9)
      hud.say('REN', "And I'm going through next. Don't argue.", 6)
      hud.say('', 'END OF THE PROLOGUE · the Glint is open. Free roam: the town, the gates, the Shoals.', 10)
      pay(1000, 'first through the Glint')
      advance('free')
    }
  }
  const glints = (dt: number) => {
    grace = Math.max(0, grace - dt)
    if (realm === 'cinder') away += dt
    if (where !== 'ship') return
    if (realm === 'home') {
      const d = hero.position.distanceTo(glintPos)
      if (d < 6000 && (step === 'glint' || step === 'cinder'))
        once('glint-seen', () => {
          sound.reveal()
          hud.say('NEIS', "There. Three hundred metres across, and the stars inside it are wrong. That isn't our sky.", 8)
          hud.say('VARGA', 'Pilot, hold position. That is an order I would like you to think about.', 7)
          hud.say('REN', 'Or don\'t think about it. One of us has to go and look.', 6)
        })
      if (d < GLINT_R * 0.9 && grace === 0) travel('cinder')
    } else if (hero.position.distanceTo(CINDER) < GLINT_R * 0.9 && grace === 0) travel('home')
  }

  // ---- the frame
  let last = 0
  let lastP = 101
  let markOn = false
  let townMark = false // the marker is a town job's (city/jobs.ts)
  const _bub = new THREE.Vector3()
  let sunSeen = 0
  let exposure = 1
  let shaded = false
  let domeIn = 0 // how far inside the dome the eye is (0 outside, 1 in)
  let fpsT = 0, fpsN = 0
  const toWarp = (warp: number) => (clock.warp = warp)

  hud.show('start', true)
  if (new URLSearchParams(location.search).has('town')) townStart()
  let frames = 0

  renderer.setAnimationLoop(t => {
    // at most 60 frames a second: a 120 Hz screen would otherwise draw twice as often for nothing
    if (last && t - last < 10) return
    if (last) quality.tick(t - last), perf.frame(t - last)
    if (++frames === 90) perf.arm() // the post passes compile on the first frames; after that, nothing should
    const dtReal = paused ? 0 : last ? Math.min((t - last) / 1000, 0.05) : 1 / 60
    last = t
    const time = t / 1000

    // -- the universe clock
    let warp = 1
    if (where === 'tour') warp = TOUR_WARP
    else if (where === 'ship') {
      if (pilot.mode === 'auto') {
        const d = hero.position.distanceTo(pilot.target ? pilot.target() : holdPoint())
        warp = WARPS[d > 1e6 ? 3 : d > 6e4 ? 2 : d > 4e3 ? 1 : 0] // real time only for the last few kilometres
      } else if (pilot.mode === 'landed') warp = WARPS[warpWant]
      else if (pilot.mode === 'flight') warp = WARPS[Math.min(warpWant, pilot.alt > 5e5 ? 3 : pilot.alt > 5e4 ? 2 : pilot.alt > 5e3 ? 1 : 0)]
    }
    if (realm === 'cinder') warp = 1
    toWarp(warp)
    const dtSim = dtReal * clock.warp
    clock.dt = dtSim
    clock.real = dtReal
    clock.t += dtSim
    if (sleepT >= 0) {
      sleepT += dtReal
      if (sleepT > 1.4 && !slept) {
        slept = true
        clock.t += 4.2 * 86400 // (Vesk's days and nights are about four Earth days each: units.ts)
      }
      if (sleepT > 3.4) {
        sleepT = -1
        slept = false
        hud.say('', airUniforms.uDay.value > 0.5 ? 'You wake. Morning over Vesk Station.' : 'You wake. Night has come to Vesk Station: the windows are lit.', 5)
      }
    }
    updateSystem(clock.t)
    glintAt(clock.t, glintPos)
    w.glint.position.copy(glintPos)

    // -- whatever you're driving
    frameVel.set(0, 0, 0)
    if (where === 'tour' || peel >= 0) {
      if (where === 'tour') {
        if (hero.position.distanceTo(route[wp]) < 160e3) wp = (wp + 1) % route.length
        steerToward(hero, route[wp], spinWant, 1.6)
        integrate(hero, spinWant, CRUISE, dtReal, dtSim)
        avoid(hero, aurelia.pos, AURELIA.radius + 22e3)
        hero.throttle = 0.6
      }
      // wingmen: in formation (kinematic, with a little life), then peeling away when you take the stick
      fwd.set(0, 0, -1).applyQuaternion(hero.quaternion)
      for (let i = 0; i < wings.length; i++) {
        const s = wings[i]
        if (peel < 0) {
          _a.copy(SLOTS[i]).add(_b.set(Math.sin(time * 0.7 + i * 2) * 0.6, Math.sin(time * 0.53 + i) * 0.4, 0)).applyQuaternion(hero.quaternion)
          s.position.copy(hero.position).add(_a)
          s.quaternion.slerp(hero.quaternion, 1 - Math.exp(-dtReal * 3))
          s.velocity.copy(hero.velocity)
          s.throttle = hero.throttle
        } else if (s.group.visible) {
          _q.setFromAxisAngle(_a.set(0, 1, 0).applyQuaternion(s.quaternion), (i ? -0.12 : 0.12) * dtReal)
          s.quaternion.premultiply(_q)
          s.velocity.applyQuaternion(_q).multiplyScalar(1 + dtReal * 0.4)
          s.position.addScaledVector(s.velocity, dtSim)
          s.throttle = 1.4
          if (peel > 20) {
            s.group.visible = false
            for (const tr of s.trails) tr.mesh.visible = false
          }
        }
      }
      if (peel >= 0) peel += dtReal
    }
    if (where !== 'tour' && peel > 20) patrol(dtReal)
    controls.take(look)
    if (where === 'ship') {
      const fast = controls.shift
      input.fast = fast
      const rate = dtReal > 0 ? 1 / dtReal : 0
      if (pilot.mode === 'flight') {
        // the mouse turns the ship like it turns your head (rates, so the nose stops when the mouse does)
        input.spin.set(
          THREE.MathUtils.clamp(-look.y * rate * 0.85, -2.4, 2.4),
          THREE.MathUtils.clamp(-look.x * rate * 0.85, -1.9, 1.9),
          (k('KeyA') - k('KeyD') + k('KeyQ') - k('KeyE')) * 1.9,
        )
        const ds = k('KeyW') - k('KeyS')
        if (ds) pilot.setSpeed = THREE.MathUtils.clamp(pilot.setSpeed + ds * (30 + pilot.setSpeed * 0.9) * dtReal, 0, 20000)
        if (fast && pilot.boost < 0.05) sound.boostKick()
        pilot.boost += ((fast ? 1 : 0) - pilot.boost) * (1 - Math.exp(-dtReal * (fast ? 3 : 2)))
      } else {
        pilot.boost *= Math.exp(-dtReal * 3)
        input.fwd = k('KeyW') - k('KeyS')
        input.right = k('KeyD') - k('KeyA')
        input.up = k('Space') - k('KeyC')
        input.yaw = THREE.MathUtils.clamp((look.x * rate) / 0.9, -3, 3)
      }
      pilot.update(input, dtReal, dtSim)
      glints(dtReal)
      gates(time)
      pilot.nearVelocity(frameVel)
      // refuel on the pad
      if (pilot.mode === 'landed') {
        worldToBase(hero.position, _a)
        if (Math.hypot(_a.x, _a.z) < PAD.r && pilot.dv < DV_FULL) {
          pilot.dv = Math.min(DV_FULL, pilot.dv + 4000 * dtSim)
          if (pilot.dv >= DV_FULL && !refuelled) (refuelled = true), hud.say('WREN', 'Tanks full.', 3)
        }
      }
    }
    if (where === 'foot') {
      // the parked ship rides with Vesk while you're away from it (Vesk moves at 300 m/s round Aurelia)
      pilot.update(idle, dtReal, dtSim)
      walkInput.fwd = k('KeyW') - k('KeyS') + k('ArrowUp') - k('ArrowDown')
      walkInput.right = k('KeyD') - k('KeyA') + k('ArrowRight') - k('ArrowLeft')
      walkInput.fast = controls.shift
      walkInput.hold = k('Space') > 0
      walkInput.slow = k('KeyC') > 0
      walkInput.look.x += look.x
      walkInput.look.y += look.y
      loc = cistern.where(walker.pos)
      walkWorld.pressurised = loc === 'hab' || loc === 'lift' || loc === 'cave' || (loc === 'lock' && cistern.pressure > 90) || homes.inside
      if (sleepT >= 0) walkInput.fwd = walkInput.right = 0
      walker.update(walkInput, dtReal, walkWorld)
      if (walker.flying && loc !== 'outside') walker.flying = false
      keepToDome()
      if (step === 'town' && Math.hypot(walker.pos.x - w.townPos.x, walker.pos.z - w.townPos.z) < 48) {
        hud.say('VARGA', "Welcome to Vesk Station. Forty years old, two thousand people, and the shielding's failing a little more every year. That's why we're digging the Cistern.", 10)
        hud.say('REN', "Told you it was a dump. A cosy dump. Teo's buying.", 6)
        hud.say('NEIS', "Pilot, when you've a moment: KESTREL's maps put the gap in the Shoals 1,370 km out from Aurelia. I'd very much like someone to go and look.", 10)
        pay(300, 'reached Vesk Station')
        advance('glint')
      }
      if (step === 'ice') {
        const i = nearestIce(walker.pos)
        if (i >= 0 && props.icePos[i].distanceTo(walker.pos) < 2.2) {
          props.takeIce(i)
          const n = props.taken.filter(Boolean).length
          pay(60, `ice core ${n}/${ICE_N}`)
          if (n === ICE_N) {
            hud.say('VARGA', 'Seven cores: a week of water for the Cistern. Good work.', 6)
            hud.say('NEIS', "Now a favour. KESTREL died halfway along my survey line. Fly the rest for me: ten gates from the wreck back to your pad, low and steady. Quick is good; the rim's shadow is moving.", 11)
            advance('survey')
          }
        }
      }
      loc = cistern.where(walker.pos)
      if (loc !== lastLoc) {
        if (loc === 'hab') once('hab', () => hud.say('WREN', 'Welcome in. The lift at the far end goes down to the Cistern.', 6))
        if (loc === 'cave')
          once('cave', () =>
            hud.say('VARGA', "Welcome to the Cistern, pilot. Sixty metres of basalt over your head. Up top you'd take a year of Aurelia's radiation every two days; down here it's about what you'd get at home.", 11),
          )
        if (lastLoc === 'lock' && loc === 'hab') autosave('airlock')
        lastLoc = loc
      }
    } else loc = 'outside'
    cistern.update(dtReal, _c.copy(S).applyQuaternion(baseQuatWorld(_q).invert()))

    // -- the dose ledger (mSv/h, PLAN.md §5.6)
    const perHour =
      where === 'tour' ? 0
      : where === 'foot' ? (loc === 'outside' ? DOSE.surface : loc === 'cave' || (loc === 'lift' && walker.pos.y < -10) ? DOSE.deep : DOSE.thinCover)
      : hero.position.distanceTo(aurelia.pos) < AURELIA.radius * 3 ? DOSE.aurelia
      : DOSE.space * 0.8
    dose += (perHour * dtSim) / 3600

    // -- the camera, in world coordinates (float64)
    const enclosed = where === 'foot' && (loc === 'hab' || loc === 'cave' || loc === 'lift' || (loc === 'lock' && cistern.outer.open < 0.05))
    if (where === 'foot') {
      walker.camera(_a, camQuat, dtReal)
      if (!walker.firstPerson && loc === 'outside') _a.y = Math.max(_a.y, groundY(_a.x, _a.y + 3, _a.z) + 0.4)
      camB.copy(_a)
      lookB.set(0, 0, -1).applyQuaternion(camQuat)
      if (magic.shake > 0) _a.add(_pe.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(magic.shake * 2))
      baseToWorld(_a, camWorld)
      camQuat.premultiply(baseQuatWorld(_q))
      camera.quaternion.copy(camQuat)
      camera.up.set(0, 1, 0).applyQuaternion(baseQuatWorld(_q))
    } else {
      // trails and the fly-by camera are dragged along with motion faster than SHOW_SPEED (see Trail.push)
      shown.copy(hero.velocity).sub(frameVel)
      const d = shown.length() * dtSim, cap = SHOW_SPEED * dtReal
      drag.copy(shown).multiplyScalar(d > cap ? dtSim * (1 - cap / d) : 0).addScaledVector(frameVel, dtSim)
      const showSpeed = Math.min(shown.length() * clock.warp, SHOW_SPEED)
      _b.copy(hero.position).sub(vesk.pos).normalize()
      director.update(hero, dtReal, pilot.boost, showSpeed, drag, pilot.alt < 30e3 && where === 'ship' ? _b : undefined)
      camWorld.copy(camera.position)
      // never under the ground
      if (where === 'ship' && pilot.alt < 2000) {
        vesk.toBody(camWorld, _a)
        const r = terrain.heightAt(_a.x, _a.y, _a.z) + 1.2
        if (_a.length() < r) vesk.toWorld(_a.setLength(r), camWorld)
      }
    }
    if (frozen) {
      camera.position.copy(frozen.from)
      camera.up.copy(frozen.up)
      camera.lookAt(frozen.at)
      camWorld.copy(frozen.from)
    }
    // your powers, and the world's time (slowed by them: you aren't)
    const wdt = dtReal * (1 - 0.8 * magic.slowK)
    powers(dtReal, wdt)
    camera.position.set(0, 0, 0)
    root.position.copy(camWorld).negate()
    const fov = where === 'foot' ? (walker.firstPerson ? 75 : 62) + walker.kick * 7 : 62 + pilot.boost * 16
    if (Math.abs(camera.fov - fov) > 0.01) (camera.fov += (fov - camera.fov) * (1 - Math.exp(-dtReal * 4))), camera.updateProjectionMatrix()

    // -- the world, now the camera's where it is
    w.veskGroup.position.copy(vesk.pos)
    w.veskGroup.quaternion.copy(vesk.quat)
    for (const s of ships) s.animate(time, camWorld, drag)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()

    planet.group.visible = rocks.group.visible = terrain.mesh.visible = cistern.exterior.visible = !enclosed && realm === 'home'
    w.sky.group.visible = !enclosed && realm === 'home'
    _a.copy(camWorld)
    worldToBase(_a, _b)
    const nearBase = _b.lengthSq() < 25e6 // within 5 km: the Cistern, the wreck and the old town
    w.town.group.visible = !enclosed && _b.lengthSq() < 60e3 * 60e3
    w.town.update(time, dtReal)
    domeIn = updateAir(w.town.group, w.town.group.visible && nearBase && realm === 'home', time)
    if (where === 'foot' && w.town.group.visible && nearBase && realm === 'home') townPlay(wdt)
    else sound.radio(0)
    fireworks.update(wdt)
    {
      // the dome's sky and its grass only from under it (from outside, through the glass, you see the town)
      const e = airUniforms.uEye.value, near = airUniforms.uDomeOn.value > 0 && Math.hypot(e.x, e.z) < DOME.r + 40 && e.y < 160
      w.town.dome.sky.visible = domeIn > 0
      // (from well inside, the only sky beyond the dome's own is through its gates, seen through all its air: the haze)
      const bg = domeIn > 0.999 ? airUniforms.uHaze.value : realm === 'home' ? w.homeSky : w.farSky
      if (scene.background !== bg) scene.background = bg
      w.meadow.visible = near
      if (near) updateMeadow(e)
      if (domeIn > 0 || near) w.town.trees.update(e)
      airUniforms.uPush.value.set(e.x, e.z, 0.9, where === 'foot' ? 1.1 : 0)
    }
    if (realm === 'cinder') w.cinder.update(time), w.cinder.faceHalo(camera.quaternion)
    else (w.glint.material as THREE.ShaderMaterial).uniforms.uTime.value = time
    cistern.interior.visible = where === 'foot' && (loc !== 'outside' || (_b.x > 20 && _b.x < 40 && Math.abs(_b.z) < 12))
    // the sun's shadows, when you're near enough the ground on Vesk for them to matter and the sun's up there
    const shadowsOn = !enclosed && realm === 'home' && camWorld.distanceTo(vesk.pos) < VESK.radius + 6000 && sunUp(camWorld) > 0
    terrain.keep = shadowsOn ? 450 : 0
    terrain.enclosed = domeIn > 0.999 // (see Terrain.windows)
    terrain.update(vesk.toBody(camWorld, _a), vesk.quat, _b.copy(vesk.pos).sub(camWorld), camera)
    // rocks on the ground near you; few and small on the Cistern's graded apron and the town's streets
    w.scatter.update(camera.projectionMatrix.elements[5] * renderer.domElement.height * 0.5)
    w.scatter.clear(0, w.baseGroup.localToWorld(_clr.set(30, 0, 20)), 70, 150, 0.12, 0.05)
    w.scatter.clear(1, w.baseGroup.localToWorld(_clr.copy(w.townPos)), 400, 470, 0.15, 0.05)
    w.terrain.uniforms.uTown.value.set(_clr.x, _clr.y, _clr.z, 400)
    // boulders round you near the base (on foot, or flying low over it)
    worldToBase(camWorld, _bld)
    w.boulders.update(_bld, realm === 'home' && !enclosed && Math.hypot(_bld.x, _bld.z) < 6000 && _bld.y < 800, groundY)
    planet.update(system.aureliaSpin, system.cloudSpin, camera, S)
    rocks.update(dtReal, clock.t)
    _view.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), THREE.WebGLCoordinateSystem, camera.reversedDepth)
    cistern.lamps.update(nearBase, _view, domeIn > 0.999 ? 1 : -1)

    // -- light
    const tu = terrain.uniforms
    tu.uSun.value.copy(S)
    tu.uShine.value.copy(aurelia.pos).sub(vesk.pos).normalize()
    // Aurelia-shine on Vesk: brightest when Aurelia is full as seen from Vesk (Vesk on the night side). Boosted well
    // past the real ~1e-4 of sunlight so the night ground reads at all.
    const full = (1 - _a.copy(vesk.pos).sub(aurelia.pos).normalize().dot(S)) / 2
    tu.uShineCol.value.set(0.35, 0.55, 0.9).multiplyScalar(0.025 * full)
    baseLight.uSun.value.copy(S)
    _a.set(0, 1, 0).applyQuaternion(baseQuatWorld(_q))
    baseLight.uSunI.value = THREE.MathUtils.smoothstep(_a.dot(S), -0.03, 0.05)
    baseLight.uUp.value.copy(_a)
    airUniforms.uDay.value = THREE.MathUtils.smoothstep(_a.dot(S), -0.06, 0.12) // (the dome's sky follows the sun)
    const nearV = camWorld.distanceTo(vesk.pos) < VESK.radius + 30e3
    lights.sunLight.intensity = enclosed ? 0 : 3.2 * (nearV ? sunUp(camWorld) : 1)
    lights.ambient.intensity = enclosed ? 0.9 : 0.4
    const focus = where === 'foot' ? baseToWorld(walker.pos, _c) : hero.position
    _a.copy(focus).sub(aurelia.pos)
    const dA = _a.length()
    _a.divideScalar(dA)
    lights.shine.position.copy(_a).negate()
    lights.shine.intensity = enclosed ? 0 : Math.max(0, _a.dot(S) * 0.8 + 0.15) * Math.min(1, (AURELIA.radius / dA) ** 2 * 2.5) * 1.6
    lights.fill.position.copy(camWorld).sub(focus).normalize()
    if (lights.fill.position.lengthSq() < 0.5) lights.fill.position.set(0, 1, 0)
    lights.fill.intensity = enclosed ? 0.35 : 0.75

    // -- effects
    const st = w.sky.stars.material as THREE.ShaderMaterial
    st.uniforms.pixelRatio.value = quality.ratio
    st.uniforms.time.value = time
    // Your eyes (or the visor's camera): standing in shade they open up over a second or two. And by day on the
    // surface, exposed for sunlit ground, the sky is black: the stars and the Milky Way are far too faint to show.
    // (under the dome there's a sky to light the shade: no need)
    // (and in a house's rooms, lit only through their windows, they open up too)
    const wantExp = where === 'foot' && !enclosed && loc === 'outside' && shaded && domeIn < 0.5 ? 1.3 : homes.inside && where === 'foot' ? 1.5 : 1
    exposure += (wantExp - exposure) * (1 - Math.exp(-dtReal * 1.4))
    // (asleep: the eyes close, and open again on another time of day)
    const lids = sleepT < 0 ? 1 : sleepT < 1.2 ? 1 - sleepT / 1.2 : sleepT < 2 ? 0 : Math.min(1, (sleepT - 2) / 1.4)
    finish.uniforms.toneMappingExposure.value = exposure * lids * lids
    finish.uniforms.uLook.value = domeIn
    finish.uniforms.uIndoor.value = homes.inside && where === 'foot' ? 1 : 0
    finish.uniforms.uSlow.value = magic.slowK
    // (under the dome light is in Small Magic's units times K: what glows there is K times as bright)
    bloom.threshold = 2.2 * (1 + (K - 1) * domeIn)
    const day = realm === 'home' ? sunUp(camWorld) * (1 - THREE.MathUtils.smoothstep(camWorld.distanceTo(vesk.pos) - VESK.radius, 3000, 40000)) : 0
    st.uniforms.gain.value = 1 - 0.96 * day
    scene.backgroundIntensity = 1 - 0.96 * day
    ;(w.sky.sun.material as THREE.ShaderMaterial).uniforms.time.value = time
    w.sky.sun.quaternion.copy(camera.quaternion)
    shown.copy(hero.velocity).sub(frameVel)
    if (shown.lengthSq() > 1e-6) shown.setLength(Math.min(shown.length() * clock.warp, SHOW_SPEED))
    motes.lines.visible = where !== 'foot' && pilot.alt > 400
    motes.update(camWorld, shown)
    // dust kicked up under the ship
    if (where === 'ship' && pilot.alt < 40 && hero.belly > 0.02) {
      _a.copy(hero.position).sub(vesk.pos)
      vesk.dirToBody(_a, _b).normalize()
      const r = terrain.heightAt(_b.x, _b.y, _b.z)
      _a.setLength(r).add(vesk.pos).sub(camWorld)
      _b.copy(hero.position).sub(vesk.pos).normalize()
      const k = 1 - pilot.alt / 40
      plume.update(dtReal, _a, _b, Math.min(1, hero.belly) * k * k, sunUp(hero.position), VESK.gravity)
    } else plume.update(dtReal, _a.set(0, 0, 0), UP, 0, 0, VESK.gravity)

    // the lens
    // (in a house's room the sun's behind its walls: what comes through the windows is the room's own sunbeams)
    sunSeen += (sunVisibility(enclosed || loc !== 'outside' || realm === 'cinder' || (homes.inside && where === 'foot')) - sunSeen) * (1 - Math.exp(-dtReal * 10))
    finish.uniforms.sun.value.set(sunAt.x * 0.5 + 0.5, sunAt.y * 0.5 + 0.5)
    finish.uniforms.sunSeen.value = sunSeen
    finish.uniforms.tDepth.value = composer.readBuffer.depthTexture
    finish.uniforms.uTexel.value.set(1 / composer.readBuffer.width, 1 / composer.readBuffer.height)
    finish.uniforms.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5])
    finish.uniforms.uNearFar.value.set(camera.near, camera.far)
    finish.uniforms.time.value = time % 100
    finish.uniforms.aspect.value = innerWidth / innerHeight

    renderer.info.reset()
    if (shadowsOn) w.shadows.render(renderer, scene, camWorld, _a.set(0, 0, -1).applyQuaternion(camera.quaternion))
    else w.shadows.off()
    // In a house's room the outside is drawn only where its open doorway shows it, and not at all with the door shut
    // (its windows are painted): it would all be hidden behind the room's walls, but its geometry costs as much as the
    // room. (After the shadows, which still need it.)
    const seen = where === 'foot' ? homes.outlook(doorway) : 0
    if (seen) for (const o of outside) if (o.visible && (seen === 1 || (o.frustumCulled && !doorway.intersectsObject(o)))) (o.visible = false), hidden.push(o)
    composer.render(dtReal)
    for (const o of hidden) o.visible = true
    hidden.length = 0

    // -- sound (through the hull or the suit: there's no air outside)
    const inShip = where === 'ship'
    sound.engine(inShip ? hero.throttle : 0, inShip ? hero.belly : 0, inShip ? pilot.boost : 0)
    sound.suit(where === 'foot', walker.exertion)
    sound.hiss(dtReal > 0 ? Math.min(1, Math.abs(cistern.pressure - lastP) / dtReal / 14) : 0)
    lastP = cistern.pressure
    sound.hum(cistern.liftMoving && where === 'foot' ? 1 : 0)

    // -- HUD
    hud.update(dtReal)
    if (where !== 'tour' && markOn) {
      // the objective's marker on your visor
      if (townMark) fromTown(jobs.target, target), (targetWorld = false)
      ;(targetWorld ? _a.copy(target) : baseToWorld(target, _a)).sub(camWorld)
      const dist = _a.length()
      _a.project(camera)
      const on = _a.z < 1 && Math.abs(_a.x) < 1.05 && Math.abs(_a.y) < 1.05 && dist > 3
      const name = townMark ? jobs.markName : realm === 'cinder' ? 'THE FAR MOUTH' : { land: 'CISTERN PAD', wren: 'WREN', kestrel: 'KESTREL', ice: 'ICE', survey: `GATE ${gateNext + 1}`, town: 'VESK STATION', glint: 'THE GAP', cinder: 'THE GLINT', free: '' }[step]
      hud.marker(on, ((_a.x + 1) / 2) * innerWidth, ((1 - _a.y) / 2) * innerHeight, `${name} · ${dist < 1000 ? Math.round(dist) + ' m' : km(dist)}`)
    } else hud.marker(false)
    // what someone in town just said, over their head
    bubbleT -= dtReal
    if (bubbleT > 0 && bubbleBy && where === 'foot') {
      fromTown(bubbleBy.head(_bub).setY(_bub.y + 0.25), _bub)
      baseToWorld(_bub, _a).sub(camWorld)
      const dist = _a.length()
      _a.project(camera)
      hud.bubble(_a.z < 1 && dist < 45 && Math.abs(_a.x) < 1 && Math.abs(_a.y) < 1, ((_a.x + 1) / 2) * innerWidth, ((1 - _a.y) / 2) * innerHeight)
    } else hud.bubble(false)
    fpsN++
    fpsT += dtReal
    if (fpsT > 0.5) {
      hud.text('stats', `${Math.round(fpsN / fpsT)} fps · ${quality.ratio.toFixed(2)}x · ${renderer.info.render.calls} draws`)
      fpsN = fpsT = 0
    }
    if ((hudT += dtReal) > 0.1) {
      hudT = 0
      shaded = where === 'foot' && inShade(_eye.copy(walker.pos).setY(walker.pos.y + 1.6))
      slowHud(clock.warp)
    }
  })
}
