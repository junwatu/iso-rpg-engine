// The first screen of the fox game: choose a coat, give the fox a name, and begin. It is the human
// creation screen reduced to what a fox has to choose, with the same rows, keys and devices.
import { FOX_COATS, FOX_SPEEDS } from '../../characters/fox-spec.js'
import './creation.css'
import './fox-creation.css'

const SAVED = 'fox' // where the last fox is kept in this browser
const NAMES = ['Reynard', 'Vixen', 'Briar', 'Sable', 'Ember', 'Tod', 'Ruska', 'Cinder', 'Ash', 'Fern']
const TRAITS = [
  ['Pace', `Walk ${FOX_SPEEDS.walk} m/s · run ${FOX_SPEEDS.run} m/s`],
  ['Water', 'Wades the shallows, swims where it is deeper'],
  ['Rest', 'Lies down and sleeps to recover'],
  ['Temperament', 'Quick, curious and hard to keep still'],
]
const ZOOM = { min: 0.58, max: 1.8 }
const FADE = 900 // milliseconds in which the screen gives way to the game

const pick = (list) => list[Math.floor(Math.random() * list.length)]
const colour = (rgb) => `rgb(${rgb.map((share) => Math.round(255 * Math.min(1, share * 1.25) ** 0.4545)).join(' ')})`

function element(tag, props = {}, ...children) {
  const { dataset, style, ...rest } = props
  const node = Object.assign(document.createElement(tag), rest)
  Object.assign(node.dataset, dataset)
  for (const name in style) node.style.setProperty(name, style[name])
  node.append(...children)
  return node
}

// The fox of the last visit: { name, look }, or an empty object.
export function savedFox() {
  try {
    const { name, look } = JSON.parse(localStorage.getItem(SAVED))
    const known = look && Object.hasOwn(FOX_COATS, look.coat)
    return known ? { name: String(name), look: { coat: look.coat } } : {}
  } catch {
    return {} // nothing saved, or storage is switched off
  }
}

export class FoxCreationScreen {
  heading = 0.55 // how far the fox is turned from the camera, in radians
  zoom = 1
  freeArea = null // the part of the window that nothing covers
  onChange = () => {} // gets the parts of the look that changed
  #rows = []
  #done

  constructor() {
    const { name, look } = savedFox()
    this.look = { coat: 'red', ...look }
    this.name = element('input', {
      className: 'name',
      maxLength: 16,
      spellcheck: false,
      autocomplete: 'off',
      ariaLabel: 'Name',
      value: name ?? pick(NAMES),
    })
    this.story = element('p', { className: 'story' })
    this.progress = element('i')
    this.status = element('span', { role: 'status' }, 'Growing the garden')
    this.begin = element('button', { className: 'begin', disabled: true, onclick: () => this.#finish() }, 'Begin journey')
    const button = (className, label, onclick, ...content) =>
      element('button', { className, ariaLabel: label, title: label, onclick }, ...content)

    this.stage = element('div', { className: 'stage' })
    this.people = element('section', { className: 'people' })
    this.options = element('section', { className: 'options' })
    this.root = element(
      'main',
      { className: 'creation' },
      this.stage,
      element('div', { className: 'choices' }, this.people, this.options),
      element(
        'footer',
        {},
        button('quiet', 'Random fox', () => this.#shuffle(), 'Random'),
        element(
          'div',
          { className: 'plate' },
          button('turn', 'Turn left', () => this.turn(-1), '↺'),
          this.name,
          button('turn', 'Turn right', () => this.turn(1), '↻'),
        ),
        this.begin,
      ),
      element('div', { className: 'loading' }, element('div', { className: 'bar' }, this.progress), this.status),
    )
    this.#attachStage()
    this.#fill()
    document.body.append(this.root)
    // Before the game hears them, and wherever the focus is.
    addEventListener('keydown', this.#onKey, { capture: true })
    new ResizeObserver(() => (this.freeArea = this.stage.getBoundingClientRect())).observe(this.stage)
    this.freeArea = this.stage.getBoundingClientRect()
    this.finished = new Promise((resolve) => (this.#done = resolve))
  }

  // --- What there is to choose ----------------------------------------------

  #fill() {
    const { coat } = this.look
    this.story.textContent = FOX_COATS[coat].story
    this.#rows = []
    this.people.replaceChildren(
      this.#group('Coat', 'coat', FOX_COATS, 'swatches'),
      this.story,
    )
    this.options.replaceChildren(
      element('h1', {}, 'Fox'),
      ...TRAITS.map(([label, text]) =>
        element('div', { className: 'row' }, element('h2', {}, label), element('p', { className: 'note' }, text)),
      ),
    )
  }

  #row(label, key, control, step) {
    const row = element('div', { className: 'row', role: 'group', ariaLabel: label }, element('h2', {}, label), control)
    this.#rows.push({ key, row, control, step })
    return row
  }

  // A few swatches of which one is chosen.
  #group(label, key, choices, kind) {
    const names = Object.keys(choices)
    const buttons = names.map((name) => {
      const { title, swatch } = choices[name]
      return element('button', {
        className: 'swatch',
        ariaPressed: String(this.look[key] === name),
        ariaLabel: title,
        title,
        style: { '--colour': colour(swatch) },
        onclick: () => this.#set({ [key]: name }),
      })
    })
    const step = (way) => {
      const next = (names.indexOf(this.look[key]) + way + names.length) % names.length
      this.#set({ [key]: names[next] })
    }
    return this.#row(label, key, element('div', { className: `group ${kind}` }, ...buttons), step)
  }

  // --- Changing it ----------------------------------------------------------

  #set(changes) {
    const next = { ...changes }
    const nameIsOurs = this.#nameIsOurs
    Object.assign(this.look, next)
    if (nameIsOurs && 'coat' in next) this.name.value = pick(NAMES)
    this.#redraw()
    this.onChange(next)
  }

  #redraw() {
    const at = this.#rows.findIndex(({ row }) => row.contains(document.activeElement))
    const inside = at < 0 ? -1 : this.#controls(at).indexOf(document.activeElement)
    const key = this.#rows[at]?.key
    this.#fill()
    const again = this.#rows.findIndex((row) => row.key === key)
    if (again < 0) return
    const controls = this.#controls(again)
    ;(this.#rows[again].control.querySelector('[aria-pressed=true]') ?? controls[inside] ?? controls[0])?.focus({
      preventScroll: true,
    })
  }

