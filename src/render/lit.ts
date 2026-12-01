import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { LAMP_GLSL, lampUniforms } from './lamps'
import { SHADOW_GLSL, shadowUniforms } from './shadows'
import { AIR_GLSL, K, airUniforms } from '../city/air'

// Base surfaces: vertex-coloured, lit by the lamps (light decals), by the sun if they're outside (through its shadows),
// by the sunlit ground's glow on anything facing sideways or down, and a little ambient. One program for every wall,
// floor and crate in the base: two materials share it (inside: no sun).

export const baseLight = {
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunI: { value: 1 },
  uUp: { value: new THREE.Vector3(0, 1, 0) }, // the base's up (world)
}
const REGOLITH = 0.14 // the ground's albedo, for the light it throws back up

// Surface types (the Builder's `surf`), drawn by the town's program in the shader as Small Magic draws its stone and
// timber: no textures, no extra geometry.
export const SURF = { plain: 0, facade: 1, dirt: 2, roadNS: 3, roadEW: 4 }
// The houses under the dome are built of pieces (Builder.piece), each painted as what it's made of. Ported from Small
// Magic v2.2.1 (src/ruin.js): MIT, Copyright (c) 2026 Patch, see LICENSES/small-magic.txt.
export const LOOK = { stone: 5, timber: 6, plaster: 7, tile: 8, boards: 9, brick: 10, paving: 11, glass: 12, bark: 13, ivy: 14 }

