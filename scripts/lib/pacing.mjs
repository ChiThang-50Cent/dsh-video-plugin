import fs from 'node:fs'
import path from 'node:path'

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {})

/**
 * Pauses of the narration, one source for synthesis, the narration preview and the timeline.
 * Series `project.json.pacing` gives the defaults; episode `production.json.pacing` overrides.
 * - sentenceSec: total audible silence between sentences inside one segment (synthesis pads to it)
 * - gapSec: silence added between segments of one scene, on top of the clip edges
 * - sceneGapSec: silence added before a new scene
 * Read speech pauses longer at a sentence end than at a comma, and longer again at a paragraph or
 * topic change; with one paragraph per synthesis call the engine's own sentence pauses measured
 * about 0.29 s, close to its comma pauses (0.2 s), so sentences ran together.
 */
export function resolvePacing(root) {
  const pacing = { ...readJson(path.resolve(root, '..', '..', 'project.json')).pacing, ...readJson(path.join(root, 'production.json')).pacing }
  const value = (key, fallback) => {
    const seconds = pacing[key] ?? fallback
    if (!(Number.isFinite(seconds) && seconds >= 0 && seconds <= 5)) throw new Error(`pacing.${key} must be 0 to 5 seconds`)
    return seconds
  }
  return { sentenceSec: value('sentenceSec', 0.6), gapSec: value('gapSec', 0.35), sceneGapSec: value('sceneGapSec', 0.8) }
}
