import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js'
import { Suit, type Drive } from '../people/suit'
import { CAST } from '../people/cast'
import type { Box, Disc } from '../base/cistern'
import { VESK } from '../space/units'
import { DOME, outsideTown } from './relief'

// The townsfolk (AGENTS.md "Townsfolk"): people under the dome, each one of the five figures you can be (cast.ts) in a
// light copy of its model (people/folk/: 20k triangles and 1K maps against 300k and 2K; see AGENTS.md for how they're
// made), each with its own skeleton on the same gait as yours (suit.ts), and its own colours (`hue`). Some keep to a
// spot: they have jobs for you (jobs.ts). The rest walk the town's lanes from crossing to crossing, keeping to the
// right, and stop now and then. They turn to look at you, step aside if you walk into them, run from a blast and are
// thrown by a close one, and talk (game.ts puts a line over the speaker's head). All in the town's frame.

export type Look = 'astronaut' | 'wizard' | 'ninja' | 'knight' | 'cyborg'
const LOOKS: Look[] = ['astronaut', 'wizard', 'ninja', 'knight', 'cyborg']
const URLS: Record<Look, string> = {
  astronaut: new URL('../people/folk/astronaut.glb', import.meta.url).href,
  wizard: new URL('../people/folk/wizard.glb', import.meta.url).href,
  ninja: new URL('../people/folk/ninja.glb', import.meta.url).href,
  knight: new URL('../people/folk/knight.glb', import.meta.url).href,
  cyborg: new URL('../people/folk/cyborg.glb', import.meta.url).href,
}
export type FolkModels = Map<string, { scene: THREE.Object3D }>
/** The five light models, loading (about 9 MB in all; start it early). A model that fails is left out. */
export const loadFolk = async (): Promise<FolkModels> => {
  const loader = new GLTFLoader(), m: FolkModels = new Map()
  await Promise.all(LOOKS.map(l => loader.loadAsync(URLS[l]).then(g => void m.set(l, g), e => console.warn(`[folk] ${l}:`, e))))
  return m
}

/** Who someone is: a name (shown when they talk), which model in which colours, and a spot to keep to (or none: they
 * walk the lanes). */
export type FolkSpec = { name: string; look: string; hue: number; home?: { x: number; z: number; yaw: number } }

// the rest of the town: walkers, two of each figure in other colours
const WALKERS: FolkSpec[] = [
  { name: 'Tamsin', look: 'astronaut', hue: 2.6 },
  { name: 'Hob', look: 'knight', hue: 3.4 },
  { name: 'Ines', look: 'wizard', hue: 1.2 },
  { name: 'Rook', look: 'ninja', hue: 2.1 },
  { name: 'Wendell', look: 'cyborg', hue: 4.4 },
  { name: 'Juno', look: 'astronaut', hue: 0.9 },
  { name: 'Ferris', look: 'knight', hue: 1.6 },
  { name: 'Lark', look: 'wizard', hue: 4.0 },
  { name: 'Mags', look: 'ninja', hue: 4.9 },
  { name: 'Oskar', look: 'cyborg', hue: 2.0 },
]

// what they say. {you}: what you are
const CHAT = [
  'Lovely day under the glass.',
  "Pip's always late. Always.",
  "Bram's wisps get out every week. He calls them free spirits.",
  "The pond's barely a metre deep. Don't tell the fish.",
  "The Vesk Vacuums haven't won a match in years.",
  'The glass is ninety metres up in the middle. People fly up there to look at Aurelia.',
  'The mayor lights the fireworks for anyone who earns it.',
  "Sable can hit a target from across the pond. Don't tell her I said so.",
  "Two thousand four hundred of us, and one pond. You'd think it'd be crowded.",
  "Mara's crates end up everywhere. I found one on a roof once.",
]
const ABOUT: Record<string, string[]> = {
  astronaut: ["You know there's air in here? You can take the helmet off.", 'Straight off the Cistern run, are you?'],
  wizard: ['A real wizard! Can you fix my radio?', 'Do you do birthdays?'],
  ninja: ["I didn't hear you coming at all.", 'Is the mask a fashion thing?'],
  knight: ["Doesn't that armour get hot?", 'Is the sword for show?'],
  cyborg: ['Are those parts Combine issue?', "You're not one of the hauler bots, are you?"],
}
const HELLO = ['Morning!', 'Hello there.', 'Nice day.', 'Oh, hi!', 'Afternoon.', 'Hey!']
const SCARED = ['Whoa!', 'Hey!', 'Watch it!', 'Not again!', 'Run!', 'My lunch!']
const LANDED = ['Ow.', "I'm okay!", 'Again! Again!', 'Was that necessary?', 'My hat!', 'I can see my house from— oh.']
const FLYBY = ['Show-off!', 'Whoosh!', 'Teach me that!', 'Look, up there!']
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

