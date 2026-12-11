import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js'
import { Person, type FolkModels, type FolkSpec } from '../city/folk'
import type { Character } from '../people/cast'
import { BARGE, BRIDGES, CAIRN, CAMP, CLOCK, DOCK, RING, FAR, FARMI, HOUSEBOATS, HUB, ISLETS, KEEP, KEEPI, ORCHI, PADDOCK, FIRE, FOUNTAIN, FROST, FROST2, FROST_SQ, HAVEN, HAVEN_SQ, ICE, JETTY, LEDGE, LIGHTHOUSE, MARKET_SQ, PATHS, PLAZA, POND, SHRINE, SPRING, SQUARES, TENT, WINDMILL, discs, groundY, regionOf } from './shape'
import { ABOUT, CHAT, FLOATING, FLUNG, HELLO, LANDED, NIGHT, PAIRS, PLACE_NAME, TALKS, answer, type Place, type Topic } from './talk'

// Who lives here, and who you can be (AGENTS.md "The Isles"): eight villagers made from Quaternius' figures (CC0; see
// LICENSES/quaternius.txt), each one mesh and one atlas, their bones renamed to the rig the gait drives (people/suit.ts),
// so they walk as the town's people do (city/folk.ts's Person). Tab goes through them for you; the choice is kept.
const C = (id: string, name: string, aura: number, aura2: number): Character =>
  ({ id, name, url: new URL(`./people/${id}.glb`, import.meta.url).href, visor: 0, white: 0.85, aura: new THREE.Color(aura), aura2: new THREE.Color(aura2) })
export const ISLE_CAST: Character[] = [
  C('ranger', 'a ranger', 0x9fe07a, 0xf4ffc8),
  C('huntress', 'a huntress', 0xffb35c, 0xfff0c8),
  C('peasant', 'a villager', 0xffc46b, 0xfff2d0),
  C('maid', 'a maid', 0xff9ec2, 0xfff0f6),
  C('farmer', 'a farmer', 0xd8f070, 0xfaffd8),
  C('baker', 'a baker', 0xffa060, 0xffeed8),
  C('elder', 'an elder', 0x9cc8ff, 0xeef6ff),
  C('lass', 'a lass', 0xc8a0ff, 0xf6eaff),
]
export const isleCastIndex = () => Math.max(0, ISLE_CAST.findIndex(c => c.id === localStorage.getItem('ll-isle-char')))
export const rememberIsle = (i: number) => localStorage.setItem('ll-isle-char', ISLE_CAST[i].id)
/** All eight (about 12 MB; start it first). A model that fails is left out. */
export const loadIsleFolk = async (): Promise<FolkModels> => {
  const loader = new GLTFLoader(), m: FolkModels = new Map()
  await Promise.all(ISLE_CAST.map(c => loader.loadAsync(c.url).then(g => void m.set(c.id, g), e => console.warn(`[isle folk] ${c.id}:`, e))))
  return m
}

// The Isles' people, living here. Some keep to a place: the fisher at the end of the jetty, the miller by the mill, the keeper at
// the lighthouse, a stallholder in the market, the fiddler at the band's tent. The rest walk the ways (shape.ts's
// PATHS, joined where they meet, across the squares and the bridges) from one place to the next. At night they all go
// down to the fire, by the ways, and stand round it facing in; the fiddler plays (isles.ts: the music), and some dance.

const WALK = 1.2, RUN = 3.6, R = 0.32
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const JY = POND.y + 0.4 // the jetty's deck
const UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(1, 0, 0), _qa = new THREE.Quaternion()
const G = 7 // (isles.ts's)
const JEND = { x: JETTY.x + JETTY.dx * (JETTY.len - 0.7), z: JETTY.z + JETTY.dz * (JETTY.len - 0.7) }

/** Where a person stands: the isles' ground, a bridge's deck, or the jetty's. */
export function folkGround(x: number, y: number, z: number) {
  const g = groundY(x, y + 0.6, z)
  const t = (x - JETTY.x) * JETTY.dx + (z - JETTY.z) * JETTY.dz, s = Math.abs((x - JETTY.x) * JETTY.dz - (z - JETTY.z) * JETTY.dx)
  return t > -0.3 && t < JETTY.len && s < JETTY.half + 0.1 ? Math.max(g, JY) : g
}

