import * as THREE from 'three'
import { bakeCube } from './bake'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from './glsl'

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _v = new THREE.Vector3()

// ---------------------------------------------------------------------------------------------------------------------
// Aurelia: an ocean world. Baked once: its colors (and city lights), its relief (normals and height), its clouds. Drawn
// each frame: sunlight through the relief, the sun's glint on the sea, cities on the night side, cloud shadows; then a
// cloud shell; then the atmosphere, ray-marched (blue sky scattered, red sunsets, the glowing rim).

const TERRAIN = /* glsl */ `
  float terrain(vec3 d) {
    vec3 q = d * 1.25;
    vec3 w = vec3(fbm(q + 3.1, 4), fbm(q + 8.7, 4), fbm(q + 1.9, 4));
    float c = fbm(q * 1.15 + w * 0.95, 9);
    float m = ridged(d * 3.6 + w * 1.2, 8);
    float land = smoothstep(0.0, 0.2, c);
    return c + land * m * m * 0.32 + fbm(d * 26.0, 4) * 0.015;
  }
  const float SEA = 0.035;
`

export function bakeAurelia(renderer: THREE.WebGLRenderer) {
  const surface = bakeCube(
    renderer,
    2048,
    /* glsl */ `
    float h = terrain(dir);
    float lat = abs(dir.y);
    float moist = fbm(dir * 2.4 + 40.0, 6) * 0.5 + 0.5;
    float e = max(h - SEA, 0.0);
    float temp = 1.05 - lat * 1.2 - e * 1.4 + fbm(dir * 3.0 + 70.0, 5) * 0.18;
    vec3 col;
    float city = 0.0;
    if (h < SEA) {
      float depth = SEA - h;
      col = mix(vec3(0.012, 0.075, 0.13), vec3(0.003, 0.018, 0.06), smoothstep(0.0, 0.3, depth));
      col = mix(vec3(0.03, 0.2, 0.21), col, smoothstep(0.0, 0.035, depth));
      float ice = smoothstep(0.88, 0.93, lat + fbm(dir * 9.0, 5) * 0.06);
      col = mix(col, vec3(0.7, 0.76, 0.82), ice);
    } else {
      vec3 desert = vec3(0.46, 0.32, 0.17), savanna = vec3(0.3, 0.26, 0.11), grass = vec3(0.09, 0.19, 0.045);
      vec3 forest = vec3(0.028, 0.085, 0.03), jungle = vec3(0.016, 0.07, 0.025), tundra = vec3(0.2, 0.19, 0.15);
      vec3 rock = vec3(0.16, 0.14, 0.12), snow = vec3(0.86, 0.89, 0.93), sand = vec3(0.52, 0.45, 0.32);
      vec3 dry = mix(desert, savanna, smoothstep(0.28, 0.45, moist));
      vec3 wet = mix(grass, forest, smoothstep(0.52, 0.7, moist));
      vec3 low = mix(dry, wet, smoothstep(0.36, 0.56, moist));
      low = mix(low, jungle, smoothstep(0.62, 0.78, moist) * smoothstep(0.72, 0.9, temp));
      col = mix(tundra, low, smoothstep(0.12, 0.38, temp));
      col = mix(col, rock, smoothstep(0.1, 0.28, e));
      col = mix(col, snow, clamp(smoothstep(0.04, -0.08, temp) + smoothstep(0.4, 0.52, e), 0.0, 1.0));
      col = mix(sand, col, smoothstep(0.0, 0.01, e));
      col *= 0.82 + 0.36 * (fbm(dir * 70.0, 4) * 0.5 + 0.5);
      float habitable = smoothstep(0.3, 0.45, temp) * smoothstep(0.2, 0.05, e) * smoothstep(0.2, 0.35, moist);
      float region = smoothstep(0.45, 0.7, fbm(dir * 7.0 + 5.0, 5) * 0.5 + 0.5);
      float towns = smoothstep(0.62, 0.82, fbm(dir * 60.0 + 2.0, 4) * 0.5 + 0.5);
      float coast = smoothstep(0.03, 0.0, e);
      float sparks = pow(max(snoise(dir * 700.0), 0.0), 3.0);
      float roads = smoothstep(0.93, 0.99, ridged(dir * 35.0 + 9.0, 3)) * 0.35;
      city = clamp(habitable * (region * 0.7 + coast * 0.5) * (towns * 0.8 + sparks * 1.5 + roads), 0.0, 1.0);
    }
    outColor = vec4(col, city);
    `,
    { srgb: true, head: TERRAIN },
  )
  const relief = bakeCube(
    renderer,
    1024,
    /* glsl */ `
    float eps = 0.002;
    vec3 t1 = normalize(cross(abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), dir));
    vec3 t2 = cross(dir, t1);
    float h0 = max(terrain(dir), SEA);
    float hx = max(terrain(normalize(dir + t1 * eps)), SEA);
    float hy = max(terrain(normalize(dir + t2 * eps)), SEA);
    vec3 n = normalize(dir - (t1 * (hx - h0) + t2 * (hy - h0)) * 0.022 / eps);
    outColor = vec4(n * 0.5 + 0.5, clamp((terrain(dir) - SEA) * 2.0 + 0.5, 0.0, 1.0));
    `,
    { head: TERRAIN },
  )
  const clouds = bakeCube(
    renderer,
    1024,
    /* glsl */ `
    // two storms: the sky wound round them
    vec3 p = dir;
    vec3 cs[2];
    cs[0] = normalize(vec3(0.6, 0.35, 0.7));
    cs[1] = normalize(vec3(-0.5, -0.42, -0.6));
    for (int k = 0; k < 2; k++) {
      float d = distance(p, cs[k]);
      float a = 5.5 * exp(-d * d / 0.035) * (k == 0 ? 1.0 : -1.0);
      vec3 ax = cs[k];
      p = p * cos(a) + cross(ax, p) * sin(a) + ax * dot(ax, p) * (1.0 - cos(a));
    }
    vec3 q = p * 2.0;
    vec3 w = vec3(fbm(q * 1.4 + 2.0, 5), fbm(q * 1.4 + 6.0, 5), fbm(q * 1.4 + 9.0, 5));
    float lat = p.y;
    float c = fbm(q * vec3(1.7, 2.8, 1.7) + w * 0.45, 9) * 0.5 + 0.5;
    float detail = fbm(p * 30.0 + w * 2.0, 7) * 0.5 + 0.5;
    float fine = fbm(p * 90.0, 4) * 0.5 + 0.5;
    float streaks = fbm(p * vec3(8.0, 40.0, 8.0) + w * 1.5, 6) * 0.5 + 0.5;
    float cover = 0.6 - 0.07 * cos(lat * 9.4);
    float v = c * 0.68 + detail * 0.24 + fine * 0.08 + streaks * 0.12;
    float dens = smoothstep(cover, cover + 0.2, v);
    dens *= 0.55 + 0.45 * smoothstep(0.35, 0.65, detail); // ragged, thinner here and there
    dens = max(dens, smoothstep(0.66, 0.9, streaks) * 0.35 * smoothstep(0.42, 0.55, v)); // cirrus
    outColor = vec4(dens, dens, dens, 1.0);
    `,
  )
  return { surface, relief, clouds }
}

