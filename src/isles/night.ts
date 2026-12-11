import * as THREE from 'three'
import { bakeCube } from '../bake'
import { K, airUniforms } from '../city/air'
import { baseLight } from '../render/lit'
import { SUN, isleUniforms } from './look'

// The Isles' night (AGENTS.md "The Isles"): N, or the button, turns the hour before sunset into a clear night over
// three seconds. Nothing is rebuilt: the one light turns from the sun to the moon, every colour that lights the isles
// slides to its night value (each registered here with `atNight()`), and the sky's shader paints what only shows at
// night: the Milky Way (baked once into a cube), stars, the moon, aurora in the north, now and then a falling star;
// and, by day too, faint, a ringed planet low in the north-east.

export const MOON = new THREE.Vector3(0.62, 0.4, 0.55).normalize()
export const PLANET = new THREE.Vector3(0.7, 0.26, -0.7).normalize()
const DAY = SUN.clone()
const lin = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k)

const tweens: { c: THREE.Color; day: THREE.Color; dusk: THREE.Color; night: THREE.Color; light: boolean; days?: THREE.Color[] }[] = []
/** Give a colour uniform its night value (and, if given, its value at sunset, on the way); its day value is whatever
 * it holds now. */
export function atNight(u: { value: THREE.Color }, hex: string, k: number, duskHex?: string, duskK = k) {
  const night = lin(hex, k)
  tweens.push({ c: u.value, day: u.value.clone(), dusk: duskHex ? lin(duskHex, duskK) : u.value.clone().lerp(night, 0.5), night, light: false })
}

/** Each region is a world of its own (AGENTS.md "The Isles"): its own day. A colour's day at Frostpeak, Haven and
 * Mirrormere ([hex, k] each; the village's is the one it holds), after atNight(). */
export function moods(u: { value: THREE.Color }, ...days: [string, number][]) {
  const tw = tweens.find(t => t.c === u.value)!
  tw.days = [tw.day.clone(), ...days.map(([h, k]) => lin(h, k))]
}
// (and where each one's sun stands by day: elevation, azimuth: low and gold over the village, lower over the snow, in the
// east, high over Haven, near overhead over Mirrormere's lagoon)
const SUNS = [[Math.asin(DAY.y), Math.atan2(DAY.z, DAY.x)], [0.2, 0.52], [0.62, 2.75], [1.0, 2.5]]
/** Into region i's day (then setNight again, and aim the shadows). */
export function setMood(i: number) {
  for (const tw of tweens) if (tw.days) tw.day.copy(tw.days[i])
  ;[E0, A0] = SUNS[i]
  A1 = Math.atan2(MOON.z, MOON.x)
  while (A1 > A0) A1 -= Math.PI * 2 // (the short way round: through the south)
  if (A0 - A1 > Math.PI) A1 += Math.PI * 2
}

export const nightUniforms = {
  uNight: { value: 0 },
  uSunDisc: { value: 1 }, // the sun's disc, until it's set
  uGalaxy: { value: null as THREE.Texture | null },
  uMoon: { value: MOON },
  uPlanet: { value: PLANET },
  uRain: { value: 0 }, // 0..1: a shower (rain.ts): the sky overcast, the light grey
  uBow: { value: 0 }, // 0..1: the rainbow after it, opposite the sun
}
Object.assign(isleUniforms, nightUniforms)