// who: name, figure, hue; their place (or none: they walk the ways); what they do there; a beat they keep (round the
// ice, round the fire, to the pier and back); a child; who they talk with
type Spot = { x: number; z: number; yaw: number }
type XZ = [number, number]
type Spec = FolkSpec & { job?: string; beat?: XZ[]; speed?: number; pause?: number; kid?: boolean; pair?: string; at?: XZ; out?: string }
const face = (x: number, z: number, tx: number, tz: number): Spot => ({ x, z, yaw: Math.atan2(-(tx - x), -(tz - z)) })
const at = (c: { x: number; z: number }, a: number, d: number): XZ => [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d]
const toward = ([x, z]: XZ, [tx, tz]: XZ) => face(x, z, tx, tz)
const circle = (c: { x: number; z: number }, r: number, n: number, a0 = 0): XZ[] => Array.from({ length: n }, (_, k) => at(c, a0 + (k / n) * Math.PI * 2, r))
const CHOP: XZ = [FROST2.x - 4, FROST2.z + 3]
const SQ: XZ = [HAVEN_SQ.x, HAVEN_SQ.z]
// (Mirrormere: on a houseboat's bow, looking out over the water; the barge's stalls along its north side)
const BOW = (i: number) => { const b = HOUSEBOATS[i], o = 1.2 * (b.ax ? b.side : 0), q = 1.2 * (b.ax ? 0 : b.side); return face(b.bow[0] + o, b.bow[1] + q, b.bow[0] + o * 6, b.bow[1] + q * 6) }
const BX = (BARGE.x0 + BARGE.x1) / 2, MERE_FIRE = { x: HUB.x, z: HUB.z + 5 }
const PEOPLE: Spec[] = [
  // the village
  { name: 'Wren', look: 'maid', hue: 0.6, home: face(JEND.x, JEND.z, POND.x + 6, POND.z + 6), job: 'fisher' },
  { name: 'Bram', look: 'peasant', hue: 0, home: face(WINDMILL.x + 3.2, WINDMILL.z + 2.6, WINDMILL.x + 12, WINDMILL.z + 8), job: 'miller' },
  { name: 'Ansel', look: 'elder', hue: 0, home: face(LIGHTHOUSE.x + 3.1, LIGHTHOUSE.z - 2.2, LIGHTHOUSE.x + 9, LIGHTHOUSE.z - 9), job: 'keeper' },
  { name: 'Odile', look: 'baker', hue: 0, home: face(MARKET_SQ.x + 4.6, MARKET_SQ.z - 2.5, MARKET_SQ.x, MARKET_SQ.z), job: 'stall' },
  { name: 'Pell', look: 'ranger', hue: 2.2, home: face(TENT.x + 1.2, TENT.z + 1.6, MARKET_SQ.x, MARKET_SQ.z), job: 'music' },
  ...(['Tilly:lass:0', 'Corwin:farmer:0', 'Ysolde:huntress:0', 'Fenn:peasant:3.4', 'Rhoswen:maid:3.9', 'Marigold:baker:1.6', 'Ebb:farmer:4.6'].map(w => {
    const [name, look, hue] = w.split(':')
    return { name, look, hue: +hue, at: [PLAZA.x, PLAZA.z] as XZ }
  })),
  // Frostpeak: the lodge's keeper by the fire, two in the hot spring, two skating, the woodcutter, the lookout on the
  // ledge, children chasing round the fire, and three about
  { name: 'Hilde', look: 'maid', hue: 2.8, home: toward(at(FROST_SQ, 1.4, 2.4), [FROST_SQ.x, FROST_SQ.z]), job: 'lodge' },
  { name: 'Osric', look: 'elder', hue: 1.7, home: toward(at(SPRING, 0.4, 2.0), at(SPRING, 2.6, 2.0)), job: 'bathe', pair: 'Liesl' },
  { name: 'Liesl', look: 'lass', hue: 0.9, home: toward(at(SPRING, 2.6, 2.0), at(SPRING, 0.4, 2.0)), job: 'bathe' },
  { name: 'Nils', look: 'ranger', hue: 3.3, job: 'skate', beat: circle(ICE, 5.6, 16), speed: 2.6 },
  { name: 'Kari', look: 'huntress', hue: 0.6, job: 'skate', beat: circle(ICE, 4.2, 12, 2), speed: 2.2 },
  { name: 'Gunnar', look: 'farmer', hue: 1.0, home: toward([CHOP[0] + 0.95, CHOP[1]], CHOP), job: 'chop' },
  { name: 'Aldric', look: 'elder', hue: 4.2, home: toward([LEDGE.x + 0.6, LEDGE.z + 1.4], [FROST_SQ.x, FROST_SQ.z]), job: 'lookout' },
  { name: 'Pim', look: 'lass', hue: 2.0, kid: true, job: 'play', beat: circle(FROST_SQ, 5.2, 12), speed: 2.7 },
  { name: 'Tove', look: 'peasant', hue: 4.0, kid: true, job: 'play', beat: circle(FROST_SQ, 5.2, 12, Math.PI), speed: 2.8 },
  { name: 'Sigrun', look: 'huntress', hue: 3.0, at: [FROST_SQ.x, FROST_SQ.z] },
  { name: 'Ottar', look: 'peasant', hue: 5.0, at: [FROST_SQ.x, FROST_SQ.z] },
  { name: 'Brynja', look: 'maid', hue: 1.0, at: [FROST_SQ.x, FROST_SQ.z] },
  // (Frostpeak's watch, in its colours: up and down the way to the ledge, the ledge to near the top, a post where the
  // way leaves the square, and its champion at the cairn, over the shard: watch.ts, heist.ts)
  { name: 'Ingrid', look: 'huntress', hue: 3.6, home: toward([CAIRN.x + 1.6, CAIRN.z + 1.6], [LEDGE.x, LEDGE.z]), job: 'champion' },
  { name: 'Torvald', look: 'ranger', hue: 3.6, job: 'patrol', beat: [[FROST_SQ.x - 5, FROST_SQ.z - 5], [FROST.x + 14, FROST.z + 6], [FROST.x + 15, FROST.z - 4], [FROST.x + 4, FROST.z - 6], [LEDGE.x + 2, LEDGE.z + 1.5], [FROST.x + 4, FROST.z - 6], [FROST.x + 15, FROST.z - 4], [FROST.x + 14, FROST.z + 6]], speed: 1.1, pause: 2 },
  { name: 'Astrid', look: 'huntress', hue: 3.6, job: 'patrol', beat: [[LEDGE.x - 2, LEDGE.z - 2], [FROST.x - 12, FROST.z - 18], [FROST.x - 18, FROST.z - 27], [FROST.x - 12, FROST.z - 18]], speed: 0.9, pause: 3 },
  { name: 'Leif', look: 'ranger', hue: 3.6, home: toward([FROST_SQ.x - 7, FROST_SQ.z - 6], [FROST_SQ.x, FROST_SQ.z]), job: 'guard' },
  // Haven: three at the stalls, a musician by the fountain, the guard at the clock tower's door, the harbour master and
  // two hauling crates at the docks, a sweeper, a reader, children round the fountain, the tavern's keepers, four about
  { name: 'Mabel', look: 'baker', hue: 0.3, home: toward(at(HAVEN_SQ, 1.2, 11.35), SQ), job: 'stall' },
  { name: 'Tobias', look: 'farmer', hue: 2.5, home: toward(at(HAVEN_SQ, 1.95, 11.35), SQ), job: 'stall' },
  { name: 'Signe', look: 'maid', hue: 4.3, home: toward(at(HAVEN_SQ, 2.95, 11.35), SQ), job: 'stall' },
  { name: 'Lute', look: 'ranger', hue: 4.0, home: toward(at(FOUNTAIN, 0.3, 7.0), at(FOUNTAIN, 0.3, 12)), job: 'music' },
  { name: 'Garrick', look: 'ranger', hue: 0.7, home: face(CLOCK.x + 1.5, CLOCK.z + CLOCK.w / 2 + 1.0, CLOCK.x + 1.5, CLOCK.z + 20), job: 'guard' },
  // (the watch, in its colours: two round the ring road, one round the fountain, one on the way to the bridge; watch.ts)
  { name: 'Brandt', look: 'ranger', hue: 0.7, job: 'patrol', beat: circle(HAVEN, RING, 14, 0.9), speed: 1.2 },
  { name: 'Wren', look: 'huntress', hue: 0.7, job: 'patrol', beat: circle(HAVEN, RING, 14, 4.0).reverse(), speed: 1.35 },
  { name: 'Hale', look: 'ranger', hue: 0.7, job: 'patrol', beat: circle(FOUNTAIN, 8.2, 8, 0.4), speed: 0.9, pause: 1.5 },
  { name: 'Odo', look: 'huntress', hue: 0.7, home: face(HAVEN.x + 44, HAVEN.z - 10, HAVEN.x, HAVEN.z), job: 'guard' },
  { name: 'Isolde', look: 'huntress', hue: 2.0, home: face(DOCK.x - 5, DOCK.z + 1.5, DOCK.x + 10, DOCK.z), job: 'captain' },
  { name: 'Bo', look: 'peasant', hue: 1.2, job: 'haul', beat: [[DOCK.x - 10, DOCK.z - 1], [DOCK.x + 2, DOCK.z - 1.5]], speed: 1.1, pause: 2.5 },
  { name: 'Jory', look: 'farmer', hue: 3.6, job: 'haul', beat: [[DOCK.x + 2, DOCK.z + 1.5], [DOCK.x - 10, DOCK.z + 1]], speed: 1.1, pause: 3 },
  { name: 'Ada', look: 'baker', hue: 5.0, job: 'sweep', beat: [at(HAVEN_SQ, 0.4, 8.5), at(HAVEN_SQ, 2.0, 8.5), at(HAVEN_SQ, 3.5, 8.5), at(HAVEN_SQ, 5.2, 8.5)], speed: 0.6, pause: 4 },
  { name: 'Quill', look: 'elder', hue: 3.3, home: toward(at(HAVEN_SQ, 3.85, 9.0), SQ), job: 'read' },
  { name: 'Dot', look: 'lass', hue: 3.5, kid: true, job: 'play', beat: circle(FOUNTAIN, 5.4, 10), speed: 3.0 },
  { name: 'Kip', look: 'peasant', hue: 2.1, kid: true, job: 'play', beat: circle(FOUNTAIN, 5.4, 10, 1.9), speed: 3.1 },
  { name: 'Hamish', look: 'farmer', hue: 5.2, home: face(HAVEN.x + 14.5, HAVEN.z - 1, HAVEN.x + 14.5, HAVEN.z + 1), job: 'tavern', pair: 'Petra' },
  { name: 'Petra', look: 'maid', hue: 2.2, home: face(HAVEN.x + 14.5, HAVEN.z + 1, HAVEN.x + 14.5, HAVEN.z - 1), job: 'tavern' },
  ...(['Elspeth:huntress:4.6', 'Barnaby:peasant:0.4', 'Ivo:ranger:5.5', 'Clem:baker:3.0'].map(w => {
    const [name, look, hue] = w.split(':')
    return { name, look, hue: +hue, at: SQ }
  })),
  // the outer isles (out: where; no ways lead there, so they keep to it, day and night): the shepherd round her
  // paddock and the farmhand to and from the barn, three at the camp's fire, two picking fruit, the keep's guard, its
  // steward and a patrol on the wall, the hermit at the old temple
  { name: 'Maud', look: 'farmer', hue: 0.8, out: "Shepherd's Rest", job: 'shepherd', beat: circle(PADDOCK, PADDOCK.r + 1.3, 10, Math.PI), speed: 0.7, pause: 3 },
  { name: 'Hob', look: 'peasant', hue: 2.6, out: "Shepherd's Rest", job: 'haul', beat: [[FARMI.x - 7, FARMI.z + 4], [PADDOCK.x - PADDOCK.r - 1.6, PADDOCK.z - 0.5]], speed: 1.0, pause: 3 },
  { name: 'Zara', look: 'huntress', hue: 5.3, out: 'the camp', job: 'music', home: toward(at(CAMP, 0.95, 2.4), [CAMP.x, CAMP.z]) },
  { name: 'Tam', look: 'ranger', hue: 1.5, out: 'the camp', job: 'read', home: toward(at(CAMP, 2.75, 2.4), [CAMP.x, CAMP.z]) },
  { name: 'Oona', look: 'lass', hue: 4.4, out: 'the camp', job: 'tinker', home: toward(at(CAMP, 3.0, CAMP.r + 4.3), at(CAMP, 3.0, CAMP.r + 6)) },
  { name: 'Rowan', look: 'elder', hue: 0.4, out: 'the orchard', job: 'pick', beat: [[ORCHI.x + 0.5, ORCHI.z + 1.5], [ORCHI.x + 6.5, ORCHI.z + 1.5], [ORCHI.x + 6.5, ORCHI.z + 7.5]], speed: 0.6, pause: 5 },
  { name: 'Fern', look: 'maid', hue: 3.1, out: 'the orchard', job: 'pick', beat: [[ORCHI.x + 12.5, ORCHI.z + 7.5], [ORCHI.x + 6.5, ORCHI.z + 13.5], [ORCHI.x + 0.5, ORCHI.z + 13.5]], speed: 0.6, pause: 5 },
  { name: 'Alder', look: 'ranger', hue: 3.8, out: 'Highkeep', job: 'guard', home: toward(at(KEEPI, Math.PI / 2, 17.5), at(KEEPI, Math.PI / 2, 30)) },
  { name: 'Wilmot', look: 'elder', hue: 2.4, out: 'Highkeep', job: 'read', home: toward([KEEPI.x + 3, KEEPI.z + 5], [KEEP.x, KEEP.z]) },
  { name: 'Kestrel', look: 'huntress', hue: 1.3, out: 'Highkeep', job: 'patrol', beat: [0.1, 0.97, 2.17, 3.04, 2.17, 0.97].map(a => at({ x: KEEPI.x, z: KEEPI.z + 3 }, a, 9.5)), speed: 1.0, pause: 2 },
  { name: 'Ione', look: 'elder', hue: 5.0, out: 'the old temple', job: 'read', home: face(FAR[0].x + 10, FAR[0].z + 4, FAR[0].x, FAR[0].z) },
  // Mirrormere: the houseboat folk on their bows (fishing, mending, reading), the barge's stallholders and its band, the
  // fire's keeper on the hub, swimmers (two children round and round, one doing lengths), a sweeper on the boardwalk,
  // and three about
  { name: 'Nerys', look: 'maid', hue: 1.9, home: BOW(0), job: 'fisher' },
  { name: 'Pike', look: 'farmer', hue: 2.9, home: BOW(3), job: 'tinker' },
  { name: 'Coral', look: 'lass', hue: 0.2, home: BOW(4), job: 'read' },
  { name: 'Tarn', look: 'ranger', hue: 4.8, home: BOW(7), job: 'fisher' },
  { name: 'Isla', look: 'huntress', hue: 3.4, home: BOW(10), job: 'tinker', pair: 'Reed' },
  { name: 'Reed', look: 'elder', hue: 1.1, home: BOW(11), job: 'read' },
  { name: 'Marlow', look: 'peasant', hue: 0.9, home: BOW(14), job: 'fisher' },
  { name: 'Brine', look: 'baker', hue: 4.1, home: face(BX - 5.5, BARGE.z0 + 1.0, BX - 5.5, BARGE.z0 + 4), job: 'stall' },
  { name: 'Wynn', look: 'farmer', hue: 0.6, home: face(BX, BARGE.z0 + 1.0, BX, BARGE.z0 + 4), job: 'stall' },
  { name: 'Olwen', look: 'maid', hue: 5.6, home: face(BX + 5.5, BARGE.z0 + 1.0, BX + 5.5, BARGE.z0 + 4), job: 'stall' },
  { name: 'Lark', look: 'ranger', hue: 1.6, home: face(BARGE.x0 + 3, BARGE.z1 - 3, BX, BARGE.z1 - 3), job: 'music' },
  { name: 'Sedge', look: 'elder', hue: 2.3, home: toward([MERE_FIRE.x + 2.4, MERE_FIRE.z - 1.6], [MERE_FIRE.x, MERE_FIRE.z]), job: 'lodge' },
  { name: 'Minnow', look: 'lass', hue: 4.6, kid: true, job: 'swim', beat: circle({ x: HUB.x - 13, z: HUB.z + 31 }, 4.5, 12), speed: 1.6 },
  { name: 'Pebble', look: 'peasant', hue: 0.5, kid: true, job: 'swim', beat: circle({ x: HUB.x - 13, z: HUB.z + 31 }, 4.5, 12, Math.PI), speed: 1.7 },
  { name: 'Willa', look: 'huntress', hue: 5.9, job: 'swim', beat: [[HUB.x + 13, HUB.z + 22], [HUB.x + 13, HUB.z + 62]], speed: 1.0, pause: 2 },
  { name: 'Ferris', look: 'baker', hue: 2.7, job: 'sweep', beat: [[HUB.x, HUB.z + 20], [HUB.x, HUB.z + 45], [HUB.x, HUB.z + 70], [HUB.x, HUB.z + 45]], speed: 0.6, pause: 4 },
  // (Mirrormere's watch: along the west and south boardwalks, and its champion on the west islet, over the shard)
  { name: 'Corvin', look: 'ranger', hue: 5.0, home: face(ISLETS[1].x + 4.2, ISLETS[1].z - 0.6, HUB.x, HUB.z), job: 'champion' },
  { name: 'Maren', look: 'huntress', hue: 5.0, job: 'patrol', beat: [[HUB.x - 17, HUB.z], [HUB.x - 58, HUB.z]], speed: 1.1, pause: 2.5 },
  { name: 'Dace', look: 'ranger', hue: 5.0, job: 'patrol', beat: [[HUB.x, HUB.z + 17], [HUB.x, HUB.z + 62]], speed: 1.0, pause: 2.5 },
  ...(['Brook:maid:3.7', 'Ambrose:farmer:5.4', 'Tamsin:lass:2.4'].map(w => {
    const [name, look, hue] = w.split(':')
    return { name, look, hue: +hue, at: [HUB.x, HUB.z + 9.5] as XZ }
  })),
  // raiders, out of sight till a rival town sends them for its shard (heist.ts: at dusk, over a bridge)
  ...(['Vesper:ranger', 'Sloane:huntress', 'Rook:ranger'].map(w => {
    const [name, look] = w.split(':')
    return { name, look, hue: 0, home: face(PLAZA.x, PLAZA.z + 4, PLAZA.x, PLAZA.z), job: 'raider' }
  })),
  // the village's wardens, out of sight till they're taken on at the guard post (heist.ts): either side of the
  // shrine, looking out; in a raid they go for the raiders (watch.ts)
  // the master-at-arms, in the square's west side (between its benches): your lessons, contracts, knives (missions.ts)
  { name: 'Dorran', look: 'elder', hue: 4.3, home: face(PLAZA.x - 5.2, PLAZA.z + 1.0, PLAZA.x, PLAZA.z), job: 'trainer' },
  { name: 'Garth', look: 'ranger', hue: 2.2, home: face(SHRINE.x - 3.4, SHRINE.z + 0.2, SHRINE.x - 12, SHRINE.z + 0.2), job: 'warden' },
  { name: 'Tilda', look: 'huntress', hue: 2.2, home: face(SHRINE.x + 3.4, SHRINE.z - 0.6, SHRINE.x + 12, SHRINE.z - 0.6), job: 'warden' },
]
const JOB_NAME: Record<string, string> = { swim: 'swimming', fisher: 'fisher', miller: 'miller', keeper: 'lighthouse keeper', stall: 'stallholder', music: 'musician', lodge: 'keeps the lodge', bathe: 'in the hot spring', skate: 'skater', chop: 'woodcutter', lookout: 'weather-watcher', play: 'child', guard: 'guard', shepherd: 'shepherd', tinker: 'tinker', pick: 'fruit picker', patrol: 'on patrol', champion: 'champion of the watch', captain: 'harbour master', raider: 'raider', warden: 'warden of the village', trainer: 'master-at-arms', haul: 'dockhand', sweep: 'sweeper', read: 'reader', tavern: 'tavern keeper' }
// who stays put at night (the rest gather: the village's fire, Frostpeak's, Haven's fountain)
const STAY = new Set(['keeper', 'bathe', 'guard', 'patrol', 'champion', 'lodge', 'skate', 'raider', 'warden', 'trainer'])
const GATHER: Record<Place, { x: number; z: number; r: number; dr: number }> = {
  home: { x: FIRE.x, z: FIRE.z, r: FIRE.r + 0.2, dr: 0.9 },
  frost: { x: FROST_SQ.x, z: FROST_SQ.z, r: 2.3, dr: 0 },
  haven: { x: FOUNTAIN.x, z: FOUNTAIN.z, r: FOUNTAIN.r + 1, dr: 0.9 },
  lake: { x: MERE_FIRE.x, z: MERE_FIRE.z, r: 3.9, dr: 0.9 },
}

