import * as THREE from 'three'
import { VESK } from '../space/units'
import { ARM, ARM_W, DOME, GATE, GATES } from './relief'

// The air under Vesk Station's dome (AGENTS.md "The dome"). Outside it Vesk has none: black shade, a black sky. Inside,
// the look is a painter's, after Small Magic: the sun is warm and the sky's light is blue, so whatever the sun doesn't
// reach goes cool, never black; and the air is thick and blue, so each thing further off is paler and bluer than the
// one before it, and the town falls into layers.
//
// Light, haze and the meadow's colours are ported from Small Magic v2.2.1 (src/air.js): MIT, Copyright (c) 2026 Patch,
// see LICENSES/small-magic.txt. Its numbers are in its own units (the sun on a white card is 1.22); ours are 3.4
// (render/lit.ts), so its colours are scaled by K.

export const K = 3.4 / 1.22
const lin = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k)

// The dome: a spherical cap of glass over the middle of the old town, centred on the square (the town's frame, y = 0
// there), standing on a ring wall; its gates; and the lie of the land under it (relief.ts, which the terrain's workers
// load too).
export { DOME, GATE, GATES }
export const DOME_R = (DOME.r * DOME.r + DOME.h * DOME.h) / (2 * DOME.h) // the sphere it's cut from

export const airUniforms = {
  uDomeOn: { value: 0 }, // 0 when far off: then nothing looks at the dome
  uDomeInv: { value: new THREE.Matrix4() }, // camera-relative world to the town's frame
  uAirK: { value: 0 }, // the haze, per metre: 0 unless the eye is inside
  uSkyCol: { value: lin('#7c92ff', 0.72 * K) },
  uHaze: { value: lin('#8fbdf6', K) },
  uHazeSun: { value: lin('#e9e2d2', K) },
  uSunTint: { value: lin('#fff0d2') }, // the sun, under the dome
  uEye: { value: new THREE.Vector3() }, // the camera, in the town's frame
  uNow: { value: 0 },
  uDay: { value: 1 }, // the dome's sky: 1 by day, 0 at night (it follows the sun outside)
  uWind: { value: new THREE.Vector4(0.86, 0.5, 0.55, 0) }, // direction (x, z), strength
  uPush: { value: new THREE.Vector4(0, 0, 1, 0) }, // you, walking through the grass: x, z, reach, how hard (town frame)
  // the meadow's greens: fresh, yellow, straw, lush; earth, sand
  uG1: { value: lin('#56b23a') },
  uG2: { value: lin('#8cc63a') },
  uG3: { value: lin('#cfd058') },
  uG4: { value: lin('#2a8c46') },
  uEarth: { value: lin('#d4a468') },
  uGarden: { value: null as THREE.Texture | null }, // what's where: see garden.ts
  uMeadow: { value: null as THREE.Texture | null }, // the grass's colour (rgb) and how tall it grows (a): see garden.ts
  uRelief: { value: null as THREE.Texture | null }, // how far the ground's raised (relief.ts), baked: see garden.ts
}