/** The night's colours for the light and the air every isle shader reads (after dusk()). */
export function nightPalette(renderer: THREE.WebGLRenderer) {
  const u = airUniforms, s = isleUniforms
  atNight(u.uSkyCol, '#4656a8', 0.14 * K, '#7a64c0', 0.3 * K)
  atNight(u.uHaze, '#1a2250', 0.42 * K, '#d08898', 0.62 * K)
  atNight(u.uHazeSun, '#2a3870', 0.5 * K, '#ff8c50', 0.92 * K)
  atNight(u.uSunTint, '#a8c0ff', 0.17, '#ff8638', 0.8)
  tweens[tweens.length - 1].light = true
  atNight(s.uBounce, '#28304a', 0.05 * K, '#a06848', 0.16 * K)
  atNight(s.uZenith, '#070b26', 0.5 * K, '#36388e', 0.46 * K)
  atNight(s.uMid, '#141c4c', 0.5 * K, '#8a58b2', 0.62 * K)
  atNight(s.uHorizon, '#2c2c62', 0.55 * K, '#f2868c', 0.86 * K)
  atNight(s.uHorizonSun, '#3a4a86', 0.6 * K, '#ff7a38', 1.3 * K)
  atNight(s.uGlow, '#9ab0ec', 0.32 * K, '#ff7028', 2.0 * K)
  atNight(s.uBelow, '#10163a', 0.4 * K, '#8a68a8', 0.55 * K)
  // the other regions' days: Frostpeak a cold clear morning, Haven a warm bright afternoon, Mirrormere a lagoon at noon
  moods(u.uSkyCol, ['#88a8ec', 0.55 * K], ['#7aa8f0', 0.5 * K], ['#5a9af4', 0.55 * K])
  moods(u.uHaze, ['#c8dcf6', 0.88 * K], ['#c4daf2', 0.86 * K], ['#a8d8f6', 0.86 * K])
  moods(u.uHazeSun, ['#ffe6d0', 0.95 * K], ['#fff0d8', 0.95 * K], ['#eaf6ff', 0.95 * K])
  moods(u.uSunTint, ['#fff0e0', 0.95], ['#fff2dc', 1.0], ['#fffaf0', 1.05])
  moods(s.uBounce, ['#d0dcf0', 0.3 * K], ['#c0b478', 0.3 * K], ['#e0d8b8', 0.32 * K])
  moods(s.uZenith, ['#3560c8', 0.6 * K], ['#2c6ce0', 0.62 * K], ['#0a3ccc', 0.62 * K])
  moods(s.uMid, ['#86aee8', 0.8 * K], ['#68a4f0', 0.82 * K], ['#2a80ec', 0.8 * K])
  moods(s.uHorizon, ['#dcecff', 0.95 * K], ['#d2e6fa', 0.95 * K], ['#aee0fa', 0.95 * K])
  moods(s.uHorizonSun, ['#ffe4c8', 1.05 * K], ['#fff0d4', 1.05 * K], ['#eef8ff', 1.0 * K])
  moods(s.uGlow, ['#ffe8cc', 1.2 * K], ['#fff2dc', 1.1 * K], ['#fffaf0', 1.0 * K])
  moods(s.uBelow, ['#aac0e0', 0.75 * K], ['#a2c2e8', 0.75 * K], ['#80bce6', 0.75 * K])
  nightUniforms.uGalaxy.value = bakeGalaxy(renderer)
}

// The way the light goes from day to night: the sun sinks in the west to under the horizon (the sky's glow stays
// where it went down), passes under the isles, and comes up as the moon in the east.
let E0 = Math.asin(DAY.y), A0 = Math.atan2(DAY.z, DAY.x), A1 = Math.atan2(MOON.z, MOON.x)
const E1 = Math.asin(MOON.y)
while (A1 > A0) A1 -= Math.PI * 2 // (the short way round: through the south)
if (A0 - A1 > Math.PI) A1 += Math.PI * 2
const LOW = -0.12
const ss = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}
const _grey = new THREE.Color()

/** k: 0 day, 0.45 sunset, 1 night; rain: 0..1, a shower's grey. Sets every registered colour and the light. */
export function setNight(k: number, rain = 0) {
  nightUniforms.uNight.value = ss(0.45, 0.85, k)
  nightUniforms.uSunDisc.value = 1 - ss(0.44, 0.5, k)
  nightUniforms.uRain.value = rain
  const toDusk = k < 0.45, t = toDusk ? ss(0, 0.45, k) : ss(0.45, 1, k)
  // where the light is: the sun going down, under, and the moon coming up
  let e: number, a: number
  if (k < 0.5) (e = E0 + (LOW - E0) * (k / 0.5)), (a = A0)
  else if (k < 0.7) (e = LOW), (a = A0 + (A1 - A0) * ss(0.5, 0.7, k))
  else (e = LOW + (E1 - LOW) * ss(0.7, 1, k)), (a = A1)
  SUN.set(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a))
  baseLight.uSun.value.copy(SUN)
  // (no direct light while it's under; the glow dimmed as it passes under the isles)
  const light = ss(-0.1, 0.08, e), under = ss(0.5, 0.56, k) * (1 - ss(0.64, 0.7, k))
  for (const tw of tweens) {
    if (toDusk) tw.c.copy(tw.day).lerp(tw.dusk, t)
    else tw.c.copy(tw.dusk).lerp(tw.night, t)
    if (tw.light) tw.c.multiplyScalar(light * (1 - 0.72 * rain))
    if (tw.c === isleUniforms.uGlow.value) tw.c.multiplyScalar(1 - 0.75 * under)
    if (rain > 0) {
      // (rain: greyer, darker)
      const l = tw.c.r * 0.3 + tw.c.g * 0.59 + tw.c.b * 0.11
      tw.c.lerp(_grey.setRGB(l * 0.92, l * 0.96, l * 1.06), 0.65 * rain).multiplyScalar(1 - 0.28 * rain)
    }
  }
}

