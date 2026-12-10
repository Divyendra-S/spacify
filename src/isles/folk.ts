import * as THREE from 'three'
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js'
import { Person, type FolkModels, type FolkSpec } from '../city/folk'
import { CAST } from '../people/cast'
import { BRIDGES, FIRE, JETTY, LIGHTHOUSE, MARKET_SQ, PATHS, PLAZA, POND, TENT, WINDMILL, discs, groundY } from './shape'

// The Isles' people (AGENTS.md "The Isles"): the townsfolk's figures (city/folk.ts: the same light models, the same
// gait), living here. Some keep to a place: the fisher at the end of the jetty, the miller by the mill, the keeper at
// the lighthouse, a stallholder in the market, the fiddler at the band's tent. The rest walk the ways (shape.ts's
// PATHS, joined where they meet, across the squares and the bridges) from one place to the next. At night they all go
// down to the fire, by the ways, and stand round it facing in; the fiddler plays (isles.ts: the music), and some dance.

const WALK = 1.2, RUN = 3.6, R = 0.32
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const JY = POND.y + 0.4 // the jetty's deck
const JEND = { x: JETTY.x + JETTY.dx * (JETTY.len - 0.7), z: JETTY.z + JETTY.dz * (JETTY.len - 0.7) }

/** Where a person stands: the isles' ground, a bridge's deck, or the jetty's. */
export function folkGround(x: number, y: number, z: number) {
  const g = groundY(x, y + 0.6, z)
  const t = (x - JETTY.x) * JETTY.dx + (z - JETTY.z) * JETTY.dz, s = Math.abs((x - JETTY.x) * JETTY.dz - (z - JETTY.z) * JETTY.dx)
  return t > -0.3 && t < JETTY.len && s < JETTY.half + 0.1 ? Math.max(g, JY) : g
}

// who: [name, figure, hue, their place (or none: they walk)]
type Spot = { x: number; z: number; yaw: number }
const face = (x: number, z: number, tx: number, tz: number): Spot => ({ x, z, yaw: Math.atan2(-(tx - x), -(tz - z)) })
const PEOPLE: (FolkSpec & { job?: string })[] = [
  { name: 'Wren', look: 'wizard', hue: 0.6, home: face(JEND.x, JEND.z, POND.x + 6, POND.z + 6), job: 'fisher' },
  { name: 'Bram', look: 'knight', hue: 2.8, home: face(WINDMILL.x + 3.2, WINDMILL.z + 2.6, WINDMILL.x + 12, WINDMILL.z + 8), job: 'miller' },
  { name: 'Ansel', look: 'cyborg', hue: 1.1, home: face(LIGHTHOUSE.x + 3.1, LIGHTHOUSE.z - 2.2, LIGHTHOUSE.x + 9, LIGHTHOUSE.z - 9), job: 'keeper' },
  { name: 'Odile', look: 'astronaut', hue: 4.2, home: face(MARKET_SQ.x + 4.6, MARKET_SQ.z - 2.5, MARKET_SQ.x, MARKET_SQ.z), job: 'stall' },
  { name: 'Pell', look: 'ninja', hue: 3.3, home: face(TENT.x + 1.2, TENT.z + 1.6, MARKET_SQ.x, MARKET_SQ.z), job: 'fiddler' },
  { name: 'Tilly', look: 'astronaut', hue: 2.2 },
  { name: 'Corwin', look: 'knight', hue: 4.7 },
  { name: 'Ysolde', look: 'wizard', hue: 3.6 },
  { name: 'Fenn', look: 'ninja', hue: 0.3 },
  { name: 'Rhoswen', look: 'cyborg', hue: 3.9 },
  { name: 'Marigold', look: 'astronaut', hue: 5.3 },
  { name: 'Ebb', look: 'wizard', hue: 1.9 },
]
const CHAT = [
  "Mind the edge. Nobody's ever found the bottom.",
  'Take the boat out on the lake. The koi come right up to it.',
  'The clouds are pink all evening here. Every evening.',
  "The lighthouse is for ships of the air. None have come. Yet.",
  'Stay till dark: everyone goes down to the fire.',
  'There is a tree on an isle to the north-east, all in blossom. Fly there.',
  'The observatory is out west, high up. Look through the telescope.',
  'Bram grinds lavender at the mill. The whole isle smells of it.',
  'Fish bite best off the end of the jetty. Ask Wren.',
  "When it rains, look east afterwards. There's always a rainbow.",
]
const NIGHT = [
  'Sit by the fire a while.',
  'Watch the sky over the lake.',
  'Make a wish on a lantern, and let it go.',
  "The aurora's out. A good sign.",
  'Hear the owl? Every night, that one.',
  "Pell's playing the old tunes tonight.",
]
const JOBS: Record<string, string[]> = {
  fisher: ['Quiet, you will scare them. Stand at the end and press Q to cast.', 'Caught a gold one this morning. Let it go.'],
  miller: ['Lavender flour. Makes the bread blue.', 'The sails turn even when there is no wind. Do not ask me how.'],
  keeper: ['The stair has sixty steps. I counted.', 'The lamp has not gone out in a hundred years.'],
  stall: ['Fresh bread, pears, pots of honey!', 'The well water is the sweetest on any isle.'],
  fiddler: ['I play at the fire every night. Come and listen.', 'Requests? I know three tunes. All of them are this one.'],
}
const ABOUT: Record<string, string[]> = {
  astronaut: ["A spacesuit! Did you fall from up there?", 'There is air here, you know.'],
  wizard: ['Another wizard? The Isles are full of you lot.', 'Can you make it rain? Oh. Somebody can.'],
  ninja: ["I didn't hear you come up.", 'Are you here for the fish? Everyone is here for the fish.'],
  knight: ['A knight! Are there dragons below the clouds?', "That armour must sink like a stone. Stay off the lake."],
  cyborg: ["You're one of Ansel's lot, then.", 'Do you need oiling when it rains?'],
}
const HELLO = ['Evening!', 'Hello there.', 'Lovely light.', 'Oh, hi!', 'Hey!']

