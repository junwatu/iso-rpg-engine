// Keyboard: WASD or arrows to walk, letters for the pages and the camera.

const WAYS = {
  w: [0, 1],
  a: [-1, 0],
  s: [0, -1],
  d: [1, 0],
  arrowup: [0, 1],
  arrowleft: [-1, 0],
  arrowdown: [0, -1],
  arrowright: [1, 0],
}
const ACTIONS = {
  q: ['turn', -1],
  e: ['turn', 1],
  m: ['page', 'map'],
  i: ['page', 'inventory'],
  c: ['page', 'character'],
  l: ['lantern'],
  r: ['pace'],
}

export function attachKeyboard({ report, send }) {
  const held = new Set()
  addEventListener('keydown', (event) => {
    const { key, repeat, ctrlKey, metaKey, target } = event
    if (repeat || ctrlKey || metaKey) return
    const name = key.toLowerCase()
    // Escape always asks for the menu, even while a slider or select has focus.
    if (name === 'escape') {
      send('page', 'menu')
      return
    }
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return
    held.add(name)
    if (name in WAYS) report('mouse')
    if (name === ' ') {
      // Space strikes in a fight. When a button has focus, leave the press to that button.
      if (target instanceof HTMLButtonElement) return
      event.preventDefault()
      send('strike')
    } else if (name === 'f') send('guard', true)
    else if (ACTIONS[name]) send(...ACTIONS[name])
  })
  addEventListener('keyup', ({ key }) => {
    const name = key.toLowerCase()
    held.delete(name)
    if (name === 'f') send('guard', false)
  })
  addEventListener('blur', () => {
    held.clear()
    send('guard', false)
  })
  return () => {
    const ways = [...held].filter((key) => key in WAYS).map((key) => WAYS[key])
    if (!ways.length) return null
    const [x, y] = ways.reduce(([ax, ay], [bx, by]) => [ax + bx, ay + by], [0, 0])
    const length = Math.hypot(x, y)
    return length ? [x / length, y / length] : null
  }
}
