import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { computeVisualCues } from '../../scripts/lib/visual-cues.mjs'
import { sceneKey } from '../../scripts/render-episode.mjs'
import { resolveVisualStyle } from '../../scripts/lib/render/theme.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')

// Structural release fixture. Observations are test data, not a real editorial approval.
export function writeCueReviewFixture(root, master) {
  const read = name => JSON.parse(fs.readFileSync(path.join(root, name)))
  const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), JSON.stringify(value)) }
  const segments = read('audio/segments.json')
  const manifest = read('audio/manifest.json')
  for (const segment of segments.segments) {
    const chunk = manifest.chunks.find(item => (item.segmentId ?? item.id) === segment.id)
    segment.audio = chunk.path
    chunk.spokenTextSha256 = sha(segment.spokenText ?? segment.text)
  }
  write('audio/segments.json', segments)
  write('audio/manifest.json', manifest)
  const story = read('storyboard.json'), timeline = read('timeline.json')
  timeline.fps = 30
  timeline.narrationSha256 = segments.narrationSha256
  let at = 0
  timeline.audio = { segments: manifest.chunks.map(chunk => { const row = { id: chunk.segmentId ?? chunk.id, startSec: at }; at += chunk.durationSec; return row }) }
  for (const scene of story.scenes) {
    scene.source = `scenes/${scene.id}.mjs`
    scene.cues = scene.narrationSegments.map((segmentId, i) => ({ id: `beat-${i}`, segmentId, expectedVisual: 'The morning scene', onScreenText: [], draws: [], anchor: { kind: 'start' } }))
    fs.mkdirSync(path.join(root, 'scenes'), { recursive: true })
    fs.writeFileSync(path.join(root, scene.source), 'export default 1\n')
    Object.assign(timeline.scenes.find(item => item.id === scene.id), { source: scene.source, narrationSegments: scene.narrationSegments })
  }
  write('storyboard.json', story)
  write('timeline.json', timeline)
  const cues = computeVisualCues(root)
  write('visual-cues.json', cues)
  const settings = { engine: 'cpu', encoder: 'libx264', bodyFont: null, styleSha256: resolveVisualStyle({ episodeRoot: root }).sha256 }
  const masterSha256 = sha(fs.readFileSync(master))
  const scenes = timeline.scenes.map((scene, i) => { const key = sceneKey({ ...scene, file: path.join(root, scene.source) }, root, { ...settings, cues: cues.scenes[i].cues }); return { id: scene.id, cacheKey: key.key, cacheable: key.cacheable } })
  write(`${path.relative(root, master)}.render.json`, { schemaVersion: 1, output: master, outputSha256: masterSha256, cuesInputSha256: cues.inputSha256, renderSettings: settings, scenes })
  const rows = cues.scenes.flatMap(scene => scene.cues.map(cue => ({ sceneId: scene.id, cueId: cue.id, sceneCacheKey: scenes.find(item => item.id === scene.id).cacheKey, segmentId: cue.segmentId, expectedVisual: cue.expectedVisual, phrase: cue.phrase, cueAbsoluteSec: cue.absoluteSec, clipStartSec: 0, clipEndSec: timeline.durationSec, clipPath: path.relative(root, master), clipSha256: masterSha256, status: 'PASS', reviewer: 'structural-fixture', observedVisual: 'Fixture frame evidence', timingObservation: 'Fixture timing evidence', observedAtSec: cue.absoluteSec, visual: { hero: 'pass', narrationText: 'pass', legible: 'pass', onStyle: 'pass', note: `Fixture visual for ${scene.id}/${cue.id}` } })))
  for (const row of rows) row.frameTimesSec = [row.observedAtSec]
  const clips = { schemaVersion: 1, masterSha256, cuesInputSha256: cues.inputSha256, rows: rows.map(({ sceneId, cueId, clipStartSec, clipEndSec, clipPath, clipSha256, frameTimesSec }) => ({ sceneId, cueId, clipStartSec, clipEndSec, clipPath, clipSha256, frameTimesSec })) }
  write('review/fixture-clips.json', clips)
  write('qa/cue-review.json', { schemaVersion: 1, status: 'PASS', masterSha256, cuesInputSha256: cues.inputSha256, rows, clipManifest: 'review/fixture-clips.json', clipManifestSha256: sha(fs.readFileSync(path.join(root, 'review/fixture-clips.json'))) })
}
