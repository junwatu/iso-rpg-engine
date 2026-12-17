// The traveller's journal: a watercolour map of the land on one page, the places a hero has found
// with the boon each one gave on the other. A card announces each new place one at a time; other
// news of the road can borrow the same card.
import { HALF } from '../../scene/map.js'
import { describeEffects } from '../../scene/journal.js'
import { REGIONS, REGION_NAMES } from '../../scene/regions.js'
import atlas from '../../assets/ui/atlas.png?url'
import './journal.css'

const strip = (title) => title.replace(/^The /, '')
const percent = (metres) => ((metres + HALF) / (2 * HALF)) * 100

// The middle of each region, where its name lies on the map.
const REGION_LABELS = REGION_NAMES.map((key) => {
  const { sites, title } = REGIONS[key]
  return {
    title: strip(title),
    x: sites.reduce((sum, [x]) => sum + x, 0) / sites.length,
    z: sites.reduce((sum, [, z]) => sum + z, 0) / sites.length,
  }
})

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
  #tab = 'places'
  #you = null

  // `onOpen` is called before the panel shows, so another panel can step aside. `position`, when
  // given, returns the hero's world position each frame so the map can show where they stand.
  constructor(journal, onOpen, position = null) {
    this.journal = journal
    this.onOpen = onOpen
    this.position = position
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

  // `page` is 'map' or 'places'; without one the page already showing stays.
  togglePanel(page) {
    const wanted = page ?? this.#tab
    if (this.open) {
      if (wanted === this.#tab) return this.panel.hidePopover()
      this.#showPage(wanted)
      this.render()
      this.panel.scrollTop = 0
      return
    }
    this.#showPage(wanted)
    this.#revision = -1 // always draw a fresh page when opened
    this.panel.showPopover()
    this.panel.scrollTop = 0
  }

  close() {
    if (this.open) this.panel.hidePopover()
  }

  #showPage(page) {
    this.#tab = page
    this.panel.classList.toggle('map-view', page === 'map')
    this.panel.ariaLabel = page === 'map' ? 'Map' : "Traveller's Journal"
  }

  // Called every frame after the journal is offered the hero's position.
  update() {
    if (this.#revision !== this.journal.revision) {
      this.#revision = this.journal.revision
      this.#syncToggle()
      if (this.open) this.render()
    }
    if (this.open && this.#tab === 'map') this.#placeYou()
  }

  #syncToggle() {
    const { count, total } = this.journal
    this.badge.textContent = count
    this.badge.hidden = count === 0
    this.toggle.title = `Journal and map (M) · ${count} of ${total} places found`
    this.toggle.ariaLabel = `Journal and map, ${count} of ${total} places found`
  }

  render() {
    const { panel, journal } = this
    const restoreFocus = panel.contains(document.activeElement)
    this.#revision = journal.revision
    this.#syncToggle()

    const header = element('header')
    for (const [page, title] of [['map', 'Map'], ['places', 'Places']]) {
      const tab = element('button', null, title)
      tab.ariaPressed = String(this.#tab === page)
      tab.onclick = () => {
        if (this.#tab === page) return
        this.#showPage(page)
        this.render()
        panel.scrollTop = 0
      }
      header.append(tab)
    }
    const close = element('button', 'close', '×')
    close.ariaLabel = 'Close panel'
    close.autofocus = true
    close.onclick = () => panel.hidePopover()
    header.append(close)

    if (this.#tab === 'map') {
      panel.replaceChildren(header, ...this.#map())
      this.#placeYou()
      if (restoreFocus) close.focus({ preventScroll: true })
      return
    }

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
      card.append(element('strong', null, place.title), element('small', null, strip(place.region)), element('p', null, place.hint), gift)
      found.append(card)
    }

    const page = [progress, totals, foundHeading, found]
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
    panel.replaceChildren(header, ...page)
    if (restoreFocus) close.focus({ preventScroll: true })
  }

  // --- The map page ----------------------------------------------------------

  #map() {
    const { journal } = this
    const sheet = element('div', 'map-sheet')
    const frame = element('div', 'map-frame')
    frame.style.backgroundImage = `url("${atlas}")`
    frame.setAttribute('role', 'group')
    frame.ariaLabel = 'Map of the land'

    for (const region of REGION_LABELS) {
      const name = element('span', 'map-region', region.title)
      name.style.left = percent(region.x).toFixed(1) + '%'
      name.style.top = percent(region.z).toFixed(1) + '%'
      frame.append(name)
    }
    for (const place of journal.foundEntries) {
      const pin = element('button', 'map-pin')
      pin.style.left = percent(place.at[0]).toFixed(2) + '%'
      pin.style.top = percent(place.at[1]).toFixed(2) + '%'
      pin.title = `${place.title} — ${strip(place.region)}`
      pin.ariaLabel = `${place.title}, ${strip(place.region)}`
      pin.append(element('b', null, place.title))
      pin.onclick = () => pin.classList.toggle('open')
      frame.append(pin)
    }
    if (this.position) {
      this.#you = element('div', 'map-you')
      this.#you.append(element('i'), element('b', null, 'You'))
      this.#you.ariaHidden = 'true'
      frame.append(this.#you)
    }
    const compass = element('div', 'map-compass')
    compass.ariaHidden = 'true'
    frame.append(compass)
    sheet.append(frame)

    const legend = element('p', 'map-legend')
    const charted = element('span')
    charted.append(element('b', null, journal.count), ` of ${journal.total} places charted`)
    legend.append(charted, element('span', 'map-hint', 'Pins mark the places you have found'))
    sheet.append(legend)
    if (!journal.count) {
      sheet.append(element('p', 'map-note', 'Nothing charted yet. Walk close to something named and it will be marked here.'))
    }
    if (journal.saved === false) {
      sheet.append(element('p', 'map-note', 'Browser storage unavailable. Finds last this session.'))
    }
    return [sheet]
  }

  #placeYou() {
    if (!this.#you || !this.position) return
    const [x, , z] = this.position()
    if (!Number.isFinite(x) || !Number.isFinite(z)) return
    const left = percent(x).toFixed(2) + '%'
    const top = percent(z).toFixed(2) + '%'
    if (this.#you.style.left !== left) this.#you.style.left = left
    if (this.#you.style.top !== top) this.#you.style.top = top
  }

  // --- Announcements ---------------------------------------------------------

  // Queue new places for the toast, one at a time.
  announce(entries) {
    for (const entry of entries) this.#queue.push({ kind: 'place', ...entry })
    if (!this.#timer) this.#next()
  }

  // Other news for the road: a warning, a duel's outcome, a word of advice.
  notify(kicker, title, line) {
    this.#queue.push({ kind: 'note', kicker, title, line })
    if (!this.#timer) this.#next()
  }

  #next() {
    const entry = this.#queue.shift()
    if (!entry) {
      this.#timer = null
      this.notice.classList.remove('show')
      return
    }
    if (entry.kind === 'note') {
      this.notice.replaceChildren(
        element('em', null, entry.kicker),
        element('strong', null, entry.title),
        element('span', null, entry.line),
      )
    } else {
      const line = element('span')
      line.append(element('b', null, entry.boon), ' · ' + describeEffects(entry.effects))
      this.notice.replaceChildren(element('em', null, 'Place found'), element('strong', null, entry.title), line)
    }
    this.notice.classList.add('show')
    this.#timer = setTimeout(() => {
      this.notice.classList.remove('show')
      // Let the first card fade before the next arrives.
      this.#timer = setTimeout(() => this.#next(), 420)
    }, 4800)
  }
}
