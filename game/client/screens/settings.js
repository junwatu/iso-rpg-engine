// The pause sheet: display, sound, starting pace, the controls and the way back to the creation
// screen. Opened with the Menu tab or Esc; the game holds still while it is in front.
import { QUALITIES } from '../preferences.js'
import './settings.css'

const KEYS = [
  ['Walk', 'WASD, the arrow keys, or click the ground'],
  ['Run or walk', 'R'],
  ['Turn the camera', 'Q and E'],
  ['Zoom', 'Mouse wheel or pinch'],
  ['Map', 'M'],
  ['Journal & boons', 'The Journal button'],
  ['Inventory', 'I'],
  ['Skills & training', 'C'],
  ['Lantern', 'L'],
  ['Strike, in a fight', 'Space, click, the Strike note, or A on a controller'],
  ['Guard, in a fight', 'Hold F, right-click, hold the Guard note, or tap B on a controller'],
  ['Menu', 'Esc, or Start on a controller'],
]

const LEVELS = [
  ['volume', 'Volume'],
  ['ambience', 'Ambience'],
  ['effects', 'Effects'],
]

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export class SettingsScreen {
  constructor(preferences, { onOpen = () => {}, onClose = () => {}, onReturn = () => {}, sound = null } = {}) {
    this.prefs = preferences
    this.onOpen = onOpen
    this.onClose = onClose
    this.onReturn = onReturn
    this.sound = sound
    this.toggle = element('button', 'menu-toggle')
    this.toggle.title = 'Menu (Esc)'
    this.toggle.ariaLabel = 'Settings and menu'
    this.toggle.ariaExpanded = 'false'
    this.toggle.append(element('i'), 'Menu')
    this.toggle.onclick = () => this.togglePanel()
    this.panel = element('section', 'settings')
    this.panel.popover = 'manual'
    this.panel.ariaLabel = 'Settings'
    this.panel.addEventListener('beforetoggle', ({ newState }) => {
      this.toggle.ariaExpanded = String(newState === 'open')
      if (newState === 'open') {
        this.onOpen?.()
        this.render()
        this.panel.scrollTop = 0
      } else {
        this.onClose?.()
      }
    })
    document.addEventListener('fullscreenchange', () => this.#syncFullscreen())
    document.body.append(this.panel, this.toggle)
  }

  get open() {
    return this.panel.matches(':popover-open')
  }

  openPanel() {
    if (this.open) return
    this.panel.showPopover()
    this.panel.querySelector('[autofocus]')?.focus({ preventScroll: true })
  }

  close() {
    if (this.open) this.panel.hidePopover()
  }

  togglePanel() {
    if (this.open) this.close()
    else this.openPanel()
  }

  render() {
    const { panel } = this
    const header = element('header')
    header.append(element('strong', null, 'Settings'))
    const close = element('button', null, '×')
    close.ariaLabel = 'Close settings'
    close.autofocus = true
    close.onclick = () => this.close()
    header.append(close)
    panel.replaceChildren(header, this.#display(), this.#sound(), this.#play(), this.#controls(), this.#system())
    this.#syncFullscreen()
  }

  #display() {
    const { prefs } = this
    const group = element('section', 'set-group')
    group.append(element('h2', null, 'Display'))

    const resRow = element('div', 'set-row')
    resRow.append(element('span', 'set-label', 'Resolution'))
    const seg = element('div', 'seg')
    seg.role = 'group'
    seg.ariaLabel = 'Resolution'
    for (const quality of QUALITIES) {
      const choice = element('button', null, quality.title)
      choice.dataset.id = quality.id
      choice.ariaPressed = String(prefs.get('quality') === quality.id)
      choice.onclick = () => {
        prefs.set('quality', quality.id)
        for (const sibling of seg.children) sibling.ariaPressed = String(sibling.dataset.id === quality.id)
        this.sound?.tap()
      }
      seg.append(choice)
    }
    resRow.append(seg)
    group.append(resRow)

    const screenRow = element('div', 'set-row')
    screenRow.append(element('span', 'set-label', 'Fullscreen'))
    const screen = element('button', 'toggle-btn fullscreen-toggle', 'Off')
    screen.ariaLabel = 'Fullscreen'
    screen.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch {
        // The browser may refuse until the next tap or key press.
      }
      this.#syncFullscreen()
      this.sound?.tap()
    }
    screenRow.append(screen)
    group.append(screenRow)

    const calmRow = element('div', 'set-row')
    calmRow.append(element('span', 'set-label', 'Calm motion'))
    const calm = element('button', 'toggle-btn')
    calm.ariaLabel = 'Calm motion'
    const showCalm = () => {
      const on = !!prefs.get('calm')
      calm.textContent = on ? 'On' : 'Off'
      calm.ariaPressed = String(on)
    }
    calm.onclick = () => {
      prefs.set('calm', !prefs.get('calm'))
      showCalm()
      this.sound?.tap()
    }
    showCalm()
    calmRow.append(calm)
    group.append(calmRow)
    return group
  }

  #sound() {
    const group = element('section', 'set-group')
    group.append(element('h2', null, 'Sound'))
    for (const [key, title] of LEVELS) {
      const row = element('label', 'set-row slider')
      row.append(element('span', 'set-label', title))
      const start = Math.round(this.prefs.get(key) * 100)
      const input = document.createElement('input')
      input.type = 'range'
      input.min = '0'
      input.max = '100'
      input.step = '5'
      input.value = String(start)
      input.ariaLabel = title
      const out = element('output', null, start + '%')
      input.oninput = () => {
        out.textContent = input.value + '%'
        this.prefs.set(key, Number(input.value) / 100)
      }
      input.onchange = () => this.sound?.tap()
      row.append(input, out)
      group.append(row)
    }
    group.append(element('p', 'set-note', 'Wind, leaves, birds and water, with footsteps and the sounds of a fight.'))
    return group
  }

  #play() {
    const { prefs } = this
    const group = element('section', 'set-group')
    group.append(element('h2', null, 'Play'))
    const row = element('div', 'set-row')
    row.append(element('span', 'set-label', 'Starting pace'))
    const seg = element('div', 'seg')
    seg.role = 'group'
    seg.ariaLabel = 'Starting pace'
    for (const [id, title] of [['walk', 'Walk'], ['run', 'Run']]) {
      const choice = element('button', null, title)
      choice.dataset.id = id
      choice.ariaPressed = String(prefs.get('pace') === id)
      choice.onclick = () => {
        prefs.set('pace', id)
        for (const sibling of seg.children) sibling.ariaPressed = String(sibling.dataset.id === id)
        this.sound?.tap()
      }
      seg.append(choice)
    }
    row.append(seg)
    group.append(row)
    return group
  }

  #controls() {
    const group = element('section', 'set-group')
    group.append(element('h2', null, 'Controls'))
    const list = element('dl', 'keys')
    for (const [what, how] of KEYS) {
      list.append(element('dt', null, what), element('dd', null, how))
    }
    group.append(list)
    return group
  }

  #system() {
    const group = element('section', 'set-group')
    const back = element('button', 'return-btn', 'Return to character creation')
    back.onclick = () => {
      this.close()
      this.onReturn?.()
    }
    group.append(back, element('p', 'set-note', 'Settings are saved on this device. Journeys are kept with your hero name.'))
    return group
  }

  #syncFullscreen() {
    const button = this.panel.querySelector('.fullscreen-toggle')
    if (!button) return
    const on = !!document.fullscreenElement
    button.textContent = on ? 'On' : 'Off'
    button.ariaPressed = String(on)
    if (document.fullscreenEnabled === false) {
      button.disabled = true
      button.title = 'Fullscreen is not available in this browser'
    }
  }

  // --- Controller and menu keys ---------------------------------------------

  listen(input) {
    const whileOpen = (act) => (event) => {
      if (this.open) act(event.detail)
    }
    input.addEventListener(
      'focus',
      whileOpen((way) => this.#move(way)),
    )
    input.addEventListener(
      'change',
      whileOpen((way) => this.#change(way)),
    )
    input.addEventListener(
      'confirm',
      whileOpen(() => {
        const active = document.activeElement
        if (active instanceof HTMLButtonElement && this.panel.contains(active)) active.click()
        else this.panel.querySelector('button:enabled, input')?.focus()
      }),
    )
  }

  #stops() {
    return [...this.panel.querySelectorAll('button:enabled, input[type="range"]')]
  }

  #move(way) {
    const stops = this.#stops()
    if (!stops.length) return
    const at = stops.indexOf(document.activeElement)
    const next = at < 0 ? (way > 0 ? 0 : stops.length - 1) : (at + way + stops.length) % stops.length
    stops[next].focus()
    stops[next].scrollIntoView({ block: 'nearest' })
  }

  #change(way) {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !this.panel.contains(active)) return
    if (active instanceof HTMLInputElement && active.type === 'range') {
      const next = Math.max(Number(active.min), Math.min(Number(active.max), Number(active.value) + way * 5))
      active.value = String(next)
      active.dispatchEvent(new Event('input', { bubbles: true }))
      this.sound?.tap()
      return
    }
    const seg = active.closest('.seg')
    if (seg) {
      const choices = [...seg.children]
      const at = choices.indexOf(active)
      choices[(at + way + choices.length) % choices.length]?.click()
    } else if (active instanceof HTMLButtonElement) {
      active.click()
    }
  }
}
