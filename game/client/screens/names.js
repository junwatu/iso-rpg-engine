import { dot } from '../../../engine/camera.js'

// Project into the same CSS pixels used by the pointer, independent of device scale.
// Friendly people carry a paper tag that opens the ground menu; outlaws carry a vermilion one
// that is only a warning.
export class Names {
  constructor(npcs, choose) {
    this.choose = choose
    this.labels = []
    for (const npc of npcs) this.add(npc)
  }

  add(npc, { hostile = false } = {}) {
    const button = document.createElement('button')
    button.className = 'npc-name' + (hostile ? ' hostile' : '')
    button.textContent = npc.name
    if (hostile) {
      button.title = 'Outlaw — keep a weapon in hand'
      button.tabIndex = -1
    } else {
      const show = (event) => {
        event.preventDefault()
        const { left, bottom } = button.getBoundingClientRect()
        this.choose(npc, { left, top: bottom })
      }
      button.onclick = button.oncontextmenu = show
    }
    document.body.append(button)
    const label = { npc, button, hostile }
    this.labels.push(label)
    return label
  }

  update({ camera, canvas }) {
    const { right, up } = camera.basis
    const { clientWidth, clientHeight } = canvas
    const scale = clientHeight / camera.viewHeight
    for (const label of this.labels) {
      const { actor } = label.npc
      const delta = actor.position.map((v, i) => v - camera.target[i])
      const x = clientWidth / 2 + dot(delta, right) * scale
      const y = clientHeight / 2 - dot(delta, up) * scale
      const height = 1.85 * up[1] * scale
      label.button.hidden = actor.hidden || x < 0 || x > clientWidth || y < 0 || y - height > clientHeight
      if (label.button.hidden) continue
      label.x = x
      label.y = y
      label.height = height
      const translate = Math.round(x) + 'px ' + Math.round(y - height - 4) + 'px'
      if (label.button.style.translate !== translate) label.button.style.translate = translate
    }
  }

  at({ x, y }) {
    return this.labels.find(
      (label) =>
        !label.hostile &&
        !label.button.hidden &&
        y >= label.y - label.height &&
        y <= label.y &&
        Math.abs(x - label.x) <= Math.max(10, label.height * 0.24),
    )?.npc
  }
}
