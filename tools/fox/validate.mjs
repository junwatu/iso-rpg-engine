// Loads the generated fox through the engine's own model reader and poses it, to catch format
// mismatches before the browser does.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadModel } from '../../engine/model.js'
import { FOX_LEGS, FOX_MOTIONS } from '../../game/characters/fox-spec.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const server = createServer(async (req, res) => {
  try {
    const data = await readFile(resolve(ROOT, decodeURIComponent(req.url.slice(1))))
    res.writeHead(200, { 'content-type': 'model/gltf-binary' })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}/`

try {
  for (const coat of ['red', 'cross', 'silver']) {
    const { skeleton, meshes } = await loadModel(`${base}game/assets/hero/fox-${coat}.glb`)
    const names = Object.keys(meshes)
    console.log(`\n== fox-${coat}.glb: meshes [${names.join(', ')}], joints ${skeleton.names.length}`)
    if (coat === 'red') {
      console.log('joints:', skeleton.names.join(' '))
      console.log('clips:', Object.entries(skeleton.clips).map(([k, v]) => `${k}(${v.seconds.toFixed(2)}s,${v.tracks.length}tr)`).join(' '))
      for (const [name, clip] of Object.entries(skeleton.clips)) {
        if (!FOX_MOTIONS[name]) console.log('  !! clip missing from FOX_MOTIONS:', name)
        else if (Math.abs(FOX_MOTIONS[name].seconds - clip.seconds) > 1e-3) console.log('  !! seconds mismatch', name, FOX_MOTIONS[name].seconds, clip.seconds)
      }
      for (const name of Object.keys(FOX_MOTIONS)) if (!skeleton.clips[name]) console.log('  !! FOX_MOTIONS entry without clip:', name)
    }
    const rootY = skeleton.rest.translation[1]
    const n = skeleton.names.length
    const sizes = { length: new Float32Array(n).fill(1), width: new Float32Array(n).fill(1), legs: FOX_LEGS, lift: rootY * (1 - FOX_LEGS) }
    // pose each clip at several phases and check finite bounds
    for (const [name, clip] of Object.entries(skeleton.clips)) {
      let lo = Infinity, hi = -Infinity, bad = 0
      for (const phase of [0, 0.25, 0.5, 0.75, 0.999]) {
        const mats = skeleton.pose([{ clip: name, phase, weight: 1 }], new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), sizes, null)
        for (let j = 0; j < skeleton.names.length; j++) {
          const y = mats[j * 16 + 13]
          if (!Number.isFinite(y)) bad++
          lo = Math.min(lo, y); hi = Math.max(hi, y)
        }
      }
      if (bad) console.log(`  !! ${name}: ${bad} non-finite joint heights`)
      const hips = skeleton.names.indexOf('hips')
      console.log(`  ${name.padEnd(11)} joint y range ${lo.toFixed(3)}..${hi.toFixed(3)}  (hips rest y ${skeleton.rest.translation[hips * 3 + 1]})`)
    }
    // rest world height of hips under the engine's root scaling
    const mats = skeleton.pose([], new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), sizes, null)
    const hips = skeleton.names.indexOf('hips')
    console.log(`  rest hips world y with sizes: ${mats[hips * 16 + 13].toFixed(4)} (authored ${rootY.toFixed(4)})`)
  }
} finally {
  server.close()
}