export type Planet = ReturnType<typeof aurelia>

export function aurelia(tex: ReturnType<typeof bakeAurelia>, radius: number) {
  const group = new THREE.Group()
  const tilt = new THREE.Group()
  tilt.rotation.z = 0.38
  group.add(tilt)

  const sunI = 2.4
  const surfaceU = {
    uSurface: { value: tex.surface.texture },
    uRelief: { value: tex.relief.texture },
    uClouds: { value: tex.clouds.texture },
    uSunObj: { value: new THREE.Vector3() },
    uCamObj: { value: new THREE.Vector3() },
    uCloudRot: { value: new THREE.Matrix3() },
    uSunI: { value: sunI },
  }
  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 256, 128),
    new THREE.ShaderMaterial({
      uniforms: surfaceU,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform samplerCube uSurface, uRelief, uClouds;
        uniform vec3 uSunObj, uCamObj;
        uniform mat3 uCloudRot;
        uniform float uSunI;
        varying vec3 vPos;
        void main() {
          vec3 dir = normalize(vPos);
          vec4 s = textureCube(uSurface, dir);
          vec4 rel = textureCube(uRelief, dir);
          vec3 n = rel.xyz * 2.0 - 1.0;
          n = dot(n, n) > 1e-6 ? normalize(n) : dir;
          float ocean = 1.0 - smoothstep(0.497, 0.503, rel.a);
          n = normalize(mix(n, dir, ocean));
          vec3 L = uSunObj;
          vec3 V = uCamObj - vPos;
          V = dot(V, V) > 1e-8 ? normalize(V) : dir;
          float mu = dot(dir, L);
          // Sunlight crossing more air near the terminator: it reddens, then fails.
          vec3 tint = mix(vec3(1.0, 0.34, 0.1), vec3(1.0, 0.97, 0.93), smoothstep(-0.04, 0.38, mu)) * smoothstep(-0.12, 0.06, mu);
          float cs = textureCube(uClouds, uCloudRot * normalize(dir + L * 0.008)).r;
          float shadow = 1.0 - cs * 0.65;
          float diff = max(dot(n, L), 0.0);
          vec3 col = s.rgb * diff * tint * shadow * uSunI;
          // the sun's glint on the sea, rippled
          vec3 H = L + V;
          H = dot(H, H) > 1e-8 ? normalize(H) : dir;
          float nh = max(dot(dir, H), 0.0);
          float a2 = 0.0045;
          float dd = nh * nh * (a2 - 1.0) + 1.0;
          float D = a2 / (3.14159 * dd * dd);
          float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
          col += ocean * min(D * F, 40.0) * max(mu, 0.0) * tint * shadow * uSunI * 0.6;
          // the sky's own blue light on the ground, and starlight
          col += s.rgb * vec3(0.03, 0.06, 0.11) * smoothstep(-0.2, 0.3, mu) * uSunI * 0.35;
          col += s.rgb * 0.004;
          // cities after dark
          float night = 1.0 - smoothstep(-0.18, 0.04, mu);
          vec3 city = vec3(1.0, 0.58, 0.24) * s.a * 1.6 + vec3(1.0, 0.86, 0.62) * pow(s.a, 3.0) * 2.5;
          col += city * night * (1.0 - cs * 0.85);
          gl_FragColor = vec4(col, 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  surface.renderOrder = -3
  tilt.add(surface)

  const cloudU = {
    uClouds: { value: tex.clouds.texture },
    uSunObj: { value: new THREE.Vector3() },
    uCamObj: { value: new THREE.Vector3() },
    uSunI: { value: sunI },
  }
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.011, 192, 96),
    new THREE.ShaderMaterial({
      uniforms: cloudU,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform samplerCube uClouds;
        uniform vec3 uSunObj, uCamObj;
        uniform float uSunI;
        varying vec3 vPos;
        void main() {
          vec3 dir = normalize(vPos);
          float d = textureCube(uClouds, dir).r;
          if (d < 0.003) discard;
          vec3 L = uSunObj;
          vec3 V = uCamObj - vPos;
          V = dot(V, V) > 1e-8 ? normalize(V) : dir;
          float mu = dot(dir, L);
          vec3 tint = mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.98, 0.95), smoothstep(0.0, 0.3, mu)) * smoothstep(-0.05, 0.07, mu);
          float ds = textureCube(uClouds, normalize(dir + L * 0.012)).r;
          float self = 1.0 - clamp(ds - d * 0.5, 0.0, 1.0) * 0.45;
          float lit = mix(0.55, 1.0, max(mu, 0.0)) * self;
          vec3 col = vec3(0.85) * tint * lit * uSunI;
          col += vec3(0.05, 0.08, 0.14) * smoothstep(-0.2, 0.3, mu) * uSunI * 0.4 * d;
          // thicker seen edge-on, toward the limb
          float graze = 1.0 - abs(dot(V, dir));
          float a = clamp(d * (0.9 + graze * 0.6), 0.0, 1.0);
          gl_FragColor = vec4(col, a);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  clouds.renderOrder = 1
  tilt.add(clouds)

  // The atmosphere. Outside it: the shell's front faces, depth-tested, so things in front of the planet hide its haze
  // and things behind its rim are hazed. Inside it (flying low): the shell from within, laid over the planet straight
  // after it's drawn. Two meshes, both compiled at load; we just show the right one.
  const atmoR = radius * 1.028
  const thickness = atmoR - radius
  const HR = thickness * 0.25, HM = thickness * 0.12
  const k = 1.0
  const atmoU = {
    uCenter: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3() },
    uCam: { value: new THREE.Vector3() },
    uRp: { value: radius },
    uRa: { value: atmoR },
    uHR: { value: HR },
    uHM: { value: HM },
    uBetaR: { value: new THREE.Vector3(5.8e-3, 13.5e-3, 33.1e-3).multiplyScalar((8 / HR) * k) },
    uBetaM: { value: 21e-3 * (1.2 / HM) * 1.5 },
    uSunI: { value: 12 },
  }
  const atmoMaterial = (inside: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: atmoU,
      side: inside ? THREE.BackSide : THREE.FrontSide,
      transparent: !inside,
      depthTest: !inside,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.SrcAlphaFactor,
      blendEquation: THREE.AddEquation,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform vec3 uCenter, uSun, uCam, uBetaR;
        uniform float uRp, uRa, uHR, uHM, uBetaM, uSunI;
        varying vec3 vWorld;
        vec2 sphere(vec3 ro, vec3 rd, float r) {
          vec3 oc = ro - uCenter;
          float b = dot(oc, rd);
          float c = dot(oc, oc) - r * r;
          float h = b * b - c;
          if (h < 0.0) return vec2(1e20, -1e20);
          h = sqrt(h);
          return vec2(-b - h, -b + h);
        }
        void main() {
          vec3 rd = vWorld - uCam;
          if (dot(rd, rd) < 1e-8) discard;
          rd = normalize(rd);
          vec2 ta = sphere(uCam, rd, uRa);
          if (ta.x > ta.y || ta.y < 0.0) discard;
          float t0 = max(ta.x, 0.0), t1 = ta.y;
          vec2 tp = sphere(uCam, rd, uRp);
          if (tp.x < tp.y && tp.x > 0.0) t1 = min(t1, tp.x);
          const int N = 22;
          const int M = 6;
          float seg = (t1 - t0) / float(N);
          // a different start in each pixel: the steps' banding becomes a fine grain nobody sees
          float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 sumR = vec3(0.0), sumM = vec3(0.0);
          float odR = 0.0, odM = 0.0;
          for (int i = 0; i < N; i++) {
            vec3 p = uCam + rd * (t0 + seg * (float(i) + jit));
            float h = max(length(p - uCenter) - uRp, 0.0);
            float dR = exp(-h / uHR) * seg, dM = exp(-h / uHM) * seg;
            odR += dR;
            odM += dM;
            vec2 tps = sphere(p, uSun, uRp);
            if (tps.x < tps.y && tps.x > 0.0) continue; // the planet stands between this air and the sun
            vec2 tl = sphere(p, uSun, uRa);
            float segL = max(tl.y, 0.0) / float(M);
            float lR = 0.0, lM = 0.0;
            for (int j = 0; j < M; j++) {
              vec3 q = p + uSun * segL * (float(j) + 0.5);
              float hq = max(length(q - uCenter) - uRp, 0.0);
              lR += exp(-hq / uHR) * segL;
              lM += exp(-hq / uHM) * segL;
            }
            vec3 att = exp(-(uBetaR * (odR + lR) + uBetaM * 1.1 * (odM + lM)));
            sumR += dR * att;
            sumM += dM * att;
          }
          float mu = dot(rd, uSun);
          float pR = 3.0 / (16.0 * 3.14159) * (1.0 + mu * mu);
          float g = 0.78;
          float pM = 3.0 / (8.0 * 3.14159) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5));
          vec3 col = uSunI * (sumR * uBetaR * pR + sumM * uBetaM * pM);
          vec3 tr = exp(-(uBetaR * odR + uBetaM * 1.1 * odM));
          gl_FragColor = vec4(col, dot(tr, vec3(0.3333)));
          ${LOGDEPTH_FRAG}
        }`,
    })
  const atmoGeo = new THREE.SphereGeometry(atmoR, 128, 64)
  const atmoOut = new THREE.Mesh(atmoGeo, atmoMaterial(false))
  atmoOut.renderOrder = 2
  const atmoIn = new THREE.Mesh(atmoGeo, atmoMaterial(true))
  atmoIn.renderOrder = -2
  atmoIn.visible = false
  group.add(atmoOut, atmoIn)

  let spin = 0, cloudSpin = 0
  return {
    group,
    radius,
    atmoR,
    update(dt: number, camera: THREE.Camera, sunDir: THREE.Vector3) {
      spin += dt * 0.004
      cloudSpin += dt * 0.0055
      surface.rotation.y = spin
      clouds.rotation.y = cloudSpin
      group.updateMatrixWorld(true)
      // sun and camera into each sphere's own frame (where its textures live)
      const inv = _m.copy(surface.matrixWorld).invert()
      surfaceU.uSunObj.value.copy(sunDir).transformDirection(inv)
      surfaceU.uCamObj.value.copy(camera.position).applyMatrix4(inv)
      const invC = _m.copy(clouds.matrixWorld).invert()
      cloudU.uSunObj.value.copy(sunDir).transformDirection(invC)
      cloudU.uCamObj.value.copy(camera.position).applyMatrix4(invC)
      // from the surface's frame to the clouds': undo the surface's spin, apply the clouds'
      _q.setFromAxisAngle(_v.set(0, 1, 0), cloudSpin - spin).invert()
      surfaceU.uCloudRot.value.setFromMatrix4(_m.makeRotationFromQuaternion(_q))
      group.getWorldPosition(atmoU.uCenter.value)
      atmoU.uSun.value.copy(sunDir)
      atmoU.uCam.value.copy(camera.position)
      const inside = camera.position.distanceTo(atmoU.uCenter.value) < atmoR * 1.002
      atmoOut.visible = !inside
      atmoIn.visible = inside
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Vesk: a cratered moon. One bake: the relief's normal in rgb, its albedo in alpha.

const MOON_HEIGHT = /* glsl */ `
    float hgt(vec3 d) {
      float h = fbm(d * 2.2, 6) * 0.22;
      h += craters(d * 3.5, 0.55) * 0.12;
      h += craters(d * 9.0 + 3.0, 0.5) * 0.05;
      h += craters(d * 24.0 + 7.0, 0.45) * 0.02;
      h += craters(d * 64.0 + 1.0, 0.4) * 0.007;
      return h;
    }
`

export function moon(renderer: THREE.WebGLRenderer, radius: number) {
  const tex = bakeCube(
    renderer,
    1024,
    /* glsl */ `
    float eps = 0.0018;
    vec3 t1 = normalize(cross(abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), dir));
    vec3 t2 = cross(dir, t1);
    float h0 = hgt(dir);
    float hx = hgt(normalize(dir + t1 * eps));
    float hy = hgt(normalize(dir + t2 * eps));
    vec3 n = normalize(dir - (t1 * (hx - h0) + t2 * (hy - h0)) * 0.12 / eps);
    float maria = smoothstep(0.05, 0.3, fbm(dir * 1.6 + 5.0, 5));
    float alb = mix(0.2, 0.1, maria) * (0.85 + 0.3 * (fbm(dir * 30.0, 4) * 0.5 + 0.5));
    alb += smoothstep(0.02, 0.08, h0 - fbm(dir * 2.2, 6) * 0.22) * 0.05; // fresh crater rims, brighter
    outColor = vec4(n * 0.5 + 0.5, alb);
    `,
    { head: MOON_HEIGHT },
  )
  const u = { uTex: { value: tex.texture }, uSunObj: { value: new THREE.Vector3() } }
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 128, 64),
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform samplerCube uTex;
        uniform vec3 uSunObj;
        varying vec3 vPos;
        void main() {
          vec3 dir = normalize(vPos);
          vec4 t = textureCube(uTex, dir);
          vec3 n = t.xyz * 2.0 - 1.0;
          n = dot(n, n) > 1e-6 ? normalize(n) : dir;
          float mu = dot(dir, uSunObj);
          float diff = max(dot(n, uSunObj), 0.0) * smoothstep(-0.05, 0.1, mu);
          vec3 col = vec3(t.a) * vec3(1.0, 0.97, 0.93) * diff * 3.4 + vec3(t.a) * 0.006;
          gl_FragColor = vec4(col, 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  mesh.renderOrder = -4
  let spin = 0
  return {
    mesh,
    radius,
    update(dt: number, sunDir: THREE.Vector3) {
      spin += dt * 0.01
      mesh.rotation.y = spin
      mesh.updateMatrixWorld()
      u.uSunObj.value.copy(sunDir).transformDirection(_m.copy(mesh.matrixWorld).invert())
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Tharos: a banded gas giant with rings. The rings shade the planet, the planet shades the rings.

const RING = /* glsl */ `
  float rhash(float n) { return fract(sin(n) * 43758.5453); }
  float rnoise(float x) { float i = floor(x), f = fract(x); return mix(rhash(i), rhash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
  const float RIN = 1.38, ROUT = 2.45;
  float ringDensity(float r) {
    float t = (r - RIN) / (ROUT - RIN);
    if (t < 0.0 || t > 1.0) return 0.0;
    float d = 0.2 + 0.4 * rnoise(t * 60.0) + 0.25 * rnoise(t * 230.0) + 0.2 * rnoise(t * 700.0);
    d *= smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.9, t);
    d *= 1.0 - 0.95 * exp(-pow((t - 0.64) / 0.022, 2.0));
    d *= 1.0 - 0.7 * exp(-pow((t - 0.33) / 0.008, 2.0));
    d *= mix(0.55, 1.0, smoothstep(0.1, 0.4, t));
    return clamp(d, 0.0, 1.0);
  }
  vec3 ringColor(float r) {
    float t = (r - RIN) / (ROUT - RIN);
    return mix(vec3(0.74, 0.62, 0.48), vec3(0.42, 0.36, 0.33), rnoise(t * 25.0 + 3.0)) * mix(0.7, 1.15, rnoise(t * 140.0)) * mix(1.0, 0.7, smoothstep(0.6, 1.0, t));
  }
`

export function gasGiant(renderer: THREE.WebGLRenderer, radius: number) {
  const tex = bakeCube(
    renderer,
    1024,
    /* glsl */ `
    float lat = dir.y;
    float turb = fbm(dir * vec3(2.6, 11.0, 2.6), 7);
    float l2 = lat + turb * 0.045 + fbm(dir * vec3(9.0, 34.0, 9.0), 5) * 0.012;
    // the great storm: an oval the bands bend around
    vec3 sc = normalize(vec3(0.7, -0.28, 0.65));
    vec3 ds = dir - sc;
    float sd = length(ds * vec3(0.55, 1.4, 0.55));
    float storm = exp(-sd * sd / 0.012);
    l2 += storm * 0.03 * sin(atan(ds.y, length(ds.xz) + 1e-4) * 3.0);
    float b = sin(l2 * 21.0) * 0.5 + 0.5;
    float b2 = sin(l2 * 53.0 + 1.3) * 0.5 + 0.5;
    float streak = ridged(dir * vec3(3.0, 42.0, 3.0) + turb * 2.0, 6);
    vec3 cream = vec3(0.8, 0.68, 0.52), rust = vec3(0.56, 0.27, 0.12), umber = vec3(0.3, 0.16, 0.09), pale = vec3(0.88, 0.84, 0.74);
    vec3 col = mix(rust, cream, b);
    col = mix(col, umber, (1.0 - b2) * 0.38);
    col = mix(col, pale, smoothstep(0.7, 1.0, b2) * 0.45);
    col = mix(col, pale * 1.05, streak * 0.22);
    col = mix(col, vec3(0.72, 0.3, 0.14), storm * 0.85);
    col = mix(col, vec3(0.32, 0.36, 0.4), smoothstep(0.62, 0.92, abs(lat)));
    outColor = vec4(col, 1.0);
    `,
    { srgb: true },
  )
  const group = new THREE.Group()
  group.rotation.set(0.42, 0, -0.3)
  const u = {
    uTex: { value: tex.texture },
    uSun: { value: new THREE.Vector3() },
    uCam: { value: new THREE.Vector3() },
    uCenter: { value: new THREE.Vector3() },
    uRingN: { value: new THREE.Vector3() },
    uR: { value: radius },
  }
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 160, 80),
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vPos, vWorld, vN;
        void main() {
          vPos = position;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          vN = normalize(mat3(modelMatrix) * position);
          gl_Position = projectionMatrix * viewMatrix * w;
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform samplerCube uTex;
        uniform vec3 uSun, uCam, uCenter, uRingN;
        uniform float uR;
        varying vec3 vPos, vWorld, vN;
        ${RING}
        void main() {
          vec3 dir = normalize(vPos);
          vec3 n = normalize(vN);
          vec3 alb = textureCube(uTex, dir).rgb;
          vec3 V = normalize(uCam - vWorld);
          float mu = dot(n, uSun);
          float diff = smoothstep(-0.08, 0.5, mu) * (0.25 + 0.75 * max(mu, 0.0));
          float limb = pow(max(dot(n, V), 0.0), 0.35); // the edge darkens, seen through more haze
          // the rings' shadow
          float shade = 1.0;
          float den = dot(uSun, uRingN);
          if (abs(den) > 1e-4) {
            float t = dot(uCenter - vWorld, uRingN) / den;
            if (t > 0.0) shade = 1.0 - ringDensity(length(vWorld + uSun * t - uCenter) / uR) * 0.85;
          }
          vec3 col = alb * diff * limb * shade * vec3(1.0, 0.96, 0.9) * 2.4;
          float rim = pow(1.0 - max(dot(n, V), 0.0), 4.0) * smoothstep(-0.2, 0.4, mu);
          col += vec3(0.9, 0.6, 0.35) * rim * 0.5;
          col += alb * 0.003;
          gl_FragColor = vec4(col, 1.0);
          ${LOGDEPTH_FRAG}
        }`,
    }),
  )
  planet.renderOrder = -4
  group.add(planet)

  const ringGeo = new THREE.RingGeometry(radius * 1.38, radius * 2.45, 384, 1)
  ringGeo.rotateX(-Math.PI / 2)
  const rings = new THREE.Mesh(
    ringGeo,
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        ${LOGDEPTH_VERT_PARS}
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
          ${LOGDEPTH_VERT}
        }`,
      fragmentShader: /* glsl */ `
        ${LOGDEPTH_FRAG_PARS}
        uniform vec3 uSun, uCam, uCenter, uRingN;
        uniform float uR;
        varying vec3 vWorld;
        ${RING}
        void main() {
          float r = length(vWorld - uCenter) / uR;
          float d = ringDensity(r);
          if (d < 0.01) discard;
          vec3 V = normalize(uCam - vWorld);
          // the planet's shadow across the rings
          vec3 oc = vWorld - uCenter;
          float b = dot(oc, uSun);
          float c = dot(oc, oc) - uR * uR;
          float shadow = (b < 0.0 && b * b - c > 0.0) ? 0.04 : 1.0;
          // lit face or back-lit: thin parts glow when the sun is behind them
          float sameSide = sign(dot(uSun, uRingN)) * sign(dot(V, uRingN));
          float lit = sameSide > 0.0 ? 1.0 : mix(0.15, 0.7, 1.0 - d);
          float fwd = pow(max(dot(-V, uSun), 0.0), 8.0) * 1.5;
          vec3 col = ringColor(r) * (lit + fwd * (1.0 - d)) * shadow * 2.0 * (abs(dot(uSun, uRingN)) * 0.7 + 0.3);
          gl_FragColor = vec4(col * d * 0.8, d * 0.78);
          ${LOGDEPTH_FRAG}
        }`,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  )
  group.add(rings)

  return {
    group,
    radius,
    update(camera: THREE.Camera, sunDir: THREE.Vector3) {
      group.updateMatrixWorld(true)
      u.uSun.value.copy(sunDir)
      u.uCam.value.copy(camera.position)
      group.getWorldPosition(u.uCenter.value)
      u.uRingN.value.set(0, 1, 0).applyQuaternion(group.getWorldQuaternion(_q))
    },
  }
}
