import * as THREE from 'three'
import { AIR_GLSL, K, airUniforms } from '../city/air'
import { LAMP_GLSL, lampUniforms } from '../render/lamps'
import { SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import { baseLight } from '../render/lit'
import { SNOW_GLSL } from './shape'

// The Isles' light (AGENTS.md "The Isles"): an hour before sunset, always. The sun low in the west and warm, the sky's
// light lavender, so whatever the sun doesn't reach goes violet, never black; the air pink with distance. Colours are in
// the dome's units (× K: the finish pass's painter's curve divides by it), and the figure is lit by the dome's own
// program (people/suit.ts), so the same uniforms (city/air.ts) drive both.

export const SUN = new THREE.Vector3(-0.8, 0.3, 0.35).normalize()
const lin = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k)

export const isleUniforms = {
  uSun: baseLight.uSun,
  uNoise: { value: null as THREE.Texture | null },
  uBounce: { value: lin('#b8b070', 0.3 * K) }, // light up off the sunlit grass
  uZenith: { value: lin('#7670cc', 0.6 * K) },
  uMid: { value: lin('#b09ae2', 0.8 * K) },
  uHorizon: { value: lin('#f6b0c8', 0.92 * K) },
  uHorizonSun: { value: lin('#ffcaa0', 1.06 * K) },
  uGlow: { value: lin('#ffcf9a', 1.3 * K) },
  uBelow: { value: lin('#b99ad4', 0.74 * K) },
  uHere: { value: 0 }, // the eye's region (REGIONS' index): only it is drawn (shape.ts' AWAY_GLSL)
}

/** Set the light (the dome's uniforms, which the figure reads too) and bake the noise. */
export function dusk() {
  const u = airUniforms
  u.uDomeOn.value = 1
  u.uDomeInv.value.makeScale(0, 0, 0) // (the figure's shader: everywhere is "under the dome", lit as the dome lights it)
  u.uAirK.value = 0.0011
  u.uSkyCol.value.copy(lin('#a894f0', 0.5 * K))
  u.uHaze.value.copy(lin('#d8aad6', 0.86 * K))
  u.uHazeSun.value.copy(lin('#ffbf96', 0.95 * K))
  u.uSunTint.value.copy(lin('#ffcf9c', 0.95))
  u.uG2.value.copy(lin('#9cc040'))
  u.uG4.value.copy(lin('#3f8c3c'))
  u.uWind.value.set(0.86, 0.5, 0.45, 0)
  baseLight.uSun.value.copy(SUN)
  baseLight.uUp.value.set(0, 1, 0)
  baseLight.uSunI.value = 1
  isleUniforms.uNoise.value = bakeNoise()
}

// 256² of tileable noise, baked once: r and g fbm (two seeds), b cells (distance to the nearest of 16² points), a white.
function bakeNoise() {
  const N = 256
  const hash = (x: number, y: number, s: number) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  const vn = (x: number, y: number, P: number, s: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi
    const a = hash(xi % P, yi % P, s), b = hash((xi + 1) % P, yi % P, s), c = hash(xi % P, (yi + 1) % P, s), d = hash((xi + 1) % P, (yi + 1) % P, s)
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v)
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv
  }
  const fbm = (x: number, y: number, P: number, s: number) => {
    let t = 0, a = 0.5, n = 0
    for (let o = 0; o < 5; o++, P *= 2, a *= 0.5) (t += a * vn((x * P) / N, (y * P) / N, P, s + o)), (n += a)
    return t / n
  }
  const C = 16, data = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let best = 9
      const cx = Math.floor((x / N) * C), cy = Math.floor((y / N) * C)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const gx = cx + i, gy = cy + j, wx = (gx + C) % C, wy = (gy + C) % C
          const px = (gx + hash(wx, wy, 7)) * (N / C), py = (gy + hash(wx, wy, 8)) * (N / C)
          best = Math.min(best, Math.hypot(px - x, py - y) / (N / C))
        }
      const k = (y * N + x) * 4
      data[k] = fbm(x, y, 4, 1) * 255
      data[k + 1] = fbm(x, y, 8, 11) * 255
      data[k + 2] = Math.min(1, best) * 255
      data[k + 3] = hash(x, y, 3) * 255
    }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/** Everything a lit isle shader needs (spread into its uniforms). */
export const litUniforms = () => ({ ...airUniforms, ...shadowUniforms, ...lampUniforms, ...isleUniforms })

