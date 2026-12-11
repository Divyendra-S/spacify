// What you're here to do (assasins-plan.md, "Part H: knowing what to do"). From the first second there's a goal on
// the objective line and a marker on the screen pointing to it (gold: the story; red: a contract's mark), with how far:
//   - a card at the start says who you are and what's happened (the skystone stolen from the village's shrine and
//     broken in three, one shard in each rival town) and how to begin;
//   - Dorran, the master-at-arms in the square, teaches you to fight, a lesson at a time with him as your sparring
//     partner (a combo, a kick through a guard, a counter, a takedown from behind, a bout), and pays you for it with
//     coins and a full belt of knives and smoke; after that he hands out contracts (a guard knocked out, a quiet kill,
//     a marked man in a town, a kill from above, with a knife, two at once, a brawl won), paid in coins at home, and
//     fills your belt again whenever you're by him;
//   - then the story is the heist's (heist.ts): Haven's key and belfry, Frostpeak's and Mirrormere's champions and
//     wards, the raids on the village. The marker follows it.
//   - J opens the journal: the story so far, chapter by chapter, the contract, and how to fight.
// Saved in localStorage (`ll-isle-missions`). DOM only: no programs, nothing drawn.
import * as THREE from 'three'
import type { Person } from '../city/folk'
import { sound } from '../audio/sound'
import type { Walker } from '../people/walker'
import { BLADE, FISTS, KNIVES, SMOKE, SWORD, WEAPONS, type Combat } from './combat'
import type { IsleFolk } from './folk'
import type { Heist } from './heist'

const SAVE = 'll-isle-missions'
const TOWN: Record<string, string> = { haven: 'Haven', frost: 'Frostpeak', lake: 'Mirrormere' }

// the lessons: what Dorran says, what it asks of you (the objective), how he spars, and what ends it
const LESSONS: { say: string; goal: string; mode: string; done: string; weapon?: number }[] = [
  { say: 'Fists first. Hit me: four in a row, each as the last one lands. Don’t worry, I’ve been hit by better.', goal: '<b>LESSON 1</b> Fists (<kbd>1</kbd>): land a four-blow combo on Dorran: <kbd>click</kbd> four times in a row', mode: 'still', done: 'combo', weapon: FISTS },
  { say: 'Good. Now I’ll keep my guard up: blows bounce off it. A kick breaks it, then anything lands.', goal: '<b>LESSON 2</b> Dorran’s guard is up: <kbd>right-click</kbd> kicks through it', mode: 'guard', done: 'break' },
  { say: 'Now I’ll come at you, slowly. Watch my bar: as it flashes white, right-click and turn my blow on me.', goal: '<b>LESSON 3</b> As Dorran’s bar flashes <b style="color:#fff">white</b>, <kbd>right-click</kbd> to counter', mode: 'slow', done: 'counter' },
  { say: 'The best fight is the one that never starts. I’ll turn my back: come up behind me and take me down.', goal: '<b>LESSON 4</b> Walk up behind Dorran, quietly (<kbd>C</kbd>), and <kbd>click</kbd> to take him down', mode: 'unaware', done: 'takedown' },
  { say: 'Last one: a real bout. Put me down. Orange is a blow you can’t turn: Space jumps back from it.', goal: '<b>LESSON 5</b> Spar with Dorran: put him down (<kbd>Space</kbd> jumps back from <b style="color:#ff8a1e">orange</b>)', mode: 'fight', done: 'down' },
]

type Contract = { title: string; goal: string; pay: number; town?: string; mark?: boolean; test: (e: string, p: Person | null) => boolean; count?: number }

export class Missions {
  /** what E would do here (Dorran), for the prompt */
  prompt = ''
  private lesson = 0 // (the next one; LESSONS.length: all done)
  private started = false
  private away = false // (walked off mid-lesson)
  private contractN = 0 // (how many done)
  private contract: Contract | null = null
  private target: Person | null = null
  private tally = 0 // (a brawl's count)
  private tallyT = 0
  private readonly card: HTMLDivElement
  private readonly journal: HTMLDivElement
  private readonly banner: HTMLDivElement
  private readonly gold: HTMLDivElement
  private readonly red: HTMLDivElement
  private bannerT = 0
  private journalOn = false
  private readonly marks = { gold: '', red: '' }
  private readonly aim = new THREE.Vector3()
  private beltT = 0

