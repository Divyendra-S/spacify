// Fighting (assasins-plan.md, "Part G: fighting that means something"). Everyone who fights has health, a stance,
// footwork and blows of their own, and takes blows as a body does: the head snaps round, they double over, they're
// knocked down and get up, or they're down for good. You fight with what you carry (1–6: fists, the wrist blade, the
// sword, throwing knives, smoke bombs, magic):
//   - a click is a blow, and clicks in a row a combo (the last one knocks them down); whoever's most in front of you is
//     the one, and you close in on them as you strike;
//   - a right-click as a blow comes at you (its bar flashes white) is a counter: a throw with your fists, a kill with a
//     blade; any other time it's a kick, which breaks a guard (they reel, dazed: anything lands);
//   - an orange flash is a blow you can't counter: Space jumps back from it;
//   - put someone down and for a moment the next is one blow (a streak);
//   - someone who hasn't seen you (from behind, in front unaware, on the run, from above as you drop, from a ledge
//     you're hanging from, two at once, or on the ground) is a kill with a blade or a sword, and choked or knocked out
//     with your fists. Paired clips (an attacker's and a victim's, made together) are lined up by where their hips began.
// Every blow that lands stops the world for a few hundredths of a second, shakes the view, throws sparks, flashes the
// body it hits and has a sound of its own. The watch (watch.ts) decides who's after you; here is how they fight. The
// village's wardens fight raiders here too, and anyone you punch may punch back.
// Clips: scripts/moves.json (each blow's `hit`, when it lands, and `reach`; a clip's drift, carried by the game).
// Nothing here makes a shader program: knives are the isles' material, the sparks are magic's, the bars are the DOM.
import * as THREE from 'three'
import type { Person } from '../city/folk'
import { sound } from '../audio/sound'
import type { Sparks } from '../fx/fireworks'
import type { Clip } from '../people/moves'
import { Suit } from '../people/suit'
import type { Walker } from '../people/walker'
import { folkGround, type IsleFolk } from './folk'

/** What the watch (watch.ts) tells the fights, and is told. */
export interface Eyes {
  readonly notoriety: number
  readonly flee: Person | null
  /** the watch of the town you're in (in a raid at home, the raiders) */
  foes(): readonly Person[]
  /** one of them is after you */
  chasing(p: Person): boolean
  /** after you now (hit, or they saw it) */
  alarm(p: Person): void
  /** you hit someone: any guard who saw is after you */
  witness(): void
  /** up again after being knocked out: they look about where they lay */
  woke(p: Person): void
}

export const FISTS = 0, BLADE = 1, SWORD = 2, KNIVES = 3, SMOKE = 4, MAGIC = 5
export const WEAPONS = [
  { name: 'Fists', icon: '✊', tip: 'combos and kicks; knocks out, never kills' },
  { name: 'Wrist blade', icon: '🗡️', tip: 'quiet kills: from behind, above, a ledge, a crowd' },
  { name: 'Sword', icon: '⚔️', tip: 'open fights' },
  { name: 'Throwing knives', icon: '🔪', tip: 'from afar: a kill if they haven’t seen you' },
  { name: 'Smoke bombs', icon: '💨', tip: 'everyone near is blinded and dazed' },
  { name: 'Magic', icon: '✨', tip: 'the spells (the wheel picks one)' },
]

const CL = (n: string): Clip | undefined => Suit.moves?.clips[n]
const dur = (n: string) => CL(n)?.dur ?? 1
// when a blow lands (s into its clip): the packer's, or by hand for the first clips (made before it found them)
const OLD_HIT: Record<string, number> = { slash_in: 0.7, slash_out: 0.52, heavy: 1.33, stab: 0.45, air_kill: 0.2 }
const hitAt = (n: string) => CL(n)?.hit ?? OLD_HIT[n] ?? dur(n) * 0.45
// how far a blow reaches, body to body (m): the clip's reach, a sword's blade beyond the hand
const SWORDY = new Set(['slash_in', 'slash_out', 'heavy', 'sword_high', 'thrust'])
const reachOf = (n: string, h: number) => (CL(n)?.reach ?? 0.85) * h * 0.85 + (SWORDY.has(n) ? 0.75 : 0.2)

type React = 'head' | 'body' | 'big' | 'down' | 'back'
type Move = { clip: string; dmg: number; rate: number; react: React; lethal: boolean; brk?: boolean }
const mv = (clip: string, dmg: number, rate: number, react: React, lethal = false, brk = false): Move => ({ clip, dmg, rate, react, lethal, brk })
// yours: a chain a weapon, a click a link (the last one knocks them down); and a right-click's kick, which breaks a guard
const CHAIN: Move[][] = [
  [mv('jab', 1, 1.5, 'head'), mv('cross', 1, 1.45, 'head'), mv('hook', 1.5, 1.35, 'big'), mv('upper', 2.5, 1.3, 'down')],
  [mv('knife_stab', 2.5, 1.45, 'body', true), mv('elbow', 1, 1.45, 'head'), mv('knife_stab', 2.5, 1.45, 'big', true), mv('thrust', 4, 1.3, 'down', true)],
  [mv('slash_in', 2.5, 1.45, 'body', true), mv('slash_out', 2.5, 1.45, 'big', true), mv('sword_high', 3, 1.35, 'big', true), mv('heavy', 4.5, 1.35, 'down', true)],
]
const KICK: Move[] = [mv('kick_round', 2, 1.3, 'back', false, true), mv('kick_push', 1.5, 1.35, 'back', false, true), mv('sword_kick', 1.5, 1.35, 'back', false, true)]
// theirs: what it costs you (hurt, of 100), and its tell: white (1) you can counter, orange (2) you can only jump back from
type Blow = { clip: string; hurt: number; dmg: number; tell: 1 | 2; react: React }
const SWORD_BLOWS: Blow[] = [
  { clip: 'slash_in', hurt: 13, dmg: 2, tell: 1, react: 'body' }, { clip: 'slash_out', hurt: 13, dmg: 2, tell: 1, react: 'big' },
  { clip: 'heavy', hurt: 24, dmg: 3.5, tell: 2, react: 'down' }, { clip: 'sword_kick', hurt: 9, dmg: 1, tell: 1, react: 'back' },
]
const FIST_BLOWS: Blow[] = [
  { clip: 'jab', hurt: 5, dmg: 1, tell: 1, react: 'head' }, { clip: 'cross', hurt: 7, dmg: 1, tell: 1, react: 'head' },
  { clip: 'hook', hurt: 8, dmg: 1.5, tell: 1, react: 'big' }, { clip: 'kick_round', hurt: 12, dmg: 2, tell: 2, react: 'back' },
]
// a blow taken, by how it lands
const REACT: Record<React, string[]> = { head: ['hit_head_l', 'hit_head_m'], body: ['hit_body', 'hit_head_m'], big: ['hit_head_b', 'hit_body_b', 'hit_upper'], down: ['knock_down'], back: ['fly_back'] }
// the pairs: yours and theirs (`_a`, `_v`), how fast they're played, and when the blow lands (s into yours, at rate 1).
// Some of Mixamo's were made together (the throw, the slam, the sword fight: each clip's hips start where they stood);
// the rest were each moved to start at the origin, so the victim's true start (vx, vz: hip heights, the attacker's
// frame, facing -z) is put back by hand, from where the two come together (scripts/moves.json trims each to its
// part). The victim's put where that says, beside you, and the pair turned so they're the way you face.
const PAIR: Record<string, { vx: number; vz: number; rate: number; hit: number }> = {
  throw: { vx: 0, vz: 0, rate: 1.25, hit: 1.9 },
  slam: { vx: 0, vz: 0, rate: 1.4, hit: 5.0 },
  swordkill: { vx: 0, vz: 0, rate: 1.2, hit: 1.6 },
  upcut: { vx: 0, vz: -0.7, rate: 1.1, hit: 1.15 },
  strangle: { vx: 0, vz: -2.65, rate: 1.7, hit: 8.0 },
  assn: { vx: 0, vz: -1.9, rate: 1.3, hit: 1.6 },
  brutal: { vx: 0, vz: -2.0, rate: 1.3, hit: 1.1 },
}
// lying face down after these (they get up from the front); the rest, on their backs
const PRONE = new Set(['knock_down', 'fall_f', 'die_knees', 'die_back_knee', 'strangle_v', 'slam_v'])
const OUCH = ['Ugh!', 'Gah!', 'Hrk!', 'Argh!', 'Oof!']
const TAUNT = ['Come on, then!', 'Is that all?', 'You’ll pay for that.', 'Stand still!']
const CIV_FIGHT = ['You want a fight? Come on!', 'Right. You asked for it.', 'Oi! Put ’em up!']
const CIV_RUN = ['Help! Help!', 'Leave me alone!', 'Guards! Guards!', 'Somebody stop them!']
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]

