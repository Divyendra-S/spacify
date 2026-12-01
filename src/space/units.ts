// Units are metres, seconds and kilograms. The scale is "one-tenth reality" (PLAN.md, D1): bodies and orbits are a
// tenth of real size; surface gravity, light, air and radiation stay real. Masses follow from gravity and size
// (GM = g R²), so Kepler's laws hold. One consequence worth knowing: orbits round a tenth-size body run √10 ≈ 3.2 times
// faster than round the real thing.

export const G = 6.674e-11
export const DAY = 86400
export const YEAR = 365.25 * DAY

const body = (name: string, radius: number, gravity: number) => ({ name, radius, gravity, GM: gravity * radius * radius })

// The ocean world. A 26-hour day; the axis leans 22°.
export const AURELIA = { ...body('Aurelia', 600e3, 9.81), day: 26 * 3600, tilt: 0.38 }

// The moon. Lunar gravity on a body a sixteenth of the Moon's size. It orbits at 60 Aurelia radii (as the Moon does
// Earth), which here takes 8.4 days; it keeps one face to Aurelia, so its days and nights last about four days each.
// `relief` is how far its height field reaches, as a fraction of its radius (the same number its baked normals use).
export const VESK = { ...body('Vesk', 110e3, 1.62), orbit: 36_000e3, relief: 0.12 }

// Orun, the ringed giant, on its own orbit far out (a bright point from here; flying there is M8).
export const ORUN = { ...body('Orun', 5_800e3, 10.4), distance: 6.2e10 }

// Radiation, from PLAN.md §6.1 (mSv per hour). Vesk's surface: Chang'e-4 measured 1.37 mSv/day on the Moon. The surface
// hab's metre of regolith barely helps (secondary particles); tens of metres of basalt over the Cistern stop nearly
// everything, leaving a dose like Aurelia's natural background.
export const DOSE = { surface: 1.37 / 24, thinCover: 1.3 / 24, deep: 0.0003, aurelia: 0.0003, space: 1.84 / 24 }