// `town`: the old town's program (one more, shared by everything it builds): surface types, and the light the sunlit
// streets and walls throw into each other's shade (`bounce`, a fraction of the sun's).
export function litMaterial(detail: THREE.Texture, outside: boolean, ambient: THREE.Color, town = false, bounce = 0) {
  return new THREE.ShaderMaterial({
    defines: town ? { TOWN: 1 } : {},
    uniforms: {
      ...lampUniforms,
      ...baseLight,
      ...shadowUniforms,
      uDetail: { value: detail },
      uSunVis: { value: outside ? 1 : 0 },
      uAmb: { value: ambient },
      uBounce: { value: bounce },
      ...(town ? airUniforms : {}),
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      attribute vec3 color;
      varying vec3 vPos, vN, vCol, vObj, vObjN;
      #ifdef TOWN
      attribute float surf;
      attribute vec3 aLocal, aLN; // a piece's: where in it (m, from its middle), its face's normal
      attribute vec4 aBox; // its half size, and its own seed
      varying float vSurf;
      varying vec3 vAx, vAz; // the object's x and z axes, in the world
      varying vec3 vLocal, vLN;
      varying vec4 vBox;
      #endif
      void main() {
        vec4 lp = vec4(position, 1.0);
        vec3 ln = normal;
        #ifdef USE_INSTANCING
        lp = instanceMatrix * lp; // rovers, people: one draw for the lot
        ln = mat3(instanceMatrix) * ln;
        #endif
        vec4 w = modelMatrix * lp;
        vPos = w.xyz;
        vN = mat3(modelMatrix) * ln;
        vCol = color;
        vObj = position;
        vObjN = normal;
        #ifdef TOWN
        vSurf = surf;
        vLocal = aLocal;
        vLN = aLN;
        vBox = aBox;
        vAx = mat3(modelMatrix) * vec3(1.0, 0.0, 0.0);
        vAz = mat3(modelMatrix) * vec3(0.0, 0.0, 1.0);
        #endif
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      uniform sampler2D uDetail;
      uniform vec3 uSun, uAmb, uUp;
      uniform float uSunI, uSunVis, uBounce;
      varying vec3 vPos, vN, vCol, vObj, vObjN;
      #ifdef TOWN
      varying float vSurf;
      varying vec3 vAx, vAz;
      varying vec3 vLocal, vLN;
      varying vec4 vBox;
      ${AIR_GLSL}
      float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      #endif
      ${LAMP_GLSL}
      ${SHADOW_GLSL}
      void main() {
        vec3 n = dot(vN, vN) > 1e-8 ? normalize(vN) : vec3(0.0, 1.0, 0.0);
        if (!gl_FrontFacing) n = -n;
        vec3 ng = n; // the face's own normal, before any relief drawn on it
        // grain, projected three ways in the object's own metres
        float g = 0.5;
        #ifdef TOWN
        if (vSurf < ${(LOOK.stone - 0.5).toFixed(1)}) // (a house's pieces draw their own)
        #endif
        {
          vec3 w = abs(vObjN);
          w /= max(w.x + w.y + w.z, 1e-4);
          g = texture2D(uDetail, vObj.yz / 1.9).b * w.x + texture2D(uDetail, vObj.xz / 1.9).b * w.y + texture2D(uDetail, vObj.xy / 1.9).b * w.z;
        }
        vec3 alb = vCol * (0.8 + 0.4 * g);
        float ls = 0.35, spec = 0.04; // how much of the regolith's Lommel-Seeliger; how glossy
        #ifdef TOWN
        int surf = int(vSurf + 0.5);
        float dist = length(vPos);
        float grey = 1.0, glassK = 0.0, under = underDome(vPos);
        vec3 glassCol = vec3(0.0), domeCol = vec3(0.0);
        if (surf >= ${LOOK.stone}) {
          // a piece of a house, painted as what it's made of: each its own shade, worn darker along its edges
          vec3 nl = abs(vLN), hb = vBox.xyz;
          vec3 seed = fract(sin(vec3(vBox.w * 12.9898, vBox.w * 78.233, vBox.w * 37.719)) * 43758.5453);
          vec2 uv = nl.x > 0.5 ? vLocal.zy : nl.y > 0.5 ? vLocal.xz : vLocal.xy;
          vec3 pE = hb - abs(vLocal);
          float pEdge = max(min(pE.x, pE.y), min(max(pE.x, pE.y), pE.z));
          vec3 pLong = hb.x >= hb.y && hb.x >= hb.z ? vec3(1.0, 0.0, 0.0) : hb.y >= hb.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
          float along = dot(vLocal, pLong), across = dot(vLocal, max(vec3(1.0) - pLong - vec3(greaterThan(nl, vec3(0.5))), 0.0));
          vec3 tint = vCol;
          alb = tint * (0.9 + 0.2 * seed.y);
          float fwd = max(fwidth(uv.x), fwidth(uv.y));
          // the foot of a wall is damp, and green
          float damp = 1.0 - smoothstep(0.0, 0.8, vObj.y - domeGround(vObj.xz) + (aNoise(vObj.xz * 1.7 + vObj.y) - 0.5) * 0.5);
          if (surf == ${LOOK.stone} || surf == ${LOOK.ivy}) {
            // coursed stone: blocks a hand's breadth high, each its own shade, mortar between; flags on top
            vec2 sc = nl.y > 0.5 ? uv / 0.8 : vec2(along, vLocal.y + 7.0) / vec2(0.62, 0.3);
            float row = floor(sc.y);
            sc.x += 0.5 * mod(row, 2.0) + 0.3 * pHash(vec2(row, seed.x * 9.0));
            vec2 sf = fract(sc), sid = floor(sc);
            alb = tint * (0.78 + 0.32 * pHash(sid + seed.xy * 31.0)) * (0.9 + 0.2 * smoothstep(0.35, 0.65, aNoise(uv * 3.0 + sid * 1.7)));
            float joint = min(min(sf.x, 1.0 - sf.x) * 0.62, min(sf.y, 1.0 - sf.y) * 0.3);
            alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.02 + fwd, joint)) * (1.0 - smoothstep(0.02, 0.05, fwd));
            alb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.04, pEdge));
            float moss = smoothstep(0.55, 0.9, n.y) * smoothstep(0.42, 0.7, aNoise(vObj.xz * 1.6 + seed.z * 5.0));
            alb = mix(alb, mix(uG4, uG2, aNoise(vObj.xz * 3.0)) * 0.8, moss * 0.6);
            alb = mix(alb * (1.0 - 0.28 * damp), mix(uG4, uG2, 0.4) * 0.45, damp * smoothstep(0.35, 0.7, aNoise(vObj.xz * 2.3 + vObj.y + 9.0)) * 0.35);
            if (surf == ${LOOK.ivy} && vLN.z > 0.5) {
              // ivy over the face the piece's +z looks out of (the dome's wall, inside): thick from the ground up, ragged
              // at its top, leaves each their own green with the dark between
              float top = hb.y * 2.0 - 0.35 + (aNoise(vec2(vLocal.x * 0.35, 3.0)) - 0.5) * 1.6;
              vec2 lp = vLocal.xy * 6.0;
              float lf = aNoise(lp) * 0.6 + aNoise(lp * 2.1 + 5.0) * 0.4;
              float cover = (1.0 - smoothstep(top - 0.4, top, vLocal.y + hb.y)) * smoothstep(0.3, 0.42, lf + 0.15);
              alb = mix(alb, mix(uG4 * 0.42, mix(uG4, uG2, 0.5) * 0.85, smoothstep(0.45, 0.8, lf)) * (0.85 + 0.3 * pHash(floor(lp))), cover);
            }
          } else if (surf == ${LOOK.timber}) {
            // timber: its grain runs along it, dark in the furrow and pale beside it; darker at its edges
            float aa = 1.0 - smoothstep(0.3, 1.2, fwidth(across * 75.0));
            float g = sin(across * 75.0 + sin(along * 5.0 + seed.x * 20.0) * 1.6 + seed.z * 30.0), furrow = smoothstep(0.7, 0.95, g) * aa;
            alb = mix(alb, tint * 0.5, furrow * 0.7) + tint * 0.2 * smoothstep(0.3, 0.7, g) * (1.0 - furrow) * aa + tint * 0.1 * (1.0 - aa);
            alb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.025 + fwd, pEdge));
            grey = 0.0;
          } else if (surf == ${LOOK.plaster}) {
            // plaster: limewash, laid on in broad strokes, a little stained toward the foot of each panel
            alb *= 0.92 + 0.1 * smoothstep(0.3, 0.7, aNoise(uv * 1.7 + seed.xy * 30.0));
            alb *= 0.9 + 0.1 * smoothstep(-0.9, 0.6, vLocal.y / max(hb.y, 0.01));
            alb *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.03 + fwd, pEdge));
            alb = mix(alb, alb * vec3(0.78, 0.8, 0.7), damp * 0.7);
            grey = 0.8;
          } else if (surf == ${LOOK.tile}) {
            // tiles: in rows down the slope (the piece's +z), each row half a tile along from the last; every tile its
            // own shade, its foot rounded and in the shadow of the row above
            if (nl.y > 0.5 && hb.z > 0.3) {
              float row = (vLocal.z + hb.z) / 0.3404, id = floor(row), fr = fract(row), cc = vLocal.x / 0.27 + 0.5 * mod(id, 2.0) + seed.x, fc = fract(cc);
              float aa = 1.0 - smoothstep(0.25, 0.8, fwidth(row));
              alb = tint * mix(1.0, 0.78 + 0.42 * pHash(vec2(id + seed.y * 40.0, floor(cc))), aa);
              alb *= 1.0 - 0.5 * smoothstep(0.76, 0.9, fr + 0.17 * pow(abs(fc - 0.5) * 2.0, 2.0)) * aa;
              alb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.06, min(fc, 1.0 - fc))) * (1.0 - smoothstep(0.7, 0.9, fr)) * aa;
              alb *= 1.0 + 0.16 * smoothstep(0.3, 0.0, fr) * aa;
              alb *= 1.0 - 0.12 * aa * (1.0 - aa); // (and between, the average)
            } else alb *= 0.8;
            grey = 0.0;
          } else if (surf == ${LOOK.boards}) {
            // boards: planks side by side along its length, a dark line between them
            float pl = across / 0.2 + seed.x * 3.0, fp = fract(pl);
            alb *= 0.84 + 0.3 * pHash(vec2(floor(pl), seed.z * 50.0));
            alb *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.07, min(fp, 1.0 - fp))) * (1.0 - smoothstep(0.03, 0.1, fwd));
            alb *= 0.94 + 0.08 * sin(across * 140.0 + sin(along * 4.0) * 2.0) * (1.0 - smoothstep(0.004, 0.012, fwd));
            alb *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.02 + fwd, pEdge));
            grey = 0.0;
          } else if (surf == ${LOOK.brick}) {
            // brick, in bond, with its mortar
            float row = uv.y / 0.1 + 50.0, bx = uv.x / 0.27 + 0.5 * mod(floor(row), 2.0) + 20.0, fy = fract(row), fx2 = fract(bx);
            float mortar = (1.0 - smoothstep(0.06, 0.14, min(fy, 1.0 - fy)) * smoothstep(0.02, 0.06, min(fx2, 1.0 - fx2))) * (1.0 - smoothstep(0.01, 0.03, fwd));
            alb = mix(tint * (0.74 + 0.5 * pHash(vec2(floor(row), floor(bx)))), vec3(0.74, 0.7, 0.62), mortar * 0.85) * (1.0 - 0.25 * damp);
          } else if (surf == ${LOOK.paving}) {
            // flagstones on top, each its own grey and none square with the next; coursed stone down its sides
            vec2 c = nl.y > 0.5 ? vObj.xz / 0.95 : uv / vec2(0.9, 0.42);
            float row = floor(c.y);
            c.x += 0.5 * mod(row, 2.0) + 0.37 * pHash(vec2(row, 3.0));
            vec2 f = fract(c);
            float joint = min(min(f.x, 1.0 - f.x) * (nl.y > 0.5 ? 0.95 : 0.9), min(f.y, 1.0 - f.y) * (nl.y > 0.5 ? 0.95 : 0.42));
            alb = tint * (0.8 + 0.34 * pHash(floor(c) + 7.0)) * (0.94 + 0.1 * smoothstep(0.3, 0.7, aNoise(vObj.xz * 2.1)));
            alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.045 + fwd, joint)) * (1.0 - smoothstep(0.03, 0.08, fwd));
            alb = mix(alb, mix(uG4, uG2, 0.6) * 0.75, (1.0 - smoothstep(0.0, 0.03, joint)) * smoothstep(0.45, 0.6, aNoise(vObj.xz * 0.9 + 5.0)) * 0.8 * step(0.5, nl.y));
          } else if (surf == ${LOOK.glass}) {
            // a window: panes in a painted frame (the piece's colour), the room dim behind, the sky in the glass
            vec2 hw = vec2(nl.x > 0.5 ? hb.z : hb.x, hb.y), e2 = hw - abs(uv);
            float frame = 1.0 - smoothstep(0.065, 0.065 + fwd, min(e2.x, e2.y));
            float bars = 1.0 - smoothstep(0.022, 0.022 + fwd, min(abs(uv.x), abs(uv.y - hw.y * 0.3)));
            glassK = (1.0 - max(frame, bars)) * step(0.5, max(nl.x, nl.z));
            vec3 V0 = normalize(-vPos), rf = reflect(-V0, n);
            float fres = 0.12 + 0.88 * pow(1.0 - abs(dot(n, V0)), 4.0);
            vec3 sky = mix(uHaze * 0.7, uSkyCol * 0.8, clamp(dot(rf, uUp) * 1.6 + 0.2, 0.0, 1.0)) * (0.1 + 0.9 * uDay);
            // The room behind it (interior mapping): a box of a room the window looks into, its walls, floor and ceiling
            // found per pixel where the eye's ray through the glass meets them, so it has depth as you walk by. Its
            // size, colours and picture are the window's own; by day it's lit dimly through the window, by night half
            // of them by a lamp.
            vec3 T = cross(uUp, n);
            T *= inversesqrt(max(dot(T, T), 1e-6));
            float sgn = dot(dFdx(vPos), T) * dFdx(uv.x) + dot(dFdy(vPos), T) * dFdy(uv.x) < 0.0 ? -1.0 : 1.0;
            vec3 rd = vec3(dot(-V0, T) * sgn, dot(-V0, uUp), max(dot(V0, n), 0.03));
            vec3 ro = vec3(uv.x, uv.y, 0.0);
            float Wr = hw.x + 0.8 + 1.4 * seed.x, D = 2.2 + 2.4 * seed.y, Fb = hw.y + 0.8, Ct = hw.y + 0.55;
            vec3 tt = vec3(((rd.x >= 0.0 ? Wr : -Wr) - ro.x) / (rd.x + (rd.x >= 0.0 ? 1e-5 : -1e-5)), ((rd.y >= 0.0 ? Ct : -Fb) - ro.y) / (rd.y + (rd.y >= 0.0 ? 1e-5 : -1e-5)), D / rd.z);
            float t = min(tt.x, min(tt.y, tt.z));
            vec3 h = ro + rd * t;
            vec3 hue3 = clamp(abs(fract(pHash(seed.yz * 3.1) + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            vec3 paint = mix(vec3(0.78, 0.72, 0.62), hue3, 0.28), rc;
            if (t == tt.y) {
              if (rd.y > 0.0) rc = vec3(0.72, 0.7, 0.66) * 0.8; // the ceiling
              else {
                float bd = fract(h.x / 0.16 + 0.5 * floor(h.z / 1.3));
                rc = vec3(0.36, 0.22, 0.12) * (0.8 + 0.35 * pHash(vec2(floor(h.x / 0.16), floor(h.z / 1.3)))) * (0.7 + 0.3 * smoothstep(0.0, 0.08, min(bd, 1.0 - bd)));
              }
            } else {
              rc = paint * (t == tt.z ? 1.0 : 0.82);
              // a panelled dado, darker; and on the back wall a picture
              if (h.y < -Fb + 0.9) rc = mix(paint, vec3(0.3, 0.22, 0.16), 0.55) * (0.85 + 0.15 * step(0.02, abs(h.y + Fb - 0.88)));
              if (t == tt.z) {
                vec2 pc = vec2((seed.x - 0.5) * Wr, 0.25), pq = abs(h.xy - pc);
                if (pq.x < 0.42 && pq.y < 0.3) rc = pq.x < 0.36 && pq.y < 0.24 ? mix(hue3 * 0.6 + 0.15, vec3(0.85, 0.75, 0.5), step(0.0, h.y - pc.y)) : vec3(0.25, 0.17, 0.1);
              }
            }
            // light: the day's through the window (falling off with depth), and a lamp at night in half the rooms
            float sunUp = smoothstep(-0.03, 0.08, dot(uUp, uSun)) * uSunI;
            vec3 dayL = (uSkyCol * 0.13 + uSunTint * 0.22 * sunUp) * (0.06 + 0.94 * uDay) / (1.0 + 0.1 * h.z * h.z);
            vec3 lp = vec3((seed.z - 0.5) * Wr, Ct - 0.45, D * 0.55) - h;
            float on = step(0.45, seed.z) * (1.0 - uDay);
            vec3 lampL = vec3(1.0, 0.62, 0.3) * 1.5 * on / (1.0 + 0.3 * dot(lp, lp));
            vec3 room = rc * (dayL + lampL + 0.003);
            // curtains drawn back to either side, in the window itself
            float cw = hw.x * (0.2 + 0.15 * seed.x), cur = smoothstep(hw.x - cw - fwd, hw.x - cw + fwd, abs(uv.x)) * step(0.3, seed.y);
            vec3 curtain = hue3 * 0.45 + 0.2;
            curtain *= (0.75 + 0.25 * sin(uv.x * 55.0)) * ((uSkyCol * 0.13 + uSunTint * 0.22 * sunUp) * (0.06 + 0.94 * uDay) + vec3(1.0, 0.62, 0.3) * 0.9 * on);
            room = mix(room, curtain, cur);
            glassCol = mix(room, sky, fres * 0.85) + vec3(2.0) * pow(max(dot(rf, uSun), 0.0), 600.0) * uSunI;
          } else if (surf == ${LOOK.bark}) {
            // bark (city/trees.ts): long plates up the trunk, dark furrows between that wander, moss low down and on
            // what faces the sky (after Small Magic's: MIT, LICENSES/small-magic.txt)
            vec2 bp = vec2(atan(vLocal.z, vLocal.x) * 1.6 + aNoise(vec2(vLocal.y * 0.7, seed.x * 9.0)) * 1.2, vLocal.y * 0.32);
            float plate = aNoise(bp * vec2(2.2, 1.0) + seed.xy * 13.0);
            alb = tint * (0.78 + 0.36 * smoothstep(0.3, 0.7, plate));
            alb *= 1.0 - 0.5 * (1.0 - smoothstep(0.04, 0.12, abs(fract(bp.x * 1.3 + 0.3 * plate) - 0.5))) * (1.0 - smoothstep(0.3, 1.0, fwd * 6.0));
            float bm = max(1.0 - smoothstep(0.2, 1.4, vLocal.y), smoothstep(0.55, 0.9, n.y)) * smoothstep(0.35, 0.7, aNoise(vObj.xz * 2.0 + vObj.y * 1.3));
            alb = mix(alb, mix(uG4, uG2, 0.35) * 0.7, bm * 0.65);
            grey = 0.5;
          }
        }
        if (surf >= ${SURF.dirt} && surf <= ${SURF.roadEW}) {
          // regolith: banked dirt, and the streets (graded dirt). The ground's own grain, clods and pebbles in the relief.
          vec2 m = vObj.xz;
          vec4 d1 = texture2D(uDetail, m / 6.25), d2 = texture2D(uDetail, m / 1.25);
          vec2 slope = (d1.rg - 0.5) * 0.55 * (1.0 - smoothstep(60.0, 400.0, dist)) + (d2.rg - 0.5) * 0.6 * (1.0 - smoothstep(6.0, 60.0, dist));
          alb = vCol * (0.84 + 0.32 * d1.b) * (0.9 + 0.2 * d2.b);
          ls = surf == ${SURF.dirt} ? 0.3 : 0.55; // (less on the heaps, or their lumps flatten out under a high sun)
          spec = 0.0;
          if (surf >= ${SURF.roadNS}) {
            // the streets, graded flat and rutted by forty years of rovers: two lanes, each a pair of tracks 2.6 m apart
            // that wander a little, and a third set cutting between. In a rut the dirt's packed smooth and darker, with
            // the tread's bars pressed across it.
            bool ns = surf == ${SURF.roadNS};
            float a = ns ? m.y : m.x, l = mod(ns ? m.x : m.y, ${70}.0) - 35.0;
            float rut = 0.0, bar = 0.0, fa = fwidth(a);
            for (int k = 0; k < 3; k++) {
              float fk = float(k);
              float c = (k == 0 ? -2.2 : k == 1 ? 2.2 : 0.4) + (0.3 + 0.25 * fk) * sin(a * (0.023 + 0.011 * fk) + fk * 2.1);
              for (int s = -1; s <= 1; s += 2) {
                float r = (1.0 - smoothstep(0.17, 0.27, abs(l - c - float(s) * 1.3))) * (k == 2 ? 0.55 : 1.0);
                rut = max(rut, r);
                bar = max(bar, r * smoothstep(0.38, 0.48, abs(fract(a * 4.5 + fk * 0.37) - 0.5)) * (1.0 - smoothstep(0.05, 0.2, fa)));
              }
            }
            slope *= 0.6 * (1.0 - 0.8 * rut);
            slope.y += bar * 0.18 * (ns ? 1.0 : 0.0);
            slope.x += bar * 0.18 * (ns ? 0.0 : 1.0);
            alb *= (1.0 - 0.16 * rut) * (1.0 - 0.03 * bar);
          }
          vec3 tx = vAx - n * dot(vAx, n), tz = vAz - n * dot(vAz, n);
          tx *= inversesqrt(max(dot(tx, tx), 1e-6));
          tz *= inversesqrt(max(dot(tz, tz), 1e-6));
          n = normalize(n - (tx * slope.x + tz * slope.y));
        }
        if (surf == ${SURF.facade} && abs(vObjN.y) < 0.35) {
          // the facade itself: precast panels a storey tall, each cast a shade apart, with dark joints between; regolith
          // kicked up by forty years of boots and wheels, thickest just above the berm and thinning upward
          vec2 ft = abs(vObjN.x) > abs(vObjN.z) ? vec2(vObj.z, vObj.y) : vec2(vObj.x, vObj.y);
          vec2 pc = floor(ft / vec2(6.4, 3.0)), pf = fract(ft / vec2(6.4, 3.0));
          float ph = fract(sin(dot(pc, vec2(41.3, 289.1)) + dot(sign(vObjN), vec3(3.0, 5.0, 7.0))) * 43758.5453);
          alb *= 0.9 + 0.2 * ph;
          vec2 pe = min(pf, 1.0 - pf) * vec2(6.4, 3.0);
          float fw = max(fwidth(ft.x), fwidth(ft.y));
          alb *= 1.0 - 0.4 * (1.0 - smoothstep(0.02, 0.05 + fw, min(pe.x, pe.y)));
          // streaks down from each window's sill, where dust settles and slides
          float sx = fract(ft.x / 3.2);
          alb *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, 0.12, abs(sx - 0.5) - 0.14)) * step(3.0, vObj.y) * (1.0 - fract(ft.y / 3.0)) * (0.6 + 0.4 * g);
          float grime = (1.0 - smoothstep(1.4, 4.5, vObj.y + 0.6 * g)) * 0.7;
          alb = mix(alb, vec3(0.13, 0.12, 0.11), grime);
        }
        // Under the dome, the light's a painter's (city/air.ts): the sun wrapped soft round each form and warm, the sky's
        // blue in all the shade (stone greys it), and some warmth up off the grass. (Wholly under it, that's all there is
        // to work out.)
        if (under > 0.0) {
          float wrap = smoothstep(-0.05, 0.5, dot(n, uSun)) * uSunI * uSunVis * smoothstep(-0.03, 0.08, dot(uUp, uSun));
          if (wrap > 0.0) wrap *= sunShadow(vPos, ng) * cloudShade(vObj.xz);
          vec3 skyc = mix(uSkyCol, vec3(dot(uSkyCol, vec3(0.3333))), 0.6 * grey) * (0.06 + 0.94 * uDay);
          domeCol = alb * (uSunTint * 3.4 * wrap + skyc * (0.7 + 0.5 * (dot(n, uUp) * 0.5 + 0.5)) + vec3(0.07, 0.09, 0.03) * ${K.toFixed(3)} * (1.0 - dot(n, uUp)) * 0.8 * uDay);
          domeCol += lampLight(alb, n, vPos);
          if (under > 0.999) {
            gl_FragColor = vec4(air(mix(domeCol, glassCol, glassK), vPos, uSun), 1.0);
            ${LOGDEPTH_FRAG}
            return;
          }
        }
        #endif
        vec3 V = normalize(-vPos + vec3(0.0, 0.0, 1e-5));
        vec3 H = normalize(uSun + V);
        // the sun, with a little of the terrain's Lommel-Seeliger (dusty surfaces stay bright at grazing light). Relief
        // drawn on a face shades it, but can't shadow itself: it stays within half again of the face's own light, so a
        // face turning from the sun doesn't break up into black specks.
        float m0 = dot(ng, uSun), m1 = dot(n, uSun);
        float mu0 = max(m0, 0.0) * clamp(1.0 + (m1 - m0) / max(abs(m0), 0.12), 0.45, 1.55), mu = max(dot(n, V), 0.0);
        float sun = mix(mu0, min(2.0 * mu0 / (mu0 + mu + 1e-4), 2.0), ls) * uSunI * uSunVis;
        float sh = sun > 0.0 ? sunShadow(vPos, ng) : 1.0;
        sun *= 0.025 + 0.975 * sh; // the shade still gets a little, scattered off everything sunlit round it
        // no sky to light the shade, but the sunlit ground glows: a wall gets half of it, an overhang all of it
        float ground = ${REGOLITH.toFixed(3)} * max(dot(uUp, uSun), 0.0) * 3.4 * uSunI * uSunVis * (0.5 - 0.5 * dot(n, uUp));
        // and among buildings, the sunlit walls and streets light each other's shade: a street's floor sees the walls, a
        // wall sees the street and the wall across it
        float bounce = uBounce * 3.4 * uSunI * uSunVis * smoothstep(-0.02, 0.12, dot(uUp, uSun)) * (0.75 - 0.25 * dot(n, uUp));
        vec3 col = alb * (uAmb + ground + bounce + lampLight(vec3(1.0), n, vPos)) + alb * sun * 3.4 + vec3(spec) * pow(max(dot(n, H), 0.0), 40.0) * sun;
        #ifdef TOWN
        if (surf == ${SURF.facade} && abs(vObjN.y) < 0.35) {
        // windows: small deep-set ports (glass is a radiation leak), one per 3.2 m x 3 m cell in the object's metres,
        // none on the ground floor (the dirt's banked against it); about half lit (people at home)
          vec2 t = abs(vObjN.x) > abs(vObjN.z) ? vec2(vObj.z, vObj.y) : vec2(vObj.x, vObj.y);
          vec2 c = floor(t / vec2(3.2, 3.0)), f = fract(t / vec2(3.2, 3.0));
          float up = step(3.0, vObj.y);
          float win = step(0.33, f.x) * step(f.x, 0.67) * step(0.36, f.y) * step(f.y, 0.72) * up;
          float sill = step(0.3, f.x) * step(f.x, 0.7) * step(0.32, f.y) * step(f.y, 0.36) * up;
          float side = dot(sign(vObjN), vec3(1.0, 3.0, 7.0));
          float h = fract(sin(dot(c, vec2(12.9898, 78.233)) + side * 4.1) * 43758.5453);
          float h2 = fract(h * 91.7), h3 = fract(h * 47.3);
          // inside the frame: a transom; a ceiling light falling off down the room, furniture dark low down, blinds
          // half-drawn in some; the reveal's shadow along the top
          vec2 q = vec2((f.x - 0.33) / 0.34, (f.y - 0.36) / 0.36);
          float bar = step(abs(q.y - 0.62), 0.035);
          float fh = fract(sin(floor(q.x * 5.0) * 7.31 + h * 50.0) * 437.5); // shelves, chairs, a sofa back
          float room = (0.5 + 0.65 * q.y) * (1.0 - 0.6 * step(q.y, 0.08 + 0.22 * fh * step(0.3, fh)));
          room *= mix(1.0, 0.45 + 0.55 * step(0.4, fract(q.y * 9.0)), step(0.78, h3) * step(0.45, q.y));
          vec3 lamp = mix(vec3(1.0, 0.6, 0.28), vec3(0.68, 0.84, 1.0), step(0.82, h2)) * (0.55 + 1.0 * h2);
          // dark glass shows the sun's glint
          vec3 glass = vec3(0.012, 0.016, 0.022) + vec3(2.4, 2.2, 2.0) * pow(max(dot(reflect(-V, n), uSun), 0.0), 400.0) * uSunI * uSunVis * sh;
          vec3 inside = mix(glass, lamp * room, step(0.42, h)) * (0.55 + 0.45 * smoothstep(0.0, 0.16, 1.0 - q.y));
          vec3 near = mix(col, mix(inside, col * 0.45, bar), win);
          near = mix(near, col * 1.3 + 0.003, sill);
          // the opening's reveals (the walls are thick): each side faces its own way, so one's in sun when the other isn't
          vec3 ta = abs(vObjN.x) > abs(vObjN.z) ? vAz : vAx, nr = ta;
          float rv = step(q.x, 0.1);
          if (q.x > 0.9) { nr = -ta; rv = 1.0; }
          else if (rv < 0.5 && q.y > 0.88) { nr = -uUp; rv = 1.0; }
          else if (rv < 0.5 && q.y < 0.07) { nr = uUp; rv = 1.0; }
          vec3 reveal = alb * (uAmb + ground + bounce + max(dot(nr, uSun), 0.0) * step(0.0, m0) * sh * 3.4 * uSunI * uSunVis);
          near = mix(near, reveal, rv * win);
          // far off, a window is smaller than a pixel: fade to the facade's average glow instead of sparkling
          float far = smoothstep(0.25, 0.9, max(fwidth(t.x) / 3.2, fwidth(t.y) / 3.0));
          col = mix(near, col * 0.85 + vec3(1.0, 0.66, 0.36) * 0.1 * up, far);
        }
        col = mix(col, domeCol, under); // (at the dome's edge)
        col = mix(col, glassCol, glassK);
        col = air(col, vPos, uSun);
        #endif
        gl_FragColor = vec4(col, 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
}