type State = 'walk' | 'wait' | 'talk' | 'fire'
type Who = { p: Person; job?: string; state: State; t: number; route: number[]; ri: number; goal: THREE.Vector2; atFire: boolean; dance: number; greetT: number }

export class IsleFolk {
  readonly group = new THREE.Group()
  readonly people: Person[] = []
  onSay: (p: Person, line: string) => void = () => {}
  you = 'astronaut'
  private readonly who: Who[] = []
  private readonly nodes: { x: number; z: number; next: number[] }[] = []
  private fireNode = 0
  private night = false
  private time = 0
  private sayT = 0
  private readonly _q: number[] = [] // (the search's queue and its trail: kept, so a route costs no garbage but itself)
  private readonly _from: number[] = []

  constructor(parent: THREE.Object3D, models: FolkModels) {
    parent.add(this.group)
    // the ways, as a graph: their points (where two meet, one), each joined to the next; the squares join everything
    // in them; a bridge joins its ends; the jetty's start, its end
    const node = (x: number, z: number) => {
      const i = this.nodes.findIndex(n => Math.hypot(n.x - x, n.z - z) < 1.2)
      return i >= 0 ? i : this.nodes.push({ x, z, next: [] }) - 1
    }
    const link = (a: number, b: number) => {
      if (a === b || this.nodes[a].next.includes(b)) return
      this.nodes[a].next.push(b)
      this.nodes[b].next.push(a)
    }
    for (const p of PATHS) for (let i = 1; i < p.length; i++) link(node(p[i - 1][0], p[i - 1][1]), node(p[i][0], p[i][1]))
    for (const b of BRIDGES) link(node(b.ax, b.az), node(b.bx, b.bz))
    link(node(JETTY.x - JETTY.dx * 0.6, JETTY.z - JETTY.dz * 0.6), node(JEND.x, JEND.z))
    for (const sq of [PLAZA, MARKET_SQ]) {
      const ins = this.nodes.flatMap((n, i) => (Math.hypot(n.x - sq.x, n.z - sq.z) < sq.r + 1.5 ? [i] : []))
      for (const a of ins) for (const b of ins) link(a, b)
    }
    this.fireNode = node(FIRE.x, FIRE.z - FIRE.r - 0.8)

    PEOPLE.forEach((spec, i) => {
      const model = models.get(spec.look)
      if (!model) return
      const p = new Person(spec, i, (x, z) => folkGround(x, 99, z))
      p.drive.lowG = false
      p.drive.ground = (x, y, z) => folkGround(x, y, z)
      p.suit.dress({ scene: cloneRig(model.scene) }, CAST.find(c => c.id === spec.look)!)
      p.suit.material.uniforms.uHue.value = spec.hue
      const m = p.suit.mesh!
      m.geometry.computeBoundingSphere()
      m.boundingSphere = m.geometry.boundingSphere!.clone()
      m.boundingSphere.radius += 0.6
      m.frustumCulled = true
      this.group.add(p.suit.group)
      this.people.push(p)
      const w: Who = { p, job: spec.job, state: 'wait', t: 2 + Math.random() * 4, route: [], ri: 0, goal: new THREE.Vector2(), atFire: false, dance: 0, greetT: 0 }
      if (spec.home) {
        p.pos.set(spec.home.x, 0, spec.home.z)
        p.yaw = spec.home.yaw
      } else {
        const n = this.nodes[(i * 13) % this.nodes.length]
        p.pos.set(n.x, 0, n.z)
      }
      p.pos.y = folkGround(p.pos.x, 99, p.pos.z)
      this.who.push(w)
    })
  }