  #controls(index) {
    const { control } = this.#rows[index]
    return control.matches('input') ? [control] : [...control.querySelectorAll('button')]
  }

  get #nameIsOurs() {
    return NAMES.includes(this.name.value)
  }

  #shuffle() {
    this.look = { coat: pick(Object.keys(FOX_COATS)) }
    if (this.#nameIsOurs) this.name.value = pick(NAMES)
    this.#redraw()
    this.onChange({ ...this.look })
  }

  // --- Devices --------------------------------------------------------------

  move(way) {
    const stops = [...this.#rows.map(({ row }) => row), this.name, ...this.root.querySelectorAll('.quiet, .begin:enabled')]
    const now = stops.findIndex((stop) => stop.contains(document.activeElement))
    const next = stops[(now + way + stops.length) % stops.length]
    const target = next.matches('.row') ? (next.querySelector('[aria-pressed=true]') ?? next.querySelector('button, input')) : next
    target.focus()
    target.scrollIntoView({ block: 'nearest' })
  }

  change(way) {
    const row = this.#rows.find((item) => item.row.contains(document.activeElement))
    if (row) row.step(way)
    else if (!this.root.contains(document.activeElement)) this.move(1)
  }

  confirm() {
    if (document.activeElement === this.begin || !this.root.contains(document.activeElement)) this.#finish()
    else if (document.activeElement instanceof HTMLButtonElement) document.activeElement.click()
    else this.move(1)
  }

  #onKey = (event) => {
    const { key, target } = event
    const typing = target === this.name
    event.stopPropagation() // the game must not walk off while a name is typed
    if (key === 'Enter' && typing) this.#finish()
    else if (key === 'ArrowUp') this.move(-1)
    else if (key === 'ArrowDown') this.move(1)
    else if (key === 'ArrowLeft' && !typing) this.change(-1)
    else if (key === 'ArrowRight' && !typing) this.change(1)
    else return
    event.preventDefault()
  }

  listen(input) {
    const whileOpen = (act) => (event) => this.root.isConnected && act(event.detail)
    input.addEventListener('focus', whileOpen((way) => this.move(way)))
    input.addEventListener('change', whileOpen((way) => this.change(way)))
    input.addEventListener('confirm', whileOpen(() => this.confirm()))
    input.addEventListener('turn', whileOpen((way) => this.turn(way)))
    input.addEventListener('zoom', whileOpen((by) => this.#zoomBy(by)))
  }

  turn(way) {
    this.heading += way * 0.6
  }

  #zoomBy(factor) {
    this.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, this.zoom * factor))
  }

  // Dragging turns the fox, the wheel brings the camera nearer.
  #attachStage() {
    const { stage } = this
    let held = null
    stage.onpointerdown = (event) => {
      stage.setPointerCapture(event.pointerId)
      held = event.clientX
    }
    stage.onpointermove = (event) => {
      if (held === null) return
      this.heading += (event.clientX - held) * 0.011
      held = event.clientX
    }
    stage.onpointerup = stage.onpointercancel = () => (held = null)
    stage.addEventListener('wheel', ({ deltaY }) => this.#zoomBy(Math.exp(deltaY * 0.001)), { passive: true })
  }

  // The camera comes nearer while the coat is being chosen.
  get showsFace() {
    return this.#rows.some(({ key, row }) => key === 'coat' && row.contains(document.activeElement))
  }

  // --- Loading and leaving --------------------------------------------------

  open() {
    this.root.classList.add('open')
    this.status.textContent = 'Growing the land'
  }

  report(share) {
    this.progress.style.width = `${share * 100}%`
    if (share < 1) return
    this.begin.disabled = false
    this.root.classList.add('loaded')
  }

  fail(message) {
    this.root.classList.remove('loaded')
    this.status.textContent = message
  }

  #finish() {
    if (this.begin.disabled) return
    const name = this.name.value.trim() || pick(NAMES)
    try {
      localStorage.setItem(SAVED, JSON.stringify({ name, look: this.look }))
    } catch {
      // The game goes on without remembering the fox.
    }
    removeEventListener('keydown', this.#onKey, { capture: true })
    this.root.classList.add('leaving')
    setTimeout(() => this.root.remove(), FADE)
    this.#done({ name, look: this.look })
  }
}