// The Milky Way: a band of light along a great circle, warm and broad toward its core (low in the west-south-west),
// a dark rift of dust along its middle, nebulae in pink and teal, and the dust of stars thick along it.
// rgb: its light (as the square root, for the darks' sake in 8 bits); a: how far into the band.
function bakeGalaxy(renderer: THREE.WebGLRenderer) {
  const t = bakeCube(
    renderer,
    768,
    /* glsl */ `
      vec3 GN = normalize(vec3(0.35, 0.3, 0.88));
      vec3 E1 = normalize(cross(GN, vec3(0.0, 1.0, 0.0)));
      vec3 E2 = cross(GN, E1);
      if (E2.y < 0.0) E2 = -E2;
      vec3 C = normalize(E1 * cos(0.22) + E2 * sin(0.22));
      vec3 D = cross(GN, C);
      float lat = dot(dir, GN), lon = atan(dot(dir, D), dot(dir, C));
      float core = exp(-lon * lon * 1.8);
      float w = 0.1 + 0.1 * core + 0.03 * fbm(dir * 2.0 + 5.0, 3);
      float band = exp(-lat * lat / (w * w));
      float n1 = fbm(dir * 3.2, 5) * 0.5 + 0.5, n2 = fbm(dir * 11.0 + 3.0, 4) * 0.5 + 0.5;
      float glow = band * (0.25 + 0.75 * n1) * (0.45 + 1.5 * core) * (0.7 + 0.6 * n2);
      float rift = exp(-pow((lat + 0.025 * sin(lon * 5.0) + 0.02 * fbm(dir * 7.0, 3)) / (0.03 + 0.035 * core), 2.0));
      rift *= smoothstep(0.3, 0.6, fbm(dir * 6.0 + 7.0, 4) * 0.5 + 0.5 + 0.2);
      glow *= 1.0 - 0.8 * rift;
      vec3 col = mix(vec3(0.5, 0.62, 1.0), vec3(1.0, 0.78, 0.56), core) * glow;
      float neb = smoothstep(0.58, 0.85, fbm(dir * 4.0 + 11.0, 4) * 0.5 + 0.5) * band;
      col += vec3(0.95, 0.32, 0.62) * neb * 0.3;
      col += vec3(0.2, 0.62, 0.75) * smoothstep(0.62, 0.9, fbm(dir * 5.0 + 21.0, 4) * 0.5 + 0.5) * band * 0.22;
      float st = hash13(floor(dir * 1100.0));
      col += vec3(1.0) * step(1.0 - (0.001 + 0.05 * band * n2), st) * (0.15 + 0.5 * band);
      outColor = vec4(sqrt(clamp(col * 0.7, 0.0, 1.0)), band);
    `,
  )
  return t.texture
}