  constructor(private readonly heist: Heist, private readonly combat: Combat, private readonly folk: IsleFolk, private readonly say: (s: string, secs: number) => void) {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? '{}')
      this.lesson = s.lesson ?? 0
      this.contractN = s.contracts ?? 0
    } catch {}
    // (anyone who's played the story already knows how to fight: the lessons are there, not in the way)
    if (heist.stage > 0 && !localStorage.getItem(SAVE)) this.lesson = LESSONS.length
    const div = (id: string) => {
      const d = document.createElement('div')
      d.id = id
      d.className = 'hud'
      document.body.appendChild(d)
      return d
    }
    this.card = div('card')
    this.journal = div('journal')
    this.banner = div('banner')
    this.gold = div('')
    this.gold.className = 'hud wp'
    this.red = div('')
    this.red.className = 'hud wp red'
    combat.onEvent = (e, p) => this.event(e, p)
    if (!localStorage.getItem(SAVE)) this.intro()
  }

  /** The card at the start: who you are, what's happened, what to do. */
  intro() {
    this.card.innerHTML = `<h1>The Skystone</h1>
      <p>You keep the peace on a village of floating isles, an hour before sunset. Last night someone climbed to the shrine in its square and took the <b>skystone</b>, the light that holds the isles up, and broke it in three.</p>
      <p>Each of the three rival towns beyond the walls of cloud has a shard, under guard: <b>Haven</b> (south-east), <b>Frostpeak</b> (north-west) and <b>Mirrormere</b> (south-west). Get them back. Sneak, climb, fight: their watches are many and you are one.</p>
      <p>First, see <b>Dorran</b>, the master-at-arms in the square: he'll teach you to fight. Follow the <b style="color:#ffb347">gold marker</b>.</p>
      <div class="keys"><span><kbd>W A S D</kbd> move</span><span><kbd>⇧</kbd> run, climb</span><span><kbd>E</kbd> talk, take</span><span><kbd>1</kbd>–<kbd>6</kbd> weapons</span><span><kbd>click</kbd> strike</span><span><kbd>right-click</kbd> counter, kick</span><span><kbd>J</kbd> journal</span><span><kbd>M</kbd> map</span></div>
      <button class="isbtn">Begin <kbd>Enter</kbd></button>`
    this.card.classList.add('on')
    const go = () => this.closeCard()
    this.card.querySelector('button')!.addEventListener('click', go)
  }
  get cardOpen() {
    return this.card.classList.contains('on')
  }
  closeCard() {
    this.card.classList.remove('on')
    this.save()
  }

  /** A lesson under way (Dorran's sparring, not talking)? */
  get sparring() {
    return this.started && !this.away && this.lesson < LESSONS.length
  }
  /** Dorran's lessons all done? */
  get trained() {
    return this.lesson >= LESSONS.length
  }

  /** J: the journal, open or shut. */
  toggleJournal() {
    this.journalOn = !this.journalOn
    if (this.journalOn) this.fillJournal()
    this.journal.classList.toggle('on', this.journalOn)
  }
  get journalOpen() {
    return this.journalOn
  }

  /** E by Dorran: a lesson, a contract. False if there's nothing here (E does what else it does). */
  use(you: Walker) {
    const d = this.combat.trainer
    if (!d || Math.hypot(d.pos.x - you.pos.x, d.pos.z - you.pos.z) > 2.6 || this.combat.isDown(d)) return false
    if (this.lesson < LESSONS.length) {
      if (this.started && !this.away) return true // (mid-lesson: nothing to say)
      this.started = true
      this.away = false
      this.begin()
      return true
    }
    if (!this.contract) {
      this.offer()
      return true
    }
    return false
  }

  // ---- the lessons
  private begin() {
    const l = LESSONS[this.lesson]
    this.combat.sparWith(l.mode)
    if (l.weapon !== undefined) this.combat.pick(l.weapon)
    this.folk.shout(this.combat.trainer!, l.say)
    this.say(l.say, 7)
  }
  private passed() {
    this.lesson++
    sound.chime(1)
    if (this.lesson < LESSONS.length) {
      this.show('LESSON LEARNED', '')
      setTimeout(() => this.lesson < LESSONS.length && this.begin(), 1600)
    } else {
      this.combat.sparWith('off')
      this.heist.pay(20)
      this.combat.stock(8, 3)
      this.show('TRAINED', '+20 coins · a full belt of knives and smoke')
      const d = this.combat.trainer
      if (d) this.folk.shout(d, 'You’ll do. The skystone’s shards are out there: start at the shrine. And come back to me for work.')
      this.say('Lessons done. Now the story: <b>E at the shrine</b> in the square. Come back to Dorran for contracts and to fill your belt. <kbd>J</kbd> journal', 10)
    }
    this.save()
  }

  // ---- contracts
  private contracts(): Contract[] {
    const killed = (town: string) => (e: string, p: Person | null) => e === 'kill' && !!p && this.folk.place(p) === town && this.isWatch(p)
    return [
      { title: 'A lesson for the watch', goal: 'Knock out one of Haven’s guards with your fists', pay: 25, town: 'haven', test: (e, p) => e === 'knockout' && this.combat.weapon === FISTS && !!p && this.folk.place(p) === 'haven' && this.isWatch(p) },
      { title: 'Quiet work', goal: 'Take down one of Haven’s guards unseen: from behind, or from above', pay: 30, town: 'haven', test: (e, p) => e === 'assassinate' && !!p && this.folk.place(p) === 'haven' },
      { title: 'The marked man', goal: 'Kill the guard marked in Haven', pay: 40, town: 'haven', mark: true, test: (e, p) => (e === 'kill' || e === 'knockout') && p === this.target },
      { title: 'Death from above', goal: 'Drop on a guard from above: <kbd>click</kbd> in the air over one who hasn’t seen you', pay: 35, test: e => e === 'air' },
      { title: 'Knife work', goal: 'Kill a guard with a throwing knife (<kbd>4</kbd>) before they see you', pay: 30, test: e => e === 'knife' },
      { title: 'Brawler', goal: 'Put down three of a watch in one fight', pay: 45, count: 3, test: (e, p) => (e === 'kill' || e === 'knockout') && !!p && this.isWatch(p) },
      { title: 'Two at once', goal: 'Take down two guards standing together, with the wrist blade (<kbd>2</kbd>)', pay: 40, test: e => e === 'double' },
      { title: 'Frostpeak’s marked man', goal: 'Kill the guard marked in Frostpeak', pay: 45, town: 'frost', mark: true, test: (e, p) => (e === 'kill' || e === 'knockout') && p === this.target },
      { title: 'Mirrormere’s marked man', goal: 'Kill the guard marked in Mirrormere', pay: 45, town: 'lake', mark: true, test: (e, p) => (e === 'kill' || e === 'knockout') && p === this.target },
      { title: 'Off the edge', goal: 'Hang from a ledge under a guard and <kbd>click</kbd> to pull them over', pay: 40, test: e => e === 'ledge' },
      { title: 'Haven’s fury', goal: 'Kill three of Haven’s watch', pay: 40, town: 'haven', count: 3, test: killed('haven') },
    ]
  }
  private isWatch(p: Person) {
    const j = this.folk.job(p)
    return j === 'guard' || j === 'patrol' || j === 'champion'
  }
  private offer() {
    const all = this.contracts(), n = this.contractN
    // (in order, then the marked men again, in any town)
    const c = n < all.length ? all[n] : all[[2, 7, 8][n % 3]]
    this.contract = c
    this.tally = 0
    this.target = null
    if (c.mark) {
      const pool = this.folk.people.filter(p => this.folk.place(p) === c.town && (this.folk.job(p) === 'guard' || this.folk.job(p) === 'patrol') && p.name !== 'Brandt' && !this.combat.isDown(p))
      this.target = pool[Math.floor(Math.random() * pool.length)] ?? null
      if (this.target) c.goal = `Kill ${this.target.name}, a guard of ${TOWN[c.town!]}: the <b style="color:#ff6a5a">red marker</b>`
    }
    const d = this.combat.trainer!
    this.folk.shout(d, `Here’s work: ${c.title.toLowerCase()}. ${c.pay} coins.`)
    this.say(`<b>CONTRACT: ${c.title}</b> ${c.goal}. ${c.pay} coins`, 8)
    sound.chime(0.6)
  }
  private paid() {
    const c = this.contract!
    this.heist.pay(c.pay)
    this.contractN++
    this.contract = null
    this.target = null
    sound.chime(1)
    this.show('CONTRACT DONE', `${c.title} · +${c.pay} coins (at home)`)
    this.say('Contract done: Dorran has more.', 5)
    this.save()
  }

  // ---- what happened in a fight
  private event(e: string, p: Person | null) {
    const d = this.combat.trainer
    if (this.lesson < LESSONS.length && this.started && !this.away && p === d) {
      const l = LESSONS[this.lesson]
      const ok = l.done === e || (l.done === 'takedown' && (e === 'assassinate' || e === 'knockout') && this.combat.isDown(d!)) || (l.done === 'down' && e === 'knockout')
      if (ok) {
        this.passed()
        return
      }
      if (e === 'hurt' && l.mode === 'slow') this.tip('Watch his bar: the moment it flashes white, right-click.')
    }
    const c = this.contract
    if (c && p !== d && c.test(e, p)) {
      if (c.count) {
        this.tally++
        this.tallyT = 15
        if (this.tally < c.count) return void this.say(`${c.title}: ${this.tally} of ${c.count}`, 3)
      }
      this.paid()
    }
  }
  private tipT = 0
  private tip(s: string) {
    if (this.tipT > 0) return
    this.tipT = 8
    this.say(s, 4)
  }

  // ---- each frame: the objective, the markers, the banner
  update(dt: number, you: Walker, camera: THREE.Camera, camWorld: THREE.Vector3) {
    this.tipT -= dt
    this.beltT -= dt
    if ((this.tallyT -= dt) < 0 && !this.combat.fighting && this.contract?.count && this.contract.title === 'Brawler') this.tally = 0
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.banner.classList.remove('on')
    const d = this.combat.trainer, P = you.pos
    const near = !!d && Math.hypot(d.pos.x - P.x, d.pos.z - P.z) < 2.6
    // (walked off mid-lesson: he stops; back, E carries on)
    if (this.started && !this.away && this.lesson < LESSONS.length && d && Math.hypot(d.pos.x - P.x, d.pos.z - P.z) > 30) {
      this.away = true
      this.combat.sparWith('off')
    }
    // (by him, he fills your belt)
    if (near && this.lesson >= LESSONS.length && this.beltT <= 0 && (this.combat.knives < this.combat.maxKnives || this.combat.bombs < this.combat.maxBombs)) {
      this.combat.stock(8, 3)
      this.beltT = 20
      this.say('Dorran fills your belt: knives and smoke bombs.', 3)
    }
    // the objective
    let lead = '', also = ''
    if (this.lesson < LESSONS.length) {
      lead = !this.started || this.away ? `<b>TRAINING</b> ${this.away ? 'Go back to Dorran in the square, and <kbd>E</kbd> to carry on' : 'See Dorran, the master-at-arms, in the square: <kbd>E</kbd> by him'}` : LESSONS[this.lesson].goal
    } else if (this.heist.stage === -1) lead = '<b>THE SKYSTONE</b> Go to the shrine in the square: <kbd>E</kbd> there to hear what was taken'
    if (this.contract) also = `${this.contract.title}: ${this.contract.goal}${this.contract.count ? ` (${this.tally}/${this.contract.count})` : ''} · ${this.contract.pay} coins`
    else if (this.lesson >= LESSONS.length && this.contractN < 3 && !this.combat.fighting) also = 'Dorran in the square has contracts: <kbd>E</kbd> by him'
    this.heist.lead = lead
    this.heist.also = also
    this.prompt = near && !this.combat.isDown(d!) ? (this.lesson < LESSONS.length ? (!this.started || this.away ? '<kbd>E</kbd> train with Dorran' : '') : !this.contract ? '<kbd>E</kbd> ask Dorran for a contract' : '') : ''
    // the markers: gold to the story's next step (or Dorran), red to a contract's mark
    let gold = false
    if (this.lesson < LESSONS.length && d && (!this.started || this.away || LESSONS[this.lesson].mode === 'unaware')) gold = (this.aim.set(d.pos.x, d.pos.y + 2.4, d.pos.z), true)
    else if (this.lesson >= LESSONS.length) gold = this.heist.aim(P, this.aim)
    this.place(this.gold, 'gold', gold, camera, camWorld, P)
    const t = this.target, red = !!t && !this.combat.isDown(t)
    if (red) this.aim.set(t!.pos.x, t!.pos.y + 2.4, t!.pos.z)
    this.place(this.red, 'red', red, camera, camWorld, P)
  }
  // a marker over a place, or at the screen's edge pointing to it; with how far
  private place(el: HTMLDivElement, key: 'gold' | 'red', on: boolean, camera: THREE.Camera, camWorld: THREE.Vector3, P: THREE.Vector3) {
    let s = ''
    if (on) {
      const dist = Math.hypot(this.aim.x - P.x, this.aim.z - P.z)
      if (dist > 3) {
        _a.copy(this.aim).sub(camWorld).project(camera)
        let x = _a.x, y = _a.y
        const behind = _a.z > 1
        if (behind) (x = -x), (y = -y)
        const off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.86
        if (off) {
          // (to the edge, along the way to it)
          const k = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.86, 1e-3)
          x /= k
          y /= k
          if (behind && Math.abs(y) < 0.86 && Math.abs(x) < 0.92) x = x < 0 ? -0.92 : 0.92
        }
        const px = Math.round(((x + 1) / 2) * innerWidth), py = Math.round(((1 - y) / 2) * innerHeight)
        const d = dist < 1000 ? `${Math.round(dist)} m` : `${(dist / 1000).toFixed(1)} km`
        s = `${px},${py},${off ? Math.round((Math.atan2(-y, x) * 180) / Math.PI) : 'x'},${d}`
      }
    }
    if (s === this.marks[key]) return
    this.marks[key] = s
    if (!s) return void (el.style.display = 'none')
    const [px, py, ang, d] = s.split(',')
    el.style.display = 'block'
    el.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%)`
    el.classList.toggle('off', ang !== 'x')
    el.innerHTML = `<i${ang === 'x' ? '' : ` style="transform: rotate(${+ang + 45}deg)"`}></i><span>${d}</span>`
  }

  private show(title: string, sub: string) {
    this.banner.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`
    this.banner.classList.add('on')
    this.bannerT = 3.2
  }

  private fillJournal() {
    const h = this.heist.story, mark = (done: boolean, now: boolean) => (done ? '✓' : now ? '▶' : '·')
    const trained = this.lesson >= LESSONS.length
    const ch = [
      { t: 'Prologue: Dorran’s lessons', s: 'Learn to fight from the master-at-arms in the square.', done: trained, now: !trained },
      { t: 'I. Haven', s: 'Lift the belfry’s key from Brandt, captain of Haven’s watch; climb the clock tower; bring the shard home.', done: h.haven, now: trained && !h.haven },
      { t: 'II. Frostpeak', s: 'Ingrid, its champion, guards the shard on the summit; three ward lanterns stop you flying near.', done: h.frost, now: h.haven && !h.frost },
      { t: 'III. Mirrormere', s: 'Corvin, its champion, guards the shard on the west islet under the Halo; three wards.', done: h.lake, now: h.haven && !h.lake },
      { t: 'IV. The village', s: 'Each shard home brings raiders at dusk. Build its defences with coins: a watchtower, gates, snares, a guard post.', done: h.whole && h.built, now: h.haven && !(h.whole && h.built) },
    ]
    const c = this.contract
    this.journal.innerHTML = `<h2>Journal <kbd>J</kbd></h2>
      <h3>The skystone</h3>${ch.map(x => `<p class="${x.done ? 'done' : x.now ? 'now' : ''}"><i>${mark(x.done, x.now)}</i><b>${x.t}</b>${x.s}</p>`).join('')}
      <h3>Contract</h3><p>${c ? `<b>${c.title}</b>${c.goal}. ${c.pay} coins.` : trained ? 'None: ask Dorran in the square.' : 'Dorran has work once you’ve learned to fight.'} <small>${this.contractN} done</small></p>
      <h3>How to fight</h3>
      <table>
        <tr><td><kbd>1</kbd>–<kbd>6</kbd> / wheel</td><td>${WEAPONS.map((w, i) => `${w.icon} ${w.name}${i === FISTS ? ' (knocks out)' : i === BLADE ? ' (quiet kills)' : i === SWORD ? ' (open fights)' : i === KNIVES ? ` (${this.combat.knives})` : i === SMOKE ? ` (${this.combat.bombs})` : ''}`).join(' · ')}</td></tr>
        <tr><td><kbd>click</kbd></td><td>strike; clicks in a row are a combo; the last knocks them down</td></tr>
        <tr><td><kbd>right-click</kbd></td><td>as their bar flashes <b class="tw">white</b>: a counter (a throw with fists, a kill with a blade); otherwise a kick that breaks their guard</td></tr>
        <tr><td><kbd>Space</kbd></td><td>jump back, from an <b class="to">orange</b> blow (it can’t be countered)</td></tr>
        <tr><td>a fist or a blade over a head</td><td>they haven’t seen you: <kbd>click</kbd> to take them down (from behind, in front, running, two at once, on the ground)</td></tr>
        <tr><td>from the air / a ledge</td><td><kbd>click</kbd> over a guard to drop on them; hanging under one, <kbd>click</kbd> to pull them off</td></tr>
        <tr><td>one down</td><td>for a moment the next is one blow: keep clicking</td></tr>
        <tr><td><kbd>E</kbd> by the fallen</td><td>search them: coins and knives</td></tr>
        <tr><td><kbd>C</kbd> · <kbd>Z</kbd></td><td>go carefully (quiet) · sense the guards through walls</td></tr>
      </table>`
  }

  private save() {
    localStorage.setItem(SAVE, JSON.stringify({ lesson: this.lesson, contracts: this.contractN }))
  }
}
const _a = new THREE.Vector3()
