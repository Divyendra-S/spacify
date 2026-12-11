import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { LIT_GLSL, SKY_GLSL, litUniforms } from './look'
import { NIGHT_GLSL, atNight } from './night'
import { AWAY_GLSL, CRATER_GLSL, FAR, HALO, HUB, LAKE, LAKE_W, MAPPED, MAP_GLSL, OUTFLOW, POND, SKIES, SPOUT, STREAM, inIsle, mapU, rimAt, rng, skyLip, topOf } from './shape'

// Water on the Isles (AGENTS.md "The Isles"), after water-world by Techartist (MIT, LICENSES/water-world.txt): the
// pond and the stream out of it are one flat sheet at the water's level, drawn where the ground (the map) is under it.
// Per pixel: a sum of sines (slopes, not heights) and the rings spreading from whoever wades in; the bed seen through
// it, refracted (Snell, two fixed-point steps against the map), red going first with depth, caustics on it; the sky
// reflected (the same sky as overhead), and what stands round the pond in a small mirror rendered from under the water
// when the pond's in view; the low sun and the lanterns glinting in it. And the falls: off the stream's lip and off
// the far isles, curtains that tear into ropes and threads as they fall (v counts fall time, so it speeds up as it
// goes), with drops thrown clear. Mirrormere's lake is the same water in another sheet (the same program, its own
// uniforms): longer waves, its floor a drowned engine (basalt in hexagons, seams alight in pulses, a dial round the
// hub), glowing where it's stirred at night; its falls land in it, churning it white (the Halo's thirty streams in a
// ring), and it spills over its lip in a fall of its own.

export const REFLECT = 4 // the layer the mirror's camera sees
const RIPS = 6
const FISH = 9

const _rnd = rng(77)
// eight waves: (kx, kz, amplitude, angular speed), short and gentle on the pond, longer on the lake
const waves = (l0: number, l1: number, deep: number) => Array.from({ length: 8 }, (_, i) => {
  const a = 0.6 + (_rnd() - 0.5) * 2.2, lambda = l0 + l1 * Math.pow(i / 7, 1.5) + _rnd() * 0.2, k = (2 * Math.PI) / lambda
  return new THREE.Vector4(Math.cos(a) * k, Math.sin(a) * k, (0.035 + 0.03 * _rnd()) / k, Math.sqrt(9.8 * k * Math.tanh(k * deep)))
})
const FEET = 4
const HUB_FISH = { x: LAKE.x - 10, z: LAKE.z + 10 } // (the middle of where the lake's fish wander)

