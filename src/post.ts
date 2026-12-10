import * as THREE from 'three'
import { K } from './city/air'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

// The last pass, in one go: ambient occlusion (from the depth, near things only), the lens (ghosts of the sun along a
// line through the middle, a streak across, a glare when you look into it), tone mapping, a color grade, fringing
// toward the corners, vignette, grain.
export function finishPass(exposure: number) {
  const material = new THREE.RawShaderMaterial({
    name: 'Finish',
    glslVersion: THREE.GLSL3,
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: exposure },
      time: { value: 0 },
      aspect: { value: 1 },
      sun: { value: new THREE.Vector2(0.5, 0.5) }, // its place on screen (0..1)
      sunSeen: { value: 0 }, // 0 hidden .. 1 in full view
      tDepth: { value: null as THREE.DepthTexture | null }, // the scene's depth (reversed: 1 at the near plane, 0 at infinity)
      uProj: { value: new THREE.Vector2(1, 1) }, // the projection's x and y scales
      uTexel: { value: new THREE.Vector2(1, 1) }, // one pixel, in uv
      uNearFar: { value: new THREE.Vector2(0.05, 1e10) }, // the camera's near and far planes
      uLook: { value: 0 }, // 0: the airless look (ACES); 1: under the dome, Small Magic's
      uIndoor: { value: 0 }, // 1 in a house's rooms (city/homes.ts): there the creases darken again
      uSlow: { value: 0 }, // 0..1: time slowed by your magic (fx/magic.ts): the colour drains and cools, the edges close in
      uRays: { value: 0 }, // light shafts from the sun (`sun`) through gaps in what stands against the sky: how strong (the Isles)
      uRaysT: { value: 1 }, // how bright the sky must be to shine through
      uRaysCol: { value: new THREE.Color(1, 0.8, 0.6) },
    },
    vertexShader: /* glsl */ `
      precision highp float;
      uniform mat4 modelViewMatrix, projectionMatrix;
      in vec3 position;
      in vec2 uv;
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse, tDepth;
      uniform float time, aspect, sunSeen, uLook, uIndoor, uSlow, uRays, uRaysT;
      uniform vec3 uRaysCol;
      uniform vec2 sun, uProj, uTexel, uNearFar;
      in vec2 vUv;
      // the distance along the view of a depth (reversed: n f / (n + d (f - n)))
      float depthW(float d) { return uNearFar.x * uNearFar.y / (uNearFar.x + d * (uNearFar.y - uNearFar.x)); }
      vec3 eyeAt(vec2 uv) {
        float w = depthW(texture(tDepth, uv).r);
        return vec3((uv * 2.0 - 1.0) / uProj * w, -w);
      }
      // Ambient occlusion (McGuire et al.'s scalable AO, in one pass, from the depth alone): what's tucked into a crease,
      // under a ledge or at the foot of a wall sees less of the sunlit world round about, which is all that lights the
      // shade here. Within 150 m only; a metre's reach.
      float occlusion(vec2 uv) {
        float d = texture(tDepth, uv).r;
        if (d <= 0.0) return 1.0;
        float w = depthW(d);
        if (w > 150.0) return 1.0;
        vec3 P = vec3((uv * 2.0 - 1.0) / uProj * w, -w);
        // the surface's normal from its neighbours (the nearer one each way, so it doesn't smear across an edge)
        vec3 r = eyeAt(uv + vec2(uTexel.x, 0.0)) - P, l = P - eyeAt(uv - vec2(uTexel.x, 0.0));
        vec3 u = eyeAt(uv + vec2(0.0, uTexel.y)) - P, b = P - eyeAt(uv - vec2(0.0, uTexel.y));
        vec3 N = cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b);
        N *= inversesqrt(max(dot(N, N), 1e-24));
        if (dot(N, P) > 0.0) N = -N;
        // (indoors a shorter reach and a smaller disc: there everything's close, and the creases are small)
        // (the room's own corners are darkened in its shader, roomAO(), and the furniture has blob shadows: this is for
        // the small creases, so a short reach, which keeps it from haloing what hangs in front of a wall: curtains, beams)
        float R = uIndoor > 0.5 ? 0.28 : 1.0;
        float px = min(R * uProj.y * 0.5 / (w * uTexel.y), uIndoor > 0.5 ? 18.0 : 56.0); // the reach, in pixels (capped
        // close in: 16 taps over a wider disc only sparkle)
        if (px < 2.0) return 1.0;
        float spin = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float sum = 0.0;
        for (int i = 0; i < 16; i++) {
          float t = (float(i) + 0.5) / 16.0, a = t * 43.98 + spin; // seven turns
          vec2 s = clamp(uv + vec2(cos(a), sin(a)) * t * px * uTexel, vec2(0.0), vec2(1.0));
          vec3 v = eyeAt(s) - P;
          float vv = dot(v, v), f = max(R * R - vv, 0.0);
          sum += f * f * f * max((dot(v, N) - 0.002 * w - 0.01) / (vv + 0.01), 0.0);
        }
        float o = max(0.0, 1.0 - sum * 1.1 * 5.0 / 16.0 / (R * R * R * R * R * R));
        return mix(uIndoor > 0.5 ? mix(1.0, o, 0.5) : o, 1.0, smoothstep(80.0, 150.0, w));
      }
      out vec4 fragColor;
      #define texture2D texture
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 ghost(vec2 uv, vec2 at, float r, vec3 tint) {
        vec2 d = (uv - at) * vec2(aspect, 1.0);
        float l = length(d) / r;
        return tint * (smoothstep(1.0, 0.85, l) * 0.6 + smoothstep(1.02, 0.96, l) * smoothstep(0.9, 0.98, l) * 0.8);
      }
      void main() {
        vec2 d = vUv - 0.5;
        float r2 = dot(d, d);
        vec2 off = d * r2 * 0.004;
        vec4 base = texture2D(tDiffuse, vUv);
        vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, base.g, texture2D(tDiffuse, vUv - off).b);
        if (!(all(greaterThanEqual(c, vec3(0.0))) && all(lessThanEqual(c, vec3(65000.0))))) c = vec3(0.0);
        // (it's the shade's light that's occluded: where the sun falls directly, much less of it shows)
        // (not under the dome: its look is a painter's, and there the sky lights every crease)
        // (but in a house's rooms, lit only through their windows, they do: the floor under a table, a room's corners)
        if (uLook < 0.999 || uIndoor > 0.5) c *= mix(occlusion(vUv), 1.0, smoothstep(0.08, 0.9, dot(c, vec3(0.2126, 0.7152, 0.0722))));
        if (sunSeen > 0.001) {
          vec2 axis = vec2(0.5) - sun;
          vec3 fl = vec3(0.0);
          fl += ghost(vUv, sun + axis * 0.55, 0.03, vec3(0.25, 0.55, 1.0));
          fl += ghost(vUv, sun + axis * 0.9, 0.07, vec3(0.3, 1.0, 0.5));
          fl += ghost(vUv, sun + axis * 1.25, 0.018, vec3(1.0, 0.5, 0.25));
          fl += ghost(vUv, sun + axis * 1.55, 0.11, vec3(0.6, 0.35, 1.0)) * 0.5;
          fl += ghost(vUv, sun + axis * 2.1, 0.05, vec3(1.0, 0.8, 0.4));
          vec2 sd = (vUv - sun) * vec2(aspect, 1.0);
          float streak = exp(-abs(sd.y) * 300.0) * exp(-abs(sd.x) * 2.5);
          fl *= 0.015;
          fl += vec3(0.55, 0.75, 1.0) * streak * 0.6;
          float glare = exp(-length(sd) * 4.0) * 0.07;
          c += (fl + vec3(1.0, 0.85, 0.7) * glare) * sunSeen;
        }
        if (uRays > 0.001) {
          // light shafts: the bright sky's light carried along the line from the sun, cut off by whatever stands against
          // it (anything drawn in front of the sky has depth), so it streams through the gaps; 18 steps, jittered
          vec2 dir = sun - vUv;
          vec2 st = dir / 18.0;
          vec2 uv = vUv + st * rand(vUv * 31.7 + fract(time));
          float acc = 0.0, w = 1.0;
          for (int i = 0; i < 18; i++) {
            vec2 q = clamp(uv, vec2(0.002), vec2(0.998));
            float l = dot(texture(tDiffuse, q).rgb, vec3(0.2126, 0.7152, 0.0722));
            acc += step(texture(tDepth, q).r, 0.0) * smoothstep(uRaysT, uRaysT * 2.2, l) * w;
            w *= 0.94;
            uv += st;
          }
          c += uRaysCol * acc * uRays * exp(-length(dir * vec2(aspect, 1.0)) * 1.4) / 18.0;
        }
        vec3 hdr = max(c, 0.0);
        c = sRGBTransferOETF(vec4(ACESFilmicToneMapping(hdr), 1.0)).rgb;
        // grade: deep blue-teal shadows, warm highlights, a touch more color
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.12);
        c = (c - 0.5) * 1.05 + 0.5;
        c = clamp(c, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.15); // a gentle S: more depth in the darks, the brights eased (Small Magic's)
        c = c * vec3(1.03, 1.0, 0.97) + vec3(0.0, 0.008, 0.022) * (1.0 - c);
        c = mix(c, vec3(0.0), r2 * 0.9); // vignette
        if (uLook > 0.0) {
          // Under the dome, Small Magic's own way of seeing (v2.2.1, src/page.js: MIT, LICENSES/small-magic.txt): its
          // units are ours / K; a soft shoulder that keeps the colour, saturation up, a gentle S, the corners eased.
          vec3 m = hdr * toneMappingExposure * ${(1.02 / K).toFixed(5)};
          float ml = dot(m, vec3(0.2126, 0.7152, 0.0722));
          m *= (1.0 + ml / 9.0) / (1.0 + ml * 0.62);
          ml = dot(m, vec3(0.2126, 0.7152, 0.0722));
          m = mix(vec3(ml), m, 1.16);
          m = pow(clamp(m, 0.0, 1.0), vec3(1.0 / 2.2));
          m = mix(m, m * m * (3.0 - 2.0 * m), 0.22);
          m *= 1.0 - 0.3 * pow(length(vUv - 0.5) * 1.25, 3.0);
          c = mix(c, m, uLook);
        }
        if (uSlow > 0.0) {
          // time slowed: most of the colour gone, what's left cooled toward blue, the edges darkened
          float sl = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(c, mix(vec3(sl), c, 0.3) * vec3(0.88, 1.0, 1.16), uSlow * 0.8);
          c *= 1.0 - uSlow * 0.55 * smoothstep(0.06, 0.5, r2);
        }
        c += (rand(fract(vUv + time)) - 0.5) * 0.025; // grain
        fragColor = vec4(c, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  })
  return new ShaderPass(material)
}

// Bloom blurs the bright parts wide: one NaN or a pinprick far brighter than its neighbors would smear into a square.
// What goes in is cleaned and capped first.
export function tameBloom(bloom: UnrealBloomPass) {
  const m = bloom.materialHighPassFilter
  const read = 'vec4 texel = texture2D( tDiffuse, vUv );'
  if (!m.fragmentShader.includes(read)) return
  m.fragmentShader = m.fragmentShader.replace(read, `${read}\n\t\t\ttexel.rgb = all( greaterThanEqual( texel.rgb, vec3( 0.0 ) ) ) && all( lessThanEqual( texel.rgb, vec3( 65000.0 ) ) ) ? min( texel.rgb, vec3( 48.0 ) ) : vec3( 0.0 );`)
  m.needsUpdate = true
}

// Fewer pixels while frames run slow, more again when there's room (as in the game).
export function adaptive(renderer: THREE.WebGLRenderer, composer: EffectComposer, top = Math.min(devicePixelRatio, 1.5)) {
  const steps = [1, 0.85, 0.72, 0.6, 0.5].map(k => Math.max(0.5, top * k))
  let level = 0
  let avg = 16.7
  let since = 0
  let judging: number | undefined
  let hold = 0
  const banned = new Map<number, number>()
  const apply = () => {
    const r = steps[level]
    renderer.setPixelRatio(r)
    composer.setPixelRatio(r)
    renderer.setSize(innerWidth, innerHeight)
    composer.setSize(innerWidth, innerHeight)
    since = 0
  }
  apply()
  return {
    get ratio() {
      return steps[level]
    },
    resize: apply,
    tick(ms: number) {
      if (ms > 1000) return void (since = 0)
      avg += (Math.min(ms, 50) - avg) * 0.05
      since += ms
      hold = Math.max(0, hold - ms)
      for (const [l, t] of banned) t - ms <= 0 ? banned.delete(l) : banned.set(l, t - ms)
      if (since < 2500) return
      if (judging !== undefined) {
        if (avg > judging * 0.94) banned.delete(--level), apply(), (hold = 30000)
        judging = undefined
      } else if (avg > 18.5 && !hold && level < steps.length - 1) {
        banned.set(level, 60000)
        judging = avg
        level++
        apply()
      } else if (since > 12000 && avg < 17.2 && level > 0 && !banned.has(level - 1)) {
        level--
        apply()
      }
    },
  }
}