  /** Shown and never culled, for the warm-up's frame: their meshes and maps go up to the GPU at load. */
  warm(on: boolean) {
    for (const p of this.people) {
      p.suit.group.visible = true
      p.suit.mesh!.frustumCulled = !on
    }
  }

  /** The one you'd talk to: near, in front of you (fwd, level). */
  nearest(you: THREE.Vector3, fwd: THREE.Vector3, max = 2.6) {
    let best: Person | null = null, bd = max
    for (const p of this.people) {
      const dx = p.pos.x - you.x, dz = p.pos.z - you.z, d = Math.hypot(dx, dz)
      if (d < bd && Math.abs(p.pos.y - you.y) < 1.5 && (d < 0.9 || (dx * fwd.x + dz * fwd.z) / d > 0.3)) (bd = d), (best = p)
    }
    return best
  }

  /** E: they stop, face you and say something. */
  chat(p: Person) {
    const w = this.who[this.people.indexOf(p)]
    if (w.state !== 'fire') (w.state = 'talk'), (w.t = 6)
    const own = (w.job && JOBS[w.job]) || [], mine = ABOUT[this.you] ?? []
    const r = Math.random()
    this.say(p, r < 0.3 && own.length ? pick(own) : r < 0.45 && mine.length ? pick(mine) : this.night && r < 0.8 ? pick(NIGHT) : pick(CHAT), true)
  }

  private say(p: Person, line: string, always = false) {
    if (!always && this.sayT > 0) return
    this.sayT = 5
    this.onSay(p, line)
  }

  private nearestNode(x: number, z: number) {
    let bi = 0, bd = Infinity
    for (let i = 0; i < this.nodes.length; i++) {
      const d = (this.nodes[i].x - x) ** 2 + (this.nodes[i].z - z) ** 2
      if (d < bd) (bd = d), (bi = i)
    }
    return bi
  }
  // the way from one node to another, by the fewest joins (into w.route; empty if there's none)
  private routeTo(w: Who, to: number) {
    const from = this.nearestNode(w.p.pos.x, w.p.pos.z), q = this._q, back = this._from
    back.length = 0
    for (let i = 0; i < this.nodes.length; i++) back.push(-1)
    q.length = 0
    q.push(from)
    back[from] = from
    for (let h = 0; h < q.length && back[to] < 0; h++) for (const m of this.nodes[q[h]].next) if (back[m] < 0) (back[m] = q[h]), q.push(m)
    w.route.length = 0
    w.ri = 0
    if (back[to] < 0) return false
    for (let n = to; n !== from; n = back[n]) w.route.push(n)
    w.route.push(from)
    w.route.reverse()
    return true
  }