export function buildWater() {
  const W = POND.y
  const rt = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType })
  const uRefl = { value: rt.texture }, uReflMat = { value: new THREE.Matrix4() }
  // (one body of water's own: its level, its waves, its rings, its fish, its stream, its colour, where falls land in it)
  const bodyUniforms = (level: number, w: THREE.Vector4[], stream: number[], half: number, absorb: THREE.Vector3, scatter: THREE.Color, lagoon: number) => {
    const u = {
      ...litUniforms(),
      ...mapU,
      uRefl,
      uReflMat,
      uMirror: { value: 0 },
      uLevel: { value: level },
      uWaves: { value: w },
      uRip: { value: Array.from({ length: RIPS }, () => new THREE.Vector4(0, 0, -99, 0)) },
      uFish: { value: Array.from({ length: FISH }, () => new THREE.Vector4(0, 0, 0, 0)) }, // x, z, heading, size
      uStream: { value: new THREE.Vector4(...stream) },
      uHalf: { value: half },
      uAbsorb: { value: absorb },
      uScatter: { value: scatter },
      uFoot: { value: Array.from({ length: FEET }, () => new THREE.Vector4(0, 0, 1, 0)) }, // x, z, radius, how hard
      uLagoon: { value: lagoon },
      uMosaic: { value: new THREE.Vector3(HUB.x, HUB.z, 22) }, // (the lake's dial: its middle, its inner radius)
      uRing: { value: new THREE.Vector4(0, 0, 0, 0) },
    }
    atNight(u.uScatter, lagoon ? '#0c2a48' : '#10224a', 0.6)
    return u
  }
  const uniforms = bodyUniforms(W, waves(0.35, 1.4, 0.8), [STREAM.x0, STREAM.z0, STREAM.x1, STREAM.z1], STREAM.half, new THREE.Vector3(0.46, 0.12, 0.085), new THREE.Color(0.06, 0.15, 0.27).multiplyScalar(2.3), 0)
  const oc = Math.cos(OUTFLOW.a), os = Math.sin(OUTFLOW.a), oR = rimAt(LAKE, OUTFLOW.a)
  const lakeU = bodyUniforms(LAKE_W, waves(0.5, 5.5, 6), [LAKE.x + oc * (oR - 24), LAKE.z + os * (oR - 24), OUTFLOW.x, OUTFLOW.z], OUTFLOW.half, new THREE.Vector3(0.52, 0.07, 0.028), new THREE.Color(0.002, 0.13, 0.5).multiplyScalar(2.8), 1)
  // the sheet: a disc for the pond and a strip down the stream
  const len = Math.hypot(STREAM.x1 - STREAM.x0, STREAM.z1 - STREAM.z0)
  const strip = new THREE.PlaneGeometry(len, 2 * STREAM.half + 2, 1, 1)
    .rotateX(-Math.PI / 2)
    .rotateY(-Math.atan2(STREAM.z1 - STREAM.z0, STREAM.x1 - STREAM.x0))
    .translate((STREAM.x0 + STREAM.x1) / 2, W, (STREAM.z0 + STREAM.z1) / 2)
  const disc = new THREE.CircleGeometry(POND.r + 3.5, 64).rotateX(-Math.PI / 2).translate(POND.x, W, POND.z)
  const sheet = mergeGeometries([disc, strip].map(g => (g.deleteAttribute('uv'), g.deleteAttribute('normal'), g)))!
  const waterMaterial = (u: typeof uniforms) =>
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `
        varying vec3 vPos, vW;
        void main() {
          vW = position;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vPos = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        ${SKY_GLSL}
        ${NIGHT_GLSL}
        uniform sampler2D uRefl;
        ${MAP_GLSL}
        ${CRATER_GLSL}
        uniform mat4 uReflMat;
        uniform float uLevel, uMirror, uHalf, uLagoon;
        uniform vec4 uWaves[8], uRip[${RIPS}], uStream, uFish[${FISH}], uFoot[${FEET}], uRing;
        uniform vec3 uAbsorb, uScatter, uMosaic;
        varying vec3 vPos, vW;
        // (off the eye's region's map, seen from afar: a few metres deep everywhere)
        float groundAt(vec2 xz) { return inMap(xz) ? mapAt(xz).r : uLevel - 3.0; }
        // the rings from someone wading, or a stone thrown in: (x, z, when, how hard)
        vec2 rings(vec2 p, out float foam) {
          vec2 s = vec2(0.0);
          foam = 0.0;
          for (int i = 0; i < ${RIPS}; i++) {
            float age = uNow - uRip[i].z;
            if (age < 0.0 || age > 5.0) continue;
            vec2 d = p - uRip[i].xy;
            float r = length(d) + 1e-4, front = 1.05 * age + 0.2;
            float env = exp(-pow((r - front) / (0.3 + 0.22 * age), 2.0)) * exp(-age * 0.75) * uRip[i].w;
            s += (d / r) * cos((r - front) * 9.0) * env * 0.6;
            foam += exp(-pow((r - (0.2 + 0.62 * age)) / (0.1 + 0.07 * age), 2.0)) * exp(-age * 1.5) * 0.9 * uRip[i].w;
          }
          return s;
        }
        void main() {
          vec2 xz = vW.xz;
          // (the stream: how far along it, and across)
          vec2 sa = uStream.xy, sb = uStream.zw, sv = sb - sa;
          float st = dot(xz - sa, sv) / dot(sv, sv);
          float sd = length(xz - sa - sv * clamp(st, 0.0, 1.0));
          if (st > 1.0 && sd < uHalf + 1.5) discard;
          float g0 = groundAt(xz), depth = uLevel - g0;
          if (depth < 0.0 || g0 < -19.0) discard;
          float inStream = (1.0 - smoothstep(uHalf + 0.5, uHalf + 1.5, sd)) * smoothstep(-0.05, 0.05, st);
          float dist = length(vPos);
          vec3 V = -vPos / max(dist, 1e-4);
          // the waves (slopes), and in the stream ripples running with it
          vec2 slope = vec2(0.0);
          for (int i = 0; i < 8; i++) {
            vec4 w = uWaves[i];
            slope += w.xy * w.z * cos(dot(w.xy, xz) - w.w * uNow + float(i) * 1.7);
          }
          vec2 flow = normalize(sv) * 1.3 * uNow;
          float e = 0.06;
          vec2 q = xz * 0.55 - flow * 0.55;
          float h0 = nz(q * 0.25), hx = nz((q + vec2(e, 0.0)) * 0.25), hz = nz((q + vec2(0.0, e)) * 0.25);
          slope = mix(slope, vec2(hx - h0, hz - h0) / e * 0.9, inStream);
          float ringFoam;
          slope += rings(xz, ringFoam);
          // where a fall lands: churned, rings running out from it, white
          float churn = 0.0;
          for (int i = 0; i < ${FEET}; i++) {
            vec4 f = uFoot[i];
            if (f.w <= 0.0) continue;
            vec2 d = xz - f.xy;
            float r = length(d) + 1e-3, k = exp(-r * r / (f.z * f.z));
            if (r > f.z * 4.0) continue;
            vec2 q = xz * 0.9 + vec2(0.0, uNow * 2.3);
            slope += (vec2(nz(q * 0.5), nz2(q * 0.5 + 3.0)) - 0.5) * 2.4 * k * f.w;
            slope += (d / r) * sin(r * 3.2 - uNow * 7.0) * 0.18 * exp(-r / (f.z * 1.6)) * f.w;
            churn = max(churn, k * f.w * (0.6 + 0.7 * nz(xz * 1.3 - vec2(uNow * 0.9, uNow * 1.4))));
          }
          // (and a ring where a round fall lands: x, z, radius, how hard)
          if (uRing.w > 0.0) {
            vec2 d = xz - uRing.xy;
            float rl = length(d) + 1e-3, e = rl - uRing.z, k = exp(-e * e / 5.0) * uRing.w;
            if (abs(e) < 9.0) {
              vec2 q = xz * 0.9 + vec2(0.0, uNow * 2.3);
              slope += (vec2(nz(q * 0.5), nz2(q * 0.5 + 3.0)) - 0.5) * 2.4 * k;
              slope += (d / rl) * sign(e) * sin(abs(e) * 3.2 - uNow * 7.0) * 0.18 * exp(-abs(e) / 3.0) * uRing.w;
              churn = max(churn, k * (0.6 + 0.7 * nz(xz * 1.3 - vec2(uNow * 0.9, uNow * 1.4))));
            }
          }
          // rain: drops landing, a ring from each (a drop in each cell of a 0.5 m grid, each at its own moment)
          if (uRain > 0.01) {
            vec2 cell = floor(xz * 2.0);
            float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
            float t = fract(uNow * (0.9 + 0.5 * h) + h * 7.0);
            vec2 o = (cell + 0.3 + 0.4 * vec2(h, fract(h * 13.7))) * 0.5, dv = xz - o;
            float r = length(dv), front = t * 0.24;
            slope += dv / max(r, 1e-3) * cos((r - front) * 70.0) * exp(-pow((r - front) * 22.0, 2.0)) * (1.0 - t) * 0.5 * uRain * step(h, uRain);
          }
          slope *= 1.0 - 0.6 * smoothstep(20.0, 90.0, dist);
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          float cosV = max(dot(N, V), 0.0);
          float F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
          // the bed, through the water: refracted, found against the map in two steps
          vec3 T = refract(-V, N, 0.75);
          T.y = min(T.y, -0.3);
          vec2 run = T.xz / -T.y;
          float d1 = max(uLevel - groundAt(xz + run * depth), 0.0);
          float d2 = max(uLevel - groundAt(xz + run * d1), 0.0);
          vec2 b = xz + run * d2;
          float pathView = d2 * length(T) / -T.y;
          vec3 Lw = -refract(-uSun, vec3(0.0, 1.0, 0.0), 0.75);
          float pathSun = d2 / max(Lw.y, 0.2);
          float c = cells(b * 0.17);
          vec3 bed = mix(vec3(0.42, 0.38, 0.3), vec3(0.6, 0.55, 0.46), smoothstep(0.2, 0.5, c));
          bed = mix(bed, vec3(0.16, 0.28, 0.1), smoothstep(0.55, 0.75, nz(b * 0.05)) * 0.7);
          float glow = 0.0; // (the drowned engine's light, seen through the water)
          if (uLagoon > 0.5) {
            // Mirrormere's floor, after water-world's: pale sand, mottled and rippled, sea grass in patches; round the hub a
            // mosaic in small tiles (a twelve-petalled flower out from it, bands of gold, deep blue, aqua and cream); by
            // night its gold rings alight
            bed = vec3(0.86, 0.8, 0.66) * (0.86 + 0.2 * (nz(b * 0.13) * 0.6 + nz2(b * 0.5) * 0.4));
            bed *= 1.0 + 0.07 * sin(dot(b, vec2(2.1, 1.3)) + nz(b * 0.2) * 6.0);
            bed = mix(bed, vec3(0.09, 0.2, 0.12) * (0.85 + 0.3 * nz2(b * 0.4)), smoothstep(0.6, 0.72, nz(b * 0.035 + 7.0)) * 0.85);
            vec2 hq = b - uMosaic.xy;
            float rr = length(hq) - uMosaic.z;
            if (rr > -0.5 && rr < 18.0) {
              float a = atan(hq.y, hq.x), ring = floor(rr / 0.9), nt = floor((uMosaic.z + ring * 0.9) * 6.2832 / 0.9);
              float ta = (a / 6.2832 + 0.5) * nt + mod(ring, 2.0) * 0.5;
              vec2 cell = vec2(ring, floor(ta)), f = vec2(fract(rr / 0.9), fract(ta));
              float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
              float grout = smoothstep(0.0, 0.08, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.08, min(f.y, 1.0 - f.y));
              vec3 cream = vec3(1.0, 0.93, 0.76), teal = vec3(0.02, 0.3, 0.36), aqua = vec3(0.1, 0.56, 0.62), deep = vec3(0.015, 0.11, 0.3), gold = vec3(0.98, 0.58, 0.1);
              float u = rr / 18.0, petal = cos(a * 12.0) * 0.5 + 0.5;
              vec3 c = mix(cream, mix(teal, aqua, h), step(u, 0.12 + 0.45 * pow(petal, 1.2)));
              float rings = step(abs(u - 0.04), 0.035) + step(abs(u - 0.78), 0.035);
              c = mix(c, gold, rings);
              c = mix(c, deep, step(abs(u - 0.7), 0.035) + step(abs(u - 0.97), 0.03));
              c = mix(c, mix(aqua, cream, step(0.5, fract(ta * 0.5))), step(abs(u - 0.88), 0.05));
              c *= 0.86 + 0.24 * fract(h * 7.3);
              float edge = smoothstep(-0.5, 0.0, rr) * (1.0 - smoothstep(17.5, 18.0, rr));
              bed = mix(bed, mix(vec3(0.5, 0.5, 0.46), c, grout), edge);
              glow = rings * edge * grout * uNight;
            }
          }
          float cc = abs(nz(b * 0.21 + uNow * vec2(0.012, 0.008)) - nz2(b * 0.26 - uNow * vec2(0.01, 0.014)));
          float caust = 0.55 + 1.7 * (1.0 - smoothstep(0.0, 0.05, cc)) * (1.0 - smoothstep(0.3, 2.0, d2) * 0.5);
          float sun = sunShadow(vPos + vec3(0.0, -d2, 0.0), vec3(0.0, 1.0, 0.0)) * cloudShadow(b + uEye.xz);
          vec3 bedL = bed * (uSunTint * 3.4 * Lw.y * sun * caust * exp(-uAbsorb * pathSun) + uSkyCol * 0.55 * exp(-uAbsorb * d2)) * exp(-uAbsorb * pathView);
          vec3 refr = bedL + uScatter * (1.0 - exp(-mix(0.9, 0.12, uLagoon) * (pathView + pathSun * 0.5) * vec3(0.7, 1.0, 1.25))) * mix(0.5, 1.0, sun); // (the lagoon's clear: its deep blue comes slowly)
          // koi: each at its own depth, where the refracted ray meets it; a body like an egg, a tail that swishes
          for (int i = 0; i < ${FISH}; i++) {
            vec4 f = uFish[i];
            float fi = float(i), fd = 0.28 + 0.07 * mod(fi, 4.0);
            if (fd > depth - 0.08) continue;
            vec2 q = xz + run * fd - f.xy;
            if (dot(q, q) > f.w * f.w) continue;
            float c = cos(f.z), s = sin(f.z);
            vec2 l = vec2(q.x * c + q.y * s, -q.x * s + q.y * c) / f.w;
            float sw = sin(uNow * 8.0 + fi * 2.3) * 0.12;
            l.y -= sw * (0.3 - l.x) * (0.3 - l.x);
            float body = (l.x / 0.5) * (l.x / 0.5) + (l.y / (0.14 + 0.05 * step(0.0, l.x))) * (l.y / (0.14 + 0.05 * step(0.0, l.x)));
            float tail = step(-0.78, l.x) * step(l.x, -0.42) * step(abs(l.y), (-l.x - 0.4) * 0.75);
            float fin = step(abs(abs(l.y) - 0.17), 0.06) * step(abs(l.x - 0.12), 0.07);
            float a = max(max(1.0 - smoothstep(0.75, 1.0, body), tail * 0.85), fin * 0.7);
            if (a <= 0.0) continue;
            float pat = nz(l * 0.6 + fi * 0.37);
            vec3 base = mod(fi, 3.0) < 1.0 ? vec3(1.0, 0.42, 0.1) : mod(fi, 3.0) < 2.0 ? vec3(1.0, 0.72, 0.22) : vec3(0.95, 0.3, 0.16);
            if (uLagoon > 0.5) base = mod(fi, 3.0) < 1.0 ? vec3(0.2, 0.75, 1.0) : mod(fi, 3.0) < 2.0 ? vec3(0.9, 0.3, 1.0) : vec3(0.85, 0.9, 0.95);
            vec3 fc = mix(base, vec3(0.95, 0.93, 0.9), smoothstep(0.5, 0.56, pat));
            fc = mix(fc, vec3(0.06, 0.05, 0.05), smoothstep(0.66, 0.7, nz2(l * 0.9 + fi)) * step(1.5, mod(fi, 4.0)));
            fc *= (uSunTint * 3.4 * Lw.y * mix(0.45, 1.0, sun) * (0.85 + 0.3 * caust) + uSkyCol * 0.6) * exp(-uAbsorb * fd * 2.2);
            refr = mix(refr, fc + base * uLagoon * mix(0.15, 1.2, uNight), a * 0.92); // (the lake's glow, the more by night)
          }
          refr += vec3(0.12, 0.8, 1.0) * glow * exp(-uAbsorb * pathView * 0.6) * mix(0.7, 2.0, uNight);
          // the sky, and what stands round the pond (the mirror: alpha where something was drawn)
          vec3 R = reflect(-V, N);
          R.y = abs(R.y) + 0.02;
          R = normalize(R);
          vec3 refl = weather(nightSky(R, skyAt(R)), R);
          vec4 rc = uReflMat * vec4(vPos, 1.0);
          vec2 ruv = rc.xy / rc.w * 0.5 + 0.5 + vec2(slope.x, slope.y) * 0.03 / (1.0 + dist * 0.03);
          vec4 mr = texture2D(uRefl, clamp(ruv, 0.001, 0.999));
          refl = mix(refl, mr.rgb, min(mr.a, 1.0) * step(0.0, rc.w) * uMirror); // (additive sparks pile alpha past 1)
          vec3 col = mix(refr, refl, F);
          // glints: the sun, and each lantern
          col += uSunTint * 3.4 * pow(max(dot(R, uSun), 0.0), 600.0) * 30.0 * sun;
          // (each lantern's is drawn out toward the eye into a column of light broken by the waves: off the line
          // between it and the eye the light falls away fast, along it slowly)
          vec3 lat = normalize(cross(vec3(0.0, 1.0, 0.0), V) + 1e-5);
          for (int i = 0; i < ${16}; i++) {
            vec4 lp = uLampPos[i];
            if (lp.w <= 0.0) break;
            vec3 L = lp.xyz - vPos;
            float ld = length(L);
            vec3 dd = R - L / ld;
            float dl = dot(dd, lat), dv = length(dd - lat * dl);
            col += uLampCol[i] * (exp(-dl * dl * 1800.0 - dv * dv * 30.0) * 0.9 + pow(max(dot(R, L / ld), 0.0), 400.0) * 1.6) / (1.0 + ld * ld * 0.004);
          }
          // a pale line where it meets the land, the rings' foam, and white water toward the lip
          float foam = (1.0 - smoothstep(0.02, 0.09, depth + (nz(xz * 0.8 + uNow * 0.02) - 0.5) * 0.08)) * 0.7;
          foam = max(foam, smoothstep(0.4, 0.9, ringFoam * (0.6 + 0.8 * nz2(xz * 0.5))));
          foam = max(foam, smoothstep(0.75, 1.0, st) * inStream * smoothstep(0.35, 0.7, nz(vec2(sd * 0.4, st * 3.0 - uNow * 0.6))));
          foam = max(foam, smoothstep(0.35, 0.8, churn));
          col = mix(col, lit(vec3(0.85, 0.88, 0.9), vec3(0.0, 1.0, 0.0), vPos, 1.0), foam);
          // (the lake by night: where it's stirred it glows, and motes of light come and go on it)
          float mote = step(0.9975, fract(sin(dot(floor(xz * 5.0), vec2(12.9898, 78.233)) + floor(uNow * 2.0 + nz(xz * 0.3) * 4.0)) * 43758.5453));
          col += vec3(0.15, 0.85, 1.0) * (ringFoam * 0.9 + churn * 0.6 + mote * 1.5 * (1.0 - smoothstep(30.0, 80.0, dist))) * uNight * uLagoon * 1.6;
          gl_FragColor = vec4(air(col, vPos, uSun), 1.0);
        }`,
    })
  const pond = new THREE.Mesh(sheet, waterMaterial(uniforms))
  pond.renderOrder = 1
  pond.matrixAutoUpdate = false
  // Mirrormere's: a fan to 10 m in from the rim (under the beach; past the shore it's discarded), out to the lip in the
  // notch it spills by
  const lakePos: number[] = [LAKE.x, LAKE_W, LAKE.z], lakeIdx: number[] = [], LN = 512
  for (let i = 0; i < LN; i++) {
    const a = (i / LN) * Math.PI * 2, da = Math.abs(Math.atan2(Math.sin(a - OUTFLOW.a), Math.cos(a - OUTFLOW.a))), R = rimAt(LAKE, a) - (da < (OUTFLOW.half + 1) / oR ? 0.15 : 10)
    lakePos.push(LAKE.x + Math.cos(a) * R, LAKE_W, LAKE.z + Math.sin(a) * R)
    lakeIdx.push(0, 1 + ((i + 1) % LN), 1 + i)
  }
  const lakeSheet = new THREE.BufferGeometry()
  lakeSheet.setAttribute('position', new THREE.Float32BufferAttribute(lakePos, 3))
  lakeSheet.setIndex(lakeIdx)
  const lake = new THREE.Mesh(lakeSheet, waterMaterial(lakeU))
  lake.renderOrder = 1
  lake.matrixAutoUpdate = false
  // where the falls land in it (and the spout)
  SKIES.forEach((s, i) => {
    const lip = skyLip(s), T = Math.sqrt((2 * (lip.y - LAKE_W)) / 9.8), out = rimAt(s, lip.a) - 0.3 + 0.15 + 2.5 * T
    lakeU.uFoot.value[i].set(s.x + Math.cos(lip.a) * out, s.z + Math.sin(lip.a) * out, 3.2, 1)
  })
  lakeU.uFoot.value[3].set(SPOUT.x, SPOUT.z, 1.6, 0.8)
  lakeU.uRing.value.set(HALO.x, HALO.z, HALO.R + 1.6, 1)

  // ---- the falls
  const falls = new THREE.Group()
  const curtains: THREE.BufferGeometry[] = []
  // one fall: from its lip (x, y, z), out along (dx, dz), down `drop` m, `wide` across at the lip
  // (land: it lands in water, in full view, so it doesn't thin away into the mist as it goes)
  const fall = (x: number, y: number, z: number, dx: number, dz: number, drop: number, wide: number, throwV: number, land = false, spread = 1.6) => {
    const T = Math.sqrt((2 * drop) / 9.8), N = 26, U = 9, sx = -dz, sz = dx
    const pos: number[] = [], uv: number[] = [], down: number[] = [], idx: number[] = []
    for (let i = 0; i <= N; i++) {
      const k = i / N, t = k * T, out = 0.15 + throwV * t + (i === 0 ? -0.6 : 0), yy = y + 0.04 - 4.9 * t * t
      const w = wide * (1 + spread * k)
      for (let j = 0; j < U; j++) {
        const u = j / (U - 1), q = (u - 0.5) * w, bow = 0.25 * wide * 0.3 * (1 - (2 * u - 1) ** 2) * Math.min(1, k * 8)
        pos.push(x + dx * (out + bow) + sx * q, yy, z + dz * (out + bow) + sz * q)
        uv.push(u, t)
        down.push(land ? k * 0.5 : k)
      }
      if (i) for (let j = 0; j < U - 1; j++) {
        const a = (i - 1) * U + j, b = a + U
        idx.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('aDown', new THREE.Float32BufferAttribute(down, 1))
    g.setIndex(idx)
    curtains.push(g)
  }
  const sl = Math.hypot(STREAM.x1 - STREAM.x0, STREAM.z1 - STREAM.z0), fdx = (STREAM.x1 - STREAM.x0) / sl, fdz = (STREAM.z1 - STREAM.z0) / sl
  fall(STREAM.x1, W, STREAM.z1, fdx, fdz, 62, STREAM.half * 2 + 0.2, 2.2)
  const r = rng(5)
  for (const s of [...MAPPED.slice(1), ...FAR]) {
    for (let k = 0; k < (s.falls ?? 0); k++) {
      const a = s.seed * 2.3 + k * 2.4 + r(), R = rimAt(s, a) - 0.3, lx = Math.cos(a) * R, lz = Math.sin(a) * R
      fall(s.x + lx, topOf(s, s.x + lx, s.z + lz) - 0.2, s.z + lz, Math.cos(a), Math.sin(a), s.depth * (0.9 + 0.5 * r()), Math.max(2, s.r * 0.09), 2.5)
    }
  }
  // Mirrormere's: one from each isle over it, down into it; and the lake over its lip
  for (const s of SKIES) {
    const lip = skyLip(s)
    fall(lip.x, lip.y, lip.z, Math.cos(lip.a), Math.sin(lip.a), lip.y - LAKE_W, 3.4, 2.5, true)
  }
  fall(OUTFLOW.x, LAKE_W, OUTFLOW.z, oc, os, 160, OUTFLOW.half * 2 + 0.3, 3.0)
  // the Halo's: thirty streams from under its rim all the way round, walling in the islet under it
  for (let i = 0, N = 30; i < N; i++) {
    const a = (i / N) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a)
    fall(HALO.x + c * (HALO.R - 0.15), HALO.y - 1.2, HALO.z + sn * (HALO.R - 0.15), c, sn, HALO.y - 1.2 - LAKE_W, ((2 * Math.PI * HALO.R) / N) * 0.5, 0.5, true, 0.35)
  }
  const curtain = new THREE.Mesh(
    mergeGeometries(curtains)!,
    new THREE.ShaderMaterial({
      uniforms: litUniforms(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        ${AWAY_GLSL}
        attribute float aDown;
        varying vec2 vUv;
        varying float vDown;
        varying vec3 vPos;
        void main() {
          vUv = uv;
          vDown = aDown;
          vec4 w = modelMatrix * vec4(position, 1.0);
          if (away(w.xz)) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
          vPos = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${LIT_GLSL}
        varying vec2 vUv;
        varying float vDown;
        varying vec3 vPos;
        float sN(vec2 p) { return texture2D(uNoise, p / 48.0).r; }
        float lN(vec2 p) { return texture2D(uNoise, p / 96.0).g; }
        // how much water hangs here: ropes the lip puts there, surges coming down them, fine threads
        float field(float u, float fl, float down) {
          float ropes = sN(vec2(u * 7.0, down * 1.6 + 3.0)) * 0.65 + sN(vec2(u * 17.0 + 9.0, down * 3.0 + fl * 0.02)) * 0.35;
          float surge = sN(vec2(u * 3.0 + 11.0, fl * 0.45));
          float threads = lN(vec2(u * 46.0, fl * 1.3)) * 0.6 + lN(vec2(u * 110.0 + 5.0, fl * 3.1)) * 0.4;
          return ropes * 0.6 + surge * 0.4 + (threads - 0.5) * 0.34 * mix(0.45, 1.0, down);
        }
        void main() {
          float u = vUv.x, down = clamp(vDown, 0.0, 1.0), fl = vUv.y * 4.0 - uNow * 2.2, e = 0.014;
          float h = field(u, fl, down), slope = field(u + e, fl, down) - field(u - e, fl, down);
          float thr = mix(0.3, 0.56, smoothstep(0.02, 0.9, down));
          float body = smoothstep(thr - 0.09, thr + 0.09, h);
          float glass = 1.0 - smoothstep(0.0, 0.08, down);
          float ragged = sN(vec2(fl * 0.6, 5.0));
          float edge = smoothstep(0.0, 0.05 + 0.24 * ragged * (1.0 - glass), u) * smoothstep(1.0, 0.95 - 0.24 * (1.0 - ragged) * (1.0 - glass), u);
          float alpha = mix(body * (0.7 + 0.3 * smoothstep(thr, thr + 0.25, h)), 0.5 + 0.4 * body, glass) * edge;
          alpha *= 1.0 - smoothstep(0.55, 1.0, down); // (into the mist, and the clouds)
          // lit as something round: the side of each rope toward the sun pale and warm, the far side the sky's violet
          float light = clamp(0.5 - slope * 3.5 + (h - thr) * 0.9, 0.0, 1.0);
          vec3 col = mix(uSkyCol * 0.9, uSunTint * 3.0 + uSkyCol * 0.3, light);
          col = mix(col, uSkyCol * 1.4 + vec3(0.1, 0.3, 0.3), glass * 0.5);
          col = air(col, vPos, uSun);
          gl_FragColor = vec4(col * alpha, alpha);
        }`,
    }),
  )
  curtain.renderOrder = 6
  curtain.frustumCulled = false
  falls.add(curtain)

  // drops thrown clear of the main fall, each on its own path, drawn as a short streak along it
  const DROPS = 500, seeds = new Float32Array(DROPS * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = r()
  const quad = new THREE.PlaneGeometry(1, 1)
  const dg = new THREE.InstancedBufferGeometry()
  dg.setAttribute('position', quad.getAttribute('position'))
  dg.setIndex(quad.getIndex())
  dg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
  dg.instanceCount = DROPS
  const drops = new THREE.Mesh(
    dg,
    new THREE.ShaderMaterial({
      uniforms: { ...litUniforms(), uLip: { value: new THREE.Vector3(STREAM.x1, W, STREAM.z1) }, uDir: { value: new THREE.Vector2(fdx, fdz) } },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        uniform float uNow;
        uniform vec3 uLip, uSkyCol, uSunTint;
        uniform vec2 uDir;
        attribute vec4 aSeed;
        varying vec2 vQ;
        varying float vA;
        void main() {
          float T = 3.4, tt = fract(aSeed.x + uNow / T) * T;
          float lat = aSeed.y * 2.0 - 1.0;
          lat = sign(lat) * pow(abs(lat), 0.7);
          vec2 sv = vec2(-uDir.y, uDir.x);
          float vOut = 2.2 * (0.6 + 1.0 * aSeed.z), vLat = lat * 0.7, vy0 = aSeed.w * 1.4;
          vec3 vel = vec3(uDir.x * vOut + sv.x * vLat, -(vy0 + 9.8 * tt), uDir.y * vOut + sv.y * vLat);
          vec3 c = uLip + vec3(sv.x, 0.0, sv.y) * lat * 1.4 + vec3(vel.x, 0.0, vel.z) * tt + vec3(0.0, -(vy0 * tt + 4.9 * tt * tt), 0.0);
          vec3 wc = (modelMatrix * vec4(c, 1.0)).xyz;
          float sp = length(vel), dist = length(wc);
          vec3 axis = vel / sp, right = normalize(cross(axis, -wc));
          float len = 0.3 + sp * 0.05, wid = max(0.06 + 0.08 * aSeed.w, dist * 0.0012);
          vec3 w = wc + axis * position.y * len + right * position.x * wid;
          vA = smoothstep(0.05, 0.3, tt) * (1.0 - smoothstep(1.8, 3.2, tt)) * (0.35 + 0.5 * aSeed.z) * min(1.0, (0.06 + 0.08 * aSeed.w) / wid * 1.6);
          vQ = position.xy * 2.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSkyCol, uSunTint;
        varying vec2 vQ;
        varying float vA;
        void main() {
          float a = exp(-vQ.x * vQ.x * 3.0) * (1.0 - vQ.y * vQ.y) * vA;
          gl_FragColor = vec4((uSunTint * 2.2 + uSkyCol * 0.5) * a, a);
        }`,
    }),
  )
  drops.renderOrder = 7
  drops.frustumCulled = false
  falls.add(drops)

  // ---- the mirror: from under the water, of what stands round it (layer REFLECT), at a third of the screen's size;
  // for whichever water's near and in view (the pond and the lake are half a kilometre apart: never both)
  const mirror = new THREE.PerspectiveCamera()
  mirror.layers.set(REFLECT)
  const BODIES = [
    { u: uniforms, sphere: new THREE.Sphere(new THREE.Vector3(), POND.r + sl), centre: new THREE.Vector3((POND.x + STREAM.x1) / 2, W, (POND.z + STREAM.z1) / 2), reach: 220 },
    { u: lakeU, sphere: new THREE.Sphere(new THREE.Vector3(), 125), centre: new THREE.Vector3(LAKE.x, LAKE_W, LAKE.z), reach: 330 },
  ]
  const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _t = new THREE.Vector3(), _size = new THREE.Vector2(), _clear = new THREE.Color()
  /** Before the frame: the mirror, if water's in view (camWorld: the eye; view: the camera's frustum, camera-relative). */
  const reflect = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, camWorld: THREE.Vector3, view: THREE.Frustum) => {
    let body: (typeof BODIES)[number] | null = null
    for (const b of BODIES) {
      b.u.uMirror.value = 0
      b.sphere.center.copy(b.centre).sub(camWorld)
      if (!body && b.sphere.center.length() < b.reach && view.intersectsSphere(b.sphere)) body = b
    }
    if (!body) return false
    body.u.uMirror.value = 1
    renderer.getDrawingBufferSize(_size)
    const w = Math.max(64, Math.round(_size.x * 0.35)), h = Math.max(64, Math.round(_size.y * 0.35))
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h)
    mirror.fov = camera.fov
    mirror.aspect = camera.aspect
    mirror.near = 0.1
    mirror.far = 6000
    mirror.updateProjectionMatrix()
    const lift = body.u.uLevel.value - camWorld.y
    _f.set(0, 0, -1).applyQuaternion(camera.quaternion)
    _u.set(0, 1, 0).applyQuaternion(camera.quaternion)
    mirror.position.set(0, 2 * lift, 0)
    mirror.up.set(_u.x, -_u.y, _u.z)
    mirror.lookAt(_t.set(_f.x, 2 * lift - _f.y, _f.z))
    mirror.updateMatrixWorld()
    const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha()
    renderer.getClearColor(_clear)
    renderer.setRenderTarget(rt)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(scene, mirror)
    renderer.setRenderTarget(target)
    renderer.setClearColor(_clear, alpha)
    uReflMat.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse)
    return true
  }

  // ---- ripples: a ring where something meets the water (the lake's or the pond's, by where)
  let slot = 0
  const ripple = (x: number, z: number, strength: number, now: number) => {
    ;(inIsle(LAKE, x, z) ? lakeU : uniforms).uRip.value[slot].set(x, z, now, strength)
    slot = (slot + 1) % RIPS
  }

  // ---- fish: the pond's koi, the lake's (bigger, blue and gold and silver); each wanders to a place and on to the
  // next, shies from you, now and then rises
  const school = (u: typeof uniforms, cx: number, cz: number, r: number, level: number, seed: number, big: number) => {
    const fr = rng(seed)
    const fish = Array.from({ length: FISH }, (_, i) => {
      const a = fr() * Math.PI * 2, d = Math.sqrt(fr()) * r * 0.7
      return { x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, h: fr() * 6.28, v: 0.4, tx: 0, tz: 0, t: 0, size: (0.75 + fr() * 0.45 + (i === 0 ? 0.35 : 0)) * (1 + big) }
    })
    let riseT = 3
    const hidden = new Uint8Array(FISH) // (one out of the water: isles.ts draws it)
    const swim = (dt: number, now: number, you: THREE.Vector3) => {
      for (let i = 0; i < FISH; i++) {
        const f = fish[i]
        if ((f.t -= dt) <= 0 || Math.hypot(f.tx - f.x, f.tz - f.z) < 0.6) {
          const a = fr() * Math.PI * 2, d = Math.sqrt(fr()) * (r - 2.2)
          f.tx = cx + Math.cos(a) * d
          f.tz = cz + Math.sin(a) * d
          f.t = 4 + fr() * 6
        }
        // (away from you, quick, if you're near and in the water or over it)
        const yd = Math.hypot(f.x - you.x, f.z - you.z), scared = yd < 3.2 + big * 2 && you.y < level + 2.5
        const want = scared ? Math.atan2(f.z - you.z, f.x - you.x) : Math.atan2(f.tz - f.z, f.tx - f.x)
        const turn = Math.atan2(Math.sin(want - f.h), Math.cos(want - f.h))
        f.h += THREE.MathUtils.clamp(turn, -2.2 * dt, 2.2 * dt) * (scared ? 2 : 1)
        f.v += ((scared ? 1.8 : 0.35 + 0.25 * Math.sin(now * 0.7 + i)) * (1 + big) - f.v) * Math.min(1, dt * 2)
        f.x += Math.cos(f.h) * f.v * dt
        f.z += Math.sin(f.h) * f.v * dt
        // (kept off the shallows)
        const ox = f.x - cx, oz = f.z - cz, od = Math.hypot(ox, oz), lim = r - 1.6
        if (od > lim) (f.x = cx + (ox / od) * lim), (f.z = cz + (oz / od) * lim)
        u.uFish.value[i].set(f.x, f.z, f.h, hidden[i] ? 0 : f.size)
      }
      if ((riseT -= dt) < 0) {
        const f = fish[Math.floor(fr() * FISH)]
        ripple(f.x + Math.cos(f.h) * 0.3, f.z + Math.sin(f.h) * 0.3, 0.45 * (1 + big), now)
        riseT = 2.5 + fr() * 5
      }
    }
    return { fish, hidden, swim }
  }
  const koi = school(uniforms, POND.x, POND.z, POND.r, W, 808, 0), lakeFish = school(lakeU, HUB_FISH.x, HUB_FISH.z, 70, LAKE_W, 809, 0.7)
  const swim = (dt: number, now: number, you: THREE.Vector3) => (koi.swim(dt, now, you), lakeFish.swim(dt, now, you))
  return { pond, lake, falls, reflect, ripple, swim, level: W, fish: koi.fish, hidden: koi.hidden }
}