const FOE = 0, ALLY = 1, CIV = 2, SPAR = 3
type Act = '' | 'atk' | 'hurt' | 'block' | 'step' | 'taunt' | 'down' | 'up' | 'pair' | 'dead'
/** One who fights: a guard, a raider, a champion, a warden, the trainer, or someone you've punched. */
export class Fighter {
  hp: number
  act: Act = ''
  clip = ''
  t = 0
  rate = 1
  blow: Blow | null = null
  landed = true
  aimX = 0 // (where their blow was aimed as it began: step aside and it misses)
  aimZ = 0
  foe: Fighter | null = null // whom they fight (null: you)
  engaged = false
  cool = 1 // s before they'll swing again
  guard = 0 // s of their guard up (only a kick gets through)
  blocks = 0
  run = 0 // blows taken in a row (a guard who's taken two catches the next, and swings back)
  dizzy = 0 // s reeling (from a kick through their guard, a snare, smoke)
  koT = 0 // s till they get up
  down = false
  dead = false
  prone = false
  looted = false
  angry = 0 // s a villager you hit fights back
  scared = 0 // s they run from you
  ring = 2.4 // how far off they circle
  dir = 1
  wait = 0
  closing = 0 // s left to come in and swing (it's their turn)
  flash = 0
  seen = -99 // (when last hit: their bar's shown a while)
  pushX = 0 // (knocked back: m/s, easing off)
  pushZ = 0
  mode = 'fight' // (the trainer's: what the lesson wants of them)
  arm: THREE.Object3D | null = null
  el: HTMLDivElement | null = null
  fill: HTMLElement | null = null
  trail: HTMLElement | null = null
  shownHp = -1
  trailHp = 0
  shownTell = -1
  on = false
  sx = -1
  sy = -1
  constructor(readonly p: Person, readonly side: number, readonly max: number, readonly sword: boolean, readonly champ: boolean, readonly block: number) {
    this.hp = max
    this.trailHp = max
  }
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _e = new THREE.Vector3()
const _c = new THREE.Color()
const _inv = new THREE.Matrix4(), _g = new THREE.Matrix4()
const _h = new THREE.Vector3(), _i = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Vector3(), _t = new THREE.Vector3()
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3()
const HOT = new THREE.Color(3.2, 1.6, 0.6), DUST = new THREE.Color(1.6, 1.5, 1.35), STEEL = new THREE.Color(2.2, 2.4, 2.8), SMOKE_C = new THREE.Color(0.32, 0.32, 0.34)

// a blade into a figure's right hand (once a figure): its grip across the palm, by the knuckles, the blade out on the
// thumb's side
export function grip(s: Suit, o: THREE.Object3D) {
  if (!s.mesh || o.userData.mesh === s.mesh) return
  const k = s.mesh.skeleton, b = (n: string) => k.getBoneByName(n)
  const hand = b('RightHand'), ix = b('index_01_r'), px = b('pinky_01_r'), md = b('middle_01_r'), th = b('thumb_01_r')
  if (!hand || !ix || !px || !md || !th) return
  o.userData.mesh = s.mesh
  s.group.updateWorldMatrix(true, true)
  _inv.copy(s.group.matrixWorld).invert()
  const at = (o: THREE.Object3D, v: THREE.Vector3) => v.setFromMatrixPosition(o.matrixWorld).applyMatrix4(_inv)
  at(hand, _h), at(ix, _i), at(px, _p), at(md, _m), at(th, _t)
  _y.subVectors(_i, _p).normalize()
  _z.subVectors(_m, _h)
  const c = _h.addScaledVector(_z, 0.8)
  _z.addScaledVector(_y, -_z.dot(_y)).normalize()
  _x.crossVectors(_y, _z)
  if (_x.dot(_t.sub(_h)) < 0) _x.negate() // (to the palm's side)
  c.addScaledVector(_x, 0.025)
  _z.crossVectors(_x, _y)
  _g.makeBasis(_x, _y, _z).setPosition(c)
  o.matrix.copy(_inv.multiply(hand.matrixWorld).invert().multiply(_g))
  o.matrixAutoUpdate = false
  hand.add(o)
}

type Mark = { f: Fighter; how: 'back' | 'front' | 'run' | 'ground' | 'dizzy'; second: Fighter | null }
type Knife = { m: THREE.Mesh; v: THREE.Vector3; t: number; live: boolean }
type Cloud = { x: number; y: number; z: number; t: number }

export class Combat {
  weapon = FISTS
  knives = 5
  bombs = 2
  maxKnives = 8
  maxBombs = 3
  /** a blow on you: how hard (of 100) and from where (isles.ts takes it off your health) */
  onHurt: (n: number, x: number, z: number) => void = () => {}
  /** something happened in a fight (the lessons and contracts listen: missions.ts) */
  onEvent: (e: string, p: Person | null) => void = () => {}
  /** coins taken off the fallen (heist.ts carries them) */
  onLoot: (coins: number) => void = () => {}
  /** a hint, the first time it's of use */
  onTip: (s: string) => void = () => {}
  /** a weapon's picked (isles.ts shows magic's bar for magic) */
  onPick: (w: number) => void = () => {}
  /** what E or a click would do here, for the prompt */
  prompt = ''
  /** degrees to widen the view for a moment (a heavy blow) */
  fov = 0
  /** your sword out, or the blade */
  private sword: THREE.Object3D | null = null
  private blade: THREE.Object3D | null = null
  private makeSword: (() => THREE.Object3D) | null = null
  private readonly fighters = new Map<Person, Fighter>()
  private readonly live: Fighter[] = [] // (the ones in play: the town's watch, the wardens, anyone fighting)
  private readonly allies: Fighter[] = []
  private spar: Fighter | null = null
  private time = 0
  private stopT = 0 // s of the world held (a blow landing)
  private slowT = 0 // s of the world slowed (a kill)
  private streak = 0
  private streakT = 0
  private combo = 0
  private comboT = 0
  private hits = 0 // (blows landed in a row, for the lessons)
  private queued = 0 // (a click (1) or a right-click (2) held for when the blow in hand's landed)
  private mine = { clip: '', kind: '', move: null as Move | null, target: null as Fighter | null, second: null as Fighter | null, landed: true, after: '', lethal: false }
  private dodgeT = 0
  private pounce: Fighter | null = null
  private pounceT = 0
  private mark: Mark | null = null
  private markShown = ''
  private readonly knifeKit: Knife[] = []
  private readonly clouds: Cloud[] = []
  private readonly tips = new Set<string>()
  private readonly arms: HTMLDivElement
  private readonly slots: HTMLButtonElement[] = []
  private readonly life: HTMLDivElement
  private readonly lifeFill: HTMLDivElement
  private readonly lifeTrail: HTMLDivElement
  private lifeShown = -1
  private lifeTrailV = 100
  private readonly streakEl: HTMLDivElement
  private streakShown = ''
  private readonly markEl: HTMLDivElement
  private you: Walker | null = null

  constructor(private readonly folk: IsleFolk, private readonly eyes: Eyes, private readonly sparks: Sparks, private readonly shake: { shake: number }, parent: THREE.Object3D, knife: THREE.Mesh) {
    // the watch of every town, the raiders and the wardens, made now (their bars when they're first needed)
    for (const p of folk.people) {
      const job = folk.job(p)
      if (job === 'guard' || job === 'patrol' || job === 'champion' || job === 'raider') this.fighter(p)
      if (job === 'trainer') this.spar = this.fighter(p)
    }
    // knives in flight: a handful, the isles' material
    for (let i = 0; i < 6; i++) {
      const m = knife.clone()
      m.visible = false
      m.matrixAutoUpdate = true
      parent.add(m)
      this.knifeKit.push({ m, v: new THREE.Vector3(), t: 0, live: false })
    }
    // the HUD: what you carry (1–6), your life, a streak, the mark over one you can take down
    this.arms = document.createElement('div')
    this.arms.id = 'arms'
    this.arms.className = 'hud'
    WEAPONS.forEach((w, i) => {
      const b = document.createElement('button')
      b.innerHTML = `<kbd>${i + 1}</kbd>${w.icon}<i></i>`
      b.title = `${w.name}: ${w.tip}`
      b.addEventListener('click', e => (e.stopPropagation(), this.pick(i)))
      this.arms.appendChild(b)
      this.slots.push(b)
    })
    const name = document.createElement('div')
    this.arms.appendChild(name)
    document.body.appendChild(this.arms)
    this.life = document.createElement('div')
    this.life.id = 'life'
    this.life.className = 'hud'
    this.lifeTrail = document.createElement('div')
    this.lifeFill = document.createElement('div')
    this.life.append(this.lifeTrail, this.lifeFill)
    document.body.appendChild(this.life)
    this.streakEl = document.createElement('div')
    this.streakEl.id = 'streak'
    this.streakEl.className = 'hud'
    document.body.appendChild(this.streakEl)
    this.markEl = document.createElement('div')
    this.markEl.className = 'hud mark'
    document.body.appendChild(this.markEl)
    this.pick(FISTS)
  }

  /** Swords: the guards' and the wardens' in hand, and yours; the blade's (made by `make`, `blade`). */
  arm(make: () => THREE.Object3D, blade: () => THREE.Object3D) {
    this.makeSword = make
    this.sword = make()
    this.sword.visible = false
    this.blade = blade()
    this.blade.visible = false
  }

  /** 1–6: what you fight with. */
  pick(w: number) {
    if (w < 0 || w >= WEAPONS.length) return
    this.weapon = w
    this.combo = 0
    this.slots.forEach((b, i) => b.classList.toggle('on', i === w))
    this.counts()
    const label = this.arms.lastElementChild as HTMLDivElement
    label.innerHTML = `<b>${WEAPONS[w].name}</b>${WEAPONS[w].tip}`
    label.style.opacity = '1'
    this.labelT = 2.5
    this.onPick(w)
  }
  private labelT = 0
  private counts() {
    ;(this.slots[KNIVES].lastElementChild as HTMLElement).textContent = String(this.knives)
    ;(this.slots[SMOKE].lastElementChild as HTMLElement).textContent = String(this.bombs)
  }
  /** More knives or bombs (bought, found). */
  stock(knives: number, bombs: number) {
    this.knives = Math.min(this.maxKnives, this.knives + knives)
    this.bombs = Math.min(this.maxBombs, this.bombs + bombs)
    this.counts()
  }

  /** One of the village's wardens, taken on (heist.ts): in a raid, after the raiders. */
  enlist(p: Person) {
    if (this.allies.some(a => a.p === p)) return
    const f = new Fighter(p, ALLY, 12, true, false, 0.35)
    this.fighters.set(p, f)
    this.allies.push(f)
  }
  /** A raider caught in a snare: held reeling where they are for `secs` (one blow, or a takedown, puts them down). */
  snare(p: Person, secs: number) {
    const f = this.fighters.get(p)
    if (!f || f.down) return
    f.dizzy = secs
    f.blow = null
    this.play(f, '', '')
    this.folk.shout(p, pick(['A snare! Cut me loose!', 'My foot! A snare!', 'Trapped! Go on without me!']))
    sound.thud(5)
  }
  /** The trainer (missions.ts's lessons): 'off', 'fight' (as anyone), 'guard' (their guard up: kick through it),
   * 'slow' (slow, telegraphed blows: counter them), 'unaware' (back turned: take them down). */
  sparWith(mode: string) {
    const f = this.spar
    if (!f) return
    f.mode = mode
    if (mode === 'off') {
      f.engaged = false
      this.folk.steer(f.p, false)
      if (f.down) this.getUp(f)
      f.hp = f.max
    }
  }
  get trainer() {
    return this.spar?.p ?? null
  }

