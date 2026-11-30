import * as THREE from 'three'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

// The last pass, in one go: the lens (ghosts of the sun along a line through the middle, a streak across, a glare
// when you look into it), tone mapping, a color grade, fringing toward the corners, vignette, grain.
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
      uniform sampler2D tDiffuse;
      uniform float time, aspect, sunSeen;
      uniform vec2 sun;
      in vec2 vUv;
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
          fl *= 0.03;
          fl += vec3(0.55, 0.75, 1.0) * streak * 0.6;
          float glare = exp(-length(sd) * 4.0) * 0.07;
          c += (fl + vec3(1.0, 0.85, 0.7) * glare) * sunSeen;
        }
        c = sRGBTransferOETF(vec4(ACESFilmicToneMapping(max(c, 0.0)), 1.0)).rgb;
        // grade: deep blue-teal shadows, warm highlights, a touch more color
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.12);
        c = (c - 0.5) * 1.05 + 0.5;
        c = clamp(c, 0.0, 1.0);
        c = c * vec3(1.03, 1.0, 0.97) + vec3(0.0, 0.008, 0.022) * (1.0 - c);
        c = mix(c, vec3(0.0), r2 * 0.9); // vignette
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
      } else if (avg > 21 && !hold && level < steps.length - 1) {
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