const WALK = 1.25, RUN = 4.2, R = 0.32 // m/s, m/s, m (their width, to the walls)
const CELL = 8 // the colliders' grid (m)
const SHOW = 170 // drawn within this of the eye (m)
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const key = (x: number, z: number) => (Math.floor(x / CELL) + 512) * 4096 + Math.floor(z / CELL) + 512

type State = 'walk' | 'wait' | 'flee' | 'talk' | 'cheer'

export class Person {
  readonly suit = new Suit()
  readonly pos = new THREE.Vector3() // feet
  readonly vel = new THREE.Vector3()
  yaw = 0
  state: State = 'wait'
  t = 0 // s left in the state
  readonly goal = new THREE.Vector3()
  node = -1 // walking toward this crossing
  prev = -1 // from this one
  air = false // thrown
  dip = 0
  wave = 0 // 0..1, eased
  arm: number | null = null // the raised arm's pitch, if not a wave's (the Isles: chopping, fiddling, reading)
  /** jobs.ts: they have something for you (they wave when you're in sight) */
  beckon = false
  greetT = 0 // s till they'd greet you again
  quipT = 0 // and remark on what you're doing
  private lookE = 0
  private pitchE = 0
  slept = 1 // s since last animated
  acc = 0 // the time saved up for a far one's next pose
  readonly away = new THREE.Vector2() // fleeing this way
  readonly spot = new THREE.Vector2() // where they'll stand at the festival
  atSpot = false // (on their way there along the lanes, or going to it)
  readonly drive: Drive
  constructor(readonly spec: FolkSpec, readonly index: number, ground: (x: number, z: number) => number) {
    this.drive = { dt: 0, pos: new THREE.Vector3(), yaw: 0, vel: this.vel, grounded: true, air: 0, dip: 0, lowG: true, sprint: false, look: 0, pitch: 0, fly: 0, flyFast: 0, aim: 0, ground: (x, _y, z) => ground(x, z) }
  }
  get name() {
    return this.spec.name
  }
  /** their head (town frame) */
  head(out: THREE.Vector3) {
    return out.copy(this.pos).setY(this.pos.y + 1.95)
  }
  // the head's turn toward a point, eased (look: against the body; pitch: up)
  lookAt(x: number, y: number, z: number, on: boolean, dt: number) {
    const dx = x - this.pos.x, dz = z - this.pos.z
    const want = on ? THREE.MathUtils.clamp(wrap(Math.atan2(-dx, -dz) - this.yaw), -1.25, 1.25) : 0
    const wantP = on ? THREE.MathUtils.clamp(Math.atan2(y - this.pos.y - 1.6, Math.hypot(dx, dz)), -0.5, 0.9) : 0
    this.lookE += (want - this.lookE) * ease(dt, 5)
    this.pitchE += (wantP - this.pitchE) * ease(dt, 5)
  }
  pose(dt: number, time: number) {
    const d = this.drive
    d.dt = dt
    d.pos.copy(this.pos)
    d.yaw = this.yaw
    d.grounded = !this.air
    d.air = this.air ? Math.max(0, this.pos.y - d.ground(this.pos.x, 0, this.pos.z)) : 0
    d.dip = this.dip
    d.sprint = this.state === 'flee'
    d.look = this.lookE
    // (a wave is the arm raised the way you'd aim, swung a little)
    d.aim = this.wave
    d.pitch = this.wave > 0.01 ? THREE.MathUtils.lerp(this.pitchE, this.arm ?? 0.95 + 0.3 * Math.sin(time * 9 + this.index), this.wave) : this.pitchE
    this.suit.group.position.copy(this.pos)
    this.suit.group.rotation.set(0, this.yaw, 0)
    this.suit.animate(d)
  }
}

