// A small procedural soundscape, made with the Web Audio API and no audio files: soft wind and
// leaves, the odd bird, water near a shore, footsteps, and the short taps and blows of the game.
// Nothing is built until the first gesture, as browsers require, and every sound fails silently.

const WIND = 0.055
const LEAVES = 0.014
const WATER = 0.07

function clampGain(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : fallback
}

export class Soundscape {
  #ctx = null
  #graph = null
  #noise = null
  #stepIn = 0.3
  #birdIn = 3
  #waterIn = 0
  #paused = false
  volume = 0.7
  ambience = 0.8
  effects = 0.8

  constructor({ volume = 0.7, ambience = 0.8, effects = 0.8 } = {}) {
    this.setVolumes({ volume, ambience, effects })
  }

  setVolumes({ volume = this.volume, ambience = this.ambience, effects = this.effects } = {}) {
    this.volume = clampGain(volume, 0.7)
    this.ambience = clampGain(ambience, 0.8)
    this.effects = clampGain(effects, 0.8)
    if (!this.#graph) return
    const now = this.#ctx.currentTime
    this.#graph.master.gain.setTargetAtTime(this.volume, now, 0.08)
    this.#graph.ambience.gain.setTargetAtTime(this.ambience, now, 0.08)
    this.#graph.effects.gain.setTargetAtTime(this.effects, now, 0.08)
  }

  // Call from the first key press, pointer down or tap. Builds the graph once and wakes it.
  unlock() {
    if (!this.#ctx) this.#build()
    if (this.#ctx?.state === 'suspended') this.#ctx.resume().catch(() => {})
  }

  setPaused(paused) {
    this.#paused = !!paused
  }

  #build() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (!Audio) return
    let ctx
    try {
      ctx = new Audio()
    } catch {
      return // No audio device or blocked context: the game plays on in silence.
    }
    this.#ctx = ctx
    const master = ctx.createGain()
    master.gain.value = this.volume
    master.connect(ctx.destination)
    const ambience = ctx.createGain()
    ambience.gain.value = this.ambience
    ambience.connect(master)
    const effects = ctx.createGain()
    effects.gain.value = this.effects
    effects.connect(master)

    // Two seconds of brown noise loop under every textured sound.
    const length = Math.floor(ctx.sampleRate * 2)
    const noise = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = noise.getChannelData(0)
    let last = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.2
    }
    this.#noise = noise

    // Wind: slow filtered noise whose loudness and colour drift on two very slow waves.
    const wind = ctx.createBufferSource()
    wind.buffer = noise
    wind.loop = true
    const windFilter = ctx.createBiquadFilter()
    windFilter.type = 'lowpass'
    windFilter.frequency.value = 380
    windFilter.Q.value = 0.7
    const windGain = ctx.createGain()
    windGain.gain.value = WIND
    wind.connect(windFilter).connect(windGain).connect(ambience)
    this.#lfo(0.06, 0.018, windGain.gain)
    this.#lfo(0.043, 110, windFilter.frequency)
    wind.start()

    // Leaves: a thin, higher band that rustles over the wind.
    const leaves = ctx.createBufferSource()
    leaves.buffer = noise
    leaves.loop = true
    const leavesFilter = ctx.createBiquadFilter()
    leavesFilter.type = 'bandpass'
    leavesFilter.frequency.value = 1500
    leavesFilter.Q.value = 0.45
    const leavesGain = ctx.createGain()
    leavesGain.gain.value = LEAVES
    leaves.connect(leavesFilter).connect(leavesGain).connect(ambience)
    this.#lfo(0.09, 0.007, leavesGain.gain)
    leaves.start()

    // Water near a shore: a lapping band whose gain follows the hero's distance from water.
    const water = ctx.createBufferSource()
    water.buffer = noise
    water.loop = true
    const waterFilter = ctx.createBiquadFilter()
    waterFilter.type = 'bandpass'
    waterFilter.frequency.value = 620
    waterFilter.Q.value = 0.6
    const waterGain = ctx.createGain()
    waterGain.gain.value = 0
    water.connect(waterFilter).connect(waterGain).connect(ambience)
    this.#lfo(0.16, 0.12, waterFilter.frequency)
    water.start()

    this.#graph = { master, ambience, effects, waterGain }
  }

  #lfo(rate, depth, param) {
    const ctx = this.#ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = rate
    const gain = ctx.createGain()
    gain.gain.value = depth
    osc.connect(gain).connect(param)
    osc.start()
  }

  // --- Per-frame calls -------------------------------------------------------

