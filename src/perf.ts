import type * as THREE from 'three'

// Frame-time bookkeeping against AGENTS.md's budgets. `perf.report()` in the console; `?perf` in the URL logs it every
// ten seconds. Warns if shader programs appear after load (a material built mid-flight: a freeze).

const SIZE = 600

export class Perf {
  private ms = new Float32Array(SIZE)
  private n = 0
  private programs = 0
  private armed = false
  private sorted = new Float32Array(SIZE)
  private logT = 0
  readonly log = new URLSearchParams(location.search).has('perf')

  constructor(private renderer: THREE.WebGLRenderer) {}

  // after the loading screen: from now on the program count should hold
  arm() {
    this.programs = this.renderer.info.programs?.length ?? 0
    this.armed = true
  }

  frame(ms: number) {
    this.ms[this.n++ % SIZE] = ms
    const p = this.renderer.info.programs?.length ?? 0
    if (this.armed && p > this.programs) {
      console.warn(`[perf] shader programs ${this.programs} → ${p} after load: something compiled mid-flight`)
      this.programs = p
    }
    if (this.log && (this.logT += ms) > 10000) {
      this.logT = 0
      console.log('[perf]', this.report())
    }
  }

  report() {
    const k = Math.min(this.n, SIZE)
    if (!k) return { frames: 0 }
    this.sorted.set(this.ms.subarray(0, k))
    const s = this.sorted.subarray(0, k).sort()
    let sum = 0, over = 0
    for (let i = 0; i < k; i++) (sum += s[i]), (over += s[i] > 17.5 ? 1 : 0)
    const info = this.renderer.info
    return {
      fps: Math.round((1000 * k) / sum),
      avg: +(sum / k).toFixed(2),
      p99: +s[Math.min(k - 1, Math.floor(k * 0.99))].toFixed(1),
      max: +s[k - 1].toFixed(1),
      over17: over,
      frames: k,
      draws: info.render.calls,
      triangles: info.render.triangles,
      programs: info.programs?.length ?? 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
    }
  }
}
