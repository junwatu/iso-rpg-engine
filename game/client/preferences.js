// Player preferences, kept in this browser and shared by the settings screen, the soundscape and
// the engine. Anything missing, damaged or out of range falls back to the default.

const KEY = 'settings.v1'

export const QUALITIES = [
  { id: 'low', title: 'Low', scale: 0.7 },
  { id: 'medium', title: 'Medium', scale: 0.85 },
  { id: 'high', title: 'High', scale: 1 },
]

export const DEFAULTS = {
  volume: 0.7, // master loudness, from 0 to 1
  ambience: 0.8, // wind, birds and water
  effects: 0.8, // footsteps, UI taps and blows
  quality: 'high', // one of QUALITIES
  calm: false, // soften the hand-made UI motion
  pace: 'run', // the pace a hero starts in: 'run' or 'walk'
}

const RANGES = ['volume', 'ambience', 'effects']

function storageOrNull() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function clean(key, value) {
  if (RANGES.includes(key)) {
    const number = Number(value)
    return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : DEFAULTS[key]
  }
  if (key === 'calm') return !!value
  if (key === 'quality') return QUALITIES.some(({ id }) => id === value) ? value : DEFAULTS.quality
  if (key === 'pace') return value === 'walk' || value === 'run' ? value : DEFAULTS.pace
  return value
}

export function qualityScale(quality) {
  return QUALITIES.find(({ id }) => id === quality)?.scale ?? 1
}

export class Preferences {
  #listeners = new Set()

  constructor(storage = storageOrNull()) {
    this.storage = storage
    this.values = { ...DEFAULTS }
    this.#load()
  }

  #load() {
    if (!this.storage) return
    let saved
    try {
      saved = JSON.parse(this.storage.getItem(KEY))
    } catch {
      // A damaged record simply starts from the defaults.
    }
    if (saved && typeof saved === 'object') {
      for (const key of Object.keys(DEFAULTS)) {
        if (saved[key] !== undefined) this.values[key] = clean(key, saved[key])
      }
    }
    // The pace button stores its choice under its own older key.
    if (saved?.pace === undefined) {
      try {
        const pace = this.storage.getItem('pace')
        if (pace === 'walk' || pace === 'run') this.values.pace = pace
      } catch {
        // Leave the default.
      }
    }
  }

  get(key) {
    return this.values[key]
  }

  set(key, value) {
    if (!(key in DEFAULTS)) return
    value = clean(key, value)
    if (this.values[key] === value) return
    this.values[key] = value
    if (this.storage) {
      try {
        this.storage.setItem(KEY, JSON.stringify(this.values))
        if (key === 'pace') this.storage.setItem('pace', value)
      } catch {
        // Unwritable storage keeps the change for this session only.
      }
    }
    for (const listener of this.#listeners) listener(key, value)
  }

  onChange(listener) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
}

// The calm class turns off the tilted cards and their easing; see client.css and settings.css.
export function applyCalm(prefs) {
  document.documentElement.classList.toggle('calm', !!prefs.get('calm'))
}
