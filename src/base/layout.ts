import type { Stamp } from '../terrain/vesk'

// The Cistern base, laid out in its own frame: metres, x east, y up, z south, origin on the levelled ground at the
// pad's centre. Everything that has to agree (terrain stamps, meshes, colliders, lamps) reads these numbers.

export const PAD = { r: 13, bermR: 22, bermW: 3.4, bermH: 2.4, gapHalf: 0.3 } // berm gap faces east, to the hab
// The surface hab: a cylinder lying east-west, under a mound of bagged regolith. Airlock at the west end, the lift
// down to the Cistern at the east end.
export const HAB = { x0: 34, x1: 50, r: 2.4, cy: 2.4, floor: 0.6, half: 1.5, lock: 37.2, liftX: 47.2, mound: 1.2 }
// The skylight: a collapsed roof section of the lava tube, 60 m across.
export const PIT = { x: 48.5, z: 112, r: 30, depth: 36 }
// The Cistern itself: a lava tube 60 m down, running north-south under the hab.
export const CAVE = { x: 48.5, floor: -60, z0: -125, z1: 140, half: 19, height: 24 }
export const LIFT = { x0: 47.2, x1: 50, z0: -1.4, z1: 1.4, top: HAB.floor, bottom: CAVE.floor }

// Vesk Station, the old town: 1.8 km west of the Cistern, on ground levelled at its own height (system.ts finds it)
export const TOWN = { x: -1800, z: 250, r0: 430, r1: 620 }

export const STAMPS: Stamp[] = [
  { kind: 'flat', x: 28, z: 30, r0: 150, r1: 300 },
  { kind: 'ring', x: 0, z: 0, r: PAD.bermR, w: PAD.bermW, h: PAD.bermH, gap: 0, gapHalf: PAD.gapHalf },
  { kind: 'pit', x: PIT.x, z: PIT.z, r: PIT.r, depth: PIT.depth },
]