  /** Is p down (knocked out, or for good)? */
  isDown(p: Person) {
    return !!this.fighters.get(p)?.down
  }
  /** Down for good (not just knocked out)? */
  isDead(p: Person) {
    return !!this.fighters.get(p)?.dead
  }
  /** Is the fight moving p (the watch leaves them be)? */
  holds(p: Person) {
    const f = this.fighters.get(p)
    return !!f && (f.engaged || f.act !== '' || f.down || f.dizzy > 0 || f.scared > 0)
  }
  /** Is P in a cloud of smoke (unseen)? */
  hidden(P: THREE.Vector3) {
    for (const c of this.clouds) if (c.t > 0 && Math.hypot(P.x - c.x, P.z - c.z) < 4.5 && Math.abs(P.y - c.y) < 4) return true
    return false
  }
  /** Is a fight on round you? */
  get fighting() {
    for (const f of this.live) if (f.engaged && !f.foe) return true
    return false
  }

  /** Everyone up again and back to what they did (you woke elsewhere, or left the town); in a raid at home, who's
   * down stays down. */
  reset(keepDown = false) {
    this.mine.kind = this.mine.clip = ''
    this.streak = this.streakT = 0
    for (const f of this.fighters.values()) {
      if (keepDown && f.down && f.side === FOE) continue
      f.hp = f.max
      f.dizzy = f.guard = f.angry = f.scared = 0
      f.engaged = false
      f.blow = null
      f.foe = null
      f.looted = false
      if (f.down) (f.down = f.dead = false), this.folk.knock(f.p, false)
      this.play(f, '', '')
      f.p.drive.act = ''
      this.folk.steer(f.p, false)
    }
  }

  /** How fast the world goes this frame (a blow landing holds it a moment; a kill slows it). */
  timeScale(real: number) {
    if (this.stopT > 0) return (this.stopT -= real), 0.06
    if (this.slowT > 0) return (this.slowT -= real), 0.35
    return 1
  }

  // ---- you

  /** A click. False if it's not the fight's (magic's: a spell). */
  click(you: Walker) {
    if (this.weapon === MAGIC) return false
    if (you.mode === 'move' || you.flying) return true
    if (this.weapon === KNIVES) return this.throwKnife(you), true
    if (this.weapon === SMOKE) return this.throwSmoke(you), true
    // hanging: one standing at the edge over you, pulled off it
    if (you.mode === 'hang') {
      const f = this.overEdge(you)
      if (f) this.ledgeKill(you, f)
      return true
    }
    // in the air over one who hasn't seen you: down on them as you land
    if (!you.grounded) {
      const f = this.below(you)
      if (f) (this.pounce = f), (this.pounceT = 1.5)
      return true
    }
    const k = this.mine.kind
    if (k === 'pair' || k === 'kill' || k === 'down' || k === 'up' || k === 'hurt' || k === 'throw' || k === 'loot') return true
    if (you.playing) return (this.queued = 1), true
    if (this.mark) return this.assassinate(you, this.mark), true
    // a streak: the next is one blow
    if (this.streakT > 0) {
      const f = this.aim(you, 8, true)
      if (f && !f.champ) return this.streakKill(you, f), true
    }
    this.strike(you, false)
    return true
  }

  /** A right-click: a counter as a blow comes (white), else a kick (it breaks a guard). */
  rclick(you: Walker) {
    if (this.weapon >= KNIVES || you.mode !== 'walk' || you.flying || !you.grounded) return
    const k = this.mine.kind
    if (k === 'pair' || k === 'kill' || k === 'down' || k === 'up' || k === 'throw' || k === 'loot') return
    // (a counter cuts your own blow short)
    const f = this.telling(you, 1)
    if (f) return this.counter(you, f)
    if (this.telling(you, 2)) this.tip('orange', 'An <b>orange</b> flash can’t be countered: <b>Space</b> jumps back from it')
    if (you.playing) return void (this.queued = 2)
    this.strike(you, true)
  }

  /** Space in a fight: a jump back from what's coming. False if there's no fight (it's a jump). */
  dodge(you: Walker) {
    if (!this.fighting || you.mode !== 'walk' || !you.grounded) return false
    const k = this.mine.kind
    if (k === 'pair' || k === 'kill' || k === 'down' || k === 'up') return true
    const f = this.nearest(you.pos, 6)
    if (!f) return false
    you.stopPlaying()
    if (!you.perform('dodge', this.face(you.pos, f.p.pos), 1.3, -1.9)) return false
    this.mine.kind = 'dodge'
    this.mine.clip = 'dodge'
    this.dodgeT = 0.7
    sound.whiff(0.6)
    return true
  }

  /** E by one who's down: what they carried. False if there's nobody to search. */
  loot(you: Walker) {
    const f = this.lootable(you.pos)
    if (!f || you.playing) return false
    f.looted = true
    you.perform('pick_up', this.face(you.pos, f.p.pos), 1.6)
    this.mine.kind = 'loot'
    this.mine.clip = 'pick_up'
    const coins = f.champ ? 40 : f.side === FOE ? 6 + Math.floor(Math.random() * 9) : 0
    const k = Math.random() < 0.5 && this.knives < this.maxKnives ? 1 : 0
    if (k) this.stock(1, 0)
    if (coins) this.onLoot(coins)
    sound.chime(1)
    this.onEvent('loot', f.p)
    return true
  }
  private lootable(P: THREE.Vector3) {
    let best: Fighter | null = null, bd = 1.9
    for (const f of this.live) {
      const d = Math.hypot(f.p.pos.x - P.x, f.p.pos.z - P.z)
      if (f.down && !f.looted && f.side === FOE && d < bd && Math.abs(f.p.pos.y - P.y) < 1.5 && f.act !== 'pair') (best = f), (bd = d)
    }
    return best
  }

  // a blow (a link in your weapon's chain, or a kick) at whoever's most in front of you
  private strike(you: Walker, kick: boolean) {
    const w = Math.min(this.weapon, SWORD), chain = CHAIN[w]
    const i = kick ? 0 : this.comboT > 0 ? (this.combo + 1) % chain.length : 0
    const m = kick ? KICK[w] : chain[i]
    const f = this.aim(you, 4.5, false)
    const P = you.pos, h = you.suit.pelvis0
    const yaw = f ? this.face(P, f.p.pos) : you.camYaw
    const tHit = hitAt(m.clip) / m.rate, c = CL(m.clip)
    const own = c?.mz ? (-(c.mz * h) / (c.dur / m.rate)) : 0
    const d = f ? Math.hypot(f.p.pos.x - P.x, f.p.pos.z - P.z) : 0
    const close = f ? THREE.MathUtils.clamp((d - reachOf(m.clip, h) * 0.75) / tHit, -2, 7) : 0
    if (!you.perform(m.clip, yaw, m.rate, own + close, tHit, c?.mx ? (c.mx * h) / (c.dur / m.rate) : 0)) return
    this.mine.kind = kick ? 'heavy' : 'atk'
    this.mine.clip = m.clip
    this.mine.move = m
    this.mine.target = f
    this.mine.landed = false
    if (!kick) (this.combo = i), (this.comboT = c ? c.dur / m.rate + 0.45 : 1)
    this.weaponOut(you)
    if (f && this.weapon === FISTS && f.side === CIV) this.tip('civ', 'Punching villagers brings the watch, and some of them punch back')
  }

  // your blow lands (or doesn't)
  private landMine(you: Walker) {
    const m = this.mine.move, f = this.mine.target, P = you.pos
    if (!m) return
    const swordy = this.weapon === SWORD
    if (!f || f.down || f.act === 'pair' || this.dist(f, P) > reachOf(m.clip, you.suit.pelvis0) + 0.7 || Math.abs(f.p.pos.y - P.y) > 1.5) {
      swordy ? sound.swish() : sound.whiff(m.brk ? 0.9 : 0.4)
      this.hits = 0
      return
    }
    // blocked: their guard's up, or they catch it (not a kick: that breaks a guard); a guard who's taken two in a row
    // is ready for the third (click on and on, and they catch it and swing back)
    const pressed = f.side === FOE && f.run >= 2 && this.time - f.seen < 1.6 && (f.act === 'hurt' || f.act === '')
    const free = f.act === '' || f.act === 'step' || f.act === 'taunt' || pressed
    if (!m.brk && f.dizzy <= 0 && (f.guard > 0 || (free && Math.random() < (pressed ? Math.max(0.6, this.blockChance(f)) : this.blockChance(f))))) {
      this.blocked(f, P)
      return
    }
    if (m.brk && (f.guard > 0 || f.blocks > 0)) {
      // (through their guard: they reel, open to anything)
      f.guard = 0
      f.blocks = 0
      f.dizzy = 2.6
      this.hit(f, m.dmg * 0.5, 'big', false, P, true)
      this.onEvent('break', f.p)
      this.tip('broken', 'Their guard’s broken: they reel. Anything lands now, and a <b>click</b> close by finishes them')
      return
    }
    this.hit(f, m.dmg, m.react, m.lethal && this.mortal(f), P, true)
    this.hits++
    if (!m.brk && this.combo === CHAIN[0].length - 1) this.onEvent('combo', f.p)
    this.onEvent(m.brk ? 'kick' : 'hit', f.p)
  }

