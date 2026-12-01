import * as THREE from 'three'
import { Builder, LOOK, baseLight } from '../render/lit'
import { SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import { LAMP_GLSL, lampUniforms } from '../render/lamps'
import type { Box } from '../base/cistern'
import type { Level } from '../people/walker'
import { AIR_GLSL, K, airUniforms } from './air'
import { DOOR, type HouseInfo, type HouseWindow } from './houses'

// The rooms behind the houses' doors (AGENTS.md "The houses"). Every house under the dome can be gone into: its door
// swings (one instanced draw for all of them), and behind it is a furnished ground floor, built when you come to its
// door (only one at a time, and the last few kept) from the house's own measure: its windows where its windows are.
// What's in it is laid out by its own seed: a kitchen, a bed, a sofa on a rug, a table and chairs, shelves of books,
// pictures, plants, a radio, lamps. The chairs, the pillows and the plants are things you can pick up and throw
// (play.ts); the bed bounces; E works the lights, the radio, the stove, and lets you sleep the day away.
//
// It's lit as a room is: no light of its own but what comes in at its windows and door and what its lamps give.
// The sun falls through each window onto the floor and walls in a patch, cut by the glazing bars, worked out in the
// shader from the windows' rectangles (and dappled by the trees outside: the shadow map is read where the ray leaves
// the window); the sky and the garden glow in through each one, falling off as a window's would; the lamps; and all of
// that bounced round the room (worked out once a frame on the CPU). The corners darken. The same light falls on you
// and on anything you carry in (ROOM_GLSL: suit.ts and the props read it too).

export const ROOM = { t: 0.2, ceil: 2.62, floor: 0.012 } // the walls' thickness, the ceiling's height, the floor's top
const MAX_WIN = 12
const MAX_RL = 4

// Surface types (the Builder's `look`), drawn in homeMaterial's shader: no textures.
export const S = { paint: 0, paper: 1, floor: 2, wood: 3, fabric: 4, rug: 5, tile: 6, metal: 7, glow: 8, pane: 9, art: 10, books: 11, glaze: 12, leaf: 13, shade: 14, ceil: 15, cabinet: 16, brass: 17, stone: 18, dial: 19, burner: 20, ball: 21 }

export const roomUniforms = {
  uRoomOn: { value: 0 },
  uRoomInv: { value: new THREE.Matrix4() }, // camera-relative world to the room's frame (x along its front, y up from its floor, z back)
  uRoomM: { value: new THREE.Matrix4() }, // and back
  uRoomHalf: { value: new THREE.Vector3(4, ROOM.ceil, 4) },
  uWinA: { value: Array.from({ length: MAX_WIN }, () => new THREE.Vector4()) }, // an opening's middle (room frame), its wall
  uWinB: { value: Array.from({ length: MAX_WIN }, () => new THREE.Vector4()) }, // its half width and height; 1 for the door; how open
  uWinN: { value: 0 },
  uRLamp: { value: Array.from({ length: MAX_RL }, () => new THREE.Vector4()) }, // a lamp: where (room frame), how bright
  uRLampCol: { value: new THREE.Color(1.0, 0.7, 0.42) },
  uRSun: { value: new THREE.Vector3(0, 1, 0) }, // the sun, in the room's frame
  uRSunCol: { value: new THREE.Color() }, // its light (none when it's down)
  uRSky: { value: new THREE.Color() }, // what an opening lets in: the sky and the garden, as seen through it
  uRAmb: { value: new THREE.Color() }, // all of it, bounced round the room
  uRYou: { value: new THREE.Vector4(0, -9, 0, 0) }, // where you stand (room frame), for the shade at your feet
}

// The room's light, for any shader that also has AIR_GLSL and SHADOW_GLSL (the shared pieces it reads).
export const ROOM_GLSL = /* glsl */ `
  uniform float uRoomOn, uWinN;
  uniform mat4 uRoomInv, uRoomM;
  uniform vec3 uRoomHalf, uRSun, uRSunCol, uRSky, uRAmb, uRLampCol;
  uniform vec4 uWinA[${MAX_WIN}], uWinB[${MAX_WIN}], uRLamp[${MAX_RL}], uRYou;
  // 1 if a camera-relative point is in the room (its walls and the door's reveal included), else 0
  float roomIn(vec3 p) {
    if (uRoomOn < 0.5) return 0.0;
    vec3 l = (uRoomInv * vec4(p, 1.0)).xyz;
    vec3 e = vec3(uRoomHalf.x + 0.32 - abs(l.x), min(l.y + 0.3, uRoomHalf.y + 0.3 - l.y), uRoomHalf.z + 0.32 - abs(l.z));
    return step(0.0, min(e.x, min(e.y, e.z)));
  }
  vec3 wallOut(float w) { return w < 0.5 ? vec3(0.0, 0.0, -1.0) : w < 1.5 ? vec3(0.0, 0.0, 1.0) : w < 2.5 ? vec3(-1.0, 0.0, 0.0) : vec3(1.0, 0.0, 0.0); }
  // the corners of the room darken (and the floor round your feet)
  float roomAO(vec3 l) {
    vec3 h = uRoomHalf;
    float ex = smoothstep(0.0, 0.55, h.x - abs(l.x)), ez = smoothstep(0.0, 0.55, h.z - abs(l.z));
    float ef = smoothstep(0.0, 0.45, l.y), ec = smoothstep(0.0, 0.4, h.y - l.y);
    float o = 1.0 - 0.3 * ((1.0 - ex) + (1.0 - ez)) * (1.0 - ef) - 0.2 * (1.0 - ex) * (1.0 - ez) - 0.12 * ((1.0 - ex) + (1.0 - ez)) * (1.0 - ec);
    o *= 1.0 - 0.45 * uRYou.w * (1.0 - smoothstep(0.12, 0.6, length(l.xz - uRYou.xz))) * (1.0 - smoothstep(0.02, 0.2, l.y - uRYou.y));
    return clamp(o, 0.3, 1.0);
  }
  // The light on a point l (room frame), normal n, seen from v (toward the eye, room frame): its albedo, how glossy
  // (0..1), how metal.
  vec3 roomLight(vec3 alb, vec3 l, vec3 n, vec3 v, float gloss, float metal, float ao) {
    vec3 dif = uRAmb * ao, spec = vec3(0.0);
    vec3 R = reflect(-v, n);
    for (int i = 0; i < ${MAX_WIN}; i++) {
      if (float(i) >= uWinN) break;
      vec4 A = uWinA[i], B = uWinB[i];
      float open = B.z > 0.5 ? B.w : 1.0;
      if (open <= 0.001) continue;
      vec3 N = wallOut(A.w), T = abs(N.z) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
      vec3 c = A.xyz;
      float area = 4.0 * B.x * B.y * open;
      // the sky and the garden through it, as from a lit rectangle
      vec3 L = c - l;
      float d2 = max(dot(L, L), 1e-4), d = sqrt(d2);
      vec3 dir = L / d;
      float cw = max(dot(N, dir), 0.0), cr = max(dot(n, dir) * 0.85 + 0.15, 0.0);
      dif += uRSky * area * cw * cr / (3.14159 * d2 + area) * mix(1.0, ao, 0.6);
      // the sun through it: where the ray toward the sun leaves through its wall, and whether that's in the opening
      float sd = dot(uRSun, N), nl = dot(n, uRSun);
      if (sd > 0.03 && nl > 0.0 && uRSunCol.r > 0.0) {
        float t = dot(c - l, N) / sd;
        if (t > 0.0) {
          vec3 q = l + uRSun * t;
          vec2 o = vec2(dot(q - c, T), q.y - c.y);
          float pen = 0.008 + 0.01 * t;
          float hit = (1.0 - smoothstep(B.x - pen, B.x + pen, abs(o.x))) * (1.0 - smoothstep(B.y - pen, B.y + pen, abs(o.y)));
          if (B.z < 0.5) hit *= smoothstep(0.018, 0.018 + pen, abs(o.x)) * smoothstep(0.018, 0.018 + pen, abs(o.y - B.y * 0.3));
          hit *= open;
          if (hit > 0.001) {
            vec3 wq = (uRoomM * vec4(q + N * 0.12, 1.0)).xyz;
            hit *= sunShadow(wq, (uRoomM * vec4(N, 0.0)).xyz) * cloudShade(domeLocal(wq).xz);
            dif += uRSunCol * hit * nl;
            spec += uRSunCol * hit * pow(max(dot(R, uRSun), 0.0), 8.0 + 300.0 * gloss * gloss) * (2.0 + 30.0 * gloss * gloss) * nl;
          }
        }
      }
      // and the opening seen in something glossy
      float rd = dot(R, N);
      if (gloss > 0.05 && rd > 0.02) {
        float t = dot(c - l, N) / rd;
        vec3 q = l + R * t;
        vec2 o = vec2(dot(q - c, T), q.y - c.y);
        float blur = 0.02 + t * (0.5 - 0.45 * gloss) * 0.3;
        spec += uRSky * 1.6 * (1.0 - smoothstep(B.x - blur, B.x + blur, abs(o.x))) * (1.0 - smoothstep(B.y - blur, B.y + blur, abs(o.y))) * open * gloss;
      }
    }
    for (int i = 0; i < ${MAX_RL}; i++) {
      vec4 lp = uRLamp[i];
      if (lp.w <= 0.0) continue;
      vec3 L = lp.xyz - l;
      float d2 = max(dot(L, L), 1e-3);
      vec3 dir = L * inversesqrt(d2);
      float a = lp.w / (d2 + 0.3);
      dif += uRLampCol * a * (max(dot(n, dir), 0.0) * 0.82 + 0.18) * mix(1.0, ao, 0.5);
      spec += uRLampCol * a * pow(max(dot(R, dir), 0.0), 6.0 + 200.0 * gloss * gloss) * (1.0 + 20.0 * gloss * gloss);
    }
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 5.0);
    vec3 f0 = mix(vec3(0.04), alb, metal);
    return alb * (1.0 - metal) * dif + spec * mix(vec3(fres), f0, metal) * (0.3 + 0.7 * gloss);
  }
`

const HOME_VERT = /* glsl */ `
  attribute vec3 color;
  attribute float surf;
  attribute vec3 aLocal, aLN;
  attribute vec4 aBox;
  varying vec3 vPos, vN, vCol, vObj, vObjN, vLocal, vLN;
  varying vec4 vBox;
  varying float vSurf;
  void main() {
    vec4 lp = vec4(position, 1.0);
    vec3 ln = normal;
    #ifdef USE_INSTANCING
    lp = instanceMatrix * lp;
    ln = mat3(instanceMatrix) * ln;
    #endif
    vec4 w = modelMatrix * lp;
    vPos = w.xyz;
    vN = mat3(modelMatrix) * ln;
    vCol = color;
    vObj = position;
    vObjN = normal;
    vLocal = aLocal;
    vLN = aLN;
    vBox = aBox;
    vSurf = surf;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`

const HOME_FRAG = /* glsl */ `
  uniform vec3 uSun, uUp;
  uniform float uSunI, uLampOn, uRadio, uStove;
  varying vec3 vPos, vN, vCol, vObj, vObjN, vLocal, vLN;
  varying vec4 vBox;
  varying float vSurf;
  ${AIR_GLSL}
  ${LAMP_GLSL}
  ${SHADOW_GLSL}
  ${ROOM_GLSL}
  float h1(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
  void main() {
    vec3 n = dot(vN, vN) > 1e-8 ? normalize(vN) : uUp;
    int s = int(vSurf + 0.5);
    vec3 nl = abs(vLN), hb = max(vBox.xyz, vec3(1e-3));
    float seed = vBox.w;
    // on a piece's face, from its middle (m), and the face's half size
    vec2 uv = nl.x > 0.5 ? vLocal.zy : nl.y > 0.5 ? vLocal.xz : vLocal.xy;
    vec2 hw = nl.x > 0.5 ? hb.zy : nl.y > 0.5 ? hb.xz : hb.xy;
    vec3 pE = hb - abs(vLocal);
    float edge = max(min(pE.x, pE.y), min(max(pE.x, pE.y), pE.z));
    float fw = max(fwidth(uv.x), fwidth(uv.y)) + 1e-4;
    vec3 alb = vCol, emit = vec3(0.0);
    float gloss = 0.08, metal = 0.0, wear = 0.0;
    // the shell's own surfaces are laid out in the room's frame (the mesh's)
    vec2 wall = vec2(abs(vObjN.x) > 0.5 ? vObj.z : vObj.x, vObj.y);
    if (s == ${S.paint} || s == ${S.ceil}) {
      alb *= 0.95 + 0.06 * aNoise(wall * 2.3 + vObj.z * 0.7);
      gloss = 0.04;
    } else if (s == ${S.paper}) {
      // wallpaper: stripes, sprigs or a trellis, in two shades of its colour
      float v = floor(h1(seed * 3.1 + 0.3) * 3.0), m = 0.0, fwx = fwidth(wall.x) + fwidth(wall.y) + 1e-4;
      if (v < 0.5) {
        float f = abs(fract(wall.x / 0.16) - 0.5);
        m = smoothstep(0.25 - fwx * 3.0, 0.25 + fwx * 3.0, f) * 0.7 + (1.0 - smoothstep(0.0, 0.03 + fwx * 6.0, abs(f - 0.1))) * 0.4;
      } else if (v < 1.5) {
        vec2 c = wall / vec2(0.2, 0.2);
        c.x += 0.5 * mod(floor(c.y), 2.0);
        vec2 f = fract(c) - 0.5;
        float r = length(f * vec2(1.0, 1.6));
        m = 1.0 - smoothstep(0.12 - fwx * 5.0, 0.12 + fwx * 5.0, r) * (1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.05, abs(f.x + f.y * 0.3))));
      } else {
        vec2 f = fract(vec2(wall.x + wall.y, wall.x - wall.y) / 0.22) - 0.5;
        m = 1.0 - smoothstep(0.0, 0.05 + fwx * 6.0, min(abs(f.x), abs(f.y)));
      }
      alb = mix(alb, alb * vec3(0.8, 0.83, 0.86) + vec3(0.02, 0.02, 0.0), m * (1.0 - smoothstep(0.02, 0.06, fwx)));
      alb *= 0.96 + 0.05 * aNoise(wall * 1.3);
      gloss = 0.05;
    } else if (s == ${S.floor}) {
      // floorboards across the room, each its own shade and length, the grain along them, a dark line between
      vec2 f = vObj.xz;
      float row = floor(f.y / 0.15), fr = fract(f.y / 0.15);
      float a = f.x / (1.4 + 0.8 * h1(row)) + h1(row * 1.7 + 0.3), id = floor(a), fa = fract(a);
      float tone = h2(vec2(row, id));
      alb = vCol * (0.76 + 0.42 * tone);
      float fwf = fwidth(f.y) * 6.0 + 1e-4;
      float grain = sin((f.y + 0.03 * sin(f.x * 2.7 + tone * 30.0)) * 380.0 + tone * 40.0 + aNoise(f * vec2(1.5, 40.0)) * 5.0);
      alb *= 1.0 - 0.1 * smoothstep(0.4, 1.0, grain) * (1.0 - smoothstep(0.004, 0.02, fwf));
      alb *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.03 + fwf, min(fr, 1.0 - fr))) * (1.0 - smoothstep(0.01, 0.06, fwf));
      alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.004 + fwf * 0.4, min(fa, 1.0 - fa) * 1.8)) * (1.0 - smoothstep(0.01, 0.06, fwf));
      gloss = 0.42 + 0.1 * tone;
    } else if (s == ${S.wood} || s == ${S.cabinet}) {
      // wood: the grain along the piece's length, darker at its edges; a cabinet's doors are framed panels
      vec3 lng = hb.x >= hb.y && hb.x >= hb.z ? vec3(1.0, 0.0, 0.0) : hb.y >= hb.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
      float along = dot(vLocal, lng), across = dot(vLocal, max(vec3(1.0) - lng - vec3(greaterThan(nl, vec3(0.5))), 0.0));
      float aa = 1.0 - smoothstep(0.3, 1.2, fwidth(across * 90.0));
      float g = sin(across * 90.0 + sin(along * 4.0 + seed * 20.0) * 2.0 + seed * 30.0);
      alb *= (0.9 + 0.12 * h1(seed)) * (1.0 - 0.14 * smoothstep(0.5, 1.0, g) * aa);
      wear = 0.22;
      gloss = 0.3;
      if (s == ${S.cabinet}) {
        alb = vCol * (0.96 + 0.06 * h1(seed));
        gloss = 0.22;
        if (nl.z > 0.5 && hw.x > 0.12 && hw.y > 0.12) {
          float k = max(1.0, floor(hw.x * 2.0 / 0.5 + 0.5));
          float cx = fract((uv.x + hw.x) / (2.0 * hw.x) * k), cw = hw.x * 2.0 / k;
          vec2 q = vec2(min(cx, 1.0 - cx) * cw, hw.y - abs(uv.y));
          float rim = min(q.x, q.y);
          float groove = 1.0 - smoothstep(0.004, 0.012 + fw, abs(rim - 0.07));
          alb *= 1.0 - 0.35 * groove - 0.18 * (1.0 - smoothstep(0.0, 0.008 + fw, min(cx, 1.0 - cx) * cw));
          alb *= 1.0 + 0.06 * step(0.07, rim);
        }
      }
    } else if (s == ${S.fabric}) {
      // cloth: a fine weave, a sheen at the edges; now and then a plaid
      float wv = sin(uv.x * 700.0) * sin(uv.y * 700.0) * (1.0 - smoothstep(0.0005, 0.002, fw));
      alb *= 0.95 + 0.05 * wv;
      if (h1(seed * 1.7) > 0.7) {
        vec2 c = abs(fract(uv / 0.18) - 0.5);
        alb *= 1.0 - 0.22 * (step(c.x, 0.12) + step(c.y, 0.12)) * (1.0 - smoothstep(0.01, 0.04, fw));
      }
      alb *= 0.9 + 0.1 * aNoise(uv * 7.0 + seed * 9.0); // (creased)
      wear = 0.35;
      gloss = 0.0;
    } else if (s == ${S.rug}) {
      // a rug: a border, a field of small diamonds, a medallion
      vec2 r = abs(uv);
      float e = min(hw.x - r.x, hw.y - r.y);
      vec3 cream = vec3(0.82, 0.72, 0.52), dark = vCol * 0.42;
      float d = r.x / hw.x + r.y / hw.y;
      vec2 g = fract(uv / 0.16) - 0.5;
      float aa = 1.0 - smoothstep(0.01, 0.04, fw);
      alb = mix(vCol, dark, (1.0 - smoothstep(0.18, 0.24, abs(g.x) + abs(g.y))) * 0.5 * aa);
      alb = mix(alb, dark, 1.0 - smoothstep(0.0, 0.02 + fw, abs(d - 0.62) - 0.03));
      alb = mix(alb, cream, 1.0 - smoothstep(0.43, 0.47, d));
      alb = mix(alb, vCol * 0.8, 1.0 - smoothstep(0.26, 0.29, d));
      float band = smoothstep(0.04, 0.05, e) * (1.0 - smoothstep(0.17, 0.18, e));
      alb = mix(alb, cream, band);
      alb = mix(alb, dark, (1.0 - smoothstep(0.0, 0.008 + fw, abs(e - 0.11))) * band * aa);
      alb = mix(alb, dark, 1.0 - smoothstep(0.035, 0.045, e));
      alb *= 0.92 + 0.1 * aNoise(uv * 30.0);
      gloss = 0.0;
    } else if (s == ${S.tile}) {
      vec2 c = (nl.y > 0.5 ? vObj.xz : wall) / 0.12;
      vec2 f = fract(c);
      alb *= 0.93 + 0.1 * h2(floor(c) + seed);
      alb = mix(alb, vec3(0.78, 0.76, 0.7), (1.0 - smoothstep(0.0, 0.06 + fw * 10.0, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)))) * (1.0 - smoothstep(0.01, 0.04, fw)));
      gloss = 0.7;
    } else if (s == ${S.metal} || s == ${S.brass}) {
      alb *= 0.9 + 0.1 * sin(uv.x * 400.0) * (1.0 - smoothstep(0.0005, 0.003, fw));
      metal = 1.0;
      gloss = s == ${S.brass} ? 0.75 : 0.62;
    } else if (s == ${S.glow}) {
      emit = vCol * uLampOn;
      alb = vCol * 0.05;
    } else if (s == ${S.dial}) {
      emit = vCol * (0.15 + 0.85 * uRadio);
      alb = vCol * 0.05;
    } else if (s == ${S.burner}) {
      float ring = abs(fract(length(uv) / 0.045) - 0.5);
      emit = vec3(3.2, 0.7, 0.15) * uStove * (1.0 - smoothstep(0.15, 0.3, ring));
      alb = vec3(0.04);
      gloss = 0.3;
    } else if (s == ${S.pane}) {
      // the view out: the dome's sky over the garden and the woods, bright (a room is darker than outdoors)
      vec3 D = normalize(mat3(uRoomInv) * normalize(vPos));
      vec3 skyc = (0.06 + 0.94 * uDay) * mix(uHaze, uSkyCol * 1.15, smoothstep(0.02, 0.7, D.y));
      vec3 grn = mix(uG4, uG2, 0.55) * (uSunTint * 3.4 * 0.55 * smoothstep(-0.03, 0.08, dot(uUp, uSun)) * uSunI + uSkyCol * 0.5 * (0.06 + 0.94 * uDay)) * 0.5;
      vec3 wood = mix(uG4 * 0.5 * (uSunTint * 1.2 * uDay + uSkyCol * 0.3), uHaze * (0.06 + 0.94 * uDay), 0.45);
      vec3 view = D.y > 0.0 ? mix(wood, skyc, smoothstep(0.0, 0.08, D.y)) : mix(wood, grn, smoothstep(0.0, -0.2, D.y));
      view += uRSunCol * 3.0 * pow(max(dot(D, uRSun), 0.0), 900.0);
      emit = view * 0.95;
      alb = vec3(0.0);
      gloss = 0.0;
    } else if (s == ${S.art}) {
      // a picture: a landscape in a few strokes, a sky, hills, a sun; or flowers, or bands of colour (by its seed)
      if (nl.z > 0.5) {
        vec2 q = uv / hw * 0.5 + 0.5;
        float k = h1(seed * 5.3);
        vec3 c1 = hue(h1(seed * 2.1)) * 0.5 + 0.35, c2 = hue(h1(seed * 3.7)) * 0.45 + 0.25, c3 = hue(h1(seed * 4.9)) * 0.55 + 0.2;
        float br = aNoise(q * vec2(40.0, 12.0) + seed * 7.0);
        if (k < 0.55) {
          vec3 sky = mix(vec3(0.95, 0.8, 0.55), c1 * vec3(0.7, 0.85, 1.2), q.y);
          float hill1 = 0.45 + 0.08 * sin(q.x * 5.0 + seed * 10.0), hill2 = 0.3 + 0.1 * sin(q.x * 3.0 + seed * 4.0 + 1.0);
          alb = sky;
          alb = mix(alb, vec3(1.0, 0.92, 0.7), 1.0 - smoothstep(0.06, 0.075, length((q - vec2(0.3 + 0.4 * h1(seed), 0.72)) * vec2(1.0, hw.y / hw.x))));
          alb = mix(alb, c2 * 0.8, step(q.y, hill1));
          alb = mix(alb, c3 * 0.6, step(q.y, hill2));
        } else if (k < 0.8) {
          alb = mix(c1 * 0.4, c1, q.y);
          for (int i = 0; i < 5; i++) {
            vec2 fc = vec2(0.2 + 0.15 * float(i), 0.45 + 0.25 * h1(seed + float(i)));
            alb = mix(alb, hue(h1(seed * 9.0 + float(i))) * 0.85 + 0.1, 1.0 - smoothstep(0.05, 0.065, length((q - fc) * vec2(1.0, hw.y / hw.x))));
            alb = mix(alb, vec3(0.2, 0.45, 0.2), (1.0 - smoothstep(0.004, 0.01, abs(q.x - fc.x))) * step(q.y, fc.y - 0.05));
          }
        } else {
          alb = mix(c1, c2, smoothstep(0.32, 0.34, q.y));
          alb = mix(alb, c3, smoothstep(0.62, 0.64, q.y));
        }
        alb *= 0.88 + 0.2 * br;
        gloss = 0.15;
      }
    } else if (s == ${S.books}) {
      // books on a shelf: spines of their own widths, colours and heights, gilt bands; dark behind the short ones
      if (nl.z > 0.5) {
        float x = (uv.x + hw.x) / 0.034, id = floor(x + 0.6 * aNoise(vec2(x * 0.3, seed))), f = fract(x);
        float hgt = 0.62 + 0.36 * h1(id + seed * 13.0), y = (uv.y + hw.y) / (2.0 * hw.y);
        vec3 bc = hue(h1(id * 1.31 + seed)) * 0.5 + 0.12;
        bc = mix(bc, vec3(0.45, 0.35, 0.22), step(0.6, h1(id * 7.1)));
        alb = bc * (0.8 + 0.3 * h1(id * 3.3));
        alb = mix(alb, vec3(0.75, 0.6, 0.3), (1.0 - smoothstep(0.0, 0.012, abs(y - hgt * 0.85))) * step(0.5, h1(id * 2.2)));
        alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.08 + fw * 20.0, min(f, 1.0 - f)));
        alb = mix(alb, vec3(0.03, 0.025, 0.02), step(hgt, y));
      } else alb *= 0.7;
      gloss = 0.1;
    } else if (s == ${S.glaze}) {
      alb *= 0.97 + 0.06 * aNoise(uv * 12.0);
      gloss = 0.78;
    } else if (s == ${S.leaf}) {
      vec3 q = vObj * 9.0;
      float lf = aNoise(q.xy + q.z) * 0.6 + aNoise(q.zy * 2.0) * 0.4;
      alb *= 0.65 + 0.6 * lf;
      gloss = 0.18;
    } else if (s == ${S.shade}) {
      alb *= 0.95 + 0.05 * sin(uv.y * 500.0);
      emit = vCol * vec3(1.0, 0.8, 0.55) * 0.9 * uLampOn;
      gloss = 0.0;
    } else if (s == ${S.stone}) {
      vec2 q = nl.y > 0.5 ? vLocal.xz : uv;
      alb *= 0.9 + 0.12 * smoothstep(0.85, 1.0, sin(q.x * 4.0 + aNoise(q * 3.0 + seed) * 6.0));
      gloss = 0.62;
    } else if (s == ${S.ball}) {
      // a beach ball: six panels round its axis, white caps
      vec3 p = normalize(vObj);
      float a = atan(p.z, p.x) / 6.28318 + 0.5;
      alb = hue(floor(a * 6.0) / 6.0 + h1(seed) * 0.0) * 0.75 + 0.15;
      alb = mix(alb, vec3(0.9), step(0.86, abs(p.y)));
      gloss = 0.6;
    }
    // worn and shaded along a piece's edges
    alb *= 1.0 - wear * (1.0 - smoothstep(0.0, 0.01 + fw, edge));

    // the light: the room's if it's in the room, the dome's if it's out under it
    float inR = roomIn(vPos);
    vec3 V = normalize(-vPos + vec3(0.0, 0.0, 1e-5));
    vec3 col = vec3(0.0);
    if (inR < 1.0) {
      float up = smoothstep(-0.03, 0.08, dot(uUp, uSun));
      float wrap = smoothstep(-0.05, 0.5, dot(n, uSun)) * uSunI * up;
      if (wrap > 0.0) wrap *= sunShadow(vPos, n) * cloudShade(domeLocal(vPos).xz);
      vec3 skyc = uSkyCol * (0.06 + 0.94 * uDay);
      vec3 H = normalize(uSun + V);
      vec3 f0 = mix(vec3(0.04), alb, metal);
      col = alb * (1.0 - metal * 0.85) * (uSunTint * 3.4 * wrap + skyc * (0.7 + 0.5 * (dot(n, uUp) * 0.5 + 0.5)) + vec3(0.07, 0.09, 0.03) * ${K.toFixed(3)} * (1.0 - dot(n, uUp)) * 0.8 * uDay);
      col += f0 * uSunTint * 3.4 * wrap * pow(max(dot(n, H), 0.0), 8.0 + 200.0 * gloss * gloss) * (0.5 + 12.0 * gloss * gloss);
      col += lampLight(alb, n, vPos);
    }
    if (inR > 0.0) {
      vec3 l = (uRoomInv * vec4(vPos, 1.0)).xyz;
      mat3 r = mat3(uRoomInv);
      col = mix(col, roomLight(alb, l, normalize(r * n), normalize(r * V), gloss, metal, roomAO(l)), inR);
    }
    col += emit;
    // (in the room with you there's no haze: that's the dome's air, kilometres of it)
    gl_FragColor = vec4(inR > 0.5 && uRYou.w > 0.5 ? col : air(col, vPos, uSun), 1.0);
  }`

export const homeUniforms = { uLampOn: { value: 1 }, uRadio: { value: 0 }, uStove: { value: 0 } }

// The sunbeams: the room's air, lit where the sun comes in at a window. One box inside the walls, drawn from inside
// (its back faces: what's in front of them hides them), added over the room. The eye's ray across it is marched in
// twelve steps (offset per pixel, FXAA smooths it), and at each the same test as the patches': is the way to the sun
// out through an opening? Each opening's beam is dappled as its patch is, by the shadow where it leaves the room.
const SHAFT_VERT = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPos = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`
const SHAFT_FRAG = /* glsl */ `
  uniform float uShaft;
  uniform vec3 uUp;
  varying vec3 vPos;
  ${AIR_GLSL}
  ${SHADOW_GLSL}
  ${ROOM_GLSL}
  // the part of the ray (0..1) whose point, carried along the sun onto a window's plane (o0 + u dO), is in [lo, hi]
  vec2 beamSpan(vec2 o0, vec2 dO, vec2 lo, vec2 hi) {
    vec2 d = vec2(dO.x >= 0.0 ? max(dO.x, 1e-6) : min(dO.x, -1e-6), dO.y >= 0.0 ? max(dO.y, 1e-6) : min(dO.y, -1e-6));
    vec2 u1 = (lo - o0) / d, u2 = (hi - o0) / d, mn = min(u1, u2), mx = max(u1, u2);
    return vec2(max(max(mn.x, mn.y), 0.0), min(min(mx.x, mx.y), 1.0));
  }
  void main() {
    if (uRSunCol.r <= 0.0) discard;
    vec3 e = (uRoomInv * vec4(0.0, 0.0, 0.0, 1.0)).xyz, f = (uRoomInv * vec4(vPos, 1.0)).xyz;
    vec3 d = f - e;
    // (from outside the room, the ray starts where it comes in: the box's near side)
    vec3 lo = vec3(-uRoomHalf.x, 0.0, -uRoomHalf.z), hi = vec3(uRoomHalf.x, uRoomHalf.y, uRoomHalf.z);
    vec3 inv = 1.0 / (d + vec3(equal(d, vec3(0.0))) * 1e-6);
    vec3 t0 = (lo - e) * inv, t1 = (hi - e) * inv;
    float tn = clamp(max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z)), 0.0, 1.0);
    vec3 s = e + d * tn, sd = f - s;
    float L = length(sd);
    if (L < 1e-3) discard;
    // Each window's beam is a prism: the window's panes swept along the sun. Carried back along the sun onto the
    // window's plane, the ray's points move in a straight line, so how much of the ray is in each pane's beam is
    // worked out exactly (no marching, so no noise), its edges softened by the penumbra.
    vec3 v = sd / L;
    float phase = 0.45 + 1.4 * pow(max(dot(v, uRSun), 0.0), 5.0);
    float sum = 0.0;
    for (int k = 0; k < ${MAX_WIN}; k++) {
      if (float(k) >= uWinN) break;
      vec4 A = uWinA[k], B = uWinB[k];
      vec3 N = wallOut(A.w);
      float sn = dot(uRSun, N);
      if (sn < 0.03 || (B.z > 0.5 && B.w < 0.01)) continue;
      vec3 T = abs(N.z) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
      float a0 = dot(A.xyz - s, N), a1 = dot(sd, N);
      vec3 h0 = s + uRSun * (a0 / sn) - A.xyz, dh = sd - uRSun * (a1 / sn);
      vec2 o0 = vec2(dot(h0, T), h0.y), dO = vec2(dot(dh, T), dh.y);
      float len = 0.0, um = 0.0;
      for (int p = 0; p < 4; p++) {
        vec2 lo = -B.xy, hi = B.xy;
        if (B.z > 0.5) { if (p > 0) break; } // a door's opening is one pane
        else {
          float by = B.y * 0.3;
          lo = vec2(p == 0 || p == 2 ? -B.x : 0.018, p < 2 ? -B.y : by + 0.018);
          hi = vec2(p == 0 || p == 2 ? -0.018 : B.x, p < 2 ? by - 0.018 : B.y);
        }
        vec2 g = beamSpan(o0, dO, lo - 0.02, hi + 0.02), c = beamSpan(o0, dO, lo + 0.02, hi - 0.02);
        float l = max(g.y - g.x, 0.0) + max(c.y - c.x, 0.0);
        len += l;
        um += l * (g.x + g.y);
      }
      if (len <= 0.0) continue;
      um /= 2.0 * len;
      // (thicker toward the window: the beam's light is spent as it crosses the room; a little dust drifting in it)
      float t = max((a0 - um * a1) / sn, 0.0);
      vec3 qm = s + sd * um, wq = (uRoomM * vec4(A.xyz + N * 0.15, 1.0)).xyz;
      float motes = 0.7 + 0.6 * aNoise(qm.xz * 1.7 + qm.y * 0.9 + uNow * 0.03);
      sum += 0.5 * len * L * exp(-0.12 * t) * motes * (B.z > 0.5 ? B.w : 1.0) * sunShadow(wq, (uRoomM * vec4(N, 0.0)).xyz) * cloudShade(domeLocal(wq).xz);
    }
    if (sum <= 0.0) discard;
    gl_FragColor = vec4(uRSunCol * uShaft * phase * sum, 1.0);
  }`

function shaftMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shadowUniforms, ...airUniforms, ...roomUniforms, uShaft: { value: 0.07 }, uUp: baseLight.uUp },
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

export function homeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...lampUniforms, ...shadowUniforms, ...airUniforms, ...roomUniforms, ...homeUniforms, uSun: baseLight.uSun, uSunI: baseLight.uSunI, uUp: baseLight.uUp },
    vertexShader: HOME_VERT,
    fragmentShader: HOME_FRAG,
  })
}

// ---- furnishing a room ----

type Rect = { x0: number; z0: number; x1: number; z1: number }
const hit = (a: Rect, b: Rect, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m
export type Spot = { kind: 'light' | 'radio' | 'stove' | 'bed'; x: number; y: number; z: number }
export type Spawn = { kind: string; x: number; y: number; z: number; yaw: number }
// room-frame boxes (x, y, z from the floor), a walkable top (`top`, a bounce), and what's shown
type Built = { alb: THREE.Color; mesh: THREE.Mesh; solid: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }[]; tops: { x0: number; x1: number; z0: number; z1: number; y: number; bounce: number }[]; lamps: THREE.Vector4[]; spots: Spot[]; spawns: Spawn[]; lit: number }

const PAINT = ['#e9dfcc', '#dfe6dc', '#f0e2c8', '#d9e1ea', '#efd9cf', '#e3e6d2', '#f2ead9']
const PAPER = ['#c9d6c0', '#d8c7a8', '#c2cfdc', '#e2c6bd', '#d6d0b8', '#bfd0cd']
const WAINSCOT = ['#5d7d6a', '#7a5f4a', '#4f6b85', '#8a6a4a', '#e8e0cf', '#6d5a7a', '#a05a45']
const FLOOR = ['#8a5a36', '#a06c40', '#6e4a30', '#b07d4f', '#7d5535']
const FABRIC = ['#6e8fae', '#b85c4a', '#5f8a62', '#c79a4a', '#7c6aa0', '#3f5f7a', '#a8794f', '#4c7c7a']
const WOOD = ['#6b4528', '#8a5a34', '#4f3420', '#a2703f', '#5e3d26']
const CUP = ['#5d7d6a', '#e8e0cf', '#4f6b85', '#a05a45', '#efe6d4', '#2f4f5a']

function furnish(h: HouseInfo, idx: number, material: THREE.Material): Built {
  let sd = 9137 + idx * 7919
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647)
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
  const T = ROOM.t, CE = ROOM.ceil, FL = ROOM.floor
  const hx = h.w / 2 - T, hz = h.d / 2 - T
  const b = new Builder()
  const solid: Built['solid'] = [], tops: Built['tops'] = [], lamps: THREE.Vector4[] = [], spots: Spot[] = [], spawns: Spawn[] = []
  const box = (s: number, c: THREE.ColorRepresentation, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    b.block(s, c, Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0), [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2])
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3()
  const put = (s: number, c: THREE.ColorRepresentation, g: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0, sx = 1, sy = 1, sz = 1) =>
    b.piece(s, c, g, _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0)), one.set(sx, sy, sz)))

  // ---- the shell: walls (painted or papered over a panelled dado), the floor, the ceiling and its beams
  const paper = rnd() < 0.6, wallCol = paper ? pick(PAPER) : pick(PAINT), dado = pick(WAINSCOT), floorCol = pick(FLOOR), trim = rnd() < 0.5 ? '#efe9dc' : pick(WOOD)
  box(S.floor, floorCol, -hx, -0.1, -hz, hx, FL, hz)
  box(S.floor, floorCol, h.doorAt - DOOR.half, -0.1, -h.d / 2, h.doorAt + DOOR.half, FL, -hz) // (the threshold)
  box(S.ceil, '#f3eee4', -hx, CE, -hz, hx, CE + 0.1, hz)
  const beams = Math.max(2, Math.round((2 * hx) / 1.5)), beamCol = pick(WOOD)
  for (let i = 0; i < beams; i++) {
    const x = -hx + ((i + 0.5) / beams) * 2 * hx
    box(S.wood, beamCol, x - 0.08, CE - 0.17, -hz, x + 0.08, CE, hz)
  }
  // each wall's openings (along it, from its foot to its head): the door in the front, the windows
  type Open = { a0: number; a1: number; y0: number; y1: number; win?: HouseWindow }
  const opens: Open[][] = [[], [], [], []]
  opens[0].push({ a0: h.doorAt - DOOR.half, a1: h.doorAt + DOOR.half, y0: 0, y1: DOOR.h })
  for (const w of h.wins) opens[w.wall].push({ a0: w.a - w.hw, a1: w.a + w.hw, y0: w.y0, y1: w.y1, win: w })
  // a wall's rectangle (along a0..a1, up y0..y1) as a slab from its inner face out (k: which wall), as `s`
  const DADO = 0.92
  const slab = (k: number, a0: number, a1: number, y0: number, y1: number, s: number, c: THREE.ColorRepresentation, out = T - 0.03, inset = 0) => {
    if (a1 - a0 < 1e-3 || y1 - y0 < 1e-3) return
    if (k === 0) box(s, c, a0, y0, -hz - out, a1, y1, -hz + inset)
    else if (k === 1) box(s, c, a0, y0, hz - inset, a1, y1, hz + out)
    else if (k === 2) box(s, c, -hx - out, y0, a0, -hx + inset, y1, a1)
    else box(s, c, hx - inset, y0, a0, hx + out, y1, a1)
  }
  const band = (k: number, a0: number, a1: number, y0: number, y1: number) => {
    // a wall's piece split at the dado: panelling below, paint or paper above
    if (y0 < DADO) slab(k, a0, a1, y0, Math.min(y1, DADO), S.cabinet, dado)
    if (y1 > DADO) slab(k, a0, a1, Math.max(y0, DADO), y1, paper ? S.paper : S.paint, wallCol)
  }
  for (let k = 0; k < 4; k++) {
    const L = k < 2 ? hx : hz
    const list = opens[k].sort((p, q) => p.a0 - q.a0)
    let at = -L
    for (const o of list) {
      band(k, at, o.a0, 0, CE)
      band(k, o.a0, o.a1, 0, o.y0)
      band(k, o.a0, o.a1, o.y1, CE)
      at = o.a1
    }
    band(k, at, L, 0, CE)
    // skirting, the dado's rail and a cornice: proud of the wall, broken by the openings that come down to them
    let a = -L
    for (const o of list) if (o.y0 < 0.12) (slab(k, a, o.a0, 0, 0.13, S.wood, trim, 0.001, 0.018), (a = o.a1))
    slab(k, a, L, 0, 0.13, S.wood, trim, 0.001, 0.018)
    a = -L
    for (const o of list) if (o.y0 < DADO + 0.05) (slab(k, a, o.a0, DADO - 0.02, DADO + 0.03, S.wood, trim, 0.001, 0.022), (a = o.a1))
    slab(k, a, L, DADO - 0.02, DADO + 0.03, S.wood, trim, 0.001, 0.022)
    slab(k, -L, L, CE - 0.08, CE, S.wood, trim, 0.001, 0.03)
    // the windows from inside: the view (a pane at the glass), glazing bars, a sill board, curtains on a rod
    for (const o of list) {
      if (!o.win) continue
      const w = o.win, mid = (w.y0 + w.y1) / 2, hh = (w.y1 - w.y0) / 2
      slab(k, o.a0, o.a1, w.y0, w.y1, S.pane, '#000', T + 0.0, -T + 0.06)
      const bar = (a0: number, a1: number, y0: number, y1: number) => slab(k, a0, a1, y0, y1, S.wood, '#f2eee6', T - 0.05, -T + 0.09)
      bar(w.a - 0.02, w.a + 0.02, w.y0, w.y1)
      bar(w.a - w.hw, w.a + w.hw, mid + hh * 0.3 - 0.02, mid + hh * 0.3 + 0.02)
      bar(w.a - w.hw, w.a + w.hw, w.y0, w.y0 + 0.05)
      bar(w.a - w.hw, w.a + w.hw, w.y1 - 0.05, w.y1)
      bar(w.a - w.hw, w.a - w.hw + 0.05, w.y0, w.y1)
      bar(w.a + w.hw - 0.05, w.a + w.hw, w.y0, w.y1)
      slab(k, w.a - w.hw - 0.08, w.a + w.hw + 0.08, w.y0 - 0.04, w.y0, S.wood, trim, T - 0.03, 0.09)
      const cc = pick(FABRIC)
      for (const sdn of [-1, 1]) {
        const c0 = w.a + sdn * (w.hw + 0.05), c1 = w.a + sdn * (w.hw + 0.5)
        slab(k, Math.min(c0, c1), Math.max(c0, c1), Math.max(0.15, w.y0 - 0.35), w.y1 + 0.2, S.fabric, cc, -0.04, 0.1)
      }
      slab(k, w.a - w.hw - 0.6, w.a + w.hw + 0.6, w.y1 + 0.2, w.y1 + 0.24, S.brass, '#b08a4a', -0.09, 0.13)
    }
  }
  // the door's reveal through the wall's full thickness, and a trim round it inside
  box(S.wood, trim, h.doorAt - DOOR.half - 0.03, FL, -h.d / 2 - 0.0, h.doorAt - DOOR.half, DOOR.h, -hz)
  box(S.wood, trim, h.doorAt + DOOR.half, FL, -h.d / 2 - 0.0, h.doorAt + DOOR.half + 0.03, DOOR.h, -hz)
  box(S.wood, trim, h.doorAt - DOOR.half, DOOR.h, -h.d / 2, h.doorAt + DOOR.half, DOOR.h + 0.03, -hz)
  box(S.wood, trim, h.doorAt - DOOR.half - 0.09, 0, -hz, h.doorAt - DOOR.half, DOOR.h + 0.09, -hz + 0.025)
  box(S.wood, trim, h.doorAt + DOOR.half, 0, -hz, h.doorAt + DOOR.half + 0.09, DOOR.h + 0.09, -hz + 0.025)
  box(S.wood, trim, h.doorAt - DOOR.half - 0.09, DOOR.h, -hz, h.doorAt + DOOR.half + 0.09, DOOR.h + 0.09, -hz + 0.025)
  // the light switch, by the door
  const swX = h.doorAt + (h.doorAt < hx - 1.2 ? 0.8 : -0.8)
  box(S.glaze, '#f4f1ea', swX - 0.045, 1.2, -hz, swX + 0.045, 1.33, -hz + 0.012)
  box(S.metal, '#c9c2b4', swX - 0.012, 1.25, -hz + 0.01, swX + 0.012, 1.29, -hz + 0.03)
  spots.push({ kind: 'light', x: swX, y: 1.26, z: -hz + 0.05 })

  // ---- the furniture, laid out against the walls and in the middle, clear of the door's swing and the windows
  const tall: Rect[] = [] // what stands higher than a picture's foot
  const taken: Rect[] = [{ x0: h.doorAt - 0.75, x1: h.doorAt + 0.75, z0: -hz, z1: -hz + 1.35 }]
  // where along wall k (0 front, 1 back, 2 left, 3 right) a thing fw wide and fd deep goes: its footprint and turn
  const onWall = (k: number, a: number, fw: number, fd: number) => {
    const r: Rect = k === 0 ? { x0: a - fw / 2, x1: a + fw / 2, z0: -hz, z1: -hz + fd } : k === 1 ? { x0: a - fw / 2, x1: a + fw / 2, z0: hz - fd, z1: hz } : k === 2 ? { x0: -hx, x1: -hx + fd, z0: a - fw / 2, z1: a + fw / 2 } : { x0: hx - fd, x1: hx, z0: a - fw / 2, z1: a + fw / 2 }
    const yaw = [0, Math.PI, Math.PI / 2, -Math.PI / 2][k] // its front (local +z) toward the room
    return { r, yaw, x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }
  }
  const fits = (k: number, a: number, fw: number, fd: number, tall: number) => {
    const L = k < 2 ? hx : hz
    if (a - fw / 2 < -L - 1e-6 || a + fw / 2 > L + 1e-6) return null
    const p = onWall(k, a, fw, fd)
    for (const t of taken) if (hit(p.r, t, 0.12)) return null
    for (const o of opens[k]) if (a + fw / 2 > o.a0 - 0.08 && a - fw / 2 < o.a1 + 0.08 && tall > o.y0 - 0.02) return null
    return p
  }
  // try each wall in turn (the order given, then the rest), along it from a random start; `corner` prefers its ends
  const place = (walls: number[], fw: number, fd: number, tallness: number, corner = false) => {
    const all = [...walls, ...[0, 1, 2, 3].filter(k => !walls.includes(k))]
    for (const k of all) {
      const L = k < 2 ? hx : hz
      const c: { a: number; p: ReturnType<typeof onWall> }[] = []
      for (let a = -L + fw / 2; a <= L - fw / 2 + 1e-6; a += 0.1) {
        const p = fits(k, a, fw, fd, tallness)
        if (p) c.push({ a, p })
      }
      if (!c.length) continue
      if (corner) c.sort((p, q) => Math.abs(q.a) - Math.abs(p.a))
      const ch = corner ? c[Math.floor(rnd() * Math.min(2, c.length))] : c[Math.floor(rnd() * c.length)]
      taken.push(ch.p.r)
      if (tallness > 1.2) tall.push(ch.p.r)
      return { k, a: ch.a, ...ch.p }
    }
    return null
  }
  // a thing's own frame: x across it, z out of its front, from the middle of its footprint on the floor
  const F = (x: number, z: number, yaw: number) => {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const at = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c]
    return {
      box(sf: number, col: THREE.ColorRepresentation, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
        const [px, pz] = at((x0 + x1) / 2, (z0 + z1) / 2)
        b.block(sf, col, Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0), [px, (y0 + y1) / 2, pz], yaw)
      },
      put(sf: number, col: THREE.ColorRepresentation, g: THREE.BufferGeometry, lx: number, y: number, lz: number, sx = 1, sy = 1, sz = 1) {
        const [px, pz] = at(lx, lz)
        put(sf, col, g, px, y, pz, yaw, sx, sy, sz)
      },
      at,
    }
  }
  // a soft shade on the floor under a thing (the floor's own boards, darkened toward the middle)
  const blob = (r: Rect, k = 0.5) => {
    const N = 6, pos: number[] = [], col: number[] = [], m = 0.18
    const fc = new THREE.Color(floorCol)
    const x0 = r.x0 - m, x1 = r.x1 + m, z0 = r.z0 - m, z1 = r.z1 + m
    const shade = (x: number, z: number) => {
      const dx = Math.max(r.x0 - x, x - r.x1, 0), dz = Math.max(r.z0 - z, z - r.z1, 0)
      return 1 - k * (1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz), 0, m))
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const q = [[i, j], [i, j + 1], [i + 1, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]
        for (const [a, c] of q) {
          const x = x0 + ((x1 - x0) * a) / N, z = z0 + ((z1 - z0) * c) / N, sh = shade(x, z)
          pos.push(x, FL + 0.002, z)
          col.push(fc.r * sh, fc.g * sh, fc.b * sh)
        }
      }
    const g = new THREE.BufferGeometry(), n = pos.length / 3
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setAttribute('surf', new THREE.Float32BufferAttribute(new Array(n).fill(S.floor), 1))
    g.setAttribute('aLocal', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0), 3))
    g.setAttribute('aLN', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    g.setAttribute('aBox', new THREE.Float32BufferAttribute(new Array(n * 4).fill(1), 4))
    b.addRaw(g)
  }
  const solidOf = (r: Rect, y1: number, y0 = 0) => solid.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0, y1 })
  const cyl = (rt: number, rb: number, hgt: number, seg = 14) => new THREE.CylinderGeometry(rt, rb, hgt, seg)
  const sph = (seg = 12) => new THREE.SphereGeometry(1, seg, Math.max(6, seg >> 1))
  const tableLamp = (f: ReturnType<typeof F>, lx: number, y: number, lz: number) => {
    const shadeCol = pick(['#f1e3c4', '#e8d3b0', '#f2e9da', '#d9c49a'])
    f.put(S.brass, '#b08a4a', cyl(0.07, 0.09, 0.03), lx, y + 0.015, lz)
    f.put(S.glaze, pick(CUP), cyl(0.05, 0.07, 0.24, 12), lx, y + 0.15, lz)
    f.put(S.shade, shadeCol, cyl(0.11, 0.17, 0.2, 18), lx, y + 0.36, lz)
    const [px, pz] = f.at(lx, lz)
    lamps.push(new THREE.Vector4(px, y + 0.33, pz, 0.9))
  }

  // the kitchen: a run of cupboards with a sink and a stove, the wall tiled over it, cupboards over that where
  // there's no window; the fridge at its end
  const runL = THREE.MathUtils.clamp(Math.round((Math.min(2 * hx, 2 * hz) * 0.42) / 0.3) * 0.3, 1.8, 3.0)
  const kit = place([1, rnd() < 0.5 ? 2 : 3], runL, 0.62, 0.7, true)
  if (kit) {
    const f = F(kit.x, kit.z, kit.yaw), L2 = runL / 2, cab = pick(['#e8e0cf', '#5d7d6a', '#4f6b85', '#efe6d4', '#8a6a4a', '#a6b4a0'])
    f.box(S.wood, '#2a2420', -L2, 0, -0.31, L2, 0.1, 0.24)
    f.box(S.cabinet, cab, -L2, 0.1, -0.31, L2, 0.86, 0.29)
    f.box(S.stone, pick(['#d9d4c9', '#3d3a36', '#b8a58a', '#e7e3da']), -L2 - 0.02, 0.86, -0.31, L2 + 0.02, 0.9, 0.33)
    const sink = -L2 + 0.45 + rnd() * 0.2, stove = L2 - 0.4
    f.box(S.metal, '#b9bcc0', sink - 0.28, 0.865, -0.18, sink + 0.28, 0.905, 0.22)
    f.box(S.metal, '#6d7074', sink - 0.24, 0.87, -0.14, sink + 0.24, 0.908, 0.18)
    f.put(S.metal, '#c7cacd', cyl(0.018, 0.022, 0.32, 8), sink, 1.06, -0.22)
    f.box(S.metal, '#c7cacd', sink - 0.015, 1.19, -0.22, sink + 0.015, 1.215, -0.04)
    f.box(S.metal, '#2b2b2d', stove - 0.3, 0.9, -0.24, stove + 0.3, 0.915, 0.26)
    for (const [bx, bz] of [[-0.14, -0.1], [0.14, -0.1], [-0.14, 0.13], [0.14, 0.13]]) f.put(S.burner, '#000', cyl(0.085, 0.085, 0.012, 16), stove + bx, 0.92, bz)
    f.box(S.metal, '#9a9da1', stove - 0.3, 0.14, 0.29, stove + 0.3, 0.8, 0.305)
    f.box(S.metal, '#1d1f22', stove - 0.22, 0.3, 0.3, stove + 0.22, 0.62, 0.31)
    f.box(S.brass, '#c7cacd', stove - 0.2, 0.71, 0.31, stove + 0.2, 0.73, 0.345)
    const [sx, sz] = f.at(stove, 0.15)
    spots.push({ kind: 'stove', x: sx, y: 0.95, z: sz })
    const wallOpen = opens[kit.k].some(o => kit.a + L2 > o.a0 - 0.05 && kit.a - L2 < o.a1 + 0.05 && o.win)
    f.box(S.tile, pick(['#e9eef0', '#cfe0dd', '#f3e7cf', '#d7e3ef', '#ffffff']), -L2, 0.9, -0.31, L2, wallOpen ? 1.05 : 1.48, -0.295)
    if (!wallOpen) {
      f.box(S.cabinet, cab, -L2, 1.5, -0.31, L2, 2.2, 0.03)
      f.box(S.metal, '#8c8f93', stove - 0.32, 1.42, -0.31, stove + 0.32, 1.5, 0.12) // the hood
    }
    for (let x = -L2 + 0.3; x < L2 - 0.1; x += 0.6) f.box(S.brass, '#b08a4a', x - 0.05, 0.74, 0.29, x + 0.05, 0.76, 0.32)
    solidOf(kit.r, 0.92)
    blob(kit.r, 0.35)
    // a kettle, a bowl of fruit
    f.put(S.metal, '#c24a3a', cyl(0.07, 0.09, 0.16, 12), stove - 0.14, 0.99, 0.13)
    f.put(S.glaze, '#f2eee6', cyl(0.13, 0.08, 0.07, 16), -L2 + 0.3, 0.935, 0.05)
    for (let i = 0; i < 4; i++) f.put(S.glaze, pick(['#e0402a', '#e8b030', '#80b040', '#f07a20']), sph(10), -L2 + 0.3 + (rnd() - 0.5) * 0.12, 0.99, 0.05 + (rnd() - 0.5) * 0.12, 0.045, 0.045, 0.045)
    // the fridge
    const fk = kit.k, fa = kit.a + (kit.a > 0 ? -1 : 1) * (L2 + 0.4)
    const fp = fits(fk, fa, 0.72, 0.68, 1.9) ?? null
    const fr = fp ?? place([0, 1, 2, 3], 0.72, 0.68, 1.9, true)
    if (fr) {
      if (fp) taken.push(fp.r), tall.push(fp.r)
      const g = F(fr.x, fr.z, fr.yaw)
      g.box(S.glaze, pick(['#f2f0ea', '#e6efe9', '#f0e3c0', '#c9dce6']), -0.36, 0.02, -0.34, 0.36, 1.86, 0.32)
      g.box(S.metal, '#5a5c60', -0.36, 1.2, 0.32, 0.36, 1.21, 0.325)
      g.box(S.metal, '#c7cacd', 0.26, 1.3, 0.33, 0.29, 1.65, 0.36)
      g.box(S.metal, '#c7cacd', 0.26, 0.75, 0.33, 0.29, 1.1, 0.36)
      solidOf(fr.r, 1.86)
      blob(fr.r, 0.4)
    }
  }

  // the bed, its head to a wall, a table and a lamp beside it
  const bedCol = pick(FABRIC), frame = pick(WOOD)
  const bed = place([1, 2, 3], 1.6, 2.1, 1.15, true)
  if (bed) {
    const f = F(bed.x, bed.z, bed.yaw)
    for (const [lx, lz] of [[-0.75, -1.0], [0.75, -1.0], [-0.75, 1.0], [0.75, 1.0]]) f.box(S.wood, frame, lx - 0.04, 0, lz - 0.04, lx + 0.04, 0.2, lz + 0.04)
    f.box(S.wood, frame, -0.8, 0.18, -1.05, 0.8, 0.38, 1.05)
    f.box(S.wood, frame, -0.8, 0.18, -1.05, 0.8, 1.15, -0.97)
    f.box(S.wood, frame, -0.8, 0.18, 0.97, 0.8, 0.62, 1.05)
    f.box(S.fabric, '#f2efe8', -0.75, 0.38, -0.97, 0.75, 0.58, 0.97)
    f.box(S.fabric, bedCol, -0.79, 0.45, -0.3, 0.79, 0.61, 0.99)
    f.box(S.fabric, '#f4f1ea', -0.79, 0.6, -0.36, 0.79, 0.64, -0.12)
    const [p1x, p1z] = f.at(-0.36, -0.72), [p2x, p2z] = f.at(0.36, -0.72)
    spawns.push({ kind: 'pillow', x: p1x, y: 0.72, z: p1z, yaw: bed.yaw }, { kind: 'pillow', x: p2x, y: 0.72, z: p2z, yaw: bed.yaw })
    const [bx, bz] = f.at(0, 0.2)
    spots.push({ kind: 'bed', x: bx, y: 0.7, z: bz })
    tops.push({ ...bed.r, y: 0.62, bounce: 0.82 })
    blob(bed.r, 0.45)
    // nightstands, if there's room
    for (const sdn of rnd() < 0.5 ? [-1, 1] : [1, -1]) {
      const p = fits(bed.k, bed.a + sdn * 1.1, 0.46, 0.42, 0.5)
      if (!p) continue
      taken.push(p.r)
      const g = F(p.x, p.z, p.yaw)
      g.box(S.cabinet, frame, -0.23, 0, -0.21, 0.23, 0.52, 0.21)
      g.box(S.wood, frame, -0.25, 0.52, -0.23, 0.25, 0.55, 0.23)
      g.box(S.brass, '#b08a4a', -0.04, 0.38, 0.21, 0.04, 0.4, 0.24)
      if (lamps.length < MAX_RL) tableLamp(g, 0, 0.55, -0.02)
      solidOf(p.r, 0.56)
      blob(p.r, 0.35)
    }
  }

  // the sofa, a low table in front of it, a rug under both
  const sofaCol = pick(FABRIC)
  const sofa = place([0, 2, 3, 1], 2.1, 0.92, 0.9)
  if (sofa) {
    const f = F(sofa.x, sofa.z, sofa.yaw)
    for (const lx of [-0.95, 0.95]) for (const lz of [-0.38, 0.38]) f.box(S.wood, '#3a2a1e', lx - 0.03, 0, lz - 0.03, lx + 0.03, 0.12, lz + 0.03)
    f.box(S.fabric, sofaCol, -1.05, 0.12, -0.46, 1.05, 0.42, 0.46)
    f.box(S.fabric, sofaCol, -1.05, 0.42, -0.46, 1.05, 0.9, -0.24)
    for (const sdn of [-1, 1]) f.box(S.fabric, sofaCol, sdn * 0.87 - 0.09, 0.42, -0.46, sdn * 0.87 + 0.09, 0.66, 0.46)
    for (const sdn of [-1, 1]) {
      f.box(S.fabric, sofaCol, sdn > 0 ? 0.01 : -0.78, 0.42, -0.24, sdn > 0 ? 0.78 : -0.01, 0.56, 0.44)
      f.box(S.fabric, sofaCol, sdn > 0 ? 0.02 : -0.77, 0.56, -0.25, sdn > 0 ? 0.77 : -0.02, 0.86, -0.1)
    }
    const [cx, cz] = f.at(rnd() < 0.5 ? -0.55 : 0.55, -0.05)
    spawns.push({ kind: 'cushion', x: cx, y: 0.75, z: cz, yaw: sofa.yaw + 0.3 })
    tops.push({ ...sofa.r, y: 0.56, bounce: 0.45 })
    blob(sofa.r, 0.45)
    // the rug and the table, out in front
    const [rx, rz] = f.at(0, 1.25)
    const rugR: Rect = sofa.k < 2 ? { x0: rx - 1.3, x1: rx + 1.3, z0: rz - 0.85, z1: rz + 0.85 } : { x0: rx - 0.85, x1: rx + 0.85, z0: rz - 1.3, z1: rz + 1.3 }
    if (Math.abs(rx) < hx - 0.6 && Math.abs(rz) < hz - 0.6) {
      put(S.rug, pick(['#9a3b32', '#3d5a7a', '#6b4a7a', '#4a6b4a', '#a86a3a']), new THREE.BoxGeometry(2.4, 0.008, 1.6), rx, FL + 0.006, rz, sofa.yaw)
      const [tx, tz] = f.at(0, 1.15)
      const tr: Rect = sofa.k < 2 ? { x0: tx - 0.5, x1: tx + 0.5, z0: tz - 0.28, z1: tz + 0.28 } : { x0: tx - 0.28, x1: tx + 0.28, z0: tz - 0.5, z1: tz + 0.5 }
      if (!taken.some(t => hit(tr, t, 0.05))) {
        taken.push(tr, rugR)
        const g = F(tx, tz, sofa.yaw), tw = pick(WOOD)
        g.box(S.wood, tw, -0.5, 0.36, -0.28, 0.5, 0.42, 0.28)
        g.box(S.wood, tw, -0.46, 0.06, -0.24, 0.46, 0.09, 0.24)
        for (const lx of [-0.45, 0.45]) for (const lz of [-0.23, 0.23]) g.box(S.wood, tw, lx - 0.025, 0, lz - 0.025, lx + 0.025, 0.36, lz + 0.025)
        for (let i = 0; i < 3; i++) g.box(S.books, pick(FABRIC), -0.3 + i * 0.01, 0.42 + i * 0.035, -0.12, -0.05 - i * 0.01, 0.455 + i * 0.035, 0.08)
        g.put(S.glaze, pick(CUP), cyl(0.04, 0.035, 0.09, 12), 0.25, 0.465, 0.05)
        tops.push({ ...tr, y: 0.42, bounce: 0.2 })
      } else taken.push(rugR)
    }
  }

  // the table and its chairs, near the kitchen
  const tw = 1.5, td = 0.85, tableCol = pick(WOOD)
  {
    const want = kit ? { x: kit.x * 0.5, z: kit.z * 0.5 } : { x: 0, z: 0 }
    let best: { x: number; z: number; along: boolean; s: number } | null = null
    for (let x = -hx + 1.2; x <= hx - 1.2; x += 0.25)
      for (let z = -hz + 1.2; z <= hz - 1.2; z += 0.25)
        for (const along of [true, false]) {
          const ex = (along ? tw : td) / 2 + (along ? 0.15 : 0.62), ez = (along ? td : tw) / 2 + (along ? 0.62 : 0.15)
          const r: Rect = { x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez }
          if (r.x0 < -hx || r.x1 > hx || r.z0 < -hz || r.z1 > hz || taken.some(t => hit(r, t, 0.1))) continue
          const s = Math.hypot(x - want.x, z - want.z) + rnd() * 0.6
          if (!best || s < best.s) best = { x, z, along, s }
        }
    if (best) {
      const { x, z, along } = best
      const ex = (along ? tw : td) / 2, ez = (along ? td : tw) / 2
      taken.push({ x0: x - ex - (along ? 0.15 : 0.62), x1: x + ex + (along ? 0.15 : 0.62), z0: z - ez - (along ? 0.62 : 0.15), z1: z + ez + (along ? 0.62 : 0.15) })
      const f = F(x, z, along ? 0 : Math.PI / 2)
      f.box(S.wood, tableCol, -tw / 2, 0.72, -td / 2, tw / 2, 0.77, td / 2)
      f.box(S.wood, tableCol, -tw / 2 + 0.06, 0.62, -td / 2 + 0.06, tw / 2 - 0.06, 0.72, td / 2 - 0.06)
      for (const lx of [-tw / 2 + 0.08, tw / 2 - 0.08]) for (const lz of [-td / 2 + 0.08, td / 2 - 0.08]) f.box(S.wood, tableCol, lx - 0.035, 0, lz - 0.035, lx + 0.035, 0.72, lz + 0.035)
      // a jug of flowers
      f.put(S.glaze, pick(CUP), cyl(0.06, 0.08, 0.2, 14), 0, 0.87, 0)
      for (let i = 0; i < 5; i++) f.put(S.leaf, pick(['#e8503a', '#f0c040', '#d070b0', '#f4f0e8', '#7060d0']), sph(8), (rnd() - 0.5) * 0.14, 1.02 + rnd() * 0.08, (rnd() - 0.5) * 0.14, 0.05, 0.04, 0.05)
      f.put(S.leaf, '#4f8a3a', sph(8), 0, 0.98, 0, 0.1, 0.05, 0.1)
      solidOf({ x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez }, 0.77)
      blob({ x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez }, 0.3)
      tops.push({ x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez, y: 0.77, bounce: 0.1 })
      for (const lx of [-0.4, 0.4])
        for (const sdn of [-1, 1]) {
          const [cx, cz] = f.at(lx, sdn * (td / 2 + 0.28))
          spawns.push({ kind: 'chair', x: cx, y: 0.47, z: cz, yaw: (along ? 0 : Math.PI / 2) + (sdn > 0 ? Math.PI : 0) + (rnd() - 0.5) * 0.3 })
        }
      // a lamp over it
      if (lamps.length < MAX_RL) {
        const [px, pz] = f.at(0, 0)
        put(S.metal, '#2b2b2d', cyl(0.006, 0.006, CE - 1.75, 6), px, (CE + 1.75) / 2, pz)
        put(S.shade, pick(['#f1e3c4', '#2f4f5a', '#a05a45', '#e8e0cf']), cyl(0.07, 0.26, 0.22, 20), px, 1.66, pz)
        put(S.glow, new THREE.Color(5, 3.6, 2.2), sph(10), px, 1.58, pz, 0, 0.05, 0.05, 0.05)
        lamps.push(new THREE.Vector4(px, 1.55, pz, 1.6))
      }
    }
  }

  // shelves of books, a wardrobe, a sideboard with the radio on it, an armchair by a lamp
  const shelf = place([2, 3, 1, 0], 0.95, 0.32, 2.0)
  if (shelf) {
    const f = F(shelf.x, shelf.z, shelf.yaw), c = pick(WOOD)
    f.box(S.wood, c, -0.475, 0, -0.16, -0.445, 2.0, 0.16)
    f.box(S.wood, c, 0.445, 0, -0.16, 0.475, 2.0, 0.16)
    f.box(S.wood, c, -0.475, 1.97, -0.16, 0.475, 2.0, 0.16)
    f.box(S.wood, c, -0.445, 0, -0.16, 0.445, 2.0, -0.14)
    for (let i = 0; i < 5; i++) {
      const y = 0.06 + i * 0.39
      f.box(S.wood, c, -0.445, y - 0.03, -0.14, 0.445, y, 0.16)
      if (i < 5) {
        const fill = 0.5 + rnd() * 0.4, off = (rnd() - 0.5) * (0.85 - fill * 0.85)
        f.box(S.books, '#000', off - (fill * 0.85) / 2, y, -0.12, off + (fill * 0.85) / 2, y + 0.24 + rnd() * 0.06, 0.13)
      }
    }
    solidOf(shelf.r, 2.0)
    blob(shelf.r, 0.35)
  }
  const robe = rnd() < 0.7 ? place([1, 2, 3], 1.1, 0.58, 1.95) : null
  if (robe) {
    const f = F(robe.x, robe.z, robe.yaw), c = pick([...WOOD, '#e8e0cf', '#5d7d6a'])
    f.box(S.cabinet, c, -0.55, 0.08, -0.29, 0.55, 1.9, 0.27)
    f.box(S.wood, c, -0.58, 1.9, -0.29, 0.58, 1.96, 0.3)
    f.box(S.wood, '#2a2420', -0.53, 0, -0.27, 0.53, 0.08, 0.25)
    for (const lx of [-0.06, 0.06]) f.box(S.brass, '#b08a4a', lx - 0.012, 0.95, 0.27, lx + 0.012, 1.15, 0.3)
    solidOf(robe.r, 1.96)
    blob(robe.r, 0.35)
  }
  const side = place([2, 3, 0, 1], 1.4, 0.45, 0.82)
  if (side) {
    const f = F(side.x, side.z, side.yaw), c = pick(WOOD)
    f.box(S.cabinet, c, -0.7, 0.1, -0.225, 0.7, 0.78, 0.2)
    f.box(S.wood, c, -0.72, 0.78, -0.23, 0.72, 0.82, 0.225)
    for (const lx of [-0.65, 0.65]) f.box(S.wood, c, lx - 0.03, 0, -0.18, lx + 0.03, 0.1, 0.16)
    // the radio: a wooden case, its cloth grille, the dial that glows when it's on, two knobs
    const rx = rnd() < 0.5 ? -0.3 : 0.3
    f.box(S.wood, '#6b4528', rx - 0.22, 0.82, -0.12, rx + 0.22, 1.1, 0.1)
    f.box(S.fabric, '#c9b48a', rx - 0.18, 0.88, 0.1, rx + 0.04, 1.06, 0.105)
    f.box(S.dial, new THREE.Color(2.6, 1.6, 0.6), rx + 0.07, 0.98, 0.1, rx + 0.19, 1.04, 0.108)
    for (const kx of [0.09, 0.17]) f.put(S.brass, '#b08a4a', cyl(0.018, 0.018, 0.02, 10), rx + kx, 0.91, 0.11)
    const [px, pz] = f.at(rx, 0.12)
    spots.push({ kind: 'radio', x: px, y: 0.96, z: pz })
    // a picture over it, or a plant beside the radio
    f.put(S.glaze, '#b4643c', cyl(0.07, 0.055, 0.12, 12), -rx, 0.88, 0)
    for (let i = 0; i < 5; i++) f.put(S.leaf, '#4f8a3a', sph(8), -rx + (rnd() - 0.5) * 0.12, 1.0 + rnd() * 0.1, (rnd() - 0.5) * 0.12, 0.07, 0.05, 0.07)
    solidOf(side.r, 0.82)
    blob(side.r, 0.3)
  }
  const arm = place([0, 2, 3, 1], 0.85, 0.85, 0.85, true)
  if (arm) {
    const f = F(arm.x, arm.z, arm.yaw), c = pick(FABRIC)
    f.box(S.fabric, c, -0.42, 0.1, -0.42, 0.42, 0.42, 0.42)
    f.box(S.fabric, c, -0.42, 0.42, -0.42, 0.42, 0.95, -0.22)
    for (const sdn of [-1, 1]) f.box(S.fabric, c, sdn * 0.34 - 0.08, 0.42, -0.42, sdn * 0.34 + 0.08, 0.64, 0.42)
    f.box(S.fabric, c, -0.26, 0.42, -0.22, 0.26, 0.52, 0.4)
    for (const lx of [-0.36, 0.36]) for (const lz of [-0.36, 0.36]) f.box(S.wood, '#3a2a1e', lx - 0.03, 0, lz - 0.03, lx + 0.03, 0.1, lz + 0.03)
    solidOf(arm.r, 0.64)
    blob(arm.r, 0.45)
    // a standard lamp beside it
    if (lamps.length < MAX_RL) {
      const [lx, lz] = f.at(0.68, -0.25)
      if (Math.abs(lx) < hx - 0.2 && Math.abs(lz) < hz - 0.2) {
        put(S.metal, '#2b2b2d', cyl(0.14, 0.16, 0.03, 16), lx, 0.015, lz)
        put(S.brass, '#b08a4a', cyl(0.014, 0.014, 1.45, 8), lx, 0.75, lz)
        put(S.shade, pick(['#f1e3c4', '#e8d3b0', '#f2e9da']), cyl(0.15, 0.22, 0.3, 20), lx, 1.55, lz)
        lamps.push(new THREE.Vector4(lx, 1.48, lz, 1.2))
        solid.push({ x0: lx - 0.15, x1: lx + 0.15, z0: lz - 0.15, z1: lz + 0.15, y0: 0, y1: 1.7 })
      }
    }
  }
  // a hanging lamp in the middle, if the lamps are few
  if (lamps.length < 3) {
    put(S.metal, '#2b2b2d', cyl(0.006, 0.006, 0.5, 6), 0, CE - 0.25, 0)
    put(S.shade, '#f1e3c4', cyl(0.18, 0.3, 0.28, 20), 0, CE - 0.6, 0)
    put(S.glow, new THREE.Color(5, 3.6, 2.2), sph(10), 0, CE - 0.7, 0, 0, 0.05, 0.05, 0.05)
    lamps.push(new THREE.Vector4(0, CE - 0.72, 0, 1.6))
  }
  // plants in the corners that are free
  for (const [cx, cz] of [[-hx + 0.3, -hz + 0.3], [hx - 0.3, -hz + 0.3], [-hx + 0.3, hz - 0.3], [hx - 0.3, hz - 0.3]]) {
    const r: Rect = { x0: cx - 0.25, x1: cx + 0.25, z0: cz - 0.25, z1: cz + 0.25 }
    if (taken.some(t => hit(r, t, 0.05)) || rnd() < 0.35) continue
    taken.push(r)
    spawns.push({ kind: 'plant', x: cx, y: 0.4, z: cz, yaw: rnd() * 6.28 })
  }
  // pictures on the walls, where nothing tall stands and no window is
  for (let k = 0; k < 4; k++) {
    const L = k < 2 ? hx : hz
    for (let tries = 0; tries < 3; tries++) {
      const pw = 0.5 + rnd() * 0.5, ph = 0.4 + rnd() * 0.35, a = (rnd() * 2 - 1) * (L - pw / 2 - 0.3), y = 1.35 + rnd() * 0.25
      if (opens[k].some(o => a + pw / 2 > o.a0 - 0.15 && a - pw / 2 < o.a1 + 0.15)) continue
      const p = onWall(k, a, pw, 0.3)
      if (tall.some(t => hit(p.r, t, 0.1))) continue
      const f = F(p.x, p.z, p.yaw), dz = -0.15
      f.box(S.wood, pick(['#3a2a1e', '#b08a4a', '#f2eee6', '#6b4528']), -pw / 2 - 0.04, y - ph / 2 - 0.04, dz, pw / 2 + 0.04, y + ph / 2 + 0.04, dz + 0.03)
      f.box(S.art, '#ffffff', -pw / 2, y - ph / 2, dz + 0.03, pw / 2, y + ph / 2, dz + 0.04)
      break
    }
  }
  const mesh = b.mesh(material)
  mesh.frustumCulled = false
  // (what colour the light bounced round the room takes on: its floor, its walls, its ceiling)
  const wc = new THREE.Color(wallCol).lerp(new THREE.Color(dado), 0.35)
  const alb = new THREE.Color(floorCol).multiplyScalar(0.3).add(wc.multiplyScalar(0.5)).add(new THREE.Color('#f3eee4').multiplyScalar(0.2))
  return { alb, mesh, solid, tops, lamps, spots, spawns, lit: 1 }
}

// ---- the houses' doors and the room behind the one you're at ----

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _m = new THREE.Matrix4()
const _o = new THREE.Object3D()
const _y = new THREE.Vector3(0, 1, 0)
const DOOR_SIDES = [-1, 1]
const _pc = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
const _pe = new THREE.Vector3(), _pn = new THREE.Vector3(), _pm = new THREE.Matrix4()

export type HomeAction = { kind: 'door' | Spot['kind']; label: string; d: number }

export class Homes {
  readonly doors: THREE.InstancedMesh
  readonly room = new THREE.Group() // the furnished room, in the town's frame (only one house has one at a time)
  readonly material = homeMaterial()
  readonly shafts = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shaftMaterial())
  // the house you're at: its walls, its door, its furniture (the walker's, in the Cistern's frame), what you can stand
  // on in it, its ceiling
  readonly boxes: Box[] = []
  readonly levels: Level[] = []
  readonly ceils: Level[] = []
  // and the same in the town's frame, for the loose things (play.ts)
  readonly townSolids: Box[] = []
  readonly townLevels: { x0: number; x1: number; z0: number; z1: number; y: number }[] = []
  townCeil: { x0: number; x1: number; z0: number; z1: number; y: number } | null = null
  active = -1
  inside = false
  private built = new Map<number, Built>()
  private open: Float32Array
  private want: Uint8Array
  private lightsOn: Uint8Array
  private stoveOn: Uint8Array
  radioAt = -1 // the house whose radio is on
  private shown: THREE.Mesh | null = null
  private readonly act: HomeAction = { kind: 'door', label: '', d: 0 }

  // toBase: a point from the town's frame to the Cistern's (in place); up: the town's up in the Cistern's frame;
  // spawn: put a loose thing in the world (play.ts), clear: take a house's loose things back if they're still in it
  constructor(
    private readonly houses: HouseInfo[],
    town: THREE.Object3D,
    doorMaterial: THREE.Material,
    private readonly toBase: (p: THREE.Vector3) => THREE.Vector3,
    private readonly up: THREE.Vector3,
    private readonly spawn: (s: Spawn, house: number) => void,
    private readonly clear: (house: number) => void,
    private readonly townBoxes: Box[],
  ) {
    const n = houses.length
    this.open = new Float32Array(n)
    this.want = new Uint8Array(n)
    this.lightsOn = new Uint8Array(n).fill(1)
    this.stoveOn = new Uint8Array(n)
    // the doors: boards on a hinge at their left edge (seen from outside), one draw for all
    const db = new Builder()
    db.block(LOOK.boards, '#ffffff', 2 * DOOR.half, DOOR.h, 0.09, [DOOR.half, DOOR.h / 2, 0])
    const g = db.mesh(doorMaterial).geometry
    const col = new Float32Array(n * 3)
    houses.forEach((h, i) => col.set([h.doorCol.r, h.doorCol.g, h.doorCol.b], i * 3))
    g.setAttribute('color', new THREE.InstancedBufferAttribute(col, 3))
    this.doors = new THREE.InstancedMesh(g, doorMaterial, n)
    this.doors.frustumCulled = false
    for (let i = 0; i < n; i++) this.placeDoor(i)
    this.doors.instanceMatrix.needsUpdate = true
    town.add(this.doors, this.room)
    this.room.add(this.shafts)
    this.shafts.frustumCulled = false
    this.shafts.renderOrder = 3
    this.shafts.userData.noShadow = true
    this.room.visible = false
    // the house's own box (round the whole of it) is off while its rooms are what you walk among
    houses.forEach((h, i) => (townBoxes[h.box].on = () => this.active !== i))
  }

  private placeDoor(i: number) {
    const h = this.houses[i], c = Math.cos(h.yaw), s = Math.sin(h.yaw)
    const u = h.doorAt - DOOR.half, v = -h.d / 2 - 0.035 // the hinge
    _o.position.set(h.cx + u * c + v * s, h.base, h.cz - u * s + v * c)
    _o.rotation.set(0, h.yaw - this.open[i] * 1.75, 0)
    _o.updateMatrix()
    this.doors.setMatrixAt(i, _o.matrix)
  }

  // Build (or bring back) the room of house i and make it the one shown; its colliders into the Cistern's frame.
  private activate(i: number) {
    if (i === this.active) return
    if (this.active >= 0) this.clear(this.active)
    this.active = i
    this.boxes.length = this.levels.length = this.ceils.length = this.townSolids.length = this.townLevels.length = 0
    this.townCeil = null
    if (this.shown) this.room.remove(this.shown)
    this.shown = null
    if (i < 0) {
      this.room.visible = false
      return
    }
    const h = this.houses[i]
    let r = this.built.get(i)
    if (!r) {
      r = furnish(h, i, this.material)
      this.built.set(i, r)
      if (this.built.size > 4) {
        const [old, o] = this.built.entries().next().value as [number, Built]
        o.mesh.geometry.dispose()
        this.built.delete(old)
      }
    } else (this.built.delete(i), this.built.set(i, r))
    this.shown = r.mesh
    this.room.add(r.mesh)
    this.room.position.set(h.cx, h.base, h.cz)
    this.room.rotation.set(0, h.yaw, 0)
    this.room.updateMatrix()
    this.shafts.scale.set(h.w - 2 * ROOM.t - 0.02, ROOM.ceil - ROOM.floor - 0.02, h.d - 2 * ROOM.t - 0.02)
    this.shafts.position.set(0, (ROOM.ceil + ROOM.floor) / 2, 0)
    for (const s of r.spawns) {
      _v.set(s.x, s.y, s.z).applyMatrix4(this.room.matrix)
      this.spawn({ kind: s.kind, x: _v.x, y: _v.y, z: _v.z, yaw: s.yaw + h.yaw }, i)
    }
    // the walls (round the door's opening), the door itself while it's shut, the furniture
    const T = ROOM.t, hx = h.w / 2, hz = h.d / 2, top = h.base + ROOM.ceil + 0.2, a = h.doorAt
    const wall = (x0: number, z0: number, x1: number, z1: number, y0 = h.g - 1, y1 = h.top, on?: () => boolean) => this.solid(h, x0, y0 - h.base, z0, x1, y1 - h.base, z1, on)
    wall(-hx - 0.2, hz - T, hx + 0.2, hz + 0.25) // back
    wall(-hx - 0.25, -hz - 0.1, -hx + T, hz + 0.25) // left
    wall(hx - T, -hz - 0.1, hx + 0.25, hz + 0.25) // right
    wall(-hx - 0.2, -hz - 0.12, a - DOOR.half, -hz + T) // front, either side of the door and over it
    wall(a + DOOR.half, -hz - 0.12, hx + 0.2, -hz + T)
    wall(a - DOOR.half, -hz - 0.12, a + DOOR.half, -hz + T, h.base + DOOR.h, h.top)
    wall(a - DOOR.half, -hz - 0.12, a + DOOR.half, -hz + T, h.g - 1, h.base + DOOR.h, () => this.open[i] < 0.35)
    void top
    for (const s of r.solid) this.solid(h, s.x0, s.y0, s.z0, s.x1, s.y1, s.z1)
    // floors: the room's, the step and the threshold, and the furniture you can climb on
    this.levels.push(this.level(h, -hx + T, -hz, hx - T, hz - T, ROOM.floor, 0))
    this.levels.push(this.level(h, a - 0.9, -hz - 0.78, a + 0.9, -hz, ROOM.floor - 0.03, 0))
    for (const t of r.tops) this.levels.push(this.level(h, t.x0, t.z0, t.x1, t.z1, t.y, t.bounce))
    this.ceils.push(this.level(h, -hx + T, -hz + T, hx - T, hz - T, ROOM.ceil - 0.02, 0, false))
    const c = this.tbox(h, -hx + T, ROOM.ceil - 0.02, -hz + T, hx - T, ROOM.ceil - 0.02, hz - T)
    this.townCeil = { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, y: c.y0 }
  }
  // a solid box in the room's frame, for the walker and the loose things
  private solid(h: HouseInfo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, on?: () => boolean) {
    const t = this.tbox(h, x0, y0, z0, x1, y1, z1, on)
    this.townSolids.push(t)
    this.boxes.push(this.toB(t))
  }
  // a box in the room's frame (y over the floor) in the town's (the houses are square to it: no turn to the box)
  private tbox(h: HouseInfo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, on?: () => boolean): Box {
    const c = Math.cos(h.yaw), s = Math.sin(h.yaw)
    const ax = (x0 + x1) / 2, az = (z0 + z1) / 2, ex = (x1 - x0) / 2, ez = (z1 - z0) / 2
    const odd = Math.abs(s) > 0.5
    const px = h.cx + ax * c + az * s, py = h.base + (y0 + y1) / 2, pz = h.cz - ax * s + az * c
    const hx = odd ? ez : ex, hz = odd ? ex : ez, hy = (y1 - y0) / 2
    return { x0: px - hx, x1: px + hx, y0: py - hy, y1: py + hy, z0: pz - hz, z1: pz + hz, on }
  }
  // and a town box in the Cistern's frame (the 1° between them is too little to matter to a box)
  private toB(b: Box): Box {
    _v.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)
    this.toBase(_v)
    const hx = (b.x1 - b.x0) / 2, hy = (b.y1 - b.y0) / 2, hz = (b.z1 - b.z0) / 2
    return { x0: _v.x - hx, x1: _v.x + hx, y0: _v.y - hy, y1: _v.y + hy, z0: _v.z - hz, z1: _v.z + hz, on: b.on }
  }

  // a level surface in the room's frame (y over the floor), as the walker's: a rectangle and the plane it's on
  private level(h: HouseInfo, x0: number, z0: number, x1: number, z1: number, y: number, bounce: number, town = true): Level {
    const t = this.tbox(h, x0, y, z0, x1, y, z1)
    if (town) this.townLevels.push({ x0: t.x0, x1: t.x1, z0: t.z0, z1: t.z1, y: t.y0 })
    const b = this.toB(t)
    const u = this.up
    return { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, cx: (b.x0 + b.x1) / 2, cz: (b.z0 + b.z1) / 2, y: b.y0, gx: -u.x / u.y, gz: -u.z / u.y, bounce }
  }

  // which house's door you're nearest (town frame): within 9 m of it, or in it
  private nearest(p: THREE.Vector3) {
    if (this.active >= 0 && this.contains(this.active, p, 0.1)) return this.active
    let best = -1, bd = 81
    for (let i = 0; i < this.houses.length; i++) {
      const h = this.houses[i], c = Math.cos(h.yaw), s = Math.sin(h.yaw)
      const u = h.doorAt, v = -h.d / 2
      const dx = h.cx + u * c + v * s - p.x, dz = h.cz - u * s + v * c - p.z
      const d = dx * dx + dz * dz
      if (d < bd) (bd = d), (best = i)
    }
    return best
  }
  // is a town-frame point inside house i's walls (m: how far in)
  contains(i: number, p: THREE.Vector3, m = 0) {
    const h = this.houses[i], c = Math.cos(h.yaw), s = Math.sin(h.yaw)
    const dx = p.x - h.cx, dz = p.z - h.cz
    const u = dx * c - dz * s, v = dx * s + dz * c
    return Math.abs(u) < h.w / 2 - ROOM.t + 0.05 - m && v > -h.d / 2 + ROOM.t - 0.05 - m && v < h.d / 2 - ROOM.t + 0.05 - m && p.y > h.base - 0.5 && p.y < h.base + ROOM.ceil + 0.5
  }

  /** Each frame, after the matrices. `you`: your feet in the town's frame; `eye`: the camera's (town frame). */
  update(dt: number, you: THREE.Vector3, day: number) {
    const i = you.lengthSq() < 230 * 230 ? this.nearest(you) : -1
    // build a room only when you're close to its door (or in it): a few milliseconds, once
    if (i !== this.active) {
      const h = i >= 0 ? this.houses[i] : null
      const near = h ? Math.hypot(h.cx + Math.cos(h.yaw) * h.doorAt - Math.sin(h.yaw) * h.d / 2 - you.x, h.cz - Math.sin(h.yaw) * h.doorAt - Math.cos(h.yaw) * h.d / 2 - you.z) < 7 : false
      if (near || i < 0) this.activate(near ? i : -1)
    }
    // doors swing (and close behind you when you've walked away)
    for (let k = 0; k < this.houses.length; k++) {
      const o = this.open[k], w = this.want[k]
      if (k !== this.active && w) this.want[k] = 0
      if (o === w) continue
      const v = THREE.MathUtils.clamp(o + (w ? 1 : -1) * dt * 1.6, 0, 1)
      this.open[k] = v
      this.placeDoor(k)
      this.doors.instanceMatrix.needsUpdate = true
    }
    const a = this.active
    this.inside = a >= 0 && this.contains(a, you)
    const show = a >= 0 && (this.inside || this.open[a] > 0.001)
    this.room.visible = show
    const u = roomUniforms
    u.uRoomOn.value = show ? 1 : 0
    if (!show) {
      if (this.radioAt >= 0 && this.radioAt !== a) this.radioAt = -1
      return
    }
    const h = this.houses[a], r = this.built.get(a)!
    // the room's frame, camera-relative (after the frame's matrices are updated)
    this.room.updateMatrixWorld()
    u.uRoomM.value.copy(this.room.matrixWorld)
    u.uRoomInv.value.copy(this.room.matrixWorld).invert()
    u.uRoomHalf.value.set(h.w / 2 - ROOM.t, ROOM.ceil, h.d / 2 - ROOM.t)
    // the openings
    let n = 0
    const A = u.uWinA.value, B = u.uWinB.value, z0 = -h.d / 2 + 0.04, z1 = h.d / 2 - 0.04, x0 = -h.w / 2 + 0.04, x1 = h.w / 2 - 0.04
    A[n].set(h.doorAt, DOOR.h / 2, -h.d / 2, 0)
    B[n++].set(DOOR.half, DOOR.h / 2, 1, this.open[a])
    for (const w of h.wins) {
      if (n >= MAX_WIN) break
      const y = (w.y0 + w.y1) / 2
      if (w.wall < 2) A[n].set(w.a, y, w.wall === 0 ? z0 : z1, w.wall)
      else A[n].set(w.wall === 2 ? x0 : x1, y, w.a, w.wall)
      B[n++].set(w.hw, (w.y1 - w.y0) / 2, 0, 1)
    }
    u.uWinN.value = n
    // the sun and the sky, as the room sees them
    _q.copy(this.room.quaternion).invert() // (the room's turn in the town; the town's in the world is in matrixWorld)
    _m.copy(u.uRoomInv.value)
    const sun = u.uRSun.value.copy(baseLight.uSun.value).transformDirection(_m)
    const upW = _w.copy(baseLight.uUp.value)
    const sunUp = THREE.MathUtils.smoothstep(sun.y > -1 ? baseLight.uSun.value.dot(upW) : 0, -0.03, 0.08)
    const sunK = 3.4 * baseLight.uSunI.value * sunUp
    const st = airUniforms.uSunTint.value as THREE.Color
    u.uRSunCol.value.copy(st).multiplyScalar(sunK)
    const sky = airUniforms.uSkyCol.value as THREE.Color, haze = airUniforms.uHaze.value as THREE.Color, g2 = airUniforms.uG2.value as THREE.Color
    const dk = 0.06 + 0.94 * day
    // (what an opening shows: half sky and haze, half the sunlit garden; brighter than true, as an eye in a room sees it)
    u.uRSky.value.setRGB(
      (sky.r * 0.25 + haze.r * 0.25) * dk + g2.r * 0.5 * (st.r * sunK * 0.5 + sky.r * 0.3 * dk),
      (sky.g * 0.25 + haze.g * 0.25) * dk + g2.g * 0.5 * (st.g * sunK * 0.5 + sky.g * 0.3 * dk),
      (sky.b * 0.25 + haze.b * 0.25) * dk + g2.b * 0.5 * (st.b * sunK * 0.5 + sky.b * 0.3 * dk),
    ).multiplyScalar(2.2)
    // bounced round the room: what comes in at the openings (the sun's share by how square it falls on them), spread
    // over the room's surfaces, which give back about half of it, again and again
    const hx = h.w / 2 - ROOM.t, hz = h.d / 2 - ROOM.t, area = 2 * (4 * hx * hz + 2 * hx * ROOM.ceil + 2 * hz * ROOM.ceil)
    let skyIn = 0, sunIn = 0
    for (let k = 0; k < n; k++) {
      const op = B[k].z > 0.5 ? B[k].w : 1, ar = 4 * B[k].x * B[k].y * op, wl = A[k].w
      skyIn += ar
      const nx = wl === 2 ? -1 : wl === 3 ? 1 : 0, nz = wl === 0 ? -1 : wl === 1 ? 1 : 0
      sunIn += ar * Math.max(0, sun.x * nx + sun.z * nz) * 0.6
    }
    // (each bounce gives back the room's colour's share: ρ / (1 - ρ) after all of them, a channel at a time)
    const ab = r.alb, keep = 2.6 / area
    _cB.setRGB(Math.min(ab.r, 0.8) / (1 - Math.min(ab.r, 0.8)), Math.min(ab.g, 0.8) / (1 - Math.min(ab.g, 0.8)), Math.min(ab.b, 0.8) / (1 - Math.min(ab.b, 0.8)))
    const on = this.lightsOn[a]
    let lampSum = 0
    for (let k = 0; k < MAX_RL; k++) {
      const l = r.lamps[k], s = u.uRLamp.value[k]
      if (l && on) s.copy(l), (lampSum += l.w)
      else s.set(0, 0, 0, 0)
    }
    u.uRAmb.value.copy(u.uRSky.value).multiplyScalar(skyIn * Math.PI * keep)
      .add(_cA.copy(u.uRSunCol.value).multiplyScalar(sunIn * keep))
      .add(_cA.copy(u.uRLampCol.value).multiplyScalar(lampSum * 4 * Math.PI * keep * 0.15))
      .multiply(_cB)
      .add(_cA.setRGB(0.012, 0.012, 0.014))
    homeUniforms.uLampOn.value = on
    homeUniforms.uRadio.value = this.radioAt === a ? 1 : 0
    homeUniforms.uStove.value = this.stoveOn[a]
    // your feet, for the shade under you
    _v.copy(you).applyMatrix4(_m.copy(this.room.matrix).invert())
    u.uRYou.value.set(_v.x, _v.y, _v.z, this.inside ? 1 : 0)
  }

  /**
   * What of the outside the eye (the origin: the camera never moves) can see, after update(): 0 if it isn't in the
   * room; 1 if the room's shut, so nothing outside shows (its windows are painted); 2 if its door's open, and then `f`
   * is what shows through the doorway: everything else outside needn't be drawn (game.ts).
   */
  outlook(f: THREE.Frustum): 0 | 1 | 2 {
    const a = this.active
    if (a < 0 || !this.inside || !this.room.visible) return 0
    const h = this.houses[a], m = this.room.matrixWorld
    _pe.set(0, 0, 0).applyMatrix4(_pm.copy(m).invert())
    if (Math.abs(_pe.x) > h.w / 2 - ROOM.t - 0.02 || Math.abs(_pe.z) > h.d / 2 - ROOM.t - 0.02 || _pe.y < 0 || _pe.y > ROOM.ceil) return 0
    if (this.open[a] < 0.001) return 1
    // the doorway (its outer face, a little wider), and the planes through the eye and its edges
    const x0 = h.doorAt - DOOR.half - 0.05, x1 = h.doorAt + DOOR.half + 0.05, y1 = DOOR.h + 0.05, z = -h.d / 2
    _pc[0].set(x0, -0.05, z).applyMatrix4(m)
    _pc[1].set(x1, -0.05, z).applyMatrix4(m)
    _pc[2].set(x1, y1, z).applyMatrix4(m)
    _pc[3].set(x0, y1, z).applyMatrix4(m)
    _pe.copy(_pc[0]).add(_pc[2]).multiplyScalar(0.5)
    for (let i = 0; i < 4; i++) {
      const p = f.planes[i]
      p.normal.crossVectors(_pc[i], _pc[(i + 1) & 3]).normalize()
      if (p.normal.dot(_pe) < 0) p.normal.negate()
      p.constant = 0
    }
    // and beyond it (from half a metre this side, for the house's own wall)
    _pn.set(0, 0, -1).transformDirection(m)
    f.planes[4].normal.copy(_pn)
    f.planes[4].constant = 0.5 - _pn.dot(_pe)
    f.planes[5].copy(f.planes[4])
    return 2
  }

  /** What E would do at the house you're at (town frame: your feet, which way you face); null if nothing. */
  action(p: THREE.Vector3, fx: number, fz: number): HomeAction | null {
    const a = this.active
    this.best = null
    if (a < 0) return null
    const h = this.houses[a], c = Math.cos(h.yaw), s = Math.sin(h.yaw)
    // the door, from either side
    for (const v of DOOR_SIDES) {
      const dv = v < 0 ? -h.d / 2 - 0.6 : -h.d / 2 + ROOM.t + 0.6
      this.consider(p, fx, fz, 'door', h.cx + h.doorAt * c + dv * s, h.cz - h.doorAt * s + dv * c, 1.6, this.want[a] ? 'close the door' : 'open the door')
    }
    if (this.inside) {
      const r = this.built.get(a)!
      for (const sp of r.spots) {
        _v.set(sp.x, sp.y, sp.z).applyMatrix4(this.room.matrix)
        const label = sp.kind === 'light' ? (this.lightsOn[a] ? 'lights off' : 'lights on') : sp.kind === 'radio' ? (this.radioAt === a ? 'radio off' : 'radio on') : sp.kind === 'stove' ? (this.stoveOn[a] ? 'turn the stove off' : 'turn the stove on') : 'sleep (time passes)'
        this.consider(p, fx, fz, sp.kind, _v.x, _v.z, sp.kind === 'bed' ? 1.6 : 1.3, label)
      }
    }
    return this.best
  }
  private best: HomeAction | null = null
  private consider(p: THREE.Vector3, fx: number, fz: number, kind: HomeAction['kind'], x: number, z: number, reach: number, label: string) {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz)
    if (d > reach) return
    const facing = d < 0.5 ? 1 : (dx * fx + dz * fz) / d
    if (facing < 0.2) return
    const score = d * (1.6 - facing)
    if (!this.best || score < this.best.d) {
      this.best = this.act
      this.act.kind = kind
      this.act.label = label
      this.act.d = score
    }
  }
  /** Do what action() said. */
  use(kind: HomeAction['kind']) {
    const a = this.active
    if (a < 0) return
    if (kind === 'door') this.want[a] = this.want[a] ? 0 : 1
    else if (kind === 'light') this.lightsOn[a] ^= 1
    else if (kind === 'radio') this.radioAt = this.radioAt === a ? -1 : a
    else if (kind === 'stove') this.stoveOn[a] ^= 1
  }
  /** Is house i's door open (0..1)? */
  doorOpen(i: number) {
    return i >= 0 ? this.open[i] : 0
  }
  /** Where the radio playing is (town frame), for its sound; null if none. */
  radioPos(out: THREE.Vector3) {
    const a = this.radioAt
    if (a < 0 || a !== this.active) return null
    const r = this.built.get(a)
    if (!r) return null
    for (const sp of r.spots) if (sp.kind === 'radio') return out.set(sp.x, sp.y, sp.z).applyMatrix4(this.room.matrix)
    return null
  }

  /** Compile the room's program now (AGENTS.md): show a room for the warm-up. */
  warm(on: boolean) {
    if (on) {
      if (!this.built.size) {
        const r = furnish(this.houses[0], 0, this.material)
        this.built.set(0, r)
      }
      const r = this.built.get(0)!
      this.room.add(r.mesh)
      this.room.visible = true
      void _y
    } else {
      const r = this.built.get(0)
      if (r) this.room.remove(r.mesh)
      this.room.visible = false
    }
  }
}
const _cA = new THREE.Color()
const _cB = new THREE.Color()
