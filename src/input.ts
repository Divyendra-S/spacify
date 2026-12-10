// Keyboard and mouse, the way an FPP game does it (Outlier's `player.ts` is the model): keys by `e.code` in a set (so
// Shift doesn't turn W into a different key), and the mouse captured with pointer lock, read as raw movement. Every mode
// reads the same two things: which keys are down, and how far the mouse moved since the last frame.

export class Controls {
  readonly keys = new Set<string>()
  private dx = 0
  private dy = 0
  sensitivity = Number(localStorage.getItem('ll-sens')) || 1 // [ and ] change it
  onLock: (locked: boolean) => void = () => {}

  constructor(private readonly el: HTMLElement) {
    addEventListener('keydown', e => {
      if (e.target instanceof HTMLInputElement) return
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault()
      this.keys.add(e.code)
      if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
        this.sensitivity = Math.min(3, Math.max(0.25, this.sensitivity * (e.code === 'BracketRight' ? 1.15 : 1 / 1.15)))
        localStorage.setItem('ll-sens', this.sensitivity.toFixed(3))
      }
    })
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    document.addEventListener('mousemove', e => {
      if (!this.locked) return
      // Chrome sometimes reports one huge jump as the lock engages: drop it
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return
      this.dx += e.movementX
      this.dy += e.movementY
    })
    document.addEventListener('pointerlockchange', () => {
      this.dx = this.dy = 0
      if (!this.locked) this.keys.clear()
      this.onLock(this.locked)
    })
  }

  get locked() {
    return document.pointerLockElement === this.el
  }

  // Capture the mouse. Works from a click or a key press (both count as a user gesture). Raw input where the browser has
  // it, so the OS's pointer acceleration doesn't bend your aim.
  lock() {
    if (this.locked) return
    const el = this.el as HTMLElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void }
    try {
      const p = el.requestPointerLock({ unadjustedMovement: true })
      if (p && 'catch' in p) p.catch(() => el.requestPointerLock()?.catch?.(() => {}))
    } catch {
      el.requestPointerLock()
    }
  }

  unlock() {
    if (this.locked) document.exitPointerLock()
  }

  down(code: string) {
    return this.keys.has(code) ? 1 : 0
  }

  get shift() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
  }

  get crouch() {
    return this.keys.has('KeyC') || this.keys.has('ControlLeft')
  }

  // radians the mouse moved since the last call (x right, y down), at the player's sensitivity
  take(out: { x: number; y: number }, scale = 0.0022) {
    const k = scale * this.sensitivity
    out.x = this.dx * k
    out.y = this.dy * k
    this.dx = this.dy = 0
    return out
  }
}
