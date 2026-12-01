import * as THREE from 'three'

// Lamps without lights. AGENTS.md: the scene has a fixed set of real lights, and adding one recompiles every material.
// So floodlights, pad lights and cave lamps are "light decals": a fixed-size uniform array the terrain and base shaders
// read. Each frame the 16 lamps nearest the camera go into it (camera-relative positions); the rest wait their turn.
// Every shader that reads them loops over the filled slots for every pixel, so a lamp that can't light anything seen
// stays out: one whose reach is all outside the view, or one on the other side of the dome's glass from the eye (from
// inside it's opaque). Under the dome that's all of them by day (the lanterns are off), and the loop ends at once.

export const MAX_LAMPS = 16

export const lampUniforms = {
  uLampPos: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4()) }, // xyz camera-relative, w reach (m)
  uLampCol: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3()) }, // linear colour × intensity
}

// GLSL: add the lamps' light on a surface with albedo `alb`, normal `n`, at camera-relative `p`.
export const LAMP_GLSL = /* glsl */ `
  uniform vec4 uLampPos[${MAX_LAMPS}];
  uniform vec3 uLampCol[${MAX_LAMPS}];
  vec3 lampLight(vec3 alb, vec3 n, vec3 p) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      vec4 lp = uLampPos[i];
      if (lp.w <= 0.0) break; // (the nearest come first, the empty slots last)
      vec3 L = lp.xyz - p;
      float d2 = dot(L, L);
      float r2 = lp.w * lp.w;
      if (d2 >= r2 || d2 < 1e-6) continue;
      float a = 1.0 - d2 / r2;
      a = a * a / (1.0 + d2 * 0.08);
      sum += uLampCol[i] * a * (max(dot(n, L * inversesqrt(d2)), 0.0) * 0.85 + 0.15);
    }
    return alb * sum;
  }
`

type Lamp = { local: THREE.Vector3; color: THREE.Vector3; reach: number; parent: THREE.Object3D; on: () => number; zone: number }

const _p = new THREE.Vector3()
const _s = new THREE.Sphere()

export class Lamps {
  private all: Lamp[] = []
  private d2: number[] = []
  private order: number[] = []
  private byReach = (a: number, b: number) => this.d2[a] - this.d2[b]

  // `color` is linear RGB times intensity; `on` (0..1) lets a lamp blink or switch off; `zone` 1 is under the dome.
  // Returns its colour (× intensity), to change later.
  add(parent: THREE.Object3D, local: THREE.Vector3, color: THREE.Color, intensity: number, reach: number, on: () => number = () => 1, zone = 0) {
    const l = { local: local.clone(), color: new THREE.Vector3(color.r, color.g, color.b).multiplyScalar(intensity), reach, parent, on, zone }
    this.all.push(l)
    this.d2.push(0)
    this.order.push(this.order.length)
    return l.color
  }

  // After matrices are updated (camera-relative, via the floating origin). `view`: the camera's frustum; `zone`: the
  // eye's (1 well inside the dome: then only its own lamps can light what's seen, -1 for any).
  update(enabled: boolean, view?: THREE.Frustum, zone = -1) {
    const P = lampUniforms.uLampPos.value, C = lampUniforms.uLampCol.value
    const n = this.all.length
    for (let i = 0; i < n; i++) {
      const l = this.all[i]
      _p.copy(l.local).applyMatrix4(l.parent.matrixWorld)
      const seen = (zone < 0 || l.zone === zone) && (!view || view.intersectsSphere(_s.set(_p, l.reach)))
      this.d2[i] = seen && l.on() > 0.01 ? _p.lengthSq() - l.reach * l.reach : Infinity
    }
    const d2 = this.d2
    this.order.sort(this.byReach) // ~50 numbers, in place
    for (let k = 0; k < MAX_LAMPS; k++) {
      const i = this.order[k]
      if (!enabled || k >= n || !Number.isFinite(d2[i])) {
        P[k].w = 0
        continue
      }
      const l = this.all[i]
      _p.copy(l.local).applyMatrix4(l.parent.matrixWorld)
      P[k].set(_p.x, _p.y, _p.z, l.reach)
      C[k].copy(l.color).multiplyScalar(l.on())
    }
  }
}