  // where they're going next, by day: a walker, somewhere new; one with a place, back to it
  private next(w: Who) {
    const home = w.p.spec.home
    if (home) {
      if (Math.hypot(w.p.pos.x - home.x, w.p.pos.z - home.z) < 0.8) return ((w.state = 'wait'), (w.t = 5 + Math.random() * 8))
      this.routeTo(w, this.nearestNode(home.x, home.z))
      w.route.push(-1) // (then on to the place itself)
      w.state = 'walk'
      return
    }
    if (Math.random() < 0.3) return ((w.state = 'wait'), (w.t = 3 + Math.random() * 6))
    // (somewhere a few joins away)
    let n = this.nearestNode(w.p.pos.x, w.p.pos.z)
    for (let k = 0, hops = 3 + Math.floor(Math.random() * 6); k < hops; k++) n = pick(this.nodes[n].next) ?? n
    this.routeTo(w, n)
    w.state = 'walk'
  }

  // night: down to the fire by the ways, then to a place in the ring round it
  private toFire(w: Who) {
    this.routeTo(w, this.fireNode)
    w.route.push(-2)
    w.state = 'fire'
    w.atFire = false
  }

  /** Each frame: you (feet, velocity), the eye and where it looks, and whether it's night. */
  update(dt: number, you: THREE.Vector3, eye: THREE.Vector3, fwd: THREE.Vector3, night: boolean) {
    this.time += dt
    this.sayT -= dt
    if (night !== this.night) {
      this.night = night
      for (const w of this.who) {
        if (w.job === 'keeper') continue // (the lamp needs him)
        if (night) this.toFire(w)
        else (w.state = 'wait'), (w.t = Math.random() * 3), (w.atFire = false)
      }
    }
    for (let i = 0; i < this.who.length; i++) {
      const w = this.who[i], p = w.p
      w.t -= dt
      w.greetT -= dt
      p.dip *= Math.exp(-dt * 6)
      const dxY = you.x - p.pos.x, dzY = you.z - p.pos.z, dY = Math.hypot(dxY, dzY), near = dY < 8 && Math.abs(you.y - p.pos.y) < 6
      let want = 0, hx = 0, hz = 0, face = NaN
      if (w.state === 'walk' || (w.state === 'fire' && !w.atFire)) {
        // along the route: to its next node; past its end (-1) to their place; (-2) to their place in the ring
        let gx: number, gz: number
        const n = w.route[w.ri]
        if (n === undefined) {
          this.next(w)
          continue
        }
        if (n === -1) (gx = p.spec.home!.x), (gz = p.spec.home!.z)
        else if (n === -2) {
          const a = i * 2.39996 + 0.4, r = FIRE.r + 0.2 + (i % 2) * 0.9
          ;(gx = FIRE.x + Math.cos(a) * r), (gz = FIRE.z + Math.sin(a) * r)
        } else (gx = this.nodes[n].x), (gz = this.nodes[n].z)
        const dx = gx - p.pos.x, dz = gz - p.pos.z, d = Math.hypot(dx, dz)
        if (d < (n < 0 ? 0.35 : 0.9)) {
          if (n === -2) w.atFire = true
          else if (n === -1) (w.state = 'wait'), (w.t = 6 + Math.random() * 8)
          else w.ri++
          if (w.ri >= w.route.length && w.state === 'walk') this.next(w)
        } else (want = w.state === 'fire' && w.route.length - w.ri > 6 ? RUN : WALK), (hx = dx / d), (hz = dz / d)
      } else if (w.state === 'fire') {
        // at the fire: facing it; some sway and wave to the music
        face = Math.atan2(-(FIRE.x - p.pos.x), -(FIRE.z - p.pos.z))
        if (near && dY < 3) face = Math.atan2(-dxY, -dzY)
      } else if (w.state === 'talk') {
        if (w.t <= 0 || dY > 6) this.next(w)
        else face = Math.atan2(-dxY, -dzY)
      } else {
        if (w.t <= 0) this.next(w)
        const home = p.spec.home
        if (home) face = near && dY > 0.5 && dY < 5 ? Math.atan2(-dxY, -dzY) : home.yaw
      }
      // turn toward the way they go (or face), then go
      const head = want > 0 ? Math.atan2(-hx, -hz) : face
      let err = 0
      if (!Number.isNaN(head)) {
        err = wrap(head - p.yaw)
        const turn = 3.5 * dt
        p.yaw = wrap(p.yaw + THREE.MathUtils.clamp(err, -turn, turn))
      }
      const sp = Math.hypot(p.vel.x, p.vel.z), v = sp + (want * Math.max(0, Math.cos(err)) - sp) * ease(dt, want > sp ? 3 : 6)
      p.vel.set(-Math.sin(p.yaw) * v, 0, -Math.cos(p.yaw) * v)
      p.pos.addScaledVector(p.vel, dt)
      // (you: they step aside; the posts, the trees, the stones)
      if (dY < 0.75 && Math.abs(you.y - p.pos.y) < 1.6) {
        const k = (0.75 - dY) / Math.max(dY, 1e-3)
        p.pos.x -= dxY * k
        p.pos.z -= dzY * k
      }
      if (want > 0)
        for (const c of discs) {
          const dx = p.pos.x - c.x, dz = p.pos.z - c.z, m = c.r + R
          if (dx * dx + dz * dz > m * m || p.pos.y + 1.7 < c.y0 || p.pos.y > c.y1) continue
          const d = Math.hypot(dx, dz)
          if (d > 1e-4) (p.pos.x += (dx / d) * (m - d)), (p.pos.z += (dz / d) * (m - d))
        }
      p.pos.y = folkGround(p.pos.x, p.pos.y, p.pos.z)
      // dancing at the fire (some of them), waving to you when you come
      const dancing = w.state === 'fire' && w.atFire && i % 3 !== 0
      w.dance += ((dancing ? 1 : 0) - w.dance) * ease(dt, 2)
      p.wave += ((dancing ? 0.6 + 0.4 * Math.sin(this.time * 2.2 + i) : 0) - p.wave) * ease(dt, 4)
      if (dancing) p.dip = 0.05 + 0.05 * Math.sin(this.time * 6.2 + i * 1.7)
      p.lookAt(you.x, you.y + 1.6, you.z, near && dY < 5, dt)
      if (!p.spec.home && dY < 3.5 && w.greetT <= 0 && want > 0) {
        w.greetT = 60
        if (Math.random() < 0.5) this.say(p, Math.random() < 0.3 && ABOUT[this.you] ? pick(ABOUT[this.you]) : pick(HELLO))
      }
      // drawn within 150 m; posed only in view (every frame near, less often far)
      const ex = p.pos.x - eye.x, ey = p.pos.y + 1 - eye.y, ez = p.pos.z - eye.z, de = Math.hypot(ex, ey, ez)
      const shown = de < 150
      p.suit.group.visible = shown
      if (!shown || (de > 6 && (ex * fwd.x + ey * fwd.y + ez * fwd.z) / de < 0.3)) {
        p.slept += dt
        p.suit.group.position.copy(p.pos)
        continue
      }
      if (p.slept > 0.4) p.suit.reset()
      p.slept = 0
      p.acc += dt
      if (p.acc < (de < 40 ? 0 : de < 80 ? 1 / 30 : 1 / 15)) continue
      p.pose(p.acc, this.time)
      p.acc = 0
    }
  }
}