  private blockChance(f: Fighter) {
    if (f.side === SPAR) return f.mode === 'guard' ? 1 : f.mode === 'still' ? 0 : f.mode === 'slow' ? 0.1 : 0.3
    return f.block * (f.engaged ? 1 : 0.3)
  }
  private blocked(f: Fighter, from: THREE.Vector3) {
    f.blocks++
    if (f.blocks >= 2 || (f.side === SPAR && f.mode === 'guard')) (f.guard = f.side === SPAR ? 4 : 2.2), this.tip('guard', 'Their guard’s up: <b>right-click</b> kicks through it')
    this.play(f, f.sword ? 'parry' : 'block_arm', 'block', 1.4)
    f.sword ? sound.clang() : sound.block()
    this.burst(f, from, STEEL, 8, 0.6)
    this.stopT = Math.max(this.stopT, 0.045)
    this.shake.shake = Math.max(this.shake.shake, 0.04)
    f.run = 0
    // (and a guard who catches yours swings back at once)
    if (f.side === FOE && !f.foe) (f.cool = 0), (f.closing = 2.5), (f.wait = 0)
    if (this.eyes.foes().includes(f.p)) this.eyes.alarm(f.p)
  }

  // a blow on f from `from`: its toll, how it shows, and down if that's all they had
  private hit(f: Fighter, dmg: number, react: React, lethal: boolean, from: THREE.Vector3, byYou: boolean) {
    f.hp -= dmg
    f.run = this.time - f.seen < 1.6 ? f.run + 1 : 1
    f.seen = this.time
    f.flash = 1
    f.blow = null
    f.blocks = 0
    const heavy = react === 'down' || react === 'back' || f.hp <= 0
    const wpn = byYou ? this.weapon : f.sword ? SWORD : FISTS
    if (wpn === BLADE) sound.stab()
    else if (wpn === SWORD) sound.cut()
    else sound.punch(heavy ? 1 : dmg / 2.5)
    this.burst(f, from, wpn === FISTS ? DUST : HOT, heavy ? 22 : 12, heavy ? 1 : 0.6)
    if (byYou) {
      this.stopT = Math.max(this.stopT, heavy ? 0.1 : 0.055)
      this.shake.shake = Math.max(this.shake.shake, heavy ? 0.12 : 0.05)
      if (heavy) this.fov = Math.max(this.fov, 2.5)
    }
    // (knocked back, away from the blow)
    const dx = f.p.pos.x - from.x, dz = f.p.pos.z - from.z, d = Math.hypot(dx, dz) || 1, k = react === 'back' ? 5 : heavy ? 3 : 1.2
    f.pushX = (dx / d) * k
    f.pushZ = (dz / d) * k
    if (this.eyes.foes().includes(f.p) && !this.eyes.chasing(f.p)) this.eyes.alarm(f.p)
    if (byYou && f.side === CIV && f.angry <= 0 && f.scared <= 0) {
      this.eyes.witness()
      if (Math.random() < 0.4) (f.angry = 18), this.folk.shout(f.p, pick(CIV_FIGHT))
      else (f.scared = 5), this.folk.shout(f.p, pick(CIV_RUN))
    } else if (Math.random() < 0.25 && f.hp > 0) this.folk.shout(f.p, pick(OUCH))
    if (f.hp <= 0) {
      const fall = react === 'back' ? 'fly_back' : !lethal ? 'knock_down' : this.front(f, from) < 0 ? pick(['die_knees', 'die_back_knee', 'fall_f']) : pick(['die_chest_knees', 'fall_b'])
      return this.fell(f, lethal, fall, byYou)
    }
    this.play(f, pick(REACT[react]), react === 'down' || react === 'back' ? 'down' : 'hurt', react === 'down' || react === 'back' ? 1.1 : 1.25)
    if (f.act === 'down') (f.koT = 0.6), (f.prone = PRONE.has(f.clip)), (f.down = false) // (a knockdown: up again at once)
    f.cool = Math.max(f.cool, 0.7)
  }

  // down: knocked out (up again in a while) or for good (lethal); byYou, a streak and the world slowed
  private fell(f: Fighter, lethal: boolean, clip: string, byYou: boolean, rate = 1) {
    f.down = true
    f.dead = lethal
    f.hp = Math.min(f.hp, 0)
    f.prone = PRONE.has(clip)
    f.koT = lethal ? 0 : f.side === SPAR ? 2 : f.side === CIV ? 9 : f.side === ALLY ? 1e9 : 35
    f.engaged = false
    f.blow = null
    f.dizzy = f.guard = 0
    f.angry = f.scared = 0
    this.play(f, clip, lethal ? 'dead' : 'down', rate)
    this.folk.steer(f.p, false)
    this.folk.knock(f.p, true)
    setTimeout(() => sound.thud(9, true), 380)
    if (!byYou) return
    sound.finish()
    this.streak = this.streakT > 0 ? this.streak + 1 : 1
    this.streakT = 2.6
    this.slowT = Math.max(this.slowT, 0.3)
    this.onEvent(lethal ? 'kill' : 'knockout', f.p)
    if (this.streak === 1 && this.fighting) this.tip('streak', 'One down: for a moment the next is <b>one blow</b>. Click at another!')
  }

  private getUp(f: Fighter) {
    // (up from a knockout: some of their strength back; from a throw or a knockdown, as they were)
    if (f.down && f.hp <= 0) f.hp = f.side === SPAR || f.side === CIV ? f.max : f.max * 0.5
    f.down = false
    f.dead = false
    this.folk.knock(f.p, false)
    this.play(f, f.prone ? 'get_up_front' : 'get_up_back', 'up', 1.15)
    if (f.side === FOE) this.eyes.woke(f.p)
  }

  // a counter: their blow turned on them
  private counter(you: Walker, f: Fighter) {
    you.stopPlaying()
    this.queued = 0
    this.onEvent('counter', f.p)
    this.stopT = Math.max(this.stopT, 0.08)
    if (this.weapon === FISTS || f.champ || f.side === SPAR || f.side === CIV) {
      // (fists, or one too tough to kill at once: thrown down)
      const ko = f.hp <= 3 && (f.side !== SPAR || f.mode === 'fight')
      f.hp -= 3
      this.pair(you, f, 'throw', ko ? 'ko' : 'throw')
      sound.punch(1)
      return
    }
    this.pair(you, f, this.weapon === SWORD ? 'swordkill' : 'brutal', 'kill')
    this.tip('counter', 'A counter with a blade kills. Watch for the next white flash')
  }

  // a streak: one blow, from a dash, and they're down
  private streakKill(you: Walker, f: Fighter) {
    const clip = this.weapon === SWORD ? 'heavy' : this.weapon === BLADE ? 'knife_stab' : 'upper'
    const P = you.pos, d = this.dist(f, P), rate = 1.5, tHit = hitAt(clip) / rate
    if (!you.perform(clip, this.face(P, f.p.pos), rate, Math.max(0, d - 1.1) / tHit, tHit)) return
    this.mine.kind = 'kill'
    this.mine.clip = clip
    this.mine.target = f
    this.mine.second = null
    this.mine.landed = false
    this.mine.lethal = this.weapon !== FISTS
    this.weaponOut(you)
    sound.whiff(1)
  }

  // ---- taking them down unawares
  // who you could take down from where you are (the mark over their head, the prompt): one who hasn't seen you (or is
  // reeling, or on the ground) within reach, from behind, in front, or on the run
  private findMark(you: Walker): Mark | null {
    if (this.weapon > SWORD || you.mode !== 'walk' || you.flying || !you.grounded || you.playing) return null
    const P = you.pos, run = Math.hypot(you.vel.x, you.vel.z) > 4.2
    let best: Mark | null = null, bd = 9
    for (const f of this.live) {
      if (f.side === ALLY || f.act === 'pair' || (f.side === CIV && f.angry <= 0) || Math.abs(f.p.pos.y - P.y) > 1.4) continue
      const d = this.dist(f, P)
      if (d > 4.2) continue
      let how: Mark['how'] | null = null
      if (f.down) how = !f.dead && f.side === FOE && this.weapon !== FISTS && d < 1.9 ? 'ground' : null
      else if (f.dizzy > 0 && d < 2.3) how = 'dizzy'
      else {
        const unaware = f.side === SPAR ? f.mode === 'unaware' : f.side === FOE && !f.engaged && !this.eyes.chasing(f.p) && f.act !== 'atk'
        if (!unaware) continue
        if (run && d < 4) how = 'run'
        else if (d < 1.75 && this.front(f, P) < -0.15) how = 'back'
        else if (d < 1.9) how = 'front'
      }
      if (how && d < bd) (bd = d), (best = { f, how, second: null })
    }
    if (best && this.weapon === BLADE && (best.how === 'back' || best.how === 'front'))
      for (const o of this.live)
        if (o !== best.f && o.side === FOE && !o.down && !o.engaged && !this.eyes.chasing(o.p) && this.dist(o, best.f.p.pos) < 2 && this.dist(o, P) < 2.2) best.second = o
    return best
  }

  private assassinate(you: Walker, k: Mark) {
    const f = k.f, w = this.weapon, P = you.pos
    this.mark = null
    this.onEvent('assassinate', f.p)
    if (k.second) {
      // (two at once: a blade each way)
      this.onEvent('double', f.p)
      this.stab(you, f, 'die_chest_knees', k.second)
      return
    }
    if (k.how === 'back') return this.pair(you, f, w === BLADE ? 'assn' : w === SWORD ? 'brutal' : 'strangle', w === FISTS ? 'ko' : 'kill')
    if (k.how === 'front' || k.how === 'dizzy') {
      if (w === FISTS) return this.pair(you, f, k.how === 'dizzy' ? 'slam' : 'upcut', 'ko')
      if (w === SWORD) return this.pair(you, f, 'swordkill', 'kill')
      return this.stab(you, f, 'die_chest_knees', null)
    }
    if (k.how === 'ground') return this.stab(you, f, '', null)
    // on the run: a flying kick, or a blade in as you go by
    const clip = w === FISTS ? 'kick_fly' : w === SWORD ? 'thrust' : 'knife_stab', rate = 1.3, tHit = hitAt(clip) / rate
    if (!you.perform(clip, this.face(P, f.p.pos), rate, Math.max(0, this.dist(f, P) - 0.9) / tHit, tHit)) return
    this.mine.kind = 'kill'
    this.mine.clip = clip
    this.mine.target = f
    this.mine.second = null
    this.mine.landed = false
    this.mine.lethal = w !== FISTS
    this.weaponOut(you)
  }