  // `water` runs from 0 dry to 1 at the shoreline; `step` is true while walking or running.
  update(seconds, { moving = false, running = false, water = 0 } = {}) {
    if (!this.#ctx || this.#ctx.state !== 'running') return
    this.#waterIn -= seconds
    if (this.#waterIn <= 0) {
      this.#waterIn = 0.25
      const target = WATER * Math.max(0, Math.min(1, water))
      this.#graph.waterGain.gain.setTargetAtTime(target, this.#ctx.currentTime, 0.4)
    }
    if (this.#paused) return
    this.#birdIn -= seconds
    if (this.#birdIn <= 0) {
      this.#birdIn = 4 + Math.random() * 8
      this.#bird()
    }
    if (moving) {
      const interval = running ? 0.27 : 0.4
      this.#stepIn -= seconds
      if (this.#stepIn <= 0) {
        this.#stepIn = interval
        this.#step(running, water)
      }
    } else {
      this.#stepIn = Math.min(this.#stepIn, 0.16)
    }
  }

  #step(running, water) {
    const ctx = this.#ctx
    const when = ctx.currentTime
    const splash = water > 0.2
    const gain = (running ? 0.06 : 0.038) * (splash ? 1.25 : 1)
    this.#burst({
      when,
      duration: splash ? 0.14 : 0.09,
      gain,
      type: splash ? 'bandpass' : 'lowpass',
      from: splash ? 780 : 240,
      to: splash ? 520 : 140,
      q: 0.7,
    })
  }

  #bird() {
    const ctx = this.#ctx
    if (ctx.state !== 'running') return
    const base = ctx.currentTime + 0.02
    const notes = 2 + Math.floor(Math.random() * 3)
    const high = 2300 + Math.random() * 1900
    const pan = ctx.createStereoPanner?.()
    const out = pan ?? null
    if (out) {
      out.pan.value = Math.random() * 1.2 - 0.6
      out.connect(this.#graph.ambience)
    }
    for (let i = 0; i < notes; i++) {
      const at = base + i * (0.09 + Math.random() * 0.07)
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      const lift = high * (1 + (Math.random() - 0.35) * 0.16)
      osc.frequency.setValueAtTime(lift * 0.85, at)
      osc.frequency.exponentialRampToValueAtTime(lift * 1.12, at + 0.035)
      osc.frequency.exponentialRampToValueAtTime(lift * 0.9, at + 0.085)
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.022 + Math.random() * 0.014, at + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1)
      osc.connect(gain).connect(out ?? this.#graph.ambience)
      osc.start(at)
      osc.stop(at + 0.14)
    }
    if (out) setTimeout(() => out.disconnect(), (notes + 1) * 220)
  }

  // --- Short effects ---------------------------------------------------------

  // A soft paper tap for buttons and choices.
  tap() {
    if (!this.#ready()) return
    const when = this.#ctx.currentTime
    const osc = this.#ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(760, when)
    osc.frequency.exponentialRampToValueAtTime(520, when + 0.05)
    const gain = this.#ctx.createGain()
    gain.gain.setValueAtTime(0.0001, when)
    gain.gain.exponentialRampToValueAtTime(0.09, when + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.07)
    osc.connect(gain).connect(this.#graph.effects)
    osc.start(when)
    osc.stop(when + 0.09)
  }

  // A place has been found: three rising, bell-like notes.
  chime() {
    if (!this.#ready()) return
    const now = this.#ctx.currentTime
    ;[659.25, 830.61, 987.77].forEach((freq, i) => this.#tone(freq, now + i * 0.11, 0.5, 0.075, 'sine'))
  }

  // The first sound of an attack: a rising breath of air as a cue to guard.
  swing(high = false) {
    if (!this.#ready()) return
    const when = this.#ctx.currentTime
    this.#burst({ when, duration: 0.24, gain: 0.075, type: 'bandpass', from: high ? 520 : 420, to: high ? 1500 : 1100, q: 1.1, sweep: true })
  }

  // A clean blow landing: a dull thump with a little roughness.
  hit() {
    if (!this.#ready()) return
    const when = this.#ctx.currentTime
    const osc = this.#ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(150, when)
    osc.frequency.exponentialRampToValueAtTime(58, when + 0.12)
    const gain = this.#ctx.createGain()
    gain.gain.setValueAtTime(0.0001, when)
    gain.gain.exponentialRampToValueAtTime(0.26, when + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.16)
    osc.connect(gain).connect(this.#graph.effects)
    osc.start(when)
    osc.stop(when + 0.2)
    this.#burst({ when, duration: 0.1, gain: 0.16, type: 'lowpass', from: 520, to: 180, q: 0.8 })
  }

  // A guarded blow: wood and metal ringing briefly.
  block() {
    if (!this.#ready()) return
    const when = this.#ctx.currentTime
    this.#tone(920, when, 0.09, 0.08, 'triangle')
    this.#tone(1430, when, 0.07, 0.045, 'triangle')
    this.#burst({ when, duration: 0.06, gain: 0.12, type: 'bandpass', from: 2100, to: 1500, q: 1.4 })
  }

  // Two blades meeting at once.
  clash() {
    this.block()
    if (!this.#ready()) return
    this.#tone(1180, this.#ctx.currentTime + 0.01, 0.12, 0.05, 'square')
  }

  // A miss: only the passing air.
  whoosh() {
    if (!this.#ready()) return
    this.#burst({ when: this.#ctx.currentTime, duration: 0.2, gain: 0.055, type: 'bandpass', from: 900, to: 420, q: 0.9 })
  }

  victory() {
    if (!this.#ready()) return
    const now = this.#ctx.currentTime
    ;[523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => this.#tone(freq, now + i * 0.12, 0.45, 0.07, 'triangle'))
  }

  defeat() {
    if (!this.#ready()) return
    const now = this.#ctx.currentTime
    ;[392, 329.63, 261.63].forEach((freq, i) => this.#tone(freq, now + i * 0.17, 0.6, 0.075, 'sine'))
  }

  // --- Building blocks -------------------------------------------------------

  #ready() {
    return !!this.#ctx && this.#ctx.state === 'running'
  }

  #tone(freq, when, decay, peak, type) {
    const ctx = this.#ctx
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.value = freq
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, when)
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.012 + decay)
    osc.connect(gain).connect(this.#graph.effects)
    osc.start(when)
    osc.stop(when + decay + 0.05)
  }

  #burst({ when, duration, gain, type, from, to, q, sweep = false }) {
    const ctx = this.#ctx
    const source = ctx.createBufferSource()
    source.buffer = this.#noise
    source.loop = true
    const offset = Math.random() * 1.6
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.Q.value = q
    filter.frequency.setValueAtTime(from, when)
    if (to && (sweep || to !== from)) filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), when + duration)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, when)
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), when + 0.012)
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration)
    source.connect(filter).connect(env).connect(this.#graph.effects)
    source.start(when, offset, duration + 0.05)
    source.stop(when + duration + 0.06)
  }
}