// What only shows at night (and the planet, faint, by day), over the sky's colour c looking along d. Needs LIT_GLSL.
export const NIGHT_GLSL = /* glsl */ `
  uniform float uNight, uSunDisc;
  uniform samplerCube uGalaxy;
  uniform vec3 uMoon, uPlanet;
  float nh(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  // one star a cell (cells of a grid through the sky's ball), most faint, a few bright, twinkling
  vec3 stars(vec3 d, float n, float dens) {
    vec3 g = floor(d * n);
    float h = nh(g);
    if (h > dens) return vec3(0.0);
    vec3 s = normalize(g + 0.25 + 0.5 * vec3(nh(g + 1.7), nh(g + 3.1), nh(g + 5.3)));
    vec3 dd = d - s;
    float b = nh(g + 9.7);
    float k = exp(-dot(dd, dd) * 8e5) * (0.16 + 7.0 * pow(b, 9.0)) * (0.9 + 0.1 * sin(uNow * (1.0 + 2.0 * b) + h * 60.0));
    return mix(vec3(0.7, 0.8, 1.15), vec3(1.15, 0.92, 0.7), nh(g + 2.3)) * k;
  }
  // curtains of aurora in the north: sheets standing up from a fold, drifting; 14 slices of the air up through them
  vec3 aurora(vec3 d) {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 14; i++) {
      float fi = float(i), h = 1.0 + fi * 0.2;
      vec2 p = d.xz * (h / d.y) * 0.32;
      float fold = 0.9 * sin(p.x * 0.55 + uNow * 0.04) + 0.45 * sin(p.x * 1.7 - uNow * 0.07) + (nz(p * 0.03 + uNow * 0.0015) - 0.5) * 3.0;
      float z = (p.y + fold) * 0.34;
      float f = fract(z) - 0.5;
      float sheet = exp(-f * f * 160.0) * smoothstep(-0.6, -2.0, p.y) * (1.0 - smoothstep(-14.0, -24.0, p.y));
      float rn = nz(vec2(p.x * 0.9 + floor(z) * 3.7, uNow * 0.006 + floor(z) * 0.3)), rays = 0.2 + 1.8 * rn * rn;
      vec3 c = mix(vec3(0.1, 1.0, 0.55), vec3(0.15, 0.75, 0.95), smoothstep(2.0, 7.0, fi));
      c = mix(c, vec3(0.85, 0.3, 0.95), smoothstep(7.0, 13.0, fi));
      acc += c * sheet * rays * exp(-fi * 0.2) * (fi < 1.0 ? 1.6 : 1.0);
    }
    return acc;
  }
  vec3 nightSky(vec3 d, vec3 c) {
    float above = smoothstep(-0.01, 0.12, d.y);
    // the ringed planet, low in the north-east: a ball lit from the side, banded; its rings round it
    vec3 P = uPlanet;
    float R = 0.045, tc = dot(d, P), h2 = R * R - (1.0 - tc * tc); // (its radius, in radians: about 5° across, 12° with its rings)
    vec3 RN = normalize(vec3(0.3, 1.0, -0.25));
    vec3 L = normalize(vec3(-0.9, 0.35, -0.25));
    float tp = h2 > 0.0 ? tc - sqrt(h2) : 1e9;
    float tr = dot(P, RN) / dot(d, RN);
    vec3 rp = d * tr - P;
    float rr = length(rp) / R;
    float vis = mix(0.3, 1.0, uNight);
    if (h2 > 0.0) {
      vec3 n = normalize(d * tp - P);
      float lat = dot(n, RN);
      float bands = nz(vec2(lat * 2.2 + 0.3, 0.17)) * 0.7 + nz2(vec2(lat * 7.0, 0.4)) * 0.3;
      vec3 alb = mix(vec3(0.55, 0.5, 0.85), vec3(1.0, 0.78, 0.62), smoothstep(0.35, 0.65, bands));
      alb = mix(alb, vec3(0.45, 0.8, 0.85), smoothstep(0.6, 0.8, nz(vec2(lat * 4.0, 0.8))) * 0.5);
      float nl = dot(n, L);
      // (the rings' shadow across it)
      float rs = dot(n, RN) * R / max(dot(L, RN), 1e-3);
      float ring = length(n * R - L * rs) / R;
      float sh = 1.0 - 0.6 * step(1.35, ring) * step(ring, 2.25) * step(rs, 0.0);
      vec3 pc = alb * (smoothstep(-0.1, 0.5, nl) * 1.9 * sh + 0.05) + vec3(0.3, 0.4, 0.9) * pow(1.0 - max(-dot(n, d), 0.0), 3.0) * 0.5;
      c = mix(c, pc * ${K.toFixed(3)} * mix(1.0, 0.75, uNight), vis * smoothstep(0.0, R * R * 0.28, h2));
    }
    if (rr > 1.35 && rr < 2.25 && tr > 0.0 && tr < tp) {
      float b = nz(vec2(rr * 1.3, 0.61));
      float a = smoothstep(1.35, 1.42, rr) * (1.0 - smoothstep(2.15, 2.25, rr)) * (0.35 + 0.65 * smoothstep(0.3, 0.7, b)) * (1.0 - 0.8 * smoothstep(1.78, 1.8, rr) * (1.0 - smoothstep(1.84, 1.86, rr)));
      // (the planet's shadow on the far side of the rings)
      float tc2 = dot(rp, L), sh = (length(rp - L * tc2) < R && tc2 < 0.0) ? 0.2 : 1.0;
      vec3 rc = mix(vec3(0.85, 0.75, 0.7), vec3(0.6, 0.62, 0.85), b) * (0.25 + 1.5 * abs(dot(L, RN))) * sh * ${K.toFixed(3)} * mix(1.0, 0.75, uNight);
      c = mix(c, rc, a * 0.85 * vis);
    }
    if (uNight <= 0.001) return c;
    vec3 add = vec3(0.0);
    // the Milky Way, and stars
    vec4 g = textureCube(uGalaxy, d);
    add += g.rgb * g.rgb * 1.3;
    add += stars(d, 70.0, 0.32) + stars(d, 190.0, 0.03 + 0.3 * g.a) * 0.6;
    // a falling star, now and then (one in four 6 s slots)
    float slot = floor(uNow / 6.0), ph = fract(uNow / 6.0) / 0.1;
    if (ph < 1.0 && nh(vec3(slot, 7.0, 8.0)) < 0.25) {
      vec3 a = normalize(vec3(nh(vec3(slot, 1.0, 2.0)) - 0.5, 0.45 + 0.4 * nh(vec3(slot, 3.0, 4.0)), nh(vec3(slot, 5.0, 6.0)) - 0.5));
      vec3 t = normalize(cross(a, vec3(0.3, 1.0, 0.2))) * 0.4;
      vec3 head = a + t * ph, tail = a + t * max(ph - 0.35, 0.0);
      vec3 ab = head - tail, ap = d - tail;
      float s = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
      float l = length(ap - ab * s);
      add += vec3(0.9, 0.95, 1.0) * exp(-l * l * 4e5) * s * s * sin(ph * 3.14159) * 12.0;
    }
    add *= above;
    // the moon: a ball lit from the west, its seas and craters; a halo round it
    float md = dot(d, uMoon), ang = sqrt(max(2.0 - 2.0 * md, 0.0));
    vec3 mcol = vec3(0.0);
    if (ang < 0.05) {
      vec3 mx = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), my = cross(mx, uMoon);
      vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.042;
      float r2 = dot(q, q);
      vec3 n = vec3(q, sqrt(max(1.0 - r2, 0.0)));
      float lit = smoothstep(-0.08, 0.25, dot(n, normalize(vec3(-0.75, 0.3, 0.6))));
      vec2 mu = q * 0.5 + 0.5;
      // (its seas, dark and smooth; craters at two sizes, each a dark floor in a bright rim; rays from a young one)
      float sea = smoothstep(0.47, 0.62, nz(mu * 0.22 + 0.13) * 0.55 + nz2(mu * 0.47 + 0.4) * 0.3 + nz(mu * 1.3 + 0.7) * 0.15);
      float cr = cells(mu * 0.9 + 0.3), cr2 = cells(mu * 2.6 + 0.71);
      float crater = (0.8 + 0.2 * smoothstep(0.06, 0.3, cr)) * (1.0 + 0.18 * smoothstep(0.26, 0.32, cr) * (1.0 - smoothstep(0.32, 0.42, cr)));
      crater *= (0.88 + 0.12 * smoothstep(0.05, 0.25, cr2)) * (1.0 + 0.1 * smoothstep(0.22, 0.28, cr2) * (1.0 - smoothstep(0.28, 0.36, cr2)));
      vec2 ty = q - vec2(-0.35, -0.45);
      float rays = smoothstep(0.75, 1.0, nz2(vec2(atan(ty.y, ty.x) * 3.0, 0.31))) * exp(-length(ty) * 2.2) * 0.35;
      vec3 alb = mix(vec3(1.0, 0.97, 0.92), vec3(0.52, 0.55, 0.64), sea * 0.8) * mix(crater, 1.0, sea * 0.6) + rays;
      mcol = alb * (lit * 3.2 + 0.12) * (0.75 + 0.25 * n.z) * (1.0 - smoothstep(0.96, 1.0, r2));
      add = add * smoothstep(0.9, 1.0, r2); // (no stars in front of it)
    }
    add += mcol + vec3(0.6, 0.72, 1.0) * (exp(-ang * 30.0) * 0.9 + exp(-ang * 6.0) * 0.18) * ${K.toFixed(3)};
    // aurora, to the north
    if (d.z < 0.3 && d.y > 0.015) add += aurora(d) * 0.17 * ${K.toFixed(3)} * smoothstep(0.015, 0.08, d.y);
    return c + add * uNight;
  }
`