// Collects coloured shapes and merges them into one geometry (one draw call per material).
export class Builder {
  private parts: THREE.BufferGeometry[] = []
  surf = SURF.plain // the surface type of what's added next (the town's program draws it)
  private static _m = new THREE.Matrix4()
  private static _q = new THREE.Quaternion()
  private static _s = new THREE.Vector3()
  private static _e = new THREE.Euler()

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos: number[] = [0, 0, 0], rot: number[] = [0, 0, 0], scale: number[] = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    g.deleteAttribute('uv')
    if (g.getAttribute('uv1')) g.deleteAttribute('uv1')
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    Builder._m.compose(new THREE.Vector3(...pos), Builder._q.setFromEuler(Builder._e.set(rot[0], rot[1], rot[2], 'XYZ')), Builder._s.set(scale[0], scale[1], scale[2]))
    g.applyMatrix4(Builder._m)
    const c = new THREE.Color(color)
    const n = g.getAttribute('position').count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(n).fill(this.surf), 1))
    this.parts.push(g)
    return g
  }

  // A piece of a house (the town's program paints it as `look`, a LOOK): `geo` is built round its own middle, `m` puts
  // it in place. Its own measure (where in it each point is, which way each face looks, its half size and a seed) goes
  // with it, so the shader can lay stone courses, tile rows and worn edges on it.
  piece(look: number, color: THREE.ColorRepresentation, geo: THREE.BufferGeometry, m: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo
    if (g.getAttribute('uv')) g.deleteAttribute('uv')
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    g.computeBoundingBox()
    const bb = g.boundingBox!, n = g.getAttribute('position').count
    const hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2
    const box = new Float32Array(n * 4), seed = (Builder.seeds = (Builder.seeds + 1) % 4093) * 0.6180339 + 0.37
    for (let i = 0; i < n; i++) box.set([hx, hy, hz, seed], i * 4)
    g.setAttribute('aLocal', new THREE.BufferAttribute((g.getAttribute('position').array as Float32Array).slice(), 3))
    g.setAttribute('aLN', new THREE.BufferAttribute((g.getAttribute('normal').array as Float32Array).slice(), 3))
    g.setAttribute('aBox', new THREE.BufferAttribute(box, 4))
    g.applyMatrix4(m)
    const c = new THREE.Color(color)
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(n).fill(look), 1))
    this.parts.push(g)
    return g
  }
  private static seeds = 0
  // a box piece: size (x, y, z), its middle at `at`, turned by `yaw` about y and then tilted by `pitch` about its own x
  block(look: number, color: THREE.ColorRepresentation, sx: number, sy: number, sz: number, at: number[], yaw = 0, pitch = 0) {
    Builder._q.setFromEuler(Builder._e.set(pitch, yaw, 0, 'YXZ'))
    Builder._m.compose(Builder._v.set(at[0], at[1], at[2]), Builder._q, Builder._s.set(1, 1, 1))
    return this.piece(look, color, new THREE.BoxGeometry(sx, sy, sz), Builder._m)
  }
  private static _v = new THREE.Vector3()

  // a raw geometry already in place, with its own colours
  addRaw(g: THREE.BufferGeometry) {
    this.parts.push(g)
  }

  box(color: THREE.ColorRepresentation, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    return this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2])
  }

  mesh(material: THREE.Material) {
    if (!this.parts.length) {
      // (nothing was added: an empty mesh, with the attributes the program expects)
      const g = new THREE.BufferGeometry()
      for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['surf', 1]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(0), n))
      return new THREE.Mesh(g, material)
    }
    for (const p of this.parts) if (!p.getAttribute('surf')) p.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(p.getAttribute('position').count), 1))
    // (if any are pieces, all carry a piece's measure: merging wants the same attributes on all)
    if (this.parts.some(p => p.getAttribute('aBox')))
      for (const p of this.parts)
        if (!p.getAttribute('aBox')) {
          const n = p.getAttribute('position').count
          p.setAttribute('aLocal', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
          p.setAttribute('aLN', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
          p.setAttribute('aBox', new THREE.BufferAttribute(new Float32Array(n * 4), 4))
        }
    const g = mergeGeometries(this.parts, false)!
    g.computeBoundingSphere()
    this.parts = []
    return new THREE.Mesh(g, material)
  }

  /** Like mesh(), but one mesh for each `cell` metres square of the plan (by where each part's middle is), each indexed
   *  (corners shared): the camera and each shadow cascade then draw only the cells they see, and each corner is worked
   *  out once, not once for each triangle it's in. For something as big as a town. */
  meshes(material: THREE.Material, cell: number) {
    const group = new THREE.Group()
    const parts = this.parts
    const cells = new Map<string, THREE.BufferGeometry[]>()
    const c = new THREE.Vector3()
    for (const p of parts) {
      if (!p.boundingBox) p.computeBoundingBox()
      p.boundingBox!.getCenter(c)
      const key = `${Math.floor(c.x / cell)},${Math.floor(c.z / cell)}`
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key)!.push(p)
    }
    for (const list of cells.values()) {
      this.parts = list
      const m = this.mesh(material)
      const g = mergeVertices(m.geometry, 1e-5)
      g.computeBoundingSphere()
      m.geometry.dispose()
      m.geometry = g
      group.add(m)
    }
    this.parts = []
    return group
  }
}
