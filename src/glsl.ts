// Shared GLSL: noise (3D simplex by Ian McEwan / Stefan Gustavson, MIT), fractal sums, hashes, craters.

export const NOISE = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// Fractal sum: octaves of noise, each twice as fine and half as strong. Roughly -1..1.
float fbm(vec3 p, int octaves) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < 10; i++) {
    if (i >= octaves) break;
    s += a * snoise(p);
    n += a;
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / n;
}

// Sharp crests (mountain ranges, gas streaks). 0..1.
float ridged(vec3 p, int octaves) {
  float a = 0.5, s = 0.0, n = 0.0, w = 1.0;
  for (int i = 0; i < 10; i++) {
    if (i >= octaves) break;
    float r = 1.0 - abs(snoise(p));
    r *= r;
    s += a * r * w;
    w = clamp(r * 1.5, 0.0, 1.0);
    n += a;
    p = p * 2.1 + vec3(5.3, 1.3, 7.7);
    a *= 0.5;
  }
  return s / n;
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// Impact craters on a lattice: a bowl inside, a raised rim, ejecta fading outward. ~-1..0.4
float craters(vec3 p, float chance) {
  vec3 i = floor(p), f = fract(p);
  float h = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(i + g);
    if (o.z > chance) continue;
    float rad = 0.18 + 0.3 * o.x * o.x;
    float d = length(g + o - f) / rad;
    float bowl = d < 1.0 ? (d * d - 1.0) : 0.0;
    float rr = (d - 1.0) * 3.5; // (pow() of a negative number is undefined in GLSL)
    float rim = exp(-rr * rr) * 0.3;
    h += bowl * 0.8 + rim;
  }
  return h;
}
`

// Three's logarithmic depth (the scene spans 1 m to 200 km): custom shaders must write it too.
export const LOGDEPTH_VERT_PARS = '#include <common>\n#include <logdepthbuf_pars_vertex>'
export const LOGDEPTH_VERT = '#include <logdepthbuf_vertex>'
export const LOGDEPTH_FRAG_PARS = '#include <logdepthbuf_pars_fragment>'
export const LOGDEPTH_FRAG = '#include <logdepthbuf_fragment>'