type State = 'walk' | 'wait' | 'talk' | 'fire' | 'beat' | 'chat'
type Who = { p: Person; spec: Spec; job?: string; place: Place; state: State; t: number; route: number[]; ri: number; atFire: boolean; dance: number; greetT: number; bi: number; slot: number; with: Who | null; chatT: number; float: number; spin: number; from: THREE.Vector3; go: { on: boolean; x: number; z: number; v: number; down: boolean } }
type Talk = { a: Who; b: Who; lines: string[]; k: number; t: number }

export class IsleFolk {
  readonly group = new THREE.Group()
  readonly people: Person[] = []
  onSay: (p: Person, line: string) => void = () => {}
  you = 'ranger'
  private readonly who: Who[] = []
  private readonly nodes: { x: number; z: number; next: number[] }[] = []
  private readonly gatherNode = {} as Record<Place, number>
  private readonly slots = { home: 0, frost: 0, haven: 0, lake: 0 }
  private readonly talks: Talk[] = []
  /** whom you're talking to (the panel's open): they stay, facing you */
  talking: Person | null = null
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
    for (const sq of SQUARES) {
      const ins = this.nodes.flatMap((n, i) => (Math.hypot(n.x - sq.x, n.z - sq.z) < sq.r + 1.5 ? [i] : []))
      for (const a of ins) for (const b of ins) link(a, b)
    }
    this.gatherNode.home = node(FIRE.x, FIRE.z - FIRE.r - 0.8)
    this.gatherNode.frost = this.nearestNode(GATHER.frost.x, GATHER.frost.z)
    this.gatherNode.haven = this.nearestNode(GATHER.haven.x, GATHER.haven.z)
    this.gatherNode.lake = this.nearestNode(GATHER.lake.x, GATHER.lake.z)

