import assert from 'node:assert/strict'
import test from 'node:test'
import { loadJournal } from '../client/training.js'
import { EFFECTS, Journal, PLACE_LIST, REACH, describeEffects } from './journal.js'
import { PLACES } from './places.js'

const positionOf = (key) => {
  const [x, z] = PLACES[key].at
  return [x, 0, z]
}

function mockStorage(t) {
  const records = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  const storage = { getItem: (key) => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  return storage
}

test('every named place has a journal entry, a unique boon and a hint', () => {
  assert.equal(PLACE_LIST.length, Object.keys(PLACES).length)
  assert.deepEqual(PLACE_LIST.map(({ key }) => key), Object.keys(PLACES))
  const boons = new Set()
  const hints = new Set()
  for (const place of PLACE_LIST) {
    assert.equal(place.title, PLACES[place.key].title)
    assert.ok(place.region.length > 0)
    assert.ok(place.hint.length > 8)
    assert.ok(!boons.has(place.boon), place.boon)
    assert.ok(!hints.has(place.hint), place.hint)
    boons.add(place.boon)
    hints.add(place.hint)
    const dimensions = Object.keys(place.effects)
    assert.ok(dimensions.length > 0)
    for (const dimension of dimensions) {
      assert.ok(EFFECTS.includes(dimension), dimension)
      assert.ok(place.effects[dimension] > 0)
    }
  }
  const region = (key) => PLACE_LIST.find((place) => place.key === key).region
  assert.equal(region('garden'), 'Stillmere')
  assert.equal(region('hollow'), 'The Elderwood')
  assert.equal(region('tarn'), 'The Greyback Highlands')
  assert.equal(region('olive'), 'Sunward Terraces')
  assert.equal(describeEffects({ walk: 0.04, sight: 3 }), '+4% walking pace · +3 m finding range')
  assert.equal(describeEffects({}), '')
})

test('a hero finds the garden at the start and the shore only within reach', () => {
  const journal = new Journal()
  assert.equal(journal.radius, REACH)
  assert.equal(journal.missingEntries.length, PLACE_LIST.length)
  const start = positionOf('garden')
  assert.deepEqual(journal.visit(start).map(({ key }) => key), ['garden'])
  assert.deepEqual(journal.visit(start), [])
  assert.equal(journal.count, 1)
  assert.ok(journal.has('garden'))
  // The shore lies 17.5 m from the middle of the garden, just past the base reach: standing at
  // the garden does not find it, and standing at the shore does not find the garden.
  assert.ok(Math.hypot(-556 + 560, 118 - 135) > REACH)
  assert.ok(!journal.has('shore'))
  const beach = new Journal()
  assert.deepEqual(beach.visit(positionOf('shore')).map(({ key }) => key), ['shore'])
  assert.ok(!beach.has('garden'))
  // With a sight boon already earned, the same spot finds both at once.
  const sharp = new Journal({ found: ['tarn'] })
  assert.equal(sharp.radius, REACH + 3)
  assert.deepEqual(sharp.visit(start).map(({ key }) => key), ['garden', 'shore'])
  assert.equal(sharp.count, 3)
})

test('boons add up in place until every place is found', () => {
  const journal = new Journal()
  const effects = journal.effects
  for (const place of PLACE_LIST) {
    assert.deepEqual(journal.visit(positionOf(place.key)).map(({ key }) => key), [place.key])
  }
  assert.equal(journal.count, journal.total)
  assert.equal(journal.effects, effects)
  assert.deepEqual(effects, {
    walk: 0.23,
    run: 0.26,
    endurance: 0.34,
    recovery: 0.34,
    sleep: 0.4,
    water: 0.28,
    sight: 12,
  })
  assert.equal(
    describeEffects(effects),
    '+23% walking pace · +26% running pace · +34% running endurance · +34% rest recovery' +
      ' · +40% sleep recovery · +28% water speed · +12 m finding range',
  )
  assert.deepEqual(journal.missingEntries, [])
  assert.equal(journal.foundEntries[0].key, 'garden')
  assert.equal(journal.foundEntries.at(-1).key, 'birches')
  const settled = journal.revision
  for (const place of PLACE_LIST) assert.deepEqual(journal.visit(positionOf(place.key)), [])
  assert.equal(journal.revision, settled)
})

test('a damaged save keeps only valid places once', () => {
  const journal = new Journal({ found: ['shore', 'nowhere', 'shore', 7, 'garden'] })
  assert.deepEqual(journal.found, ['shore', 'garden'])
  assert.equal(journal.effects.walk, 0.04)
  assert.equal(journal.effects.water, 0.06)
  assert.deepEqual(new Journal({ found: 'garden' }).found, [])
  assert.deepEqual(new Journal({ found: null }).found, [])
})

test('found places follow the hero name and a stale tab merges another tab’s finds', (t) => {
  mockStorage(t)
  const first = loadJournal('Ada')
  assert.deepEqual(first.visit(positionOf('garden')).map(({ key }) => key), ['garden'])
  assert.deepEqual(JSON.parse(localStorage.getItem('journal.v1.ada')), { found: ['garden'] })
  const second = loadJournal(' ADA ')
  assert.ok(second.has('garden'))
  assert.equal(second.effects.walk, 0.04)
  second.visit(positionOf('green'))
  // News reaches the first tab the next time it finds something.
  assert.ok(!first.has('green'))
  assert.deepEqual(first.visit(positionOf('shore')).map(({ key }) => key), ['shore'])
  assert.ok(first.has('green'))
  assert.equal(first.effects.run, 0.05)
  assert.equal(first.effects.water, 0.06)
  assert.deepEqual(loadJournal('Ada').found.sort(), ['garden', 'green', 'shore'])
  assert.equal(loadJournal('Eve').count, 0)
})

test('missing, corrupt or unwritable storage leaves the session playable', (t) => {
  const storage = mockStorage(t)
  storage.getItem = () => '{'
  assert.equal(loadJournal('Ada').count, 0)
  storage.getItem = storage.setItem = () => {
    throw new Error('Unavailable')
  }
  const guest = loadJournal('Ada')
  assert.deepEqual(guest.visit(positionOf('garden')).map(({ key }) => key), ['garden'])
  assert.equal(guest.saved, false)
  assert.equal(guest.effects.walk, 0.04)
  assert.deepEqual(guest.visit(positionOf('garden')), [])
})
