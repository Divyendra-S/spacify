import * as THREE from 'three'
import { bakeCube } from './bake'
import { LOGDEPTH_FRAG, LOGDEPTH_FRAG_PARS, LOGDEPTH_VERT, LOGDEPTH_VERT_PARS } from './glsl'

export const SUN_DIR = new THREE.Vector3(-0.62, 0.22, 0.75).normalize()
// The sky's things (bright stars, the sun) sit this far out, following the camera: beyond every body in the system,
// inside the camera's far plane.
export const SKY_DIST = 2e9

// The backdrop: the galaxy's band with its dust lanes, a nebula, and a few hundred thousand faint stars, baked once.
export function bakeSky(renderer: THREE.WebGLRenderer) {
  return bakeCube(
    renderer,
    1536,
    /* glsl */ `
    vec3 gN = normalize(vec3(0.25, 1.0, 0.35));
    float lat = dot(dir, gN);
    float band = exp(-lat * lat / 0.03);
    float bandWide = exp(-lat * lat / 0.16);
    float n1 = fbm(dir * 3.0, 7) * 0.5 + 0.5;
    float n2 = fbm(dir * 8.0 + 4.0, 6) * 0.5 + 0.5;
    float lane = smoothstep(0.48, 0.72, fbm(dir * 4.5 + 11.0, 7) * 0.5 + 0.5) * exp(-lat * lat / 0.008);
    vec3 col = vec3(0.0);
    col += vec3(0.62, 0.55, 0.66) * band * pow(n1, 2.2) * 0.16;
    col += vec3(0.3, 0.34, 0.5) * bandWide * n2 * 0.035;
    col += vec3(0.008, 0.009, 0.016); // the faint glow of everything too far to see
    col *= 1.0 - lane * 0.85;

    // The nebula, on one side of the sky, behind the planet as you first see it.
    vec3 nebC = normalize(vec3(-0.15, 0.12, -1.0));
    float nm = smoothstep(0.05, 0.9, dot(dir, nebC));
    vec3 q = dir * 2.1;
    vec3 w = vec3(fbm(q + 1.3, 5), fbm(q + 7.1, 5), fbm(q + 3.7, 5));
    float neb = fbm(q * 1.4 + w * 1.1, 6) * 0.5 + 0.5;
    float neb2 = fbm(q * 2.6 - w * 1.2 + 9.0, 6) * 0.5 + 0.5;
    float fil = ridged(q * 3.2 + w * 2.2, 7);
    vec3 magenta = vec3(0.62, 0.07, 0.42), teal = vec3(0.04, 0.38, 0.5), amber = vec3(0.95, 0.42, 0.1), violet = vec3(0.22, 0.1, 0.55);
    vec3 nc = mix(violet, magenta, smoothstep(0.3, 0.6, neb2));
    nc = mix(nc, teal, smoothstep(0.58, 0.8, neb2));
    nc = mix(nc, amber, smoothstep(0.66, 0.86, neb) * 0.7);
    float dens = pow(smoothstep(0.3, 0.88, neb), 1.5) * nm;
    col += nc * dens * 0.3;
    col += nc * pow(nm, 2.0) * 0.035; // a faint glow over the whole region
    col += mix(nc, vec3(1.0, 0.8, 0.9), 0.35) * pow(fil, 3.0) * pow(nm, 1.4) * smoothstep(0.45, 0.8, neb) * 0.22;
    float dd = smoothstep(0.55, 0.8, fbm(q * 4.0 + w * 2.6 + 20.0, 7) * 0.5 + 0.5);
    col *= 1.0 - dd * nm * 0.75;

    // Stars: two lattices of them, many faint, fewer bright; thicker along the band.
    for (int layer = 0; layer < 2; layer++) {
      float S = layer == 0 ? 260.0 : 90.0;
      float chance = (layer == 0 ? 0.07 : 0.045) * (0.4 + 1.2 * band + 0.4 * dens);
      vec3 p = dir * S;
      vec3 i = floor(p), f = fract(p);
      for (int z = -1; z <= 1; z++)
      for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 o = hash33(i + g + float(layer) * 17.0);
        if (o.z > chance) continue;
        vec3 r = g + o - f;
        r -= dir * dot(r, dir); // distance across the sky, not through it
        float d = length(r) / S; // radians
        float b = layer == 0 ? pow(hash13(i + g + 3.0), 3.0) * 0.7 : pow(hash13(i + g + 5.0), 2.0) * 1.4;
        float t = hash13(i + g + 9.0);
        vec3 sc = mix(vec3(1.0, 0.72, 0.5), vec3(0.72, 0.84, 1.0), t);
        sc = mix(sc, vec3(1.0), 0.4);
        col += sc * b * exp(-d * d / (0.00062 * 0.00062));
      }
    }
    outColor = vec4(min(col, vec3(1.0)), 1.0);
    `,
    { srgb: true },
  )
}