    PEOPLE.forEach((spec, i) => {
      const model = models.get(spec.look)
      if (!model) return
      // (one who keeps a beat has its start for their place)
      if (spec.beat) spec.home = toward(spec.beat[0], spec.beat[1])
      const p = new Person(spec, i, (x, z) => folkGround(x, 99, z))
      p.drive.lowG = false
      p.drive.ground = (x, y, z) => folkGround(x, y, z)
      const rig = cloneRig(model.scene)
      if (spec.kid) rig.scale.setScalar(0.72)
      p.suit.dress({ scene: rig }, ISLE_CAST.find(c => c.id === spec.look)!)
      p.suit.material.uniforms.uHue.value = spec.hue
      const m = p.suit.mesh!
      m.geometry.computeBoundingSphere()
      m.boundingSphere = m.geometry.boundingSphere!.clone()
      m.boundingSphere.radius += 0.6
      m.frustumCulled = true
      this.group.add(p.suit.group)
      this.people.push(p)
      const st = spec.home ?? { x: spec.at![0], z: spec.at![1] }, place = spec.out ? 'home' : (regionOf(st.x, st.z).id as Place)
      const w: Who = { p, spec, job: spec.job, place, state: spec.beat ? 'beat' : 'wait', t: 2 + Math.random() * 4, route: [], ri: 0, atFire: false, dance: 0, greetT: 0, bi: 1, slot: spec.out || STAY.has(spec.job ?? '') ? -1 : this.slots[place]++, with: null, chatT: 5 + Math.random() * 20, float: 0, spin: 0, from: new THREE.Vector3(), go: { on: false, x: 0, z: 0, v: 0, down: false } }
      if (spec.home) {
        p.pos.set(spec.home.x, 0, spec.home.z)
        p.yaw = spec.home.yaw
      } else {
        // (a walker: a few joins out from where they start)
        let n = this.nearestNode(st.x, st.z)
        for (let k = 0; k < 2 + (i % 5); k++) n = this.nodes[n].next[(i + k) % this.nodes[n].next.length] ?? n
        p.pos.set(this.nodes[n].x, 0, this.nodes[n].z)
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

  /** The one you'd talk to: near, in front of you (fwd, level); not a raider, nor anyone lying knocked out. */
  nearest(you: THREE.Vector3, fwd: THREE.Vector3, max = 2.6) {
    let best: Person | null = null, bd = max
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i], dx = p.pos.x - you.x, dz = p.pos.z - you.z, d = Math.hypot(dx, dz)
      if (d > bd || this.who[i].go.down || this.who[i].job === 'raider') continue
      if (d < bd && Math.abs(p.pos.y - you.y) < 1.5 && (d < 0.9 || (dx * fwd.x + dz * fwd.z) / d > 0.3)) (bd = d), (best = p)
    }
    return best
  }

  /** The talk panel: they stop what they're doing (and whatever talk they're in) and face you; null lets them go. */
  talkTo(p: Person | null) {
    const was = this.talking && this.who[this.people.indexOf(this.talking)]
    if (was && was.state === 'talk') was.t = 2
    this.talking = p
    if (!p) return
    const w = this.who[this.people.indexOf(p)]
    if (w.with) this.hush(w)
    if (w.state !== 'fire') (w.state = 'talk'), (w.t = 2)
  }
  /** What they say back: to a topic (the panel's buttons) or to what you typed. */
  answer(p: Person, q: Topic | string) {
    const w = this.who[this.people.indexOf(p)]
    return answer({ name: p.name, job: w.job, place: w.place, you: this.you, night: this.night }, q)
  }
  /** What they are, for the panel. */
  role(p: Person) {
    const w = this.who[this.people.indexOf(p)]
    const where = w.spec.out ?? PLACE_NAME[w.place]
    return `${JOB_NAME[w.job ?? ''] ?? 'villager'} · ${where}`
  }
  /** Whose they are ('home' for the outer isles' too). */
  place(p: Person) {
    return this.who[this.people.indexOf(p)].place
  }
  /** Someone's job ('guard', 'patrol', 'stall'…). */
  job(p: Person) {
    return this.who[this.people.indexOf(p)]?.job
  }
  /** The watch (watch.ts) takes one over: to (x, z) at v m/s (at 0, standing, facing it); off, back to what they did. */
  steer(p: Person, on: boolean, x = 0, z = 0, v = 0) {
    const w = this.who[this.people.indexOf(p)], g = w.go
    if (on && !g.on && w.with) this.hush(w)
    ;(g.on = on), (g.x = x), (g.z = z), (g.v = v)
  }
  /** Off by the ways to (x, z) at v m/s, there facing (fx, fz), and kept there (heist.ts' raiders). */
  send(p: Person, x: number, z: number, fx: number, fz: number, v: number) {
    const w = this.who[this.people.indexOf(p)]
    p.spec.home = face(x, z, fx, fz)
    w.spec.speed = v
    ;(w.state = 'wait'), (w.t = 0)
  }
  /** The watch's: knocked out (they lie where they fell, the clip watch.ts gives them held), or up again. */
  knock(p: Person, down: boolean) {
    const w = this.who[this.people.indexOf(p)]
    if (down && w.with) this.hush(w)
    w.go.down = down
    p.lookAt(0, 0, 0, false, 1)
  }
  /** A line over their head, now. */
  shout(p: Person, line: string) {
    this.say(p, line, true)
  }
  /** Is a point in someone? (a bolt stops on them: spells.ts) */
  hit(q: THREE.Vector3) {
    for (const p of this.people) {
      const y = q.y - p.pos.y
      if (y > 0 && y < 1.9 && (q.x - p.pos.x) ** 2 + (q.z - p.pos.z) ** 2 < 0.16) return p
    }
    return null
  }

  /** A spell (spells.ts): everyone within r of c is thrown out from it at up to `power` m/s, `up` m/s up (less the
   * farther they are), after hanging `float` s in the air (levitated). How many. */
  throwAt(c: THREE.Vector3, r: number, power: number, up: number, float = 0) {
    let n = 0
    for (const w of this.who) {
      const p = w.p, dx = p.pos.x - c.x, dz = p.pos.z - c.z, d = Math.hypot(dx, p.pos.y + 1 - c.y, dz)
      if (d > r || w.go.down) continue
      const f = 1 - (d / r) * 0.6, h = Math.hypot(dx, dz) || 1
      this.launch(w)
      p.vel.set((dx / h) * power * f, up * f, (dz / h) * power * f)
      w.float = Math.max(w.float, float)
      if (!n++) this.say(p, pick(float ? FLOATING : FLUNG), true)
    }
    return n
  }

  /** One of them sent flying at (vx, vy, vz) m/s (combat.ts: pulled off a ledge, kicked over an edge). */
  fling(p: Person, vx: number, vy: number, vz: number) {
    const w = this.who[this.people.indexOf(p)]
    if (!w) return
    this.launch(w)
    p.vel.set(vx, vy, vz)
  }
  /** Is this one a child? (nobody fights them) */
  kid(p: Person) {
    return !!this.who[this.people.indexOf(p)]?.spec.kid
  }

  /** A vortex at c (spells.ts): everyone within r is dragged in, round and round, held up in the air. */
  pull(c: THREE.Vector3, r: number, dt: number) {
    for (const w of this.who) {
      const p = w.p, dx = c.x - p.pos.x, dy = c.y - p.pos.y - 1, dz = c.z - p.pos.z, d = Math.hypot(dx, dy, dz), h = Math.hypot(dx, dz)
      if (d > r || h < 0.01 || w.go.down) continue
      if (!p.air) this.launch(w), p.vel.set(0, 2, 0), this.say(p, pick(FLUNG))
      w.float = Math.max(w.float, 0.4)
      const a = (24 * dt) / d, s = (16 * dt) / h
      p.vel.x += dx * a - dz * s
      p.vel.y += dy * a
      p.vel.z += dz * a + dx * s
    }
  }

  private launch(w: Who) {
    if (!w.p.air) w.from.copy(w.p.pos), (w.spin = 0)
    w.p.air = true
    if (w.with) this.hush(w)
  }
  // in the air: falling (tumbling), or floating up to about 4 m and bobbing there till it wears off; down, and back to
  // what they were doing (out over the clouds, they're back where they were thrown from)
  private airborne(w: Who, dt: number) {
    const p = w.p
    if (w.float > 0) {
      w.float -= dt
      p.vel.multiplyScalar(Math.exp(-dt * 1.5))
      p.vel.y += (p.pos.y - folkGround(p.pos.x, p.pos.y, p.pos.z) < 4 ? 2.5 : -1.5) * dt
      w.spin += dt * 1.2
    } else {
      p.vel.y -= G * dt
      w.spin += dt * Math.min(9, 2 + Math.hypot(p.vel.x, p.vel.z) * 0.8)
    }
    p.pos.addScaledVector(p.vel, dt)
    p.wave += (1 - p.wave) * ease(dt, 6)
    const gy = folkGround(p.pos.x, p.pos.y, p.pos.z), lost = p.pos.y < -45
    if (!lost && (p.pos.y > gy || p.vel.y > 0)) return
    if (lost) p.pos.copy(w.from)
    else p.pos.y = gy
    p.vel.set(0, 0, 0)
    p.air = false
    p.dip = 0.2
    w.spin = w.float = 0
    p.suit.reset()
    this.say(p, pick(LANDED))
    if (this.night && w.slot >= 0) this.toFire(w)
    else (w.state = 'wait'), (w.t = 1 + Math.random() * 2)
  }

  // a talk between two of them ends (or is cut short)
  private hush(w: Who) {
    const i = this.talks.findIndex(t => t.a === w || t.b === w)
    if (i < 0) return
    const { a, b } = this.talks[i]
    this.talks.splice(i, 1)
    for (const x of [a, b]) {
      x.with = null
      x.chatT = 25 + Math.random() * 25
      if (x.state === 'chat') this.next(x)
    }
  }
  private startTalk(a: Who, b: Who, lines: string[]) {
    a.with = b
    b.with = a
    this.talks.push({ a, b, lines, k: 0, t: 0.3 })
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

  // where they're going next, by day: a walker, somewhere new; one with a place, back to it (and one with a beat, on
  // with it)
  private next(w: Who) {
    const home = w.p.spec.home
    if (home) {
      if (Math.hypot(w.p.pos.x - home.x, w.p.pos.z - home.z) < 0.8) return w.spec.beat ? ((w.state = 'beat'), (w.bi = 1), (w.t = 0)) : ((w.state = 'wait'), (w.t = 5 + Math.random() * 8))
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

  // night: down to the fire (or Haven's fountain) by the ways, then to a place in the ring round it
  private toFire(w: Who) {
    this.routeTo(w, this.gatherNode[w.place])
    w.route.push(-2)
    w.state = 'fire'
    w.atFire = false
  }

  // drawn within 150 m; posed only in view (every frame near, less often far); in the air, tumbling
  private show(w: Who, de: number, eye: THREE.Vector3, fwd: THREE.Vector3, dt: number) {
    const p = w.p
    const ex = p.pos.x - eye.x, ey = p.pos.y + 1 - eye.y, ez = p.pos.z - eye.z
    const shown = de < 150
    p.suit.group.visible = shown
    if (!shown || (de > 6 && (ex * fwd.x + ey * fwd.y + ez * fwd.z) / de < 0.3)) {
      p.slept += dt
      p.suit.group.position.copy(p.pos)
      return
    }
    if (p.slept > 0.4) p.suit.reset()
    p.slept = 0
    p.acc += dt
    if (p.acc < (de < 40 ? 0 : de < 80 ? 1 / 30 : 1 / 15)) return
    p.pose(p.acc, this.time)
    p.acc = 0
    if (p.air) {
      // (over the hips, a metre up, as yours flips: walker.ts)
      const g = p.suit.group, t = w.spin
      g.quaternion.setFromAxisAngle(UP, p.yaw).multiply(_qa.setFromAxisAngle(AX, -t))
      g.position.y += 1 - Math.cos(t)
      g.position.x += Math.sin(t) * Math.sin(p.yaw)
      g.position.z += Math.sin(t) * Math.cos(p.yaw)
    }
  }

  /** Each frame: you (feet, velocity), the eye and where it looks, and whether it's night. */
  update(dt: number, you: THREE.Vector3, eye: THREE.Vector3, fwd: THREE.Vector3, night: boolean) {
    this.time += dt
    this.sayT -= dt
    if (night !== this.night) {
      this.night = night
      for (const w of this.who) {
        if (w.slot < 0) continue // (the lamp needs him; the bathers, the skaters and the guard stay)
        if (w.with) this.hush(w)
        if (night) this.toFire(w)
        else (w.state = 'wait'), (w.t = Math.random() * 3), (w.atFire = false)
      }
    }
    // the talks going on: a line each in turn
    for (let k = this.talks.length - 1; k >= 0; k--) {
      const c = this.talks[k]
      if ((c.t -= dt) > 0) continue
      if (c.k >= c.lines.length) {
        this.hush(c.a)
        continue
      }
      const line = c.lines[c.k]
      this.say((c.k++ % 2 ? c.b : c.a).p, line, true)
      c.t = 1.4 + line.length * 0.055
    }
    for (let i = 0; i < this.who.length; i++) {
      const w = this.who[i], p = w.p
      w.t -= dt
      w.greetT -= dt
      w.chatT -= dt
      // (far from the eye they wait where they are, unseen)
      const de = Math.hypot(p.pos.x - eye.x, p.pos.y + 1 - eye.y, p.pos.z - eye.z)
      if (de > 230) {
        p.suit.group.visible = false
        p.slept += dt
        continue
      }
      if (p === this.talking) (w.state = w.state === 'fire' ? 'fire' : 'talk'), (w.t = 2)
      p.dip *= Math.exp(-dt * 6)
      if (p.air) {
        this.airborne(w, dt)
        this.show(w, de, eye, fwd, dt)
        continue
      }
      if (w.go.down) {
        p.vel.set(0, 0, 0)
        this.show(w, de, eye, fwd, dt)
        continue
      }
      const dxY = you.x - p.pos.x, dzY = you.z - p.pos.z, dY = Math.hypot(dxY, dzY), near = dY < 8 && Math.abs(you.y - p.pos.y) < 6
      let want = 0, hx = 0, hz = 0, face = NaN
      if (w.go.on) {
        // (the watch has them: on to where it says, or there, facing it)
        const dx = w.go.x - p.pos.x, dz = w.go.z - p.pos.z, d = Math.hypot(dx, dz)
        if (w.go.v > 0 && d > 0.4) (want = w.go.v), (hx = dx / d), (hz = dz / d)
        else if (d > 0.05) face = Math.atan2(-dx, -dz)
      } else if (w.state === 'walk' || (w.state === 'fire' && !w.atFire)) {
        // along the route: to its next node; past its end (-1) to their place; (-2) to their place in the ring
        let gx: number, gz: number
        const n = w.route[w.ri]
        if (n === undefined) {
          this.next(w)
          continue
        }
        if (n === -1) (gx = p.spec.home!.x), (gz = p.spec.home!.z)
        else if (n === -2) {
          const g = GATHER[w.place], a = (w.slot / this.slots[w.place]) * Math.PI * 2 + 0.4, r = g.r + (w.slot % 2) * g.dr
          ;(gx = g.x + Math.cos(a) * r), (gz = g.z + Math.sin(a) * r)
        } else (gx = this.nodes[n].x), (gz = this.nodes[n].z)
        const dx = gx - p.pos.x, dz = gz - p.pos.z, d = Math.hypot(dx, dz)
        if (d < (n < 0 ? 0.35 : 0.9)) {
          if (n === -2) w.atFire = true
          else if (n === -1) (w.state = 'wait'), (w.t = w.spec.beat ? 0 : 6 + Math.random() * 8)
          else w.ri++
          if (w.ri >= w.route.length && w.state === 'walk') this.next(w)
        } else (want = w.state === 'fire' && w.route.length - w.ri > 6 ? RUN : (!w.spec.beat && w.spec.speed) || WALK), (hx = dx / d), (hz = dz / d)
      } else if (w.state === 'fire') {
        // at the fire: facing it; some sway and wave to the music
        const g = GATHER[w.place]
        face = Math.atan2(-(g.x - p.pos.x), -(g.z - p.pos.z))
        if (near && dY < 3) face = Math.atan2(-dxY, -dzY)
      } else if (w.state === 'talk') {
        if (w.t <= 0 || dY > 6) this.next(w)
        else face = Math.atan2(-dxY, -dzY)
      } else if (w.state === 'beat') {
        // round their beat: to its next point, a pause there if they take one
        const b = w.spec.beat!, [gx, gz] = b[w.bi], dx = gx - p.pos.x, dz = gz - p.pos.z, d = Math.hypot(dx, dz)
        if (w.t > 0) face = NaN
        else if (d < 0.5) (w.bi = (w.bi + 1) % b.length), (w.t = w.spec.pause ?? 0)
        else (want = w.spec.speed ?? WALK), (hx = dx / d), (hz = dz / d)
      } else if (w.state === 'chat') {
        if (!w.with) this.next(w)
        else face = Math.atan2(-(w.with.p.pos.x - p.pos.x), -(w.with.p.pos.z - p.pos.z))
      } else {
        if (w.t <= 0) this.next(w)
        const home = p.spec.home
        if (home) face = w.with ? Math.atan2(-(w.with.p.pos.x - p.pos.x), -(w.with.p.pos.z - p.pos.z)) : near && dY > 0.5 && dY < 5 ? Math.atan2(-dxY, -dzY) : home.yaw
      }
      // two who meet on the way stop and talk (near you, so you hear it); the pairs who keep a place talk now and then
      if (dY < 30 && w.chatT <= 0 && !w.with && !w.go.on && this.talks.length < 3) {
        const pair = w.spec.pair && this.who.find(o => o.p.name === w.spec.pair)
        if (pair && w.state === 'wait' && pair.state === 'wait' && !pair.with) this.startTalk(w, pair, pick(PAIRS[p.name] ?? TALKS[w.place]))
        else if (w.state === 'walk' && !w.spec.home)
          for (const o of this.who)
            if (o !== w && o.state === 'walk' && !o.spec.home && !o.with && o.chatT <= 0 && Math.abs(o.p.pos.x - p.pos.x) + Math.abs(o.p.pos.z - p.pos.z) < 3) {
              if (Math.random() < 0.5) (w.state = o.state = 'chat'), this.startTalk(w, o, pick(TALKS[w.place]))
              else w.chatT = o.chatT = 20
              break
            }
        if (!w.with) w.chatT = Math.max(w.chatT, 2)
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
      // dancing at the fire (some of them); at work: chopping, playing, reading, sweeping, calling out their wares
      const dancing = w.state === 'fire' && w.atFire && i % 3 !== 0
      const working = (w.state === 'wait' && !!p.spec.home && Math.hypot(p.pos.x - p.spec.home.x, p.pos.z - p.spec.home.z) < 0.8) || w.state === 'beat'
      const tt = this.time + i * 1.7
      let wave = dancing ? 0.6 + 0.4 * Math.sin(this.time * 2.2 + i) : 0
      p.arm = null
      if (working && !w.with)
        if (w.job === 'chop' || w.job === 'tinker') {
          const s = Math.sin(tt * 3.0)
          ;(wave = 0.95), (p.arm = 0.4 + 0.85 * s)
          if (s < -0.85) p.dip = 0.09
        } else if (w.job === 'music') (wave = 0.6), (p.arm = 0.3 + 0.12 * Math.sin(tt * 7))
        else if (w.job === 'read') (wave = 0.45), (p.arm = -0.3)
        else if (w.job === 'pick' && w.t > 0) (wave = 0.9), (p.arm = 1.05 + 0.2 * Math.sin(tt * 2.2))
        else if (w.job === 'sweep') (wave = 0.5), (p.arm = -0.75 + 0.25 * Math.sin(tt * 4)), (p.dip = Math.max(p.dip, 0.05))
        else if (w.job === 'swim') (wave = 0.9), (p.arm = 0.5 + 0.7 * Math.sin(tt * 3.2))
        else if (w.job === 'stall' && Math.sin(tt * 0.45) > 0.92) wave = 0.7
      w.dance += ((dancing ? 1 : 0) - w.dance) * ease(dt, 2)
      p.wave += (wave - p.wave) * ease(dt, 4)
      if (dancing) p.dip = 0.05 + 0.05 * Math.sin(this.time * 6.2 + i * 1.7)
      if (working && w.job === 'read' && !(near && dY < 2.5)) p.lookAt(p.pos.x - Math.sin(p.yaw) * 0.5, p.pos.y + 0.6, p.pos.z - Math.cos(p.yaw) * 0.5, true, dt)
      else if (w.with) p.lookAt(w.with.p.pos.x, w.with.p.pos.y + 1.5, w.with.p.pos.z, true, dt)
      else p.lookAt(you.x, you.y + 1.6, you.z, near && dY < 5, dt)
      if (!p.spec.home && dY < 3.5 && w.greetT <= 0 && want > 0 && !w.go.on) {
        w.greetT = 60
        if (Math.random() < 0.5) this.say(p, Math.random() < 0.3 && ABOUT[this.you] ? pick(ABOUT[this.you]) : Math.random() < 0.3 ? pick((this.night ? NIGHT : CHAT)[w.place]) : pick(HELLO))
      }
      this.show(w, de, eye, fwd, dt)
    }
  }
}