export const AIR_GLSL = /* glsl */ `
  uniform float uDomeOn, uAirK, uNow, uDay;
  uniform mat4 uDomeInv;
  uniform vec3 uSkyCol, uHaze, uHazeSun, uSunTint, uEye, uG1, uG2, uG3, uG4, uEarth;
  uniform vec4 uWind, uPush;
  uniform sampler2D uGarden, uMeadow, uRelief;
  vec3 domeLocal(vec3 p) { return (uDomeInv * vec4(p, 1.0)).xyz; }
  // 1 under the dome, 0 outside it (a camera-relative point)
  float underDome(vec3 p) {
    if (uDomeOn < 0.5) return 0.0;
    vec3 l = domeLocal(p);
    return (1.0 - smoothstep(${(DOME.r - 0.6).toFixed(1)}, ${(DOME.r + 0.6).toFixed(1)}, length(l.xz))) * step(l.y, ${(DOME.wall + DOME.h + 2).toFixed(1)});
  }
  // the air between the eye and a camera-relative point (s: toward the sun)
  vec3 air(vec3 col, vec3 p, vec3 s) {
    if (uAirK <= 0.0) return col;
    float d = length(p);
    float f = (1.0 - exp(-d * uAirK)) * 0.97;
    vec3 haze = mix(uHaze, uHazeSun, pow(max(dot(p / max(d, 1e-3), s), 0.0), 3.0) * 0.6);
    return mix(col, haze, f);
  }
  // a thing's colour under so much sun (0 to 1, shadow and facing in it) and so much open sky (0 to 1)
  vec3 domeLit(vec3 alb, float sun, float sky) { return alb * (uSunTint * 3.4 * sun + uSkyCol * (0.42 + 0.58 * sky) * (0.06 + 0.94 * uDay)); }
  float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float aNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(aHash(i), aHash(i + vec2(1, 0)), f.x), mix(aHash(i + vec2(0, 1)), aHash(i + vec2(1, 1)), f.x), f.y);
  }
  // the garden's map at a place in the town's frame: r path, g paving, b flowers, a how well grass grows
  vec4 gardenAt(vec2 xz) { return texture2D(uGarden, xz / ${(2 * (DOME.r + 10)).toFixed(1)} + 0.5); }
  // the meadow's colour at a place: at the foot of its grass, and at the tips (painted at load: garden.ts); and how tall
  // it grows there (0 to 1)
  vec4 meadowAt(vec2 xz) { return texture2D(uMeadow, xz / ${(2 * (DOME.r + 10)).toFixed(1)} + 0.5); }
  void meadow(vec2 xz, out vec3 root, out vec3 tip) {
    tip = meadowAt(xz).rgb;
    root = tip * vec3(0.2, 0.42, 0.5);
  }
  // the shadows of clouds going over (the clouds are painted on the dome, but their shadows are what make a meadow read
  // as wide and the day as moving): 1 in the sun, about half in a cloud's shadow. A place in the town's frame.
  float cloudShade(vec2 xz) {
    float n = aNoise(xz * 0.011 + uWind.xy * uNow * 0.02) * 0.7 + aNoise(xz * 0.031 + 7.0 - uWind.yx * uNow * 0.03) * 0.3;
    return 1.0 - 0.5 * smoothstep(0.56, 0.74, n);
  }
  // the ground under the dome, in the town's frame: the moon curving away under it, and its hills (relief.ts), which
  // are only past the town's cross of blocks (so the grass in the town needn't look them up)
  float domeGround(vec2 xz) {
    float g = -dot(xz, xz) / ${(2 * VESK.radius).toFixed(1)};
    vec2 a = abs(xz);
    if ((a.x > ${ARM.toFixed(1)} || a.y > ${ARM_W.toFixed(1)}) && (a.x > ${ARM_W.toFixed(1)} || a.y > ${ARM.toFixed(1)})) g += texture2D(uRelief, xz / ${(2 * (DOME.r + 10)).toFixed(1)} + 0.5).r;
    return g;
  }
`

const _inv = new THREE.Matrix4()
// Each frame. `town`: the town's group (its matrixWorld is camera-relative); `near`: within a few km.
export function updateAir(town: THREE.Object3D, near: boolean, time: number) {
  const u = airUniforms
  u.uDomeOn.value = near ? 1 : 0
  u.uNow.value = time
  if (!near) {
    u.uAirK.value = 0
    return 0
  }
  _inv.copy(town.matrixWorld).invert()
  u.uDomeInv.value.copy(_inv)
  const e = u.uEye.value.set(0, 0, 0).applyMatrix4(_inv)
  // how far inside the eye is: the haze comes on over the last few metres of the gate
  const d = Math.hypot(e.x, e.z)
  const inside = e.y < DOME.wall + DOME.h ? 1 - THREE.MathUtils.smoothstep(d, DOME.r - 6, DOME.r + 1) : 0
  u.uAirK.value = 0.0044 * inside
  return inside
}
