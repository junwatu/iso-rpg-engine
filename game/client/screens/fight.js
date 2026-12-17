// The fight card: hero and outlaw health as paper pips, a line of advice, and the two notes used
// in a fight. It shows only while an Encounter has a target. The buttons work with mouse, touch
// and keyboard; the keyboard keys and controller buttons are handled in main.js.
import { HERO_HP } from '../../characters/encounter.js'
import './fight.css'

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export class FightHud {
  #shown = ''

  constructor(encounter, { name = 'You', onStrike, onGuard, onTap } = {}) {
    this.encounter = encounter
    this.onStrike = onStrike ?? (() => encounter.strike())
    this.onGuard = onGuard ?? ((held) => encounter.guard(held))
    this.onTap = onTap ?? (() => encounter.tapGuard())

    this.panel = element('section', 'fight-card')
    this.panel.hidden = true
    this.panel.ariaLabel = 'Fight'

    this.heroName = element('span', 'fight-name', name)
    this.heroPips = element('div', 'fight-pips')
    this.heroPips.role = 'img'
    const hero = element('div', 'fight-side hero')
    hero.append(this.heroName, this.heroPips)

    this.foeName = element('span', 'fight-name')
    this.foePips = element('div', 'fight-pips')
    this.foePips.role = 'img'
    const foe = element('div', 'fight-side foe')
    foe.append(this.foeName, this.foePips)

    const sides = element('div', 'fight-sides')
    sides.append(hero, element('span', 'fight-vs', 'vs'), foe)

    this.line = element('p', 'fight-line')
    this.line.setAttribute('aria-live', 'polite')

    // Strike: one press asks for the next blow.
    this.strike = element('button', 'fight-strike')
    this.strike.type = 'button'
    this.strike.append('Strike', element('kbd', null, 'Space'))
    this.strike.onclick = () => this.onStrike()

    // Guard: hold the note to keep the guard raised; a keyboard press is a single tap.
    this.guardButton = element('button', 'fight-guard')
    this.guardButton.type = 'button'
    this.guardButton.append('Guard', element('kbd', null, 'F'))
    const press = (event) => {
      if (event.button > 0) return
      event.preventDefault()
      this.guardButton.setPointerCapture?.(event.pointerId)
      this.guardButton.classList.add('held')
      this.guardButton.ariaPressed = 'true'
      this.onGuard(true)
    }
    const release = () => this.#release()
    this.guardButton.addEventListener('pointerdown', press)
    this.guardButton.addEventListener('pointerup', release)
    this.guardButton.addEventListener('pointercancel', release)
    this.guardButton.addEventListener('lostpointercapture', release)
    this.guardButton.onclick = (event) => {
      if (event.detail === 0) this.onTap()
    }

    const controls = element('div', 'fight-controls')
    controls.append(this.guardButton, this.strike)
    this.panel.append(sides, this.line, controls)
    document.body.append(this.panel)
  }

  // Call every frame.
  update() {
    const { encounter } = this
    const target = encounter.target
    if (!target) {
      if (!this.panel.hidden) {
        this.#release()
        this.panel.hidden = true
        this.#shown = ''
        this.line.classList.remove('urgent')
        document.body.classList.remove('in-fight')
      }
      return
    }
    if (this.panel.hidden) {
      this.panel.hidden = false
      this.#shown = ''
      document.body.classList.add('in-fight')
    }
    const status = encounter.status
    const urgent = encounter.incoming
    const heroHp = encounter.heroHp
    const foeHp = encounter.enemyHp
    const key = [target.name, target.maxHp, heroHp, foeHp, urgent, status].join('|')
    if (key === this.#shown) return
    this.#shown = key
    if (this.foeName.textContent !== target.name) this.foeName.textContent = target.name
    this.#pips(this.heroPips, HERO_HP, heroHp, 'Your health')
    this.#pips(this.foePips, target.maxHp, foeHp, target.name + "'s health")
    this.line.textContent = status
    this.line.classList.toggle('urgent', urgent)
  }

  #pips(host, total, left, label) {
    if (host.childElementCount !== total) {
      host.replaceChildren(...Array.from({ length: total }, () => document.createElement('i')))
    }
    host.setAttribute('aria-label', `${label}: ${left} of ${total}`)
    ;[...host.children].forEach((pip, i) => pip.classList.toggle('lost', i >= left))
  }

  #release() {
    if (!this.guardButton.classList.contains('held')) return
    this.guardButton.classList.remove('held')
    this.guardButton.ariaPressed = 'false'
    this.onGuard(false)
  }
}
