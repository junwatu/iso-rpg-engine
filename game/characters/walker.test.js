import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Journal } from '../scene/journal.js'
import { Walker } from './walker.js'

const { motions } = JSON.parse(readFileSync(new URL('../assets/hero/parts.json', import.meta.url)))

function makeWalker(boons = null, depth = 0) {
  const actor = { position: [0, 0, 0], heading: 0, motion: [], sizes: { legs: 1 } }
  const land = { depth: () => depth, height: () => 0, slide: (_, to) => to }
  const walker = new Walker(actor, motions, land)
  walker.boons = boons
  return { walker, actor, land }
}

function run(walker, seconds, frames = Math.round(seconds * 60)) {
  for (let i = 0; i < frames; i++) walker.update(seconds / frames)
}

test('walk and run boons scale the chosen pace', () => {
  const base = makeWalker().walker
  base.steer = [0, 1]
  run(base, 3)
  assert.ok(Math.abs(base.speed - 4.6) < 0.01)
  const quick = makeWalker({ walk: 0.1, run: 0.2 }).walker
  quick.steer = [0, 1]
  run(quick, 3)
  assert.ok(Math.abs(quick.speed - 4.6 * 1.2) < 0.01)
  quick.running = false
  quick.steer = null
  run(quick, 2)
  quick.steer = [0, 1]
  run(quick, 3)
  assert.ok(Math.abs(quick.speed - 1.7 * 1.1) < 0.01)
})

test('a water boon speeds travel through the shallows but not dry ground', () => {
  const dry = makeWalker({ water: 0.5 }, 0).walker
  dry.steer = [0, 1]
  run(dry, 3)
  assert.ok(Math.abs(dry.speed - 4.6) < 0.01)
  const wet = makeWalker(null, 0.2).walker
  wet.steer = [0, 1]
  run(wet, 3)
  assert.ok(Math.abs(wet.speed - 4.6 / 2) < 0.01)
  const wader = makeWalker({ water: 0.5 }, 0.2).walker
  wader.steer = [0, 1]
  run(wader, 3)
  assert.ok(Math.abs(wader.speed - (4.6 * 1.5) / 2) < 0.01)
})

test('endurance, rest and sleep boons lengthen running and hasten recovery', () => {
  const tired = makeWalker().walker
  tired.steer = [0, 1]
  run(tired, 1)
  const baseLoss = 1 - tired.stamina
  const hardy = makeWalker({ endurance: 0.5 }).walker
  hardy.steer = [0, 1]
  run(hardy, 1)
  const boonLoss = 1 - hardy.stamina
  assert.ok(baseLoss > 0.004)
  assert.ok(Math.abs(boonLoss * 1.5 - baseLoss) < 1e-4)

  const rest = makeWalker({ recovery: 0.5 }).walker
  rest.stamina = 0.5
  run(rest, 1)
  assert.ok(Math.abs(rest.stamina - (0.5 + 1.5 / 90)) < 1e-9)

  const sleepy = makeWalker({ sleep: 1 }).walker
  sleepy.stamina = 0.5
  sleepy.kneel('sleep', null)
  run(sleepy, 1)
  assert.ok(Math.abs(sleepy.stamina - (0.5 + 2 / 30)) < 1e-9)
})

test('boons from the journal apply at once when a place is found', () => {
  const journal = new Journal()
  const { walker } = makeWalker(journal.effects)
  walker.steer = [0, 1]
  run(walker, 2)
  assert.ok(Math.abs(walker.speed - 4.6) < 0.01)
  assert.deepEqual(journal.visit([-560, 0, 135]).map(({ key }) => key), ['garden'])
  walker.running = false
  run(walker, 2)
  assert.ok(Math.abs(walker.speed - 1.7 * 1.04) < 0.01)
})
