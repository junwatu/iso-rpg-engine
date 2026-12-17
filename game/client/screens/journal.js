// The traveller's journal: the places a hero has found, the boon each one gave, and hints for
// those still waiting. A toast announces each new place one at a time.
import { describeEffects } from '../../scene/journal.js'
import './journal.css'

const strip = (title) => title.replace(/^The /, '')

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export class JournalScreen {
  #revision = -1
  #queue = []
  #timer = null

  // `onOpen` is called before the panel shows, so another panel can step aside.
  constructor(journal, onOpen) {
    this.journal = journal
    this.onOpen = onOpen
    this.toggle = element('button', 'pace journal-toggle')
    this.toggle.onclick = () => this.togglePanel()
    this.badge = element('b')
    this.toggle.append('Journal', this.badge)
    this.panel = element('section', 'journal')
    this.panel.popover = 'manual'
    this.panel.ariaLabel = "Traveller's Journal"
    this.notice = element('div', 'discovery')
    this.notice.role = 'status'
    this.notice.setAttribute('aria-live', 'polite')
    this.panel.addEventListener('beforetoggle', ({ newState }) => {
      this.toggle.ariaExpanded = String(newState === 'open')
      if (newState !== 'open') return
      this.onOpen?.()
      this.render()
    })
    document.body.append(this.panel, this.notice)
    this.update()
  }

  get open() {
    return this.panel.matches(':popover-open')
  }

  togglePanel() {
    if (this.open) return this.panel.hidePopover()
    this.#revision = -1 // always draw a fresh page when opened
    this.panel.showPopover()
    this.panel.scrollTop = 0
  }

  close() {
    if (this.open) this.panel.hidePopover()
  }

  // Called every frame after the journal is offered the hero's position.
  update() {
    if (this.#revision === this.journal.revision) return
    this.#revision = this.journal.revision
    this.#syncToggle()
    if (this.open) this.render()
  }

  #syncToggle() {
    const { count, total } = this.journal
    this.badge.textContent = count
    this.badge.hidden = count === 0
    this.toggle.title = `Journal (M) · ${count} of ${total} places found`
    this.toggle.ariaLabel = `Journal, ${count} of ${total} places found`
  }

  render() {
    const { panel, journal } = this
    const restoreFocus = panel.contains(document.activeElement)
    this.#revision = journal.revision
    this.#syncToggle()

    const header = element('header')
    const title = element('strong', null, "Traveller's Journal")
    const close = element('button', null, '×')
    close.ariaLabel = 'Close panel'
    close.autofocus = true
    close.onclick = () => panel.hidePopover()
    header.append(title, close)

    const progress = element('div', 'journal-progress')
    const bar = element('progress')
    bar.max = journal.total
    bar.value = journal.count
    bar.ariaLabel = 'Places found'
    progress.append(bar, element('span', null, `${journal.count} / ${journal.total}`))

    const totals = element('p', 'journal-totals')
    totals.append(element('b', null, 'Boons'))
    totals.append(describeEffects(journal.effects) || 'None yet.')

    const foundHeading = element('h2', null, 'Found')
    foundHeading.append(element('span', null, journal.count))
    const found = element('div', 'places')
    for (const place of journal.foundEntries) {
      const card = element('article', 'place')
      const gift = element('em')
      gift.append(element('b', null, place.boon), ' · ' + describeEffects(place.effects))
      card.append(
        element('strong', null, place.title),
        element('small', null, strip(place.region)),
        element('p', null, place.hint),
        gift,
      )
      found.append(card)
    }

    const page = [header, progress, totals, foundHeading, found]
    const missing = journal.missingEntries
    if (missing.length) {
      const missingHeading = element('h2', null, 'Still to find')
      missingHeading.append(element('span', null, missing.length))
      const hints = element('div', 'places')
      for (const place of missing) {
        const item = element('div', 'place missing')
        item.append(element('small', null, strip(place.region)), element('p', null, place.hint))
        hints.append(item)
      }
      page.push(missingHeading, hints)
    } else {
      page.push(element('p', 'journal-note', 'Every landmark has been found.'))
    }
    if (journal.saved === false) {
      page.push(element('p', 'journal-note', 'Browser storage unavailable. Progress lasts this session.'))
    }
    panel.replaceChildren(...page)
    if (restoreFocus) close.focus({ preventScroll: true })
  }

  // Queue new places for the toast, one at a time.
  announce(entries) {
    this.#queue.push(...entries)
    if (!this.#timer) this.#next()
  }

  #next() {
    const entry = this.#queue.shift()
    if (!entry) {
      this.#timer = null
      this.notice.classList.remove('show')
      return
    }
    const line = element('span')
    line.append(element('b', null, entry.boon), ' · ' + describeEffects(entry.effects))
    this.notice.replaceChildren(
      element('em', null, 'Place found'),
      element('strong', null, entry.title),
      line,
    )
    this.notice.classList.add('show')
    this.#timer = setTimeout(() => {
      this.notice.classList.remove('show')
      // Let the first toast fade before the next arrives.
      this.#timer = setTimeout(() => this.#next(), 420)
    }, 4800)
  }
}