  // a blade in (and a second, beside them): they fall as it lands; `fall` '' keeps them as they lie (on the ground)
  private stab(you: Walker, f: Fighter, fall: string, second: Fighter | null) {
    const P = you.pos, rate = 1.35, tHit = hitAt('knife_stab') / rate
    if (!you.perform(this.weapon === SWORD ? 'thrust' : 'knife_stab', this.face(P, f.p.pos), rate, Math.max(0, this.dist(f, P) - 0.85) / tHit, tHit)) return
    this.mine.kind = 'kill'
    this.mine.clip = you.playing
    this.mine.target = f
    this.mine.second = second
    this.mine.landed = false
    this.mine.lethal = true
    this.fallClip = fall
    this.weaponOut(you)
    // (they don't see it coming: held where they are)
    for (const o of [f, second]) if (o && !o.down) (o.blow = null), this.play(o, '', ''), this.folk.steer(o.p, true, P.x, P.z, 0)
  }
  private fallClip = ''
  private pairHit = 0
  // (can they be killed? the watch, raiders and wardens; not the trainer, nor villagers: knocked out)
  private mortal(f: Fighter) {
    return f.side === FOE || f.side === ALLY
  }

  // a pair's two clips: yours where you are, theirs put where it goes beside you (it's near; the blend hides the
  // step). 'kill' and 'ko' put them down at its end; 'throw', down a moment, then up
  private pair(you: Walker, f: Fighter, name: string, end: 'kill' | 'ko' | 'throw') {
    const k = PAIR[name], a = name + '_a', v = name + '_v', A = CL(a), V = CL(v), P = you.pos, h = you.suit.pelvis0
    if (!A || !V) return
    if (end === 'kill' && !this.mortal(f)) end = 'ko'
    // (where the victim's hips start, from yours: turned so that's the way to them)
    const ox = (k.vx + (V.ox ?? 0) - (A.ox ?? 0)) * h, oz = (k.vz + (V.oz ?? 0) - (A.oz ?? 0)) * h
    const yaw = this.face(P, f.p.pos) - Math.atan2(-ox, -oz), c = Math.cos(yaw), s = Math.sin(yaw), rate = k.rate
    const T = A.dur / rate
    if (!you.perform(a, yaw, rate, -((A.mz ?? 0) * h) / T, T, ((A.mx ?? 0) * h) / T)) return
    this.pairHit = k.hit
    f.p.pos.set(P.x + ox * c + oz * s, f.p.pos.y, P.z - ox * s + oz * c)
    f.p.pos.y = folkGround(f.p.pos.x, f.p.pos.y + 0.5, f.p.pos.z)
    f.p.yaw = yaw
    f.engaged = false
    f.blow = null
    f.dizzy = f.guard = 0
    f.down = end !== 'throw'
    f.dead = end === 'kill'
    f.koT = end === 'kill' ? 0 : f.side === SPAR ? 2 : f.side === CIV ? 9 : 35
    f.prone = PRONE.has(v)
    this.play(f, v, 'pair', rate)
    this.folk.steer(f.p, false)
    this.folk.knock(f.p, true)
    this.mine.kind = 'pair'
    this.mine.clip = a
    this.mine.target = f
    this.mine.landed = false
    this.mine.lethal = end === 'kill'
    this.weaponOut(you)
    this.slowT = Math.max(this.slowT, end === 'throw' ? 0.25 : 0.55)
    this.fov = Math.max(this.fov, end === 'throw' ? 2 : 4)
    if (end !== 'throw') {
      this.streak = this.streakT > 0 ? this.streak + 1 : 1
      this.streakT = 2.8
      this.onEvent(end === 'kill' ? 'kill' : 'knockout', f.p)
    }
  }

  // hanging under one at the edge: pulled over it and down
  private overEdge(you: Walker) {
    const P = you.pos
    for (const f of this.live) {
      const dy = f.p.pos.y - P.y
      if (f.side === ALLY || f.down || (f.side === CIV && f.angry <= 0) || dy < 0.6 || dy > 2.8 || this.dist(f, P) > 1.8) continue
      return f
    }
    return null
  }
  private ledgeKill(you: Walker, f: Fighter) {
    const P = you.pos, dx = P.x - f.p.pos.x, dz = P.z - f.p.pos.z, d = Math.hypot(dx, dz) || 1
    this.folk.fling(f.p, (dx / d) * 3.2, 2.2, (dz / d) * 3.2)
    f.down = true
    f.dead = this.weapon !== FISTS && this.mortal(f)
    f.koT = f.dead ? 0 : 35
    f.engaged = false
    f.blow = null
    this.play(f, 'fly_back', f.dead ? 'dead' : 'down', 1)
    this.folk.knock(f.p, true)
    this.folk.shout(f.p, 'Aaaah—!')
    sound.punch(1)
    this.streak = 1
    this.streakT = 2
    this.slowT = 0.5
    this.onEvent(f.dead ? 'kill' : 'knockout', f.p)
    this.onEvent('assassinate', f.p)
    this.onEvent('ledge', f.p)
  }
  // in the air over one who hasn't seen you
  private below(you: Walker) {
    const P = you.pos
    let best: Fighter | null = null, bd = 3.2
    for (const f of this.live) {
      const dy = P.y - f.p.pos.y
      if (f.side !== FOE || f.down || f.engaged || this.eyes.chasing(f.p) || dy < 0.8 || dy > 14) continue
      const d = this.dist(f, P)
      if (d < bd) (bd = d), (best = f)
    }
    return best
  }

  // ---- knives and smoke
  private throwKnife(you: Walker) {
    if (you.mode !== 'walk' || !you.grounded || you.playing) return
    if (this.knives <= 0) return this.tip('noknives', 'No knives left: take them off the fallen (<b>E</b>), or buy them at home')
    const f = this.aim(you, 32, false, 0.93)
    const yaw = f ? this.face(you.pos, f.p.pos) : you.camYaw
    if (!you.perform('throw', yaw, 1.7)) return
    this.mine.kind = 'throw'
    this.mine.clip = 'throw'
    this.mine.target = f
    this.mine.landed = false
    this.knives--
    this.counts()
  }
  private throwSmoke(you: Walker) {
    if (you.mode !== 'walk' || !you.grounded || you.playing) return
    if (this.bombs <= 0) return this.tip('nobombs', 'No smoke bombs left: buy them at home')
    if (!you.perform('throw', you.camYaw, 1.9)) return
    this.mine.kind = 'throw'
    this.mine.clip = 'throw'
    this.mine.target = null
    this.mine.landed = false
    this.bombs--
    this.counts()
  }
  // the throw lets go: a knife at whoever was aimed at (or where you look), or a bomb at your feet
  private letGo(you: Walker, camFwd: THREE.Vector3) {
    if (this.weapon === SMOKE) {
      const P = you.pos, c = this.clouds.find(c => c.t <= 0) ?? (this.clouds.push({ x: 0, y: 0, z: 0, t: 0 }), this.clouds[this.clouds.length - 1])
      c.x = P.x - Math.sin(you.yaw) * 1.2
      c.z = P.z - Math.cos(you.yaw) * 1.2
      c.y = P.y
      c.t = 7
      sound.smoke()
      for (const f of this.live) if (!f.down && f.side !== ALLY && Math.hypot(f.p.pos.x - c.x, f.p.pos.z - c.z) < 5.5) (f.dizzy = 6), (f.blow = null), (f.engaged = false), this.play(f, '', '')
      this.onEvent('smoke', null)
      return
    }
    const k = this.knifeKit.find(k => !k.live)
    if (!k) return
    const P = you.pos, f = this.mine.target
    k.m.position.set(P.x - Math.sin(you.yaw) * 0.4, P.y + 1.45, P.z - Math.cos(you.yaw) * 0.4)
    if (f && !f.down) _v.set(f.p.pos.x, f.p.pos.y + 1.25, f.p.pos.z)
    else _v.copy(k.m.position).addScaledVector(camFwd, 30)
    const d = k.m.position.distanceTo(_v), T = d / 34
    k.v.subVectors(_v, k.m.position).divideScalar(T)
    k.v.y += 0.5 * 7 * T // (against its fall)
    k.t = 0
    k.live = true
    k.m.visible = true
    sound.swish()
  }
  private flyKnives(dt: number) {
    for (const k of this.knifeKit) {
      if (!k.live) continue
      k.t += dt
      k.v.y -= 7 * dt
      const m = k.m
      m.position.addScaledVector(k.v, dt)
      m.lookAt(_v.copy(m.position).add(k.v))
      m.rotateX(k.t * 30)
      // (into whoever it meets: unaware, a kill; else it hurts)
      for (const f of this.live) {
        if (f.down || f.side === ALLY) continue
        const q = f.p.pos, y = m.position.y - q.y
        if (y < 0.2 || y > 1.9 || (m.position.x - q.x) ** 2 + (m.position.z - q.z) ** 2 > 0.2) continue
        k.live = false
        m.visible = false
        const unaware = f.side === FOE && !f.engaged && !this.eyes.chasing(f.p) && !f.champ
        sound.stab()
        this.burst(f, _w.copy(m.position).sub(k.v), HOT, 14, 0.7)
        if (unaware) this.fell(f, this.mortal(f), this.front(f, m.position) < 0 ? 'die_knees' : 'die_chest_knees', true), this.onEvent('assassinate', f.p), this.onEvent('knife', f.p)
        else this.hit(f, f.champ ? 3 : 4, 'big', this.mortal(f), _w.copy(m.position).sub(k.v), true)
        break
      }
      if (k.live && (k.t > 2 || m.position.y < folkGround(m.position.x, m.position.y + 0.3, m.position.z))) (k.live = false), (m.visible = false)
    }
  }

