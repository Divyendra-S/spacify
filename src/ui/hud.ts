// The HUD: plain DOM over the canvas. Text is written only when it changes (AGENTS.md: no DOM churn per frame).

const $ = (id: string) => document.getElementById(id)!

type Line = { who: string; text: string; seconds: number }

export class Hud {
  private cache = new Map<string, string>()
  private queue: Line[] = []
  private current: Line | undefined
  private left = 0
  private markerEl = $('marker')
  private markerOn = false
  private mx = -1
  private my = -1

  text(id: string, s: string) {
    if (this.cache.get(id) === s) return
    this.cache.set(id, s)
    $(id).textContent = s
  }

  html(id: string, s: string) {
    if (this.cache.get(id) === s) return
    this.cache.set(id, s)
    $(id).innerHTML = s
  }

  show(id: string, on: boolean) {
    const k = id + ':on'
    const v = on ? '1' : '0'
    if (this.cache.get(k) === v) return
    this.cache.set(k, v)
    $(id).classList.toggle('off', !on)
  }

  onLine: (who: string) => void = () => {} // a new subtitle starts (the radio blip)

  // A subtitle: someone talking (WREN, Varga) or a plain notice (`who` empty). Queued; each holds for `seconds`.
  say(who: string, text: string, seconds = 5) {
    this.queue.push({ who, text, seconds })
    if (!this.current) this.next()
  }

  private next() {
    this.current = this.queue.shift()
    this.left = this.current?.seconds ?? 0
    const c = this.current
    if (c) this.onLine(c.who)
    this.html('msg', c ? (c.who ? `<b>${c.who}</b> ${c.text}` : c.text) : '')
    this.show('msg', !!c)
  }

  update(dt: number) {
    if (!this.current) return
    this.left -= dt
    if (this.left <= 0) this.next()
  }

  // Someone's line over their head (the townsfolk: city/folk.ts): the bubble's tail at (x, y) in CSS pixels, or hidden.
  // Its text is set with html('bubble', …).
  private bubbleEl = $('bubble')
  private bubbleOn = false
  private bx = -1
  private by = -1
  bubble(on: boolean, x = 0, y = 0) {
    if (on !== this.bubbleOn) {
      this.bubbleOn = on
      this.bubbleEl.style.display = on ? 'block' : 'none'
    }
    if (!on) return
    const rx = Math.round(x), ry = Math.round(y)
    if (rx !== this.bx || ry !== this.by) {
      this.bx = rx
      this.by = ry
      this.bubbleEl.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, calc(-100% - 8px))`
    }
  }

  // The target marker, at screen position (x, y) in CSS pixels, or hidden.
  marker(on: boolean, x = 0, y = 0, label = '') {
    if (on !== this.markerOn) {
      this.markerOn = on
      this.markerEl.style.display = on ? 'block' : 'none'
    }
    if (!on) return
    const rx = Math.round(x), ry = Math.round(y)
    if (rx !== this.mx || ry !== this.my) {
      this.mx = rx
      this.my = ry
      this.markerEl.style.transform = `translate(${rx}px, ${ry}px)`
    }
    this.text('marklabel', label)
  }
}

// distances and speeds, readably
export function km(m: number) {
  const a = Math.abs(m)
  if (a < 1000) return `${m.toFixed(a < 10 ? 1 : 0)} m`
  if (a < 100_000) return `${(m / 1000).toFixed(1)} km`
  return `${Math.round(m / 1000).toLocaleString('en')} km`
}

export function mps(v: number) {
  const a = Math.abs(v)
  if (a < 100) return `${v.toFixed(1)} m/s`
  if (a < 10_000) return `${Math.round(v)} m/s`
  return `${(v / 1000).toFixed(1)} km/s`
}

export function duration(s: number) {
  if (s < 90) return `${Math.round(s)} s`
  if (s < 5400) return `${Math.round(s / 60)} min`
  if (s < 172800) return `${(s / 3600).toFixed(1)} h`
  return `${(s / 86400).toFixed(1)} days`
}
