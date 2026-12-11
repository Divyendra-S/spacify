// Sound for LONG LIGHT. Everything is synthesized with the Web Audio API: no files, no dependencies.
//
// The vacuum rule: space carries no sound. You hear only what reaches you through something solid or through the
// air you carry: the engines as rumble through the hull, footsteps as thuds through the suit and your body, the
// suit's fan and your breath, the radio. So the mix is low, muffled and quiet, and nothing is shrill.
//
// Continuous layers (engine, suit, hiss, hum) are persistent nodes built once in start(). Their per-frame calls only
// nudge AudioParams with setTargetAtTime, and only when a value has moved, so they cost a few comparisons. One-shots
// build a few short-lived nodes, which is fine because they're rare. Before start() every call is a no-op.

const MASTER = 0.5
const TC = 0.08 // smoothing time constant for the continuous layers, seconds
const CHIME = [1, 1.259921, 1.498307] // root, major third, fifth
const BELL = [0.5, 0.05, 1, 0.1, 1.19, 0.05, 1.5, 0.035, 2, 0.03, 2.66, 0.015] // a bell's partials (hum, prime, minor third, fifth, octave…) and how loud
const PAD = [110, 164.81, 220, 277.18, 329.63, 493.88] // A major add9, spread wide

/** Clamp to 0..1; NaN becomes 0 (a NaN target would throw). */
const clamp01 = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0)

/** An AudioParam that remembers its last target, so calling it every frame is cheap. */
class Knob {
  constructor(private readonly ctx: AudioContext, private readonly p: AudioParam, private v = p.value) {}
  set(v: number, tc = TC): void {
    if (v === this.v || (v !== 0 && Math.abs(v - this.v) <= 0.005 * Math.max(1, Math.abs(v)))) return
    this.v = v
    this.p.setTargetAtTime(v, this.ctx.currentTime, tc)
  }
}

/** Builds the continuous layers once: every node here lives for the whole session. */
function layers(ctx: AudioContext, master: AudioNode, src: AudioNode) {
  const bq = (type: BiquadFilterType, frequency: number, Q: number, input?: AudioNode): BiquadFilterNode => {
    const n = new BiquadFilterNode(ctx, { type, frequency, Q })
    input?.connect(n)
    return n
  }
  const out = (input: AudioNode, v = 0, to: AudioNode = master): GainNode => {
    const g = new GainNode(ctx, { gain: v })
    input.connect(g).connect(to)
    return g
  }
  const osc = (type: OscillatorType, frequency: number, detune: number, to: AudioNode, level = 1): Knob => {
    const o = new OscillatorNode(ctx, { type, frequency, detune })
    out(o, level, to)
    o.start()
    return new Knob(ctx, o.frequency)
  }
  const k = (p: AudioParam): Knob => new Knob(ctx, p)

  // Engine, heard through the hull: rumble (lowpassed noise), hum (two detuned saws), the belly hover jets
  // (band-passed noise, breathier) and the afterburner's roar.
  const rumble = bq('lowpass', 80, 0.7, src)
  const humLp = bq('lowpass', 150, 0.7)
  const hover = bq('bandpass', 520, 0.9, src)
  const boost = bq('lowpass', 300, 0.8, src)
  // The suit's fan, your breath, the airlock's pumps and the lift motor.
  const fan = bq('lowpass', 1400, 0.5, bq('highpass', 250, 0.5, src))
  const breath = bq('bandpass', 450, 1.4, src)
  const hiss = bq('bandpass', 600, 0.7, src)
  const motor = new GainNode(ctx)
  return {
    rumble: k(out(rumble).gain), rumbleF: k(rumble.frequency),
    hum1: osc('sawtooth', 34, 0, humLp), hum2: osc('sawtooth', 34, 14, humLp), humG: k(out(humLp).gain),
    hoverG: k(out(hover).gain), hoverF: k(hover.frequency),
    boostG: k(out(boost).gain), boostF: k(boost.frequency),
    fanG: k(out(fan).gain),
    breathG: k(out(breath).gain), breathF: k(breath.frequency),
    hissG: k(out(hiss).gain), hissF: k(hiss.frequency),
    motor1: osc('sine', 52, 0, motor), motor2: osc('triangle', 104, 0, motor, 0.5), motorG: k(out(motor).gain),
  }
}