  // ---- each frame
  update(dt: number, you: Walker, camera: THREE.Camera, camWorld: THREE.Vector3, camFwd: THREE.Vector3) {
    this.you = you
    this.time += dt
    this.streakT -= dt
    this.comboT -= dt
    this.dodgeT -= dt
    this.pounceT -= dt
    this.fov *= Math.exp(-dt * 9)
    if ((this.labelT -= dt) < 0 && this.labelT > -1) (this.arms.lastElementChild as HTMLDivElement).style.opacity = '0'
    // (who's in play: the town's watch, the wardens, anyone you've hit)
    const foes = this.eyes.foes()
    this.live.length = 0
    for (const p of foes) this.live.push(this.fighter(p))
    for (const a of this.allies) if (a.p.pos.y > -100) this.live.push(a)
    for (const f of this.fighters.values()) if ((f.side === CIV && (f.angry > 0 || f.scared > 0 || f.down || f.act)) || (f.side === SPAR && f.mode !== 'off')) this.live.push(f)
    this.mineFrame(you, camFwd)
    this.who(you, foes)
    for (const f of this.live) this.frame(f, dt, you)
    this.flyKnives(dt)
    this.smoke(dt)
    this.mark = this.findMark(you)
    this.prompt = this.mark ? `<kbd>Click</kbd> ${this.markText(this.mark)}` : this.lootable(you.pos) ? '<kbd>E</kbd> search them' : ''
    this.hud(camera, camWorld)
    // (your weapon in hand)
    if (this.sword) grip(you.suit, this.sword), (this.sword.visible = this.weapon === SWORD && you.mode === 'walk' && !you.flying)
    if (this.blade) grip(you.suit, this.blade), (this.blade.visible = this.weapon === BLADE && !!you.playing && this.mine.kind !== 'hurt' && this.mine.kind !== 'down')
    for (const f of this.live) if (f.sword && this.makeSword) grip(f.p.suit, (f.arm ??= this.makeSword()))
    you.stance = this.fighting && this.weapon <= SWORD ? (this.weapon === SWORD ? 'fight' : 'fists') : ''
    if (this.fighting) this.tip('fight', '<b>Click</b> strikes (clicks in a row: a combo) · <b>right-click</b> as their bar flashes <b>white</b>: a counter · <b>right-click</b> otherwise: a kick through their guard · <b>Space</b> jumps back')
  }
  private markText(k: Mark) {
    const w = this.weapon, n = k.f.p.name
    if (k.how === 'ground') return `finish ${n}`
    if (w === FISTS) return k.how === 'back' ? `choke ${n} out` : `knock ${n} out`
    return k.second ? `take down ${n} and ${k.second.p.name}` : `assassinate ${n}`
  }

  // your clip: a blow landing, a pair's end, what comes after (getting up)
  private mineFrame(you: Walker, camFwd: THREE.Vector3) {
    const my = you.playing, m = this.mine
    if (m.clip && my !== m.clip) {
      if (!my && m.after) {
        const a = m.after
        m.after = ''
        m.clip = a
        m.kind = 'up'
        you.perform(a, you.yaw, 1.25)
      } else if (!my || m.kind !== 'up') (m.clip = ''), (m.kind = '')
    }
    if (my && my === m.clip && !m.landed && you.playedT >= (m.kind === 'pair' ? this.pairHit : hitAt(my))) {
      m.landed = true
      if (m.kind === 'atk' || m.kind === 'heavy') this.landMine(you)
      else if (m.kind === 'throw') this.letGo(you, camFwd)
      else if (m.kind === 'kill' && m.target) {
        // (a streak's blow, a blade in, a kill on the run)
        const f = m.target, fall = this.fallClip || (this.front(f, you.pos) < 0 ? 'die_knees' : 'die_chest_knees')
        this.weapon === BLADE ? sound.stab() : this.weapon === SWORD ? sound.cut() : sound.punch(1)
        this.burst(f, you.pos, this.weapon === FISTS ? DUST : HOT, 24, 1)
        this.stopT = Math.max(this.stopT, 0.1)
        this.shake.shake = Math.max(this.shake.shake, 0.12)
        const lethal = m.lethal && this.mortal(f)
        if (f.down && !f.dead && lethal) (f.dead = true), (f.koT = 0), this.onEvent('kill', f.p)
        else if (!f.down) {
          if (f.champ && this.streakT > 0 && !this.mark) this.hit(f, 4, 'big', lethal, you.pos, true)
          else this.fell(f, lethal, lethal ? fall : this.weapon === FISTS && my === 'kick_fly' ? 'fly_back' : 'knock_down', true)
        }
        if (m.second && !m.second.down) this.fell(m.second, this.mortal(m.second), 'die_knees', true)
        this.fallClip = ''
      } else if (m.kind === 'pair' && m.target) {
        // (the pair's blow: its sound and sparks)
        const f = m.target
        this.weapon === BLADE ? sound.stab() : this.weapon === SWORD ? sound.cut() : sound.punch(1)
        this.burst(f, you.pos, this.weapon === FISTS || !m.lethal ? DUST : HOT, 18, 0.9)
        this.shake.shake = Math.max(this.shake.shake, 0.08)
      }
    }
    // (a click or a right-click held for when this one's landed)
    if (this.queued && (!my || (m.landed && you.playedT > hitAt(my) + 0.1 && (m.kind === 'atk' || m.kind === 'heavy')))) {
      const q = this.queued
      this.queued = 0
      you.stopPlaying()
      m.clip = m.kind = ''
      q === 1 ? this.click(you) : this.rclick(you)
    }
    // (down on one as you land)
    if (this.pounce && this.pounceT > 0 && you.grounded) {
      const f = this.pounce
      this.pounce = null
      if (!f.down && this.dist(f, you.pos) < 2.6 && you.perform('air_kill', this.face(you.pos, f.p.pos), 1.6, 0, 0.3)) {
        m.kind = 'kill'
        m.clip = 'air_kill'
        m.target = f
        m.second = null
        m.landed = false
        m.lethal = this.weapon !== FISTS
        this.fallClip = 'knock_down'
        this.onEvent('assassinate', f.p)
        this.onEvent('air', f.p)
        this.weaponOut(you)
      }
    }
    if (this.pounceT <= 0) this.pounce = null
  }

  // who fights whom this frame
  private who(you: Walker, foes: readonly Person[]) {
    const P = you.pos, home = this.allies.length > 0
    for (const f of this.live) if (f.side !== SPAR) f.engaged = false
    for (const p of foes) {
      const f = this.fighters.get(p)!
      if (f.down || f.dizzy > 0 || p === this.eyes.flee) continue
      // (a warden at hand, nearer than you: fought)
      let ally: Fighter | null = null
      if (home)
        for (const a of this.allies) {
          const k = this.dist(f, a.p.pos)
          if (!a.down && k < 2.6 && Math.abs(a.p.pos.y - p.pos.y) < 1.5 && (!this.eyes.chasing(p) || k < this.dist(f, P)) && (!ally || k < this.dist(f, ally.p.pos))) ally = a
        }
      if (ally) (f.foe = ally), (f.engaged = true)
      else if (this.eyes.chasing(p) && this.dist(f, P) < 6.5 && Math.abs(p.pos.y - P.y) < 2.2 && you.mode !== 'hang') (f.foe = null), (f.engaged = true)
    }
    // the wardens: the runner wherever they go, else the nearest raider near their post (further once the other's out)
    for (const a of this.allies) {
      if (a.down) continue
      const was = a.engaged
      let foe: Fighter | null = null, fd = Infinity
      const post = a.p.spec.home!, reach = this.allies.some(o => o !== a && o.engaged && !o.down) ? 45 : 30
      for (const p of foes) {
        const f = this.fighters.get(p)!, run = p === this.eyes.flee, k = this.dist(f, a.p.pos) - (run ? 1e3 : 0)
        if (!f.down && (run || Math.hypot(p.pos.x - post.x, p.pos.z - post.z) < reach) && k < fd) (fd = k), (foe = f)
      }
      a.foe = foe
      a.engaged = !!foe
      if (foe && !was) this.folk.shout(a.p, pick(['Not in our village!', 'Drop it, thief!', 'For the village!', 'Get back over your bridge!']))
      if (!foe && was) this.folk.steer(a.p, false), this.folk.shout(a.p, 'All clear.')
    }
    // villagers you've hit: after you a while, or away from you
    for (const f of this.live) if (f.side === CIV && f.angry > 0 && !f.down && this.dist(f, P) < 14) (f.foe = null), (f.engaged = true)
    // the trainer, in a lesson
    if (this.spar && this.spar.mode !== 'off' && this.spar.mode !== 'unaware' && !this.spar.down) (this.spar.foe = null), (this.spar.engaged = this.dist(this.spar, P) < 12)
  }

  // one fighter, each frame: their clip, carried; their blow landing; up again; their footwork and when they swing
  private frame(f: Fighter, dt: number, you: Walker) {
    const d = f.p.drive, q = f.p.pos
    f.angry -= dt
    f.cool -= dt
    f.guard -= dt
    if (f.dizzy > 0) f.dizzy -= dt
    // (knocked back)
    if (Math.abs(f.pushX) + Math.abs(f.pushZ) > 0.05) {
      q.x += f.pushX * dt
      q.z += f.pushZ * dt
      const e = Math.exp(-dt * 7)
      f.pushX *= e
      f.pushZ *= e
      this.ground(f)
    }
    if (f.clip) {
      const c = CL(f.clip), was = f.t
      f.t += dt * f.rate
      if (c && was < c.dur) this.carry(f, c, Math.min(f.t, c.dur) - was)
      if (f.act === 'atk' && f.blow && !f.landed && f.t >= hitAt(f.clip)) (f.landed = true), this.land(f, you)
      if (f.t >= dur(f.clip)) this.ended(f)
    }
    if (f.down && !f.dead && f.act === 'down' && (f.koT -= dt) <= 0) this.getUp(f)
    if (f.scared > 0) {
      f.scared -= dt
      const dx = q.x - you.pos.x, dz = q.z - you.pos.z, k = Math.hypot(dx, dz) || 1
      if (f.scared > 0 && !f.act) this.folk.steer(f.p, true, q.x + (dx / k) * 10, q.z + (dz / k) * 10, 4.4)
      else if (f.scared <= 0) this.folk.steer(f.p, false)
    }
    if (f.side === SPAR && f.mode === 'unaware' && !f.down && !f.act) this.folk.steer(f.p, true, q.x - 6, q.z + 0.6, 0) // (his back to the square)
    else if (f.engaged && !f.down && !f.act && f.dizzy <= 0) this.brawl(f, dt, you)
    else if (f.dizzy > 0 && !f.down) this.folk.steer(f.p, true, q.x - Math.sin(f.p.yaw), q.z - Math.cos(f.p.yaw), 0)
    // (the flash of a blow on them)
    if (f.flash > 0.01 || f.flash < 0) {
      f.flash *= Math.exp(-dt * 12)
      if (f.flash < 0.01) f.flash = 0
      ;(f.p.suit.material.uniforms.uAura.value as THREE.Color).setRGB(f.flash * 3, f.flash * 1.4, f.flash * 0.9)
    }
    const stand = f.engaged && !f.down && Math.hypot(f.p.vel.x, f.p.vel.z) < 0.6
    d.act = f.clip || (f.dizzy > 0 && !f.down ? 'dizzy' : stand ? (f.sword ? 'fight' : 'fists') : '')
    d.actT = f.clip ? f.t : this.time + f.p.index
    d.anchor = null
  }

