#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const [episode, kind, id, ...flags] = process.argv.slice(2)
try {
  if (!episode || !id || !['scene', 'cue', 'segment', 'section', 'claim'].includes(kind) || flags.some(flag => flag !== '--json')) throw new Error('Usage: studio-query.mjs <episode> scene|cue|segment|section|claim <id> [--json]')
  const read = file => JSON.parse(fs.readFileSync(path.join(episode, file), 'utf8'))
  let result
  if (kind === 'scene') {
    const storyboard = read('storyboard.json').scenes.find(row => row.id === id)
    const timeline = read('timeline.json').scenes.find(row => row.id === id)
    const cues = read('visual-cues.json').scenes.find(row => row.id === id)
    if (storyboard || timeline || cues) result = { id, storyboard: storyboard ?? null, timeline: timeline ?? null, cues: cues?.cues ?? [] }
  } else if (kind === 'cue') {
    const matches = read('visual-cues.json').scenes.flatMap(scene => scene.cues.filter(cue => cue.id === id || `${scene.id}/${cue.id}` === id).map(cue => ({ sceneId: scene.id, ...cue })))
    if (matches.length > 1) throw new Error(`cue ${id} is ambiguous; use sceneId/cueId`)
    result = matches[0]
  } else {
    const [file, field, key] = { segment: ['audio/segments.json', 'segments', 'id'], section: ['throughline-map.json', 'sections', 'sectionId'], claim: ['claim-check.json', 'claims', 'id'] }[kind]
    result = read(file)[field].find(row => row[key] === id)
  }
  if (!result) throw new Error(`${kind} ${id} not found`)
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(`studio-query: ${error.message}`)
  process.exitCode = 1
}
