// The boot sheet that stands in front of the canvas from the first paint until the world is ready.
// The markup lives in index.html and fox.html so it shows before any module has loaded; this class
// only moves the bar, writes the stage line and cycles a few first notes.

const TIPS = [
  'Press Esc at any time for settings and controls.',
  'M unfolds your map of the land.',
  'Outlaws walk the roads. Strike with Space, hold F to guard.',
  'Every named place you find leaves a small boon.',
  'Open your Bag with I and click a weapon to take it in hand.',
  'R changes between walking and running.',
  'Seek out Edmund on the road — he spars with anyone.',
  'The journal remembers places per adventurer name.',
]

const FRIENDLY = (message) => {
  if (/webgpu|adapter|device|gpu/i.test(message)) {
    return 'This browser could not start WebGPU. Try a recent Chrome or Edge on a computer with a WebGPU-ready graphics card.'
  }
  return message
}

export class BootScreen {
  #index = 0
  #timer = null
  #closed = false

  constructor(root = document.getElementById('boot')) {
    this.root = root
    if (!root) return
    this.bar = root.querySelector('#boot-bar')
    this.line = root.querySelector('#boot-stage')
    this.tip = root.querySelector('#boot-tip')
    this.#showTip()
    this.#timer = setInterval(() => {
      this.#index++
      this.#showTip()
    }, 4200)
  }

  get open() {
    return !!this.root && !this.#closed
  }

  #showTip() {
    if (this.tip) this.tip.textContent = TIPS[this.#index % TIPS.length]
  }

  // Text says what is being made; share runs from 0 to 1.
  stage(text, share) {
    if (!this.open) return
    if (text && this.line) this.line.textContent = text
    if (this.bar && Number.isFinite(share)) {
      const percent = Math.round(Math.max(0.04, Math.min(1, share)) * 100)
      this.bar.style.width = percent + '%'
    }
  }

  done() {
    if (!this.root || this.#closed) return
    this.#closed = true
    clearInterval(this.#timer)
    this.root.classList.add('done')
    const root = this.root
    setTimeout(() => root.remove(), 800)
  }

  fail(message) {
    if (!this.root) return
    this.#closed = true
    clearInterval(this.#timer)
    this.root.classList.add('failed')
    if (this.line) this.line.textContent = FRIENDLY(String(message || 'The world could not be loaded.'))
    if (this.tip) this.tip.textContent = 'Put things right, then reload the page to try again.'
  }
}
