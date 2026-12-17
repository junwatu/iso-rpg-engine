// The fox hero: one skinned model per coat, built by tools/fox/build-fox.mjs. Unlike a person it is a
// single body with its colours painted into the vertices, so a coat is swapped by swapping the mesh.
import { loadModel } from '../../engine/model.js'
import { FOX_COATS, FOX_LEGS, FOX_MOTIONS, FOX_SPEEDS } from './fox-spec.js'

// Vite lists the files and gives each its address, in development and in the published build.
const found = import.meta.glob('../assets/hero/fox-*.glb', { query: '?url', import: 'default', eager: true })
const addressOf = (file) => found[`../assets/hero/${file}`]

export const DEFAULT_FOX = { coat: 'red' }

const files = new Map()
function readFox(coat) {
  if (!Object.hasOwn(FOX_COATS, coat)) throw Error(`Unknown fox coat: ${coat}`)
  if (!files.has(coat)) {
    const file = loadModel(addressOf(`fox-${coat}.glb`)).catch((error) => {
      files.delete(coat)
      throw error
    })
    files.set(coat, file)
  }
  return files.get(coat)
}

// The fox keeps its authored proportions: `legs` only tells the engine where the water line and the
// footprint lie, while `lift` puts the root back at the height the model was built at.
export function foxSizes(skeleton) {
  const root = skeleton.parents.indexOf(-1)
  const restY = skeleton.rest.translation[root * 3 + 1]
  const count = skeleton.names.length
  return {
    length: new Float32Array(count).fill(1),
    width: new Float32Array(count).fill(1),
    legs: FOX_LEGS,
    lift: restY * (1 - FOX_LEGS),
  }
}

// Fur uses the wrapped, soft-edged skin shading; the gloss mesh holds eyes and nose, whose low
// roughness switches them to the plain glossy model. Both are ordinary parts to the engine.
export function foxParts({ meshes }) {
  return Object.entries(meshes).map(([name, mesh]) => ({ mesh, material: name === 'fox' ? 'skin' : undefined }))
}

// Everything it takes to put a fox into the world: see Engine.addActor and Walker.
export async function loadFox(look = {}) {
  const coat = look.coat ?? DEFAULT_FOX.coat
  const model = await readFox(coat)
  return {
    coat,
    motions: FOX_MOTIONS,
    skeleton: model.skeleton,
    parts: foxParts(model),
    sizes: foxSizes(model.skeleton),
    walkClip: 'walk',
    speeds: FOX_SPEEDS,
  }
}