  // a clip's drift along the ground, carried (the packer took it out of the clip: moves.json's slide)
  private carry(f: Fighter, c: Clip, dt: number) {
    if (!c.mx && !c.mz) return
    const h = f.p.suit.pelvis0, k = (dt / c.dur) * h, y = f.p.yaw, cy = Math.cos(y), sy = Math.sin(y), mx = c.mx ?? 0, mz = c.mz ?? 0
    f.p.pos.x += (mx * cy + mz * sy) * k
    f.p.pos.z += (-mx * sy + mz * cy) * k
    this.ground(f)
  }
  // on the ground under them; carried off an edge, they fall
  private ground(f: Fighter) {
    const q = f.p.pos, g = folkGround(q.x, q.y + 0.4, q.z)
    if (g < q.y - 2.5 && !f.p.air) {
      this.folk.fling(f.p, f.pushX * 0.5, 0, f.pushZ * 0.5)
      f.pushX = f.pushZ = 0
      if (!f.down) (f.down = true), (f.dead = f.side === FOE), (f.koT = 35), (f.act = f.dead ? 'dead' : 'down'), this.folk.knock(f.p, true), this.folk.shout(f.p, 'Aaaah—!')
      return
    }
    if (!f.p.air) q.y = g
  }

  private ended(f: Fighter) {
    const a = f.act
    if (a === 'dead' || (a === 'down' && f.down)) return void (f.t = dur(f.clip)) // (held: they lie there)
    if (a === 'down') return this.getUp(f) // (a knockdown: up again)
    if (a === 'pair') {
      if (f.dead) return void ((f.act = 'dead'), (f.t = dur(f.clip)))
      if (f.down) return void ((f.act = 'down'), (f.t = dur(f.clip)))
      return this.getUp(f)
    }
    this.play(f, '', '')
  }
  private play(f: Fighter, clip: string, act: Act, rate = 1) {
    f.clip = clip
    f.act = act
    f.t = 0
    f.rate = rate
  }

  // squaring up: the one(s) whose turn it is close in and swing; the rest keep their distance, circling, stepping in
  // and out, now and then a taunt
  private brawl(f: Fighter, dt: number, you: Walker) {
    const t = f.foe, T = t ? t.p.pos : you.pos, q = f.p.pos, d = Math.hypot(T.x - q.x, T.z - q.z), h = f.p.suit.pelvis0
    const blows = f.sword ? SWORD_BLOWS : FIST_BLOWS
    let n = 0
    if (!t) for (const o of this.live) if (o.act === 'atk' && !o.foe && o !== f) n++
    const most = t ? 1 : this.eyes.notoriety >= 3 || this.countOn() > 3 ? 2 : 1
    const calm = f.side === SPAR && (f.mode === 'guard' || f.mode === 'still')
    const busy = !t && (this.mine.kind === 'pair' || this.mine.kind === 'kill') // (they wait while you take one down)
    // (their turn: they come in till they're in reach, then swing)
    if (f.closing <= 0 && !calm && !busy && f.cool <= 0 && n < most && Math.random() < dt * (f.champ ? 3 : 2)) f.closing = 2.5
    const turn = f.closing > 0 && !calm && !busy && n < most
    f.closing -= dt
    const reach = reachOf(f.sword ? 'slash_in' : 'jab', h)
    if (turn && d < reach + 0.35) {
      f.closing = 0
      // (a blow: its tell long enough to see, at least half a second)
      const b = f.champ && Math.random() < 0.35 ? blows[2] : f.side === SPAR && f.mode === 'slow' ? blows[0] : blows[Math.random() < 0.18 ? 2 : Math.random() < 0.15 ? 3 : Math.floor(Math.random() * 2)]
      const hit = hitAt(b.clip), slow = f.side === SPAR && f.mode === 'slow' ? 0.55 : 1
      this.play(f, b.clip, 'atk', Math.min(1.1, hit / 0.55) * slow)
      f.blow = b
      f.landed = false
      f.aimX = T.x
      f.aimZ = T.z
      f.cool = (f.champ ? 1.1 : 1.6) + Math.random() * 1.3
      this.folk.steer(f.p, true, T.x, T.z, 0)
      if (Math.random() < 0.12) this.folk.shout(f.p, pick(TAUNT))
      return
    }
    if (d > 4.5 || (turn && d > reach)) return void this.folk.steer(f.p, true, T.x, T.z, d > 4.5 ? 3.8 : 2.6) // (closing in)
    // (circling: a step at a time, facing them)
    this.folk.steer(f.p, true, T.x, T.z, 0)
    if ((f.wait -= dt) > 0) return
    const want = f.ring + (t ? -0.6 : 0)
    if (d < want - 0.55 && CL('step_b')) this.play(f, 'step_b', 'step', 1.1)
    else if (d > want + 0.6 && CL('step_f')) this.play(f, 'step_f', 'step', 1.1)
    else if (Math.random() < 0.55 && CL('step_l')) {
      if (Math.random() < 0.3) f.dir = -f.dir
      this.play(f, f.dir > 0 ? 'step_l' : 'step_r', 'step', 1.05)
    } else if (Math.random() < 0.08 && !t && CL('threaten')) this.play(f, 'threaten', 'taunt', 1.2), this.folk.shout(f.p, pick(TAUNT))
    else f.wait = 0.3 + Math.random() * 0.9
  }
  private countOn() {
    let n = 0
    for (const o of this.live) if (o.engaged && !o.foe) n++
    return n
  }

  // their blow comes down: on a fighter (blocked now and then), or on you (out of reach, behind, or jumped back from:
  // it misses)
  private land(f: Fighter, you: Walker) {
    const b = f.blow!, q = f.p.pos, t = f.foe
    if (t) {
      if (t.down || this.dist(f, t.p.pos) > reachOf(b.clip, f.p.suit.pelvis0) + 0.6) return f.sword ? sound.swish() : sound.whiff()
      if (t.act === '' && Math.random() < t.block) return this.blocked(t, f.p.pos)
      // (a raider beaten by a warden is down till the raid's over; a warden, till it's over too)
      return this.hit(t, b.dmg, b.react, t.side === FOE, q, false)
    }
    const P = you.pos, k = this.mine.kind
    const dx = P.x - q.x, dz = P.z - q.z, dist = Math.hypot(dx, dz), ahead = (-Math.sin(f.p.yaw) * dx - Math.cos(f.p.yaw) * dz) / Math.max(dist, 1e-3)
    if (dist > reachOf(b.clip, f.p.suit.pelvis0) + 0.55 || ahead < 0.35 || Math.abs(P.y - q.y) > 1.5 || this.dodgeT > 0 || k === 'pair' || k === 'kill' || k === 'down' || k === 'up' || you.mode !== 'walk') {
      f.sword ? sound.swish() : sound.whiff()
      return
    }
    this.hurtYou(f, b, you)
  }
  private hurtYou(f: Fighter, b: Blow, you: Walker) {
    const q = f.p.pos, P = you.pos, heavy = b.tell === 2 || b.react === 'back'
    const n = f.side === SPAR ? 4 : f.champ ? b.hurt * 1.3 : b.hurt
    f.sword ? sound.cut() : sound.punch(heavy ? 1 : 0.6)
    _e.set(P.x, P.y + 1.3, P.z)
    for (let i = 0; i < (heavy ? 18 : 10); i++) this.sparks.spark(_e.x, _e.y, _e.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.25 + Math.random() * 0.25, 0.04, 0, f.sword ? HOT : DUST, 1)
    this.shake.shake = Math.max(this.shake.shake, heavy ? 0.22 : 0.1)
    this.stopT = Math.max(this.stopT, 0.05)
    this.combo = 0
    this.comboT = 0
    this.queued = 0
    this.hits = 0
    you.stopPlaying()
    const yaw = this.face(P, q), m = this.mine
    if (heavy && CL('fly_back')) {
      const c = CL('fly_back')!, T = c.dur / 1.15
      you.perform('fly_back', yaw, 1.15, -((c.mz ?? 0) * you.suit.pelvis0) / T, T)
      m.kind = 'down'
      m.clip = 'fly_back'
      m.after = 'get_up_back'
    } else {
      you.perform(pick(['hit_head_m', 'hit_body', 'hit_head_l']), yaw, 1.45, -1.2, 0.2)
      m.kind = 'hurt'
      m.clip = you.playing
    }
    if (Math.random() < 0.3) this.folk.shout(f.p, pick(['Got you!', 'Down you go!', 'Stay down!']))
    this.onHurt(n, q.x, q.z)
    this.onEvent('hurt', f.p)
  }