// The sky, by direction (world): one function for the sky itself and for what water reflects.
export const SKY_GLSL = /* glsl */ `
  uniform vec3 uZenith, uMid, uHorizon, uHorizonSun, uGlow, uBelow;
  vec3 skyAt(vec3 d) {
    float y = d.y, t = clamp(y, 0.0, 1.0);
    vec2 h = d.xz / max(length(d.xz), 1e-4), s = uSun.xz / max(length(uSun.xz), 1e-4);
    float toward = dot(h, s) * 0.5 + 0.5;
    vec3 hor = mix(uHorizon, uHorizonSun, toward * toward);
    vec3 c = mix(hor, uMid, smoothstep(0.0, 0.3, t));
    c = mix(c, uZenith, smoothstep(0.25, 0.95, t));
    float sd = max(dot(d, uSun), 0.0);
    c += uGlow * (pow(sd, 5.0) * 0.45 + pow(sd, 40.0) * 0.9) * (1.0 - 0.6 * t);
    return mix(c, uBelow, smoothstep(0.0, -0.2, y));
  }
  // the weather over what's seen along d (after the night's sky): a shower's overcast, and the rainbow after it,
  // 42 degrees round the point opposite the sun (red outside, violet in, the sky brighter inside it; a faint second
  // bow at 51, its colours the other way)
  uniform float uRain, uBow;
  vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
  vec3 weather(vec3 c, vec3 d) {
    if (uRain > 0.001) {
      vec2 p = d.xz / (abs(d.y) + 0.15) * 0.9 + uNow * vec2(0.012, 0.005);
      float n = nz(p * 0.08) * 0.65 + nz2(p * 0.23) * 0.35;
      vec3 o = mix(uHaze * 0.85, uSkyCol * 1.15, smoothstep(0.0, 0.6, d.y)) * (0.7 + 0.5 * n);
      c = mix(c, o, uRain * 0.985 * smoothstep(-0.3, 0.06, d.y));
    }
    if (uBow > 0.001 && d.y > -0.03) {
      float a = acos(clamp(-dot(d, uSun), -1.0, 1.0)) * 57.29578;
      float x = (a - 40.3) / 2.2, x2 = (a - 50.2) / 3.4;
      float env = smoothstep(-0.2, 0.15, x) * (1.0 - smoothstep(0.85, 1.2, x));
      float env2 = smoothstep(-0.2, 0.15, x2) * (1.0 - smoothstep(0.85, 1.2, x2));
      vec3 bow = hue((1.0 - clamp(x, 0.0, 1.0)) * 0.75) * env + hue(clamp(x2, 0.0, 1.0) * 0.75) * env2 * 0.35;
      float k = uBow * smoothstep(-0.03, 0.08, d.y) * ${(0.3 * K).toFixed(3)};
      c = c * (1.0 + 0.1 * uBow * (1.0 - smoothstep(32.0, 40.0, a))) + bow * k;
    }
    return c;
  }
`

// Light, as the dome's painter lights things: the sun wrapped soft and warm (through its shadows and the clouds'), the
// sky's lavender in the shade, warmth up off the grass, the lanterns; then the pink air.
export const LIT_GLSL = /* glsl */ `
  ${AIR_GLSL}
  ${SHADOW_GLSL}
  ${LAMP_GLSL}
  ${SNOW_GLSL}
  uniform vec3 uSun, uBounce;
  uniform sampler2D uNoise;
  float nz(vec2 p) { return texture2D(uNoise, p).r; }
  float nz2(vec2 p) { return texture2D(uNoise, p).g; }
  float cells(vec2 p) { return texture2D(uNoise, p).b; }
  // the shadows of the clouds going over (a place in the world, xz)
  float cloudShadow(vec2 w) { return 1.0 - 0.32 * smoothstep(0.52, 0.7, nz2(w * 0.0021 + uNow * vec2(0.0011, 0.0006))); }
  // a surface's colour: albedo alb, normal n, at camera-relative p, ao how open it is to the sky (0..1)
  vec3 lit(vec3 alb, vec3 n, vec3 p, float ao) {
    float nl = dot(n, uSun);
    float sun = smoothstep(-0.12, 0.55, nl);
    if (sun > 0.0) sun *= sunShadow(p, n) * cloudShadow(p.xz + uEye.xz);
    // (off the ground: grass, or at Frostpeak snow)
    vec3 bounce = mix(uBounce, vec3(0.92, 0.96, 1.08) * dot(uBounce, vec3(0.5, 0.7, 0.3)), snowAt(p.xz + uEye.xz));
    vec3 sky = mix(bounce, uSkyCol, 0.5 + 0.5 * n.y);
    return alb * (uSunTint * 3.4 * sun + sky * ao) + lampLight(alb, n, p);
  }
`