// The brightest few thousand stars as points: crisp at any resolution, and bright enough (HDR) for bloom to catch.
// `planets` adds points that don't twinkle much: other worlds of the system, too far to show a disc.
export function brightStars(planets: { dir: THREE.Vector3; color: THREE.Color; size: number }[] = []) {
  const N = 1800
  const M = N + planets.length
  const pos = new Float32Array(M * 3), col = new Float32Array(M * 3), size = new Float32Array(M)
  planets.forEach((p, k) => {
    p.dir.clone().normalize().multiplyScalar(SKY_DIST * 0.98).toArray(pos, (N + k) * 3)
    col.set([p.color.r, p.color.g, p.color.b], (N + k) * 3)
    size[N + k] = p.size
  })
  const gN = new THREE.Vector3(0.25, 1.0, 0.35).normalize()
  const v = new THREE.Vector3()
  for (let i = 0; i < N; ) {
    v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
    const l = v.length()
    if (l > 1 || l < 0.05) continue
    v.divideScalar(l)
    const lat = v.dot(gN)
    if (Math.random() > 0.3 + 0.7 * Math.exp((-lat * lat) / 0.04)) continue
    v.multiplyScalar(SKY_DIST * 0.98).toArray(pos, i * 3)
    const b = 0.4 + Math.pow(Math.random(), 5) * 7
    const t = Math.random()
    const c = new THREE.Color().setRGB(1, 0.75, 0.55).lerp(new THREE.Color(0.7, 0.82, 1), t).lerp(new THREE.Color(1, 1, 1), 0.35)
    col.set([c.r * b, c.g * b, c.b * b], i * 3)
    size[i] = 1.0 + Math.pow(Math.random(), 4) * 2.2
    i++
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('size', new THREE.BufferAttribute(size, 1))
  const m = new THREE.ShaderMaterial({
    uniforms: { pixelRatio: { value: 1 }, time: { value: 0 }, gain: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      attribute vec3 color;
      attribute float size;
      uniform float pixelRatio, time, gain;
      varying vec3 vColor;
      void main() {
        float tw = 0.85 + 0.15 * sin(time * (1.5 + fract(position.x * 0.013) * 3.0) + position.y);
        vColor = color * tw * gain;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * pixelRatio * 1.3;
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      varying vec3 vColor;
      void main() {
        vec2 d = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(d, d);
        float core = exp(-r2 * 7.0);
        float spikes = (exp(-abs(d.x) * 14.0) + exp(-abs(d.y) * 14.0)) * exp(-r2 * 2.0) * 0.25;
        gl_FragColor = vec4(vColor * (core + spikes), 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
  const points = new THREE.Points(g, m)
  points.frustumCulled = false
  return points
}

// The sun: a white-hot disc in a warm corona with soft rays; bloom and the lens do the rest.
export function sunSprite() {
  const half = Math.tan(THREE.MathUtils.degToRad(16)) * SKY_DIST
  const m = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${LOGDEPTH_VERT_PARS}
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOGDEPTH_VERT}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_FRAG_PARS}
      uniform float time;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        float rc = 0.036; // the disc: ~0.6 degrees
        vec3 hot = vec3(1.0, 0.96, 0.9), warm = vec3(1.0, 0.72, 0.45);
        vec3 c = hot * smoothstep(rc * 1.04, rc * 0.92, r) * 60.0;
        c += hot * exp(-r / 0.022) * 10.0;
        c += warm * exp(-r / 0.09) * 0.9;
        c += warm * exp(-r / 0.35) * 0.07;
        if (r > 0.001) {
          float a = atan(vUv.y, vUv.x);
          float rays = pow(abs(cos(a * 4.0 + 0.3)), 60.0) + pow(abs(cos(a * 7.0 + time * 0.05)), 120.0) * 0.6;
          c += hot * rays * exp(-r / 0.16) * 0.5;
        }
        c *= smoothstep(1.0, 0.7, r);
        gl_FragColor = vec4(c, 1.0);
        ${LOGDEPTH_FRAG}
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), m)
  mesh.frustumCulled = false
  return mesh
}