class Sound {
  muted = false
  private ctx: AudioContext | null = null
  private master!: GainNode
  private noise!: AudioBuffer
  private k!: ReturnType<typeof layers>
  private breath = 0 // breathing phase, 0..1
  private lastT = 0

  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined)
      return
    }
    if (typeof AudioContext === 'undefined') return
    let ctx: AudioContext
    try {
      ctx = new AudioContext()
    } catch {
      return
    }
    const master = new GainNode(ctx, { gain: this.muted ? 0 : MASTER })
    // A gentle compressor as a safety net, so stacked sounds never clip.
    master.connect(new DynamicsCompressorNode(ctx, { threshold: -12, ratio: 4 })).connect(ctx.destination)
    const sr = ctx.sampleRate, noise = ctx.createBuffer(1, sr * 2, sr), d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const src = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true })
    src.start()

    this.k = layers(ctx, master, src)
    this.master = master
    this.noise = noise
    this.lastT = ctx.currentTime
    this.ctx = ctx
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined)
  }

  toggleMute(): void {
    this.muted = !this.muted
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER, this.ctx.currentTime, 0.1)
  }

  // ---- Continuous layers: call every frame ----

  engine(main: number, hover: number, boost: number): void {
    if (!this.ctx) return
    const k = this.k, m = Math.pow(clamp01(main / 1.6), 0.6), h = clamp01(hover), b = clamp01(boost)
    const f = 34 * (1 + 0.3 * m + 0.15 * b)
    k.rumble.set(5 * m)
    k.rumbleF.set(80 + 140 * m + 120 * b)
    k.hum1.set(f)
    k.hum2.set(f)
    k.humG.set(0.06 * m + 0.03 * b)
    k.hoverG.set(h)
    k.hoverF.set(520 + 260 * h)
    k.boostG.set(2.4 * b)
    k.boostF.set(300 + 400 * b)
  }

  suit(on: boolean, exertion: number): void {
    if (!this.ctx) return
    const k = this.k, now = this.ctx.currentTime
    let dt = now - this.lastT
    this.lastT = now
    if (!on) {
      k.fanG.set(0)
      k.breathG.set(0)
      return
    }
    if (dt < 0 || dt > 0.25) dt = 0 // a pause or a hidden tab shouldn't skip breaths
    const e = clamp01(exertion)
    const p = (this.breath = (this.breath + dt * (0.22 + 0.33 * e)) % 1)
    // Inhale over the first 40% of a breath, a softer exhale over the next 45%, then a pause.
    const env = p < 0.4 ? Math.sin((p / 0.4) * Math.PI) : p < 0.85 ? 0.7 * Math.sin(((p - 0.4) / 0.45) * Math.PI) : 0
    k.fanG.set(0.08)
    k.breathG.set(env * (0.3 + 0.6 * e), 0.05)
    k.breathF.set(p < 0.4 ? 620 : 420, 0.15)
  }

  hiss(level: number): void {
    if (!this.ctx) return
    const l = clamp01(level)
    this.k.hissG.set(0.6 * l)
    this.k.hissF.set(600 + 500 * l)
  }

  hum(level: number): void {
    if (!this.ctx) return
    const l = clamp01(level), f = 52 + 6 * l
    this.k.motorG.set(0.12 * l)
    this.k.motor1.set(f)
    this.k.motor2.set(2 * f)
  }

  // ---- One-shots ----

  step(outside: boolean, strength: number): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, s = 0.3 + 0.7 * clamp01(strength), r = 0.92 + Math.random() * 0.16
    if (outside) {
      this.burst(t, 0.14, 'lowpass', 320 * r, 120, 0.7, 1.6 * s)
      this.tone(t, 0.16, 'sine', 70 * r, 46, 0.22 * s)
    } else {
      this.burst(t, 0.08, 'bandpass', 1300 * r, 700, 1.6, 0.9 * s)
      this.tone(t, 0.11, 'sine', 95 * r, 60, 0.16 * s)
      this.tone(t, 0.06, 'triangle', 380 * r, 360 * r, 0.03 * s) // the grating rings, just
    }
  }

  land(speed: number): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, v = clamp01(speed / 6)
    this.tone(t, 0.3 + 0.3 * v, 'sine', 64, 34, 0.25 + 0.3 * v)
    this.burst(t, 0.35 + 0.25 * v, 'lowpass', 260 + 300 * v, 70, 0.8, 2 + 3 * v)
  }

  jump(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.tone(t, 0.12, 'sine', 85, 55, 0.18)
    this.burst(t, 0.1, 'lowpass', 400, 150, 0.7, 1)
  }

  blip(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.tone(t, 0.09, 'sine', 880, 880, 0.08, 0.004)
    this.tone(t, 0.09, 'square', 880, 880, 0.012, 0.004, 1600)
    this.tone(t + 0.13, 0.11, 'sine', 1320, 1320, 0.07, 0.004)
    this.burst(t, 0.32, 'bandpass', 1800, 1500, 0.9, 0.12, 0.01) // static
  }

  chime(n = 0): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, up = Math.pow(2, Math.min(Math.max(n, 0), 7) / 12)
    for (let i = 0; i < 3; i++) {
      const f = 523.25 * up * CHIME[i], at = t + i * 0.075
      this.tone(at, 0.45, 'sine', f, f, 0.07, 0.006)
      this.tone(at, 0.25, 'triangle', 2 * f, 2 * f, 0.012, 0.006)
    }
  }

  gate(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.burst(t, 0.4, 'bandpass', 500, 2200, 1.2, 0.9, 0.12)
    this.tone(t + 0.05, 0.5, 'sine', 784, 784, 0.06, 0.01)
    this.tone(t + 0.05, 0.35, 'sine', 1175, 1175, 0.025, 0.01)
  }

  door(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.tone(t, 0.85, 'sawtooth', 70, 140, 0.05, 0.06, 650, 0.55) // the servo whirr, gliding up
    this.tone(t + 0.8, 0.2, 'sine', 70, 45, 0.18) // the clunk as it seats
    this.burst(t + 0.8, 0.12, 'lowpass', 400, 120, 0.7, 1)
  }

  /** A town's alarm bell: three strokes, each a bell's partials dying away. */
  bell(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 3; i++)
      for (let k = 0; k < BELL.length; k += 2) this.tone(t + i * 0.6, 2.4 / (1 + k * 0.15), 'sine', 330 * BELL[k], 330 * BELL[k], BELL[k + 1], 0.003)
  }

  /** Steel on steel (a parry, a blocked blow). */
  clang(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, r = 0.9 + Math.random() * 0.2
    this.burst(t, 0.06, 'highpass', 3000, 3000, 0.7, 0.5)
    for (const [f, g] of [[1, 0.05], [2.76, 0.04], [5.4, 0.03], [8.93, 0.02]]) this.tone(t, 0.5 / Math.sqrt(f), 'sine', 760 * r * f, 760 * r * f, g, 0.002)
  }

  /** A blade through the air. */
  swish(): void {
    if (!this.ctx || this.muted) return
    this.burst(this.ctx.currentTime, 0.22, 'bandpass', 600, 2400, 2.5, 0.35, 0.06)
  }

  /** A fist or a foot through the air: shorter and lower than a blade's. */
  whiff(power = 0.5): void {
    if (!this.ctx || this.muted) return
    this.burst(this.ctx.currentTime, 0.12 + 0.08 * power, 'bandpass', 400, 1200, 1.8, 0.25 + 0.2 * power, 0.03)
  }

  /** A fist or a foot landing (isles/combat.ts): the body's thump under a slap of skin and cloth; harder, deeper. */
  punch(power = 0.5): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, r = 0.85 + Math.random() * 0.3, v = 0.5 + 0.5 * clamp01(power)
    this.tone(t, 0.16 + 0.1 * v, 'sine', 140 * r, 45, 0.55 * v, 0.002)
    this.burst(t, 0.07, 'bandpass', 1800 * r, 900, 1.1, 1.3 * v, 0.001)
    this.burst(t, 0.2 * v, 'lowpass', 420 * r, 120, 0.9, 1.1 * v, 0.002)
  }

  /** A blade going in: a short, wet tearing and the body's thump. */
  stab(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, r = 0.9 + Math.random() * 0.2
    this.burst(t, 0.09, 'bandpass', 2600 * r, 1400, 3, 0.9, 0.002)
    this.burst(t + 0.03, 0.18, 'bandpass', 700 * r, 300, 2.2, 0.8, 0.01)
    this.tone(t, 0.18, 'sine', 110 * r, 55, 0.4, 0.003)
  }

  /** A sword's blow landing: steel through cloth, and the thump. */
  cut(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, r = 0.9 + Math.random() * 0.2
    this.burst(t, 0.14, 'bandpass', 1900 * r, 700, 1.6, 1.0, 0.002)
    this.tone(t, 0.22, 'sine', 120 * r, 50, 0.45, 0.003)
    this.tone(t, 0.12, 'triangle', 1300 * r, 1200 * r, 0.03, 0.002)
  }

  /** A blow caught on a forearm or a guard: dull, short. */
  block(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, r = 0.9 + Math.random() * 0.2
    this.burst(t, 0.06, 'bandpass', 1100 * r, 800, 1.5, 0.7, 0.001)
    this.tone(t, 0.08, 'sine', 220 * r, 150, 0.25, 0.002)
  }

  /** A fight's end for someone: a deep hit under it all. */
  finish(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.tone(t, 0.6, 'sine', 70, 32, 0.6, 0.004)
    this.burst(t, 0.35, 'lowpass', 300, 80, 0.8, 0.9, 0.004)
    this.tone(t + 0.02, 0.5, 'triangle', 196, 98, 0.05, 0.01, 900)
  }

  /** A smoke bomb bursting: a pop and a long hiss. */
  smoke(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.burst(t, 0.12, 'lowpass', 700, 200, 0.7, 1.4)
    this.burst(t + 0.05, 2.4, 'highpass', 3000, 1200, 0.6, 0.35, 0.2)
  }

  warn(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 2; i++) this.tone(t + i * 0.26, 0.2, 'square', 98, 96, 0.05, 0.01, 520, 0.12)
  }

  boostKick(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.burst(t, 0.7, 'lowpass', 1400, 110, 1, 2.6, 0.02)
    this.tone(t, 0.45, 'sine', 60, 34, 0.28, 0.01)
  }

  reveal(): void {
    if (!this.ctx || this.muted) return
    const ctx = this.ctx, t = ctx.currentTime
    const f = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.6 })
    f.frequency.setValueAtTime(220, t)
    f.frequency.exponentialRampToValueAtTime(1600, t + 2.6)
    f.frequency.exponentialRampToValueAtTime(260, t + 5.5)
    f.connect(this.env(t, 5.6, 0.035, 2.2, 0.8))
    // Each note is a sine and a saw a few cents apart; their slow beating is the shimmer.
    for (let i = 0; i < PAD.length * 2; i++) {
      const j = i >> 1, saw = (i & 1) === 1, detune = (saw ? 1 : -1) * (4 + 2 * j)
      const o = new OscillatorNode(ctx, { type: saw ? 'sawtooth' : 'sine', frequency: PAD[j], detune })
      o.connect(f)
      o.start(t)
      o.stop(t + 5.7)
    }
  }

  // ---- The old town: its houses, the things you throw about, the fireworks (city/, fx/fireworks.ts) ----

  /** A house's door: its hinge's creak as it swings, and the latch when it shuts. */
  creak(opening: boolean): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, r = 0.9 + Math.random() * 0.2
    this.tone(t, 0.55, 'sawtooth', 190 * r, opening ? 240 * r : 150 * r, 0.018, 0.08, 900, 0.2)
    this.burst(t, 0.5, 'bandpass', 1400 * r, 1100 * r, 6, 0.08, 0.05)
    if (!opening) {
      this.burst(t + 0.62, 0.09, 'bandpass', 1800, 900, 2, 0.5)
      this.tone(t + 0.62, 0.14, 'sine', 120, 70, 0.14)
    }
  }

  /** A light switch, a radio's knob, the stove's tap. */
  click(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.burst(t, 0.035, 'highpass', 2500, 2400, 1, 0.35, 0.001)
    this.tone(t, 0.04, 'square', 1800, 1200, 0.015, 0.001, 3000)
  }

  /** Something thrown hits something: harder, louder and lower. */
  thud(speed: number, soft = false): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, v = clamp01(speed / 12), r = 0.85 + Math.random() * 0.3
    if (soft) this.burst(t, 0.18, 'lowpass', 500 * r, 150, 0.7, 0.6 * v)
    else {
      this.burst(t, 0.16 + 0.1 * v, 'bandpass', 700 * r, 250, 1.4, 1.4 * v)
      this.tone(t, 0.2, 'sine', 110 * r, 60, 0.3 * v)
      this.tone(t, 0.09, 'triangle', 420 * r, 380 * r, 0.05 * v)
    }
  }

  /** A ball kicked. */
  kick(speed: number): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, v = 0.3 + 0.7 * clamp01(speed / 10)
    this.tone(t, 0.12, 'sine', 180, 90, 0.35 * v)
    this.burst(t, 0.07, 'bandpass', 1500, 800, 1.2, 1.2 * v)
  }

  /** A trampoline or a bed throws you back up: its springs. */
  boing(speed: number, bed = false): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, v = clamp01(speed / 8)
    if (bed) {
      this.burst(t, 0.25, 'lowpass', 600, 200, 0.8, 0.8 * v)
      this.tone(t, 0.3, 'triangle', 160, 240, 0.05 * v, 0.01, 1200)
      return
    }
    this.tone(t, 0.5, 'sine', 95, 210 + 90 * v, 0.3 * (0.4 + 0.6 * v), 0.005)
    this.tone(t, 0.6, 'triangle', 330, 250, 0.06 * v, 0.005, 1800)
    for (let i = 0; i < 3; i++) this.tone(t + 0.02 * i, 0.4, 'sawtooth', 620 + i * 140, 520 + i * 100, 0.012 * v, 0.005, 2500) // the springs ring
    this.burst(t, 0.15, 'lowpass', 300, 120, 0.7, 1.2 * v)
  }

  /** A goal: the town cheers (there's no crowd, but there's a horn on the cart). */
  cheer(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 3; i++) this.tone(t + i * 0.32, i === 2 ? 0.9 : 0.26, 'sawtooth', 466, 466, 0.06, 0.01, 2200, i === 2 ? 0.5 : 0.1)
    for (let i = 0; i < 3; i++) this.tone(t + i * 0.32, i === 2 ? 0.9 : 0.26, 'sawtooth', 587, 587, 0.04, 0.01, 2200, i === 2 ? 0.5 : 0.1)
    this.burst(t, 2.4, 'bandpass', 900, 1300, 0.8, 0.5, 0.4)
    this.tone(t + 0.1, 0.9, 'sine', 1800, 2600, 0.03, 0.05) // a whistle
    this.tone(t + 0.6, 0.5, 'sine', 2400, 1700, 0.025, 0.05)
  }

  /** A shell goes up: its whistle and the rush of its charge. `gain`: 0..1 with distance. */
  whoosh(gain: number): void {
    if (!this.ctx || this.muted || gain < 0.01) return
    const t = this.ctx.currentTime
    this.burst(t, 0.12, 'lowpass', 600, 200, 0.7, 1.6 * gain) // the mortar's thump
    this.tone(t, 0.25, 'sine', 80, 50, 0.25 * gain)
    this.burst(t + 0.05, 1.7, 'bandpass', 500, 2600, 3, 0.35 * gain, 0.2)
    this.tone(t + 0.1, 1.5, 'sine', 900 + Math.random() * 400, 2400 + Math.random() * 800, 0.012 * gain, 0.3)
  }

  /** A shell bursts `delay` s ago (the sound's on its way: 343 m/s under the dome); crackling after, for glitter. */
  boom(delay: number, gain: number, crackle: boolean): void {
    if (!this.ctx || this.muted || gain < 0.01) return
    const t = this.ctx.currentTime + delay, g = Math.min(1, gain)
    this.burst(t, 1.8, 'lowpass', 1600, 60, 0.7, 3.2 * g, 0.004)
    this.tone(t, 1.1, 'sine', 72, 32, 0.45 * g, 0.004)
    this.burst(t + 0.05, 2.6, 'lowpass', 300, 60, 0.5, 0.8 * g, 0.2) // its echo off the glass
    if (crackle)
      for (let i = 0; i < 26; i++) {
        const at = t + 0.7 + Math.random() * 1.8
        this.burst(at, 0.03, 'bandpass', 2500 + Math.random() * 3000, 2000, 2, 0.5 * g, 0.001)
      }
  }

  // ---- Magic (fx/magic.ts): bright, glassy and a little unearthly, so it never passes for machinery

  /** A bolt leaves your hand: a rising whistle over a crackle. */
  zap(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.tone(t, 0.35, 'sine', 420, 1900, 0.09, 0.005)
    this.tone(t, 0.3, 'triangle', 840, 2600, 0.025, 0.005)
    this.burst(t, 0.3, 'bandpass', 2400, 5200, 2, 0.35, 0.004)
    this.burst(t, 0.12, 'lowpass', 800, 200, 0.7, 0.5, 0.002)
  }

  /** A bolt bursts (`gain`: 0..1 with distance): a thump, a ring and a shower of sparkle. */
  pop(gain: number): void {
    if (!this.ctx || this.muted || gain < 0.01) return
    const t = this.ctx.currentTime, g = clamp01(gain)
    this.burst(t, 0.7, 'lowpass', 2200, 80, 0.7, 2.2 * g, 0.003)
    this.tone(t, 0.5, 'sine', 140, 45, 0.35 * g, 0.003)
    for (let i = 0; i < 3; i++) this.tone(t + 0.02 * i, 0.9, 'sine', 1046.5 * CHIME[i], 1046.5 * CHIME[i] * 0.97, 0.03 * g, 0.004)
    for (let i = 0; i < 10; i++) this.burst(t + 0.08 + Math.random() * 0.5, 0.04, 'bandpass', 4000 + Math.random() * 3000, 3000, 3, 0.25 * g, 0.001)
  }

  /** A blink: drawn in, then out the other side. */
  blink(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.burst(t, 0.22, 'bandpass', 300, 3500, 2, 0.5, 0.15)
    this.tone(t, 0.22, 'sine', 300, 1400, 0.07, 0.15)
    this.tone(t + 0.2, 0.6, 'sine', 1760, 1700, 0.05, 0.004)
    this.tone(t + 0.2, 0.6, 'sine', 2217, 2150, 0.03, 0.004)
    this.burst(t + 0.2, 0.4, 'highpass', 5000, 3000, 1, 0.25, 0.003)
  }

  /** A slam into the ground: a deep blow and its rumble. `speed`: how hard (m/s). */
  slam(speed: number): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, g = clamp01(0.5 + speed / 40)
    this.burst(t, 1.2, 'lowpass', 900, 40, 0.8, 3.0 * g, 0.002)
    this.tone(t, 0.9, 'sine', 90, 28, 0.6 * g, 0.002)
    this.tone(t, 0.5, 'triangle', 180, 50, 0.12 * g, 0.002, 600)
    this.burst(t + 0.05, 1.8, 'lowpass', 260, 50, 0.5, 0.9 * g, 0.2) // the rumble
    for (let i = 0; i < 3; i++) this.tone(t + 0.04 * i, 1.4, 'sine', 523.25 * CHIME[i], 523.25 * CHIME[i], 0.025 * g, 0.01)
  }

  /** Telekinesis takes hold: a chord swelling up. */
  lift(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 3; i++) this.tone(t, 0.8, 'sine', 220 * CHIME[i], 330 * CHIME[i], 0.05, 0.25)
    this.burst(t, 0.6, 'bandpass', 600, 2400, 4, 0.2, 0.3)
  }

  /** And lets go, hard. */
  fling(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.burst(t, 0.5, 'bandpass', 500, 3500, 1.5, 0.7, 0.01)
    this.tone(t, 0.3, 'sine', 660, 1320, 0.05, 0.005)
  }

  /** Time slows (`on`) or comes back: a long fall in pitch, or a rise. */
  slowmo(on: boolean): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    if (on) {
      this.tone(t, 1.4, 'sawtooth', 520, 60, 0.05, 0.01, 900)
      this.tone(t, 1.6, 'sine', 160, 40, 0.3, 0.01)
      this.burst(t, 1.2, 'lowpass', 3000, 120, 0.7, 0.8, 0.01)
    } else {
      this.tone(t, 0.7, 'sawtooth', 60, 520, 0.04, 0.2, 900)
      this.burst(t, 0.6, 'bandpass', 300, 3000, 1, 0.4, 0.3)
    }
  }

  /** A new figure takes shape: a run of bells, up. */
  summon(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    const run = [0, 4, 7, 12, 16, 19, 24]
    run.forEach((n, i) => {
      const f = 523.25 * Math.pow(2, n / 12)
      this.tone(t + i * 0.06, 0.9, 'sine', f, f, 0.045, 0.004)
      this.tone(t + i * 0.06, 0.4, 'triangle', 2 * f, 2 * f, 0.01, 0.004)
    })
    this.burst(t, 1.0, 'highpass', 6000, 4000, 1, 0.2, 0.3)
  }

  // the wind as you fly (under the dome: outside there's no air to hear). `level` 0..1; call each frame.
  private windG: Knob | null = null
  private windF: Knob | null = null
  soar(level: number): void {
    if (!this.ctx) return
    if (!this.windG) {
      const ctx = this.ctx, src = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true })
      const f = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 400, Q: 0.8 }), g = new GainNode(ctx, { gain: 0 })
      src.connect(f).connect(g).connect(this.master)
      src.start(0, 0.7)
      this.windG = new Knob(ctx, g.gain)
      this.windF = new Knob(ctx, f.frequency)
    }
    const l = clamp01(level)
    this.windG.set(0.5 * l * l, 0.15)
    this.windF!.set(300 + 1500 * l, 0.15)
  }

  // The radio: a little band (a bass, a chord on the off-beat, a tune on top) made up as it plays, heard through the
  // set's small speaker. `level`: 0 off, else how loud it reaches you (by distance, through walls). Call each frame.
  private radioOut: GainNode | null = null
  private radioNext = 0
  private radioStep = 0
  private radioKey = 0
  private radioNote = 0
  private radioLevel = 0
  // (`live`: a band playing in the open, not through a set's speaker: the Isles' fire)
  private radioBox: BiquadFilterNode[] = []
  radio(level: number, live = false): void {
    if (!this.ctx || this.muted) return
    const ctx = this.ctx, now = ctx.currentTime
    if (!this.radioOut) {
      const out = new GainNode(ctx, { gain: 0 })
      const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 260, Q: 0.7 })
      const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3400, Q: 0.9 })
      const box = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1100, Q: 1.2, gain: 5 })
      out.connect(hp).connect(lp).connect(box).connect(this.master)
      this.radioOut = out
      this.radioBox = [hp, lp, box]
      if (live) (hp.frequency.value = 50), (lp.frequency.value = 7000), (box.gain.value = 0)
    }
    const target = clamp01(level) * 0.5
    if (Math.abs(this.radioLevel - target) > 0.003) this.radioOut.gain.setTargetAtTime((this.radioLevel = target), now, 0.08)
    if (level <= 0.001) {
      this.radioNext = 0
      return
    }
    if (this.radioNext < now) {
      this.radioNext = now + 0.05
      this.radioKey = [0, 2, 5, 7, -3][Math.floor(Math.random() * 5)]
    }
    const e8 = 60 / 112 / 2, to = this.radioOut
    const PROG = [0, 7, 9, 5, 0, 5, 7, 7], MAJ = [0, 4, 7], MIN = [0, 3, 7], SCALE = [0, 2, 4, 7, 9, 12, 14, 16]
    const hz = (semi: number) => 220 * Math.pow(2, (semi + this.radioKey) / 12)
    while (this.radioNext < now + 0.3) {
      const t = this.radioNext, step = this.radioStep, bar = Math.floor(step / 8) % PROG.length, beat = step % 8
      const root = PROG[bar], chord = root === 9 ? MIN : MAJ
      if (beat === 0 || beat === 4) this.tone(t, e8 * 1.8, 'triangle', hz(root - 24), hz(root - 24), 0.16, 0.005, 700, 0, to)
      if (beat === 6) this.tone(t, e8 * 0.9, 'triangle', hz(root - 17), hz(root - 17), 0.1, 0.005, 700, 0, to)
      if (beat % 2 === 1) for (const c of chord) this.tone(t, e8 * 0.6, 'square', hz(root + c - 12), hz(root + c - 12), 0.022, 0.003, 1800, 0, to)
      if (beat === 2 || beat === 6) this.burst(t, 0.05, 'highpass', 6000, 5000, 1, 0.12, 0.001, to) // a brush on the snare
      // the tune: a walk over the scale, landing on the chord's notes on the strong beats
      if (Math.random() < (beat % 2 === 0 ? 0.85 : 0.45)) {
        this.radioNote = Math.max(0, Math.min(SCALE.length - 1, this.radioNote + Math.floor(Math.random() * 5) - 2))
        let n = SCALE[this.radioNote]
        if (beat === 0) n = root + chord[Math.floor(Math.random() * 3)]
        const f = hz(n + 12), len = e8 * (Math.random() < 0.3 ? 1.9 : 0.95)
        this.tone(t, len, 'sine', f, f, 0.07, 0.01, 0, len * 0.4, to)
        this.tone(t, len * 0.7, 'triangle', f * 2, f * 2, 0.012, 0.01, 0, 0, to)
      }
      this.radioNext += e8
      this.radioStep++
    }
  }

  // ---- The Isles (isles/): the open air. `isles()` once a frame: the wind, the lake lapping at its shore, the falls,
  // the fire, the rain; birds by day and crickets, frogs and an owl by night (each scheduled a little ahead, as the
  // radio's notes are). The rest are one-shots: footsteps on grass, wood or stone, splashes, a fish taking the bait.
  private isl: { windG: Knob; windF: Knob; lapG: Knob; fallsG: Knob; fireG: Knob; rainG: Knob; crk: GainNode[] } | null = null
  private birdT = 0
  private crkT = [0, 0]
  private owlT = 8
  private frogT = 0
  private crackT = 0
  isles(wind: number, lap: number, falls: number, fire: number, rain: number, night: number, meadow: number, water: number): void {
    if (!this.ctx) return
    const ctx = this.ctx, now = ctx.currentTime
    if (!this.isl) {
      const loop = (f: BiquadFilterNode, at: number) => {
        const s = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true })
        s.connect(f)
        s.start(0, at)
        return f
      }
      const chain = (input: AudioNode, ...fs: BiquadFilterNode[]) => {
        let n = input
        for (const f of fs) n = n.connect(f)
        const g = new GainNode(ctx, { gain: 0 })
        n.connect(g).connect(this.master)
        return g
      }
      const wf = loop(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 420, Q: 0.6 }), 0.3)
      const lf = loop(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520, Q: 0.8 }), 1.1)
      const ff = loop(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1100, Q: 0.5 }), 0.9)
      const fi = loop(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260, Q: 0.7 }), 1.5)
      const rf = loop(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 1800, Q: 0.5 }), 0.5)
      // crickets: a tone chopped by a square wave, gated in chirps (two of them, a little apart in pitch)
      const crk = [4300, 4750].map((f, i) => {
        const o = new OscillatorNode(ctx, { type: 'sine', frequency: f }), chop = new GainNode(ctx, { gain: 0.5 })
        const lfo = new OscillatorNode(ctx, { type: 'square', frequency: 26 + i * 5 }), depth = new GainNode(ctx, { gain: 0.5 })
        lfo.connect(depth).connect(chop.gain)
        const gate = new GainNode(ctx, { gain: 0 })
        o.connect(chop).connect(gate).connect(this.master)
        o.start()
        lfo.start()
        return gate
      })
      this.isl = {
        windG: new Knob(ctx, chain(wf).gain), windF: new Knob(ctx, wf.frequency), lapG: new Knob(ctx, chain(lf).gain),
        fallsG: new Knob(ctx, chain(ff).gain), fireG: new Knob(ctx, chain(fi).gain),
        rainG: new Knob(ctx, chain(rf, new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 9000, Q: 0.5 })).gain), crk,
      }
    }
    const k = this.isl, m = this.muted ? 0 : 1, w = clamp01(wind)
    k.windG.set(m * (0.05 + 0.3 * w * w), 0.6)
    k.windF.set(300 + 520 * w, 0.6)
    k.lapG.set(m * 0.55 * clamp01(lap), 0.25)
    k.fallsG.set(m * 0.35 * clamp01(falls), 0.3)
    k.fireG.set(m * 0.7 * clamp01(fire), 0.3)
    k.rainG.set(m * 0.16 * clamp01(rain), 0.8)
    if (this.muted) return
    const day = 1 - clamp01(night), mead = clamp01(meadow)
    // the fire: crackles and pops
    if (fire > 0.02 && now > this.crackT) {
      this.crackT = now + 0.04 + Math.random() * 0.25
      this.burst(now, 0.02 + Math.random() * 0.04, 'highpass', 1500 + Math.random() * 3000, 900, 0.8, (0.4 + Math.random()) * fire, 0.001)
      if (Math.random() < 0.1) this.tone(now, 0.05, 'triangle', 900 + Math.random() * 600, 300, 0.05 * fire)
    }
    // birds, by day, over the meadow and in the trees: a phrase now and then
    if (now > this.birdT) {
      this.birdT = now + 1.2 + Math.random() * 4
      const g = 0.028 * day * mead * (1 - 0.7 * clamp01(rain))
      if (g > 0.003) {
        const kind = Math.floor(Math.random() * 3), f0 = 2400 + Math.random() * 2200
        let t = now + 0.05
        if (kind === 0)
          for (let i = 0; i < 3 + Math.floor(Math.random() * 4); i++, t += 0.09 + Math.random() * 0.05) this.tone(t, 0.08, 'sine', f0 * (1 + 0.25 * Math.random()), f0 * 0.7, g, 0.006)
        else if (kind === 1)
          for (let i = 0; i < 10; i++, t += 0.035) this.tone(t, 0.03, 'sine', f0 * 1.2, f0 * 1.05, g * 0.7, 0.003)
        else {
          this.tone(t, 0.22, 'sine', f0 * 0.6, f0 * 0.9, g, 0.02)
          this.tone(t + 0.28, 0.3, 'sine', f0 * 0.85, f0 * 0.55, g, 0.02)
        }
      }
    }
    // crickets, at night, in the grass: chirps of three or four pulses, scheduled ahead
    const cg = 0.022 * clamp01(night * 1.5 - 0.3) * mead * (1 - clamp01(rain))
    for (let i = 0; i < 2; i++) {
      const gate = k.crk[i].gain
      if (cg < 0.002) {
        if (this.crkT[i] > 0) gate.cancelScheduledValues(now), gate.setTargetAtTime(0, now, 0.05), (this.crkT[i] = 0)
        continue
      }
      if (this.crkT[i] < now) this.crkT[i] = now + 0.05
      while (this.crkT[i] < now + 0.4) {
        const t = this.crkT[i], len = 0.1 + 0.05 * i
        gate.setValueAtTime(0, t)
        gate.linearRampToValueAtTime(cg, t + 0.01)
        gate.setValueAtTime(cg, t + len)
        gate.linearRampToValueAtTime(0, t + len + 0.015)
        this.crkT[i] = t + 0.42 + i * 0.13 + Math.random() * 0.12
      }
    }
    // an owl, far off; frogs by the water
    if (night > 0.6 && now > this.owlT) {
      this.owlT = now + 14 + Math.random() * 22
      const g = 0.06 * night
      this.tone(now, 0.42, 'sine', 400, 370, g, 0.06, 900, 0.1)
      this.tone(now + 0.62, 0.32, 'sine', 395, 360, g * 0.7, 0.05, 900)
      this.tone(now + 1.0, 0.6, 'sine', 410, 360, g, 0.06, 900, 0.2)
    }
    if (night > 0.5 && water > 0.05 && now > this.frogT) {
      this.frogT = now + 0.8 + Math.random() * 2.6
      const g = 0.05 * night * clamp01(water), f = 110 + Math.random() * 60
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) this.tone(now + i * 0.09, 0.07, 'sawtooth', f, f * 0.85, g, 0.005, 600)
    }
  }

  /** A footstep on the Isles: 0 grass, 1 wood (a deck, a floor, a boat), 2 stone. */
  footstep(kind: number, strength: number): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, s = 0.3 + 0.7 * clamp01(strength), r = 0.9 + Math.random() * 0.2
    if (kind === 0) {
      this.burst(t, 0.12, 'bandpass', 3200 * r, 1800, 0.7, 0.32 * s, 0.01)
      this.burst(t, 0.1, 'lowpass', 300 * r, 120, 0.7, 0.6 * s)
    } else if (kind === 1) {
      this.tone(t, 0.12, 'triangle', 150 * r, 110, 0.12 * s, 0.002, 900)
      this.burst(t, 0.06, 'bandpass', 900 * r, 600, 1.2, 0.8 * s)
    } else {
      this.burst(t, 0.06, 'bandpass', 1900 * r, 1200, 1.4, 0.7 * s)
      this.tone(t, 0.07, 'sine', 120 * r, 80, 0.1 * s)
    }
  }

  /** Something into the water: `size` 0..1 (an oar's dip to a fish falling back in). */
  splash(size: number): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime, s = clamp01(size)
    this.tone(t, 0.12 + 0.1 * s, 'sine', 700 - 300 * s, 180, 0.06 + 0.1 * s, 0.003)
    this.burst(t, 0.25 + 0.4 * s, 'bandpass', 1400, 500, 0.8, 0.5 + 1.6 * s, 0.004)
    this.burst(t + 0.03, 0.4 + 0.5 * s, 'highpass', 3000, 2000, 0.5, 0.15 + 0.4 * s, 0.01)
  }

  /** The float bobbing under: a fish has the bait. */
  bite(): void {
    if (!this.ctx || this.muted) return
    const t = this.ctx.currentTime
    this.tone(t, 0.09, 'sine', 900, 400, 0.1, 0.002)
    this.tone(t + 0.12, 0.09, 'sine', 900, 400, 0.08, 0.002)
    this.burst(t, 0.15, 'bandpass', 1200, 600, 1, 0.4, 0.003)
  }

  // ---- One-shot helpers ----

  /** A gain into master: rises to `peak` in `atk`, holds for `hold`, then decays until t + dur. */
  private env(t: number, dur: number, peak: number, atk: number, hold = 0, to: AudioNode = this.master): GainNode {
    const g = new GainNode(this.ctx!, { gain: 0 }), p = Math.max(peak, 0.0002)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(p, t + atk)
    if (hold > 0) g.gain.setValueAtTime(p, t + atk + hold)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    g.connect(to)
    return g
  }

  /** Filtered noise from a random point in the shared buffer; the filter sweeps f0 → f1 over dur. */
  private burst(t: number, dur: number, type: BiquadFilterType, f0: number, f1: number, Q: number, peak: number,
    atk = 0.005, to: AudioNode = this.master): void {
    const ctx = this.ctx!, s = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true })
    const f = new BiquadFilterNode(ctx, { type, Q })
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(f1, t + dur)
    s.connect(f).connect(this.env(t, dur, peak, atk, 0, to))
    s.start(t, Math.random() * 1.9)
    s.stop(t + dur + 0.05)
  }

  /** An oscillator gliding f0 → f1, lowpassed when lp > 0; `hold` sustains it before the decay. */
  private tone(t: number, dur: number, type: OscillatorType, f0: number, f1: number, peak: number, atk = 0.005,
    lp = 0, hold = 0, to: AudioNode = this.master): void {
    const ctx = this.ctx!, o = new OscillatorNode(ctx, { type }), g = this.env(t, dur, peak, atk, hold, to)
    o.frequency.setValueAtTime(f0, t)
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur)
    if (lp > 0) o.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: lp })).connect(g)
    else o.connect(g)
    o.start(t)
    o.stop(t + dur + 0.05)
  }
}

export const sound = new Sound()
