import fs from 'node:fs'
import path from 'node:path'
import { findEpisodeRoot } from './theme.mjs'
import { resolveProductionMode } from '../episode-artifacts.mjs'
import { NARRATED_MODES } from '../narration-model.mjs'
import { loadVisualCues } from '../visual-cues.mjs'
import { exampleForFile } from '../style-examples.mjs'

export function sceneCueContext(sceneFile, meta, options = {}) {
  const episode = options.episodeDir ?? findEpisodeRoot(sceneFile)
  if (!episode) {
    const example = exampleForFile(sceneFile)
    if (!example?.cues) return null
    return cueContext(null, { id: meta.id, cues: Object.entries(example.cues).map(([id, timeSec]) => ({ id, timeSec })) })
  }
  const root = fs.realpathSync(path.resolve(episode))
  const source = fs.realpathSync(sceneFile)
  if (!source.startsWith(`${root}${path.sep}`)) throw new Error('scene source must be inside the cue episode')
  const mode = resolveProductionMode(root)
  if (mode.error || mode.conflict) throw new Error(mode.conflict ?? mode.error)
  if (!NARRATED_MODES.has(mode.mode)) return null
  const document = loadVisualCues(root)
  const id = options.sceneId ?? meta.id
  const scene = document.scenes.find(item => item.id === id)
  if (!scene || meta.id !== id || Math.abs(meta.durationSec - scene.durationSec) > 1e-6) throw new Error(`scene ${id} metadata does not match its cue timeline`)
  const canonicalPath = path.resolve(root, scene.source)
  const canonical = fs.existsSync(canonicalPath) ? fs.realpathSync(canonicalPath) : canonicalPath
  if (source !== canonical && !(options.episodeDir && options.sceneId && source.startsWith(`${root}${path.sep}work${path.sep}`))) throw new Error(`scene ${id} is not its canonical source; worker previews need --episode-dir and --scene-id`)
  return cueContext(document, scene)
}

function cueContext(document, scene) {
  const times = new Map(scene.cues.map(cue => [cue.id, cue.timeSec]))
  const used = new Set()
  return {
    document,
    scene,
    cue(id) {
      if (!times.has(id)) throw new Error(`unknown visual cue ${id} in scene ${scene.id}`)
      used.add(id)
      return times.get(id)
    },
    usedIds: () => [...used],
    assertUsed() {
      const missing = scene.cues.filter(cue => !used.has(cue.id)).map(cue => cue.id)
      if (missing.length) throw new Error(`scene ${scene.id} did not use required visual cues: ${missing.join(', ')}`)
    },
  }
}