  // ---- the smoke: a cloud a while where it burst; anyone in it can't see out
  private smoke(dt: number) {
    for (const c of this.clouds) {
      if (c.t <= 0) continue
      c.t -= dt
      const n = c.t > 5 ? 60 * dt : 14 * dt
      for (let i = 0; i < n + Math.random(); i++) {
        const a = Math.random() * 6.283, r = Math.random() * (c.t > 6 ? 1.5 : 3.6)
        this.sparks.spark(c.x + Math.cos(a) * r, c.y + 0.2 + Math.random() * 1.5, c.z + Math.sin(a) * r, Math.cos(a) * 1.2, 0.3 + Math.random() * 0.5, Math.sin(a) * 1.2, 2.5 + Math.random() * 1.5, 1.1 + Math.random() * 0.9, 4, SMOKE_C, 0.8)
      }
    }
  }

  // ---- the helpers
  private fighter(p: Person) {
    let f = this.fighters.get(p)
    if (f) return f
    const job = this.folk.job(p)
    const champ = job === 'champion', captain = p.name === 'Brandt'
    if (job === 'trainer') f = new Fighter(p, SPAR, 10, false, false, 0.1)
    else if (job === 'guard' || job === 'patrol' || job === 'champion' || job === 'raider') f = new Fighter(p, FOE, champ ? 16 : captain ? 11 : 8, true, champ, champ ? 0.45 : 0.25)
    else f = new Fighter(p, CIV, 4, false, false, 0.1)
    f.ring = 2.1 + Math.random() * 0.9
    f.dir = Math.random() < 0.5 ? 1 : -1
    this.fighters.set(p, f)
    return f
  }
  private dist(f: Fighter, P: THREE.Vector3) {
    return Math.hypot(f.p.pos.x - P.x, f.p.pos.z - P.z)
  }
  // how much P is in front of f (-1 behind .. 1 ahead)
  private front(f: Fighter, P: THREE.Vector3) {
    const dx = P.x - f.p.pos.x, dz = P.z - f.p.pos.z
    return (-Math.sin(f.p.yaw) * dx - Math.cos(f.p.yaw) * dz) / Math.max(Math.hypot(dx, dz), 1e-3)
  }
  private face(from: THREE.Vector3, to: THREE.Vector3) {
    return Math.atan2(-(to.x - from.x), -(to.z - from.z))
  }
  private nearest(P: THREE.Vector3, r: number) {
    let best: Fighter | null = null
    for (const f of this.live) {
      const d = this.dist(f, P)
      if (f.engaged && !f.foe && !f.down && d < r) (best = f), (r = d)
    }
    return best
  }
  // whom a blow is for: of those near, the most in front of you (where you're going, or looking), then the nearest;
  // `hostile`: only those fighting you; `cone`: within that of straight ahead (knives)
  private aim(you: Walker, r: number, hostile: boolean, cone = -0.35) {
    const P = you.pos, mv = Math.hypot(you.vel.x, you.vel.z) > 0.8
    const fx = mv ? you.vel.x : -Math.sin(you.camYaw), fz = mv ? you.vel.z : -Math.cos(you.camYaw), fl = Math.hypot(fx, fz) || 1
    let best: Fighter | null = null, bs = Infinity
    const pass = (f: Fighter, civ: boolean) => {
      if (f.down || f.side === ALLY || f.act === 'pair' || Math.abs(f.p.pos.y - P.y) > 1.6) return
      if (hostile && !(f.engaged && !f.foe)) return
      if (!civ && f.side === CIV && f.angry <= 0) return
      const dx = f.p.pos.x - P.x, dz = f.p.pos.z - P.z, d = Math.hypot(dx, dz)
      if (d > r) return
      const dot = (dx * fx + dz * fz) / (d * fl || 1)
      if (dot < cone && d > 1.2) return
      const s = d + (1 - dot) * 2.2 - (f.engaged ? 0.8 : 0)
      if (s < bs) (bs = s), (best = f)
    }
    for (const f of this.live) pass(f, false)
    // (no one else: a villager in front of you, with your fists)
    if (!best && !hostile && this.weapon === FISTS && r < 6)
      for (const p of this.folk.people) {
        if (p === this.folk.talking || this.folk.kid(p) || Math.hypot(p.pos.x - P.x, p.pos.z - P.z) > 2.2 || this.fighters.has(p)) continue
        if (this.folk.job(p) === 'warden') continue
        const f = this.fighter(p)
        pass(f, true)
        if (best === f) this.live.push(f)
      }
    return best as Fighter | null // (set in pass: TS can't see it)
  }
  // a blow coming at you, tell showing: white (1) or orange (2)
  private telling(you: Walker, tell: number) {
    let best: Fighter | null = null, bt = Infinity
    for (const f of this.live) {
      if (f.act !== 'atk' || f.foe || !f.blow || f.blow.tell !== tell || f.landed || this.dist(f, you.pos) > 3.8) continue
      const left = hitAt(f.clip) - f.t
      if (left < 0.6 * f.rate && left < bt) (bt = left), (best = f)
    }
    return best
  }
  private weaponOut(you: Walker) {
    if (this.blade && this.weapon === BLADE) grip(you.suit, this.blade)
  }
  private burst(f: Fighter, from: THREE.Vector3, c: THREE.Color, n: number, k: number) {
    const q = f.p.pos, dx = q.x - from.x, dz = q.z - from.z, d = Math.hypot(dx, dz) || 1
    _e.set(q.x - (dx / d) * 0.25, q.y + 1.3, q.z - (dz / d) * 0.25)
    for (let i = 0; i < n; i++) {
      const s = 1.5 + Math.random() * 4 * k
      this.sparks.spark(_e.x, _e.y, _e.z, (dx / d) * s + (Math.random() - 0.5) * 3, Math.random() * 2.5 + 0.5, (dz / d) * s + (Math.random() - 0.5) * 3, 0.2 + Math.random() * 0.35, 0.035 + Math.random() * 0.03, 0, c, 1)
    }
  }
  private tip(key: string, s: string) {
    if (!this.tips.has(key)) this.tips.add(key), this.onTip(s)
  }

  // ---- the HUD: bars over heads (life, the tell's flash, their guard), yours, the streak, the mark
  /** Your life (of 100), for its bar. */
  setLife(hp: number) {
    const v = Math.max(0, Math.round(hp))
    if (v === this.lifeShown) return
    if (v < this.lifeShown) this.lifeTrailV = Math.max(this.lifeTrailV, this.lifeShown)
    this.lifeShown = v
    this.lifeFill.style.width = `${v}%`
    this.life.classList.toggle('low', v < 30)
  }
  private hud(camera: THREE.Camera, camWorld: THREE.Vector3) {
    // (your bar's trail, catching up)
    if (this.lifeTrailV > this.lifeShown) {
      this.lifeTrailV = Math.max(this.lifeShown, this.lifeTrailV - 0.6)
      this.lifeTrail.style.width = `${this.lifeTrailV}%`
    }
    const s = this.streak > 1 && this.streakT > -1.2 ? `<b>${this.streak}</b> in a row` : ''
    if (s !== this.streakShown) (this.streakShown = s), (this.streakEl.innerHTML = s), (this.streakEl.style.opacity = s ? '1' : '0')
    for (const f of this.fighters.values()) {
      let on = false
      const show = !f.dead && !(f.down && f.koT > 3) && (f.engaged || this.time - f.seen < 5 || f.dizzy > 0 || (f.side === SPAR && f.mode !== 'off'))
      if (show && this.live.includes(f)) {
        f.p.head(_e).setY(_e.y + 0.2).sub(camWorld)
        const dist = _e.length()
        _e.project(camera)
        on = _e.z < 1 && dist < 40 && Math.abs(_e.x) < 1.05 && Math.abs(_e.y) < 1.05
        if (on) {
          if (!f.el) this.bar(f)
          const rx = Math.round(((_e.x + 1) / 2) * innerWidth), ry = Math.round(((1 - _e.y) / 2) * innerHeight)
          if (rx !== f.sx || ry !== f.sy) (f.sx = rx), (f.sy = ry), (f.el!.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -100%)`)
          const hp = Math.max(0, Math.round((f.hp / f.max) * 100))
          if (hp !== f.shownHp) {
            if (hp < f.shownHp) f.trailHp = Math.max(f.trailHp, f.shownHp)
            f.shownHp = hp
            f.fill!.style.width = `${hp}%`
          }
          if (f.trailHp > hp) (f.trailHp = Math.max(hp, f.trailHp - 0.8)), (f.trail!.style.width = `${f.trailHp}%`)
          // (white: counter it; orange: jump back; blue: their guard's up; yellow: reeling)
          const b = f.blow, left = b && f.act === 'atk' && !f.landed && !f.foe ? hitAt(f.clip) - f.t : 9
          const tell = left < 0.6 * f.rate ? b!.tell : f.guard > 0 ? 3 : f.dizzy > 0 ? 4 : 0
          if (tell !== f.shownTell) (f.shownTell = tell), (f.el!.dataset.t = String(tell))
        }
      }
      if (f.el && on !== f.on) (f.on = on), (f.el.style.display = on ? 'block' : 'none')
    }
    // (the mark: over the one a click would take down)
    const k = this.mark
    let key = ''
    if (k) {
      k.f.p.head(_e).setY(_e.y + 0.4).sub(camWorld)
      _e.project(camera)
      if (_e.z < 1) key = `${Math.round(((_e.x + 1) / 2) * innerWidth)},${Math.round(((1 - _e.y) / 2) * innerHeight)}`
    }
    if (key !== this.markShown) {
      this.markShown = key
      this.markEl.style.display = key ? 'block' : 'none'
      if (key) {
        const [x, y] = key.split(',')
        this.markEl.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`
        this.markEl.textContent = this.weapon === FISTS ? '✊' : '🗡️'
      }
    }
  }
  private bar(f: Fighter) {
    const el = document.createElement('div')
    el.className = 'hud hpb' + (f.champ ? ' champ' : '') + (f.side === ALLY ? ' ally' : '')
    const name = document.createElement('span')
    name.textContent = f.p.name
    const trail = document.createElement('b'), fill = document.createElement('i')
    el.append(name, trail, fill)
    document.body.appendChild(el)
    f.el = el
    f.fill = fill
    f.trail = trail
    f.shownHp = -1
  }
}
