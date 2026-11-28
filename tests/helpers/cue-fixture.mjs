import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { buildTimeline } from '../../scripts/build-timeline.mjs'
import { computeVisualCues } from '../../scripts/lib/visual-cues.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')

// The caller supplies audio files. This fixture does not synthesize or approve speech.
export function writeCueInputs(root, entries) {
  const write = (file, value) => fs.writeFileSync(path.join(root, file), JSON.stringify(value))
  const narration = entries.map(entry => entry.text).join('\n\n')
  fs.writeFileSync(path.join(root, 'narration.md'), narration)
  const narrationSha256 = sha(narration)
  const segments = entries.map(entry => ({ id: entry.segmentId, text: entry.text, spokenText: entry.text, audio: entry.audio }))
  write('audio/segments.json', { schemaVersion: 2, narrationSha256, segments })
  write('audio/manifest.json', { schemaVersion: 1, narrationSha256, engine: { voice: 'Hải Đăng' }, chunks: entries.map(entry => ({ id: entry.segmentId, segmentId: entry.segmentId, path: entry.audio, durationSec: entry.durationSec, sha256: sha(fs.readFileSync(path.join(root, entry.audio))), spokenTextSha256: sha(entry.text) })) })
  write('storyboard.json', { schemaVersion: 1, scenes: entries.map((entry, index) => ({ id: entry.id, source: entry.source, reuseClass: 'C', beat: entry.beat ?? 'build', hero: 'a geometric staircase', composition: index % 2 ? 'side-by-side' : 'full-frame diagram', visualGoal: 'illustrate the concept', visualSpec: 'A geometric staircase grows one block at a time across the frame.', narrationSegments: [entry.segmentId], cues: [{ id: 'reveal', segmentId: entry.segmentId, expectedVisual: entry.expectedVisual ?? 'Blocks rise into a staircase.', onScreenText: [], draws: [], anchor: { kind: 'start' } }] })) })
  write('timeline.json', buildTimeline(root, { fps: 10, gap: 0, sceneGap: 0, tail: 0 }))
  write('visual-cues.json', computeVisualCues(root))
}