export class Folk {
  readonly group = new THREE.Group()
  readonly people: Person[] = []
  /** someone says something (game.ts shows it over their head) */
  onSay: (p: Person, line: string) => void = () => {}
  /** who you are (cast.ts's id): some of what they say is about it */
  you = 'astronaut'
  private readonly nodes: { x: number; z: number; next: number[]; hops: number }[] = []
  private readonly cells = new Map<number, (Box | Disc)[]>()
  private readonly ground: (x: number, z: number) => number
  private sayT = 0 // s till anyone speaks up unprompted
  private time = 0
  private gather: { x: number; z: number } | null = null

  constructor(parent: THREE.Object3D, models: FolkModels, givers: FolkSpec[], ground: (x: number, z: number) => number, boxes: Box[], discs: Disc[], lines: number[]) {
    this.ground = ground
    parent.add(this.group)
    // the lanes' crossings under the dome, and the lanes between them
    const xs = lines.filter(v => Math.abs(v) < DOME.r - 20), id = new Map<string, number>()
    for (const x of xs)
      for (const z of xs) {
        if (outsideTown(x, z) > -2 || Math.hypot(x, z) > DOME.r - 20) continue
        id.set(`${x},${z}`, this.nodes.push({ x, z, next: [], hops: -1 }) - 1)
      }
    for (const [k, a] of id) {
      const [x, z] = k.split(',').map(Number)
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const j = xs.indexOf(dx ? x : z) + 1
        if (j >= xs.length) continue
        const b = id.get(dx ? `${xs[j]},${z}` : `${x},${xs[j]}`)
        if (b !== undefined) this.nodes[a].next.push(b), this.nodes[b].next.push(a)
      }
    }
    // how many lanes each crossing is from the square's corners (the way to the festival)
    const todo = this.nodes.flatMap((n, i) => (Math.abs(n.x) < 40 && Math.abs(n.z) < 40 ? ((n.hops = 0), [i]) : []))
    while (todo.length) {
      const n = this.nodes[todo.shift()!]
      for (const m of n.next) if (this.nodes[m].hops < 0) (this.nodes[m].hops = n.hops + 1), todo.push(m)
    }
    // the colliders, by cell
    const put = (c: Box | Disc, x0: number, z0: number, x1: number, z1: number) => {
      for (let i = Math.floor((x0 - R) / CELL); i <= Math.floor((x1 + R) / CELL); i++)
        for (let j = Math.floor((z0 - R) / CELL); j <= Math.floor((z1 + R) / CELL); j++) {
          const k = (i + 512) * 4096 + j + 512
          let l = this.cells.get(k)
          if (!l) this.cells.set(k, (l = []))
          l.push(c)
        }
    }
    for (const b of boxes) if (Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) < DOME.r + 40) put(b, b.x0, b.z0, b.x1, b.z1)
    for (const d of discs) if (Math.hypot(d.x, d.z) < DOME.r) put(d, d.x - d.r, d.z - d.r, d.x + d.r, d.z + d.r)

    // the people
    const specs = [...givers, ...WALKERS]
    for (const spec of specs) {
      const model = models.get(spec.look)
      if (!model) continue
      const p = new Person(spec, this.people.length, ground)
      const cast = CAST.find(c => c.id === spec.look)!
      p.suit.dress({ scene: cloneRig(model.scene) }, cast)
      p.suit.material.uniforms.uHue.value = spec.hue
      // (unlike you, they're culled: a sphere round the figure at rest, with room for its arms)
      const m = p.suit.mesh!
      m.geometry.computeBoundingSphere()
      m.boundingSphere = m.geometry.boundingSphere!.clone()
      m.boundingSphere.radius += 0.6
      m.frustumCulled = true
      this.group.add(p.suit.group)
      this.people.push(p)
      if (spec.home) {
        p.pos.set(spec.home.x, ground(spec.home.x, spec.home.z), spec.home.z)
        p.yaw = spec.home.yaw
      } else {
        // a crossing to start from, spread round the town
        const n = (p.index * 7) % this.nodes.length
        const nd = this.nodes[n]
        p.pos.set(nd.x + 2.3, ground(nd.x + 2.3, nd.z), nd.z + 2.3)
        p.node = n
        this.onward(p)
      }
    }
  }

  /** Everyone shown and never culled, for the warm-up's frame (main.ts): their maps and meshes go to the GPU at load. */
  warm(on: boolean) {
    for (const p of this.people) {
      p.suit.group.visible = true
      p.suit.mesh!.frustumCulled = !on
    }
  }

  /** The one you'd talk to: near, in front of you (`fwd`, level), on their feet. */
  nearest(you: THREE.Vector3, fwd: THREE.Vector3, max = 2.6) {
    let best: Person | null = null, bd = max
    for (const p of this.people) {
      if (p.air) continue
      const dx = p.pos.x - you.x, dz = p.pos.z - you.z, d = Math.hypot(dx, dz)
      if (d < bd && Math.abs(p.pos.y - you.y) < 1.5 && (d < 0.9 || (dx * fwd.x + dz * fwd.z) / d > 0.4)) (bd = d), (best = p)
    }
    return best
  }

  /** Stop and talk to you for a while (and face you). */
  listen(p: Person, s = 7) {
    if (p.air) return
    p.state = 'talk'
    p.t = s
  }

  /** Small talk: a line from a walker (one with no job). */
  chat(p: Person) {
    this.listen(p, 5)
    const mine = ABOUT[this.you] ?? []
    this.say(p, Math.random() < 0.3 && mine.length ? pick(mine) : pick(CHAT), true)
  }

  /** Is a point (town frame) in someone? (a bolt stops on them) */
  hit(q: THREE.Vector3) {
    for (const p of this.people) {
      const y = q.y - p.pos.y
      if (y > 0 && y < 1.9 && (q.x - p.pos.x) ** 2 + (q.z - p.pos.z) ** 2 < 0.16) return p
    }
    return null
  }

  /** A blast at c (town frame): within r they run from it; close in, they're thrown. */
  blast(c: THREE.Vector3, r: number, power: number) {
    let said = false
    for (const p of this.people) {
      const dx = p.pos.x - c.x, dz = p.pos.z - c.z, dy = p.pos.y + 1 - c.y, d = Math.hypot(dx, dy, dz)
      if (d > r) continue
      const h = Math.hypot(dx, dz) || 1
      p.away.set(dx / h, dz / h)
      const f = Math.pow(1 - d / r, 0.7)
      if (f > 0.35 && power > 0) {
        // (thrown, as the loose things are: up, and away)
        p.air = true
        p.vel.set((dx / h) * power * f * 0.35, Math.min(5.5, 2 + power * f * 0.25), (dz / h) * power * f * 0.35)
        p.state = 'flee'
        p.t = 0
      } else if (!p.air) {
        p.state = 'flee'
        p.t = 2 + Math.random()
      }
      if (!said) (said = true), this.say(p, pick(SCARED))
    }
  }

  /** Everyone who walks the lanes to the square (the festival), by the lanes, to stand round (x, z) and wave for `s`
   * seconds. */
  gatherAt(x: number, z: number, s: number) {
    this.gather = { x, z }
    for (const p of this.people) {
      if (p.spec.home || p.air) continue
      const a = p.index * 2.39996, r = 9 + (p.index % 3) * 2.2
      p.spot.set(x + Math.cos(a) * r, z + Math.sin(a) * r)
      p.atSpot = false
      p.node = this.nearestNode(p.pos)
      const n = this.nodes[p.node]
      p.goal.set(n.x, 0, n.z)
      p.state = 'cheer'
      p.t = s
    }
  }

  private nearestNode(at: THREE.Vector3) {
    let bi = 0, bd = Infinity
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i], d = (n.x - at.x) ** 2 + (n.z - at.z) ** 2
      if (d < bd) (bd = d), (bi = i)
    }
    return bi
  }

  private say(p: Person, line: string, always = false) {
    if (!always && this.sayT > 0) return
    this.sayT = 4
    this.onSay(p, line)
  }

  // on to the next crossing: not back the way they came, if there's another way
  private onward(p: Person) {
    const n = this.nodes[p.node]
    const opts = n.next.filter(m => m !== p.prev)
    const next = opts.length ? opts[Math.floor(Math.random() * opts.length)] : n.next[0] ?? p.node
    p.prev = p.node
    p.node = next
    const to = this.nodes[next]
    // keep to the right of the lane
    const dx = Math.sign(to.x - n.x), dz = Math.sign(to.z - n.z)
    p.goal.set(to.x - dz * 2.3, 0, to.z + dx * 2.3)
    p.state = 'walk'
  }

  // after a fright or a talk: home, or back to the lanes from the nearest crossing
  private resume(p: Person) {
    if (p.spec.home) {
      p.goal.set(p.spec.home.x, 0, p.spec.home.z)
      p.state = Math.hypot(p.pos.x - p.spec.home.x, p.pos.z - p.spec.home.z) > 0.6 ? 'walk' : 'wait'
      p.t = 4 + Math.random() * 6
      return
    }
    const bi = this.nearestNode(p.pos)
    p.prev = -1
    p.node = bi
    const n = this.nodes[bi]
    p.goal.set(n.x + 2.3, 0, n.z + 2.3)
    p.state = 'walk'
  }

  // got where it was going
  private arrive(p: Person) {
    if (p.spec.home) {
      p.state = 'wait'
      p.t = 6 + Math.random() * 8
      return
    }
    if (Math.random() < 0.25) {
      p.state = 'wait'
      p.t = 2 + Math.random() * 5
      return
    }
    this.onward(p)
  }

  // out of the walls, the trees and the posts
  private collide(p: Person) {
    const l = this.cells.get(key(p.pos.x, p.pos.z))
    if (!l) return
    const P = p.pos
    for (const c of l) {
      if ('r' in c) {
        if (P.y + 1.7 < c.y0 || P.y > c.y1) continue
        const dx = P.x - c.x, dz = P.z - c.z, d = Math.hypot(dx, dz), m = c.r + R
        if (d < m && d > 1e-4) (P.x += (dx / d) * (m - d)), (P.z += (dz / d) * (m - d))
      } else {
        if ((c.on && !c.on()) || P.y + 1.7 < c.y0 || P.y > c.y1) continue
        const qx = Math.max(c.x0, Math.min(P.x, c.x1)), qz = Math.max(c.z0, Math.min(P.z, c.z1))
        const dx = P.x - qx, dz = P.z - qz, d2 = dx * dx + dz * dz
        if (d2 >= R * R) continue
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2)
          P.x += (dx / d) * (R - d)
          P.z += (dz / d) * (R - d)
        } else {
          // (inside: out by the nearest face)
          const e = [P.x - c.x0, c.x1 - P.x, P.z - c.z0, c.z1 - P.z], m = Math.min(...e)
          if (m === e[0]) P.x = c.x0 - R
          else if (m === e[1]) P.x = c.x1 + R
          else if (m === e[2]) P.z = c.z0 - R
          else P.z = c.z1 + R
        }
      }
    }
  }

  /** Each frame (town frame): you (feet) and how you move, the eye and where it looks. */
  update(dt: number, you: THREE.Vector3, youVel: THREE.Vector3, flying: boolean, eye: THREE.Vector3, fwd: THREE.Vector3) {
    this.time += dt
    this.sayT -= dt
    const g = this.ground, fast = Math.hypot(youVel.x, youVel.y, youVel.z)
    for (const p of this.people) {
      p.t -= dt
      p.greetT -= dt
      p.quipT -= dt
      p.dip *= Math.exp(-dt * 6)
      const dxY = you.x - p.pos.x, dzY = you.z - p.pos.z, dY = Math.hypot(dxY, dzY), dyY = you.y - p.pos.y
      const near = dY < 9 && Math.abs(dyY) < 30
      if (p.air) {
        // thrown: under Vesk's gravity until they come down
        p.vel.y -= VESK.gravity * dt
        p.pos.addScaledVector(p.vel, dt)
        this.collide(p)
        const gy = g(p.pos.x, p.pos.z)
        if (p.pos.y <= gy) {
          p.pos.y = gy
          p.dip = Math.min(0.2, -p.vel.y * 0.05)
          p.vel.set(0, 0, 0)
          p.air = false
          p.state = 'wait'
          p.t = 1.5
          this.say(p, pick(LANDED))
        }
        p.lookAt(you.x, you.y, you.z, false, dt)
        p.wave += (0 - p.wave) * ease(dt, 6)
      } else {
        let want = 0, hx = 0, hz = 0, face = NaN
        if (p.state === 'walk' || p.state === 'cheer') {
          const dx = p.goal.x - p.pos.x, dz = p.goal.z - p.pos.z, d = Math.hypot(dx, dz)
          if (p.state === 'cheer') {
            if (p.t <= 0) this.resume(p)
            else if (d > (p.atSpot ? 2 : 0.8)) (want = !p.atSpot || d > 15 ? RUN : WALK * 1.5), (hx = dx / d), (hz = dz / d)
            else if (!p.atSpot) {
              // (along the lanes to the square, then to their place in the crowd)
              const n = this.nodes[p.node], next = n.next.find(m => this.nodes[m].hops === n.hops - 1)
              if (n.hops > 0 && next !== undefined) (p.node = next), p.goal.set(this.nodes[next].x, 0, this.nodes[next].z)
              else (p.atSpot = true), p.goal.set(p.spot.x, 0, p.spot.y)
            } else if (this.gather) face = Math.atan2(-(this.gather.x - p.pos.x), -(this.gather.z - p.pos.z))
          } else if (d < 0.7) this.arrive(p)
          else (want = WALK), (hx = dx / d), (hz = dz / d)
        } else if (p.state === 'flee') {
          if (p.t <= 0) this.resume(p)
          else (want = RUN), (hx = p.away.x), (hz = p.away.y)
        } else if (p.state === 'talk') {
          if (p.t <= 0 || dY > 6) this.resume(p)
          else face = Math.atan2(-dxY, -dzY)
        } else {
          if (p.t <= 0) p.spec.home ? (p.t = 5) : this.onward(p)
          if (p.spec.home) face = near && dY > 0.5 ? Math.atan2(-dxY, -dzY) : p.spec.home.yaw
        }
        // turn toward the way they're going (or the way they face), then go
        const head = want > 0 ? Math.atan2(-hx, -hz) : face
        let err = 0
        if (!Number.isNaN(head)) {
          err = wrap(head - p.yaw)
          const turn = (p.state === 'flee' ? 7 : 3.5) * dt
          p.yaw = wrap(p.yaw + THREE.MathUtils.clamp(err, -turn, turn))
        }
        const sp = Math.hypot(p.vel.x, p.vel.z)
        const v = sp + (want * Math.max(0, Math.cos(err)) - sp) * ease(dt, want > sp ? 3 : 6)
        p.vel.set(-Math.sin(p.yaw) * v, 0, -Math.cos(p.yaw) * v)
        p.pos.addScaledVector(p.vel, dt)
        // you: they step aside
        if (dY < 0.75 && Math.abs(dyY) < 1.6) {
          const k = (0.75 - dY) / Math.max(dY, 1e-3)
          p.pos.x -= dxY * k
          p.pos.z -= dzY * k
        }
        this.collide(p)
        p.pos.y = g(p.pos.x, p.pos.z)
        // a wave: when they've something for you and you're in sight, or at the festival
        const waving = (p.beckon && dY > 4 && dY < 30 && p.state === 'wait') || (p.state === 'cheer' && want === 0)
        p.wave += ((waving ? 1 : 0) - p.wave) * ease(dt, 4)
        p.lookAt(you.x, you.y + 1.6, you.z, (near || waving) && p.state !== 'flee', dt)
        // a word as you pass, or as you fly by
        if (!p.spec.home && dY < 3.5 && Math.abs(dyY) < 2 && p.greetT <= 0 && p.state !== 'flee') {
          p.greetT = 60
          if (Math.random() < 0.5) this.say(p, Math.random() < 0.3 && ABOUT[this.you] ? pick(ABOUT[this.you]) : pick(HELLO))
        }
        if (flying && fast > 9 && dY < 8 && dyY > 1 && dyY < 10 && p.quipT <= 0) {
          p.quipT = 20
          this.say(p, pick(FLYBY))
        }
      }
      // drawn near enough; posed when in view (and less often far off)
      const ex = p.pos.x - eye.x, ey = p.pos.y + 1 - eye.y, ez = p.pos.z - eye.z, de = Math.hypot(ex, ey, ez)
      const shown = de < SHOW
      p.suit.group.visible = shown
      if (!shown || (de > 6 && (ex * fwd.x + ey * fwd.y + ez * fwd.z) / de < 0.3)) {
        p.slept += dt
        p.suit.group.position.copy(p.pos)
        continue
      }
      if (p.slept > 0.4) p.suit.reset()
      p.slept = 0
      p.acc += dt
      if (p.acc < (de < 45 ? 0 : de < 90 ? 1 / 30 : 1 / 15)) continue
      p.pose(p.acc, this.time)
      p.acc = 0
    }
  }
}
