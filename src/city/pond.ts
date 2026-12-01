import * as THREE from 'three'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from '../glsl'
import { baseLight } from '../render/lit'
import { SHADOW_GLSL, shadowUniforms } from '../render/shadows'
import { VESK } from '../space/units'
import { AIR_GLSL, K, airUniforms } from './air'
import { POND } from './relief'

// The pond in the hollow across from the hill (relief.ts): one disc of water at the town's level, drawn only where the
// ground under it is lower, so its shore is wherever the land comes down to it. Its colour is its bed's, through it,
// and the dome's sky in it, more of the sky the flatter it's seen; ripples, painted streaks of light, glints where
// the sun is in it, and a pale line where it meets the land.
//
// After Small Magic v2.2.1's water (src/meadow/world.js): MIT, Copyright (c) 2026 Patch, see LICENSES/small-magic.txt.

export function buildPond(parent: THREE.Object3D) {
  const y = -(POND.x * POND.x + POND.z * POND.z) / (2 * VESK.radius)
  const geo = new THREE.CircleGeometry(POND.r + 2, 72).rotateX(-Math.PI / 2).translate(POND.x, y, POND.z)
  geo.deleteAttribute('uv')
  const c = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k)
  const water = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms,
        ...shadowUniforms,
        uSun: baseLight.uSun,
        uSunI: baseLight.uSunI,
        uDeep: { value: c('#2a78a4') },
        uShallow: { value: c('#6fd0c4') },
        uSkyLow: { value: c('#b9e2ff', K) },
        uSkyHigh: { value: c('#3f86ea', K) },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vLocal, vPos, vX, vY, vZ;
        void main() {
          vLocal = position;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vPos = w.xyz;
          // (the town's own axes, camera-relative: the ripples are worked out in its frame)
          vX = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
          vY = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
          vZ = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
          gl_Position = projectionMatrix * viewMatrix * w;
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        ${AIR_GLSL}
        ${SHADOW_GLSL}
        uniform vec3 uSun, uDeep, uShallow, uSkyLow, uSkyHigh;
        uniform float uSunI;
        varying vec3 vLocal, vPos, vX, vY, vZ;
        void main() {
          vec2 xz = vLocal.xz;
          float depth = vLocal.y - domeGround(xz);
          if (depth < -0.02) discard;
          float dist = length(vPos);
          vec3 V = dist > 1e-4 ? -vPos / dist : vY;
          // ripples, soft and slow, two ways at once
          vec2 f = xz * 1.1 + vec2(uNow * 0.25, uNow * 0.13);
          float r1 = aNoise(f), r2 = aNoise(f * 2.3 + 9.0 - vec2(uNow * 0.2, -uNow * 0.1));
          vec3 N = normalize(vX * (r1 - 0.5) * 0.22 + vY + vZ * (r2 - 0.5) * 0.22);
          float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
          float sun = uSunI * smoothstep(-0.03, 0.08, dot(vY, uSun));
          if (sun > 0.0) sun *= sunShadow(vPos, vY) * cloudShade(xz);
          vec3 bed = mix(uShallow, uDeep, smoothstep(0.0, 0.6, depth));
          vec3 R = reflect(-V, N);
          vec3 refl = mix(uSkyLow, uSkyHigh, clamp(dot(R, vY) * 1.4, 0.0, 1.0)) * (0.06 + 0.94 * uDay);
          vec3 col = mix(domeLit(bed, 0.75 * sun, 1.0), refl * 1.05, clamp(0.12 + fres * 0.85, 0.0, 1.0));
          col += uSkyLow * smoothstep(0.6, 0.74, r1 * 0.6 + r2 * 0.4) * 0.025 * (0.3 + 0.7 * sun);
          col += uSunTint * 3.4 * smoothstep(0.93, 0.97, aNoise(xz * vec2(3.0, 9.0) + vec2(uNow * 1.1, uNow * 0.3))) * pow(max(dot(R, uSun), 0.0), 6.0) * 5.0 * sun;
          float foam = 1.0 - smoothstep(0.02, 0.09, depth + (aNoise(xz * 4.0 + uNow * 0.25) - 0.5) * 0.06);
          col = mix(col, domeLit(vec3(0.42), 0.8 * sun + 0.2, 1.0), foam * 0.75);
          gl_FragColor = vec4(air(col, vPos, uSun), 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  water.userData.noShadow = true
  water.renderOrder = 1 // (it discards: after the solid things)
  parent.add(water)
  return water
}
