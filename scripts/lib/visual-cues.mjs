import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const sha = (data) => createHash('sha256').update(data).digest('hex')
const tokens = (text) => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const fail = (message) => { throw new Error(message) }

// A cue's visual must be on screen no later than this many seconds after the narration reaches the cue.
// check-layout measures it from drawn elements; cue review enforces it on the rendered master.
export const CUE_LATE_SEC = 0.8
// Candidate offsets relative to the cue, in preference order; selected frames are displayed chronologically.
export const CUE_SHEET_OFFSETS = [-0.5, 0, 0.4, 0.8, 1.2, 1.6, -1.0, -1.5]
// Board primitives a cue may declare in `draws`; check-layout verifies each declared one draws a new
// instance during the cue. Declaring the primitives is how the storyboard's promise becomes checkable.
export const DRAW_PRIMITIVES = ['line', 'arrow', 'ring', 'surround', 'strike', 'underline', 'brace', 'dimension', 'point', 'shape', 'circle', 'axes', 'plot', 'numberLine', 'table', 'dots', 'math', 'label', 'steps', 'morph']
// Changes to what is already drawn that a cue may also declare in `draws`: `fade` (something on screen
// before the cue fades out or dims). check-layout verifies it from the recorded opacity.
export const DRAW_EFFECTS = ['fade']
export const DRAWS = [...DRAW_PRIMITIVES, ...DRAW_EFFECTS]
// A cue whose idea is meant to build up step by step declares `build: "sequential"`; otherwise most of its
// new visual must be on screen within CUE_LATE_SEC.
export const CUE_BUILDS = ['sequential']

export function episodeFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) fail(`invalid episode path: ${relative}`)
  const base = fs.realpathSync(root)
  const file = fs.realpathSync(path.resolve(base, relative))
  if (!file.startsWith(`${base}${path.sep}`)) fail(`episode path escapes root: ${relative}`)
  if (!fs.statSync(file).isFile()) fail(`not a file: ${relative}`)
  return file
}

export function validateWords(words, duration, id) {
  if (!Array.isArray(words) || !words.length) fail(`${id} has no word timestamps`)
  let previous = 0
  for (const word of words) {
    if (typeof word.text !== 'string' || tokens(word.text).length !== 1) fail(`${id} timestamp chunk must contain exactly one word`)
    if (!Number.isFinite(word.startSec) || !Number.isFinite(word.endSec) || word.startSec < previous || word.endSec < word.startSec || word.endSec > duration) fail(`${id} word timestamps are out of order or bounds`)
    previous = word.endSec
  }
}

function occurrences(haystack, needle) {
  const result = []
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    if (needle.every((token, j) => haystack[i + j] === token)) result.push(i)
  }
  return result
}

export function readCueInputs(root) {
  root = fs.realpathSync(path.resolve(root))
  const digest = createHash('sha256').update('visual-cues-resolver-v1\0')
  const read = (name) => {
    const bytes = fs.readFileSync(episodeFile(root, name))
    digest.update(name).update('\0').update(String(bytes.length)).update('\0').update(bytes)
    return bytes
  }
  const json = (name) => JSON.parse(read(name).toString('utf8'))
  const storyboard = json('storyboard.json'), timeline = json('timeline.json')
  const segmentsDoc = json('audio/segments.json'), manifest = json('audio/manifest.json')
  const narrationHash = sha(read('narration.md'))
  if (segmentsDoc.narrationSha256 !== narrationHash || manifest.narrationSha256 !== narrationHash || timeline.narrationSha256 !== narrationHash || manifest.stale === true || timeline.stale === true) fail('narration, segments, manifest or timeline is stale')
  if (!Array.isArray(segmentsDoc.segments) || !Array.isArray(manifest.chunks) || !Array.isArray(timeline.audio?.segments)) fail('missing segment, chunk or timeline placements')
  if (segmentsDoc.segments.length !== manifest.chunks.length || segmentsDoc.segments.length !== timeline.audio.segments.length) fail('segment, chunk and placement counts differ')
  const byId = new Map()
  for (let i = 0; i < segmentsDoc.segments.length; i++) {
    const segment = segmentsDoc.segments[i], chunk = manifest.chunks[i], placement = timeline.audio.segments[i]
    const spokenText = segment?.spokenText ?? segment?.text
    if (!segment?.id || byId.has(segment.id) || (chunk?.segmentId ?? chunk?.id) !== segment.id || placement?.id !== segment.id || chunk.path !== segment.audio || typeof spokenText !== 'string' || !spokenText.trim()) fail(`segment/chunk/placement identity mismatch at ${i}`)
    if (!Number.isFinite(chunk.durationSec) || chunk.durationSec <= 0 || !Number.isFinite(placement.startSec) || placement.startSec < 0) fail(`invalid measured duration or placement for ${segment.id}`)
    const audioSha256 = sha(read(segment.audio))
    if (chunk.sha256 !== audioSha256) fail(`audio hash mismatch for ${segment.id}`)
    if (chunk.spokenTextSha256 !== sha(spokenText)) fail(`spoken text changed or synthesis text binding is missing for ${segment.id}; run synthesize-narration (unchanged takes are reused)`)
    if (i && placement.startSec + 1e-9 < timeline.audio.segments[i - 1].startSec + manifest.chunks[i - 1].durationSec) fail(`overlapping audio placement for ${segment.id}`)
    byId.set(segment.id, { segment, chunk, placement, audioSha256, spokenText, spokenTextSha256: sha(spokenText) })
  }
  return { root, storyboard, timeline, byId, read, digest }
}

export function computeVisualCues(root) {
  const input = readCueInputs(root)
  const { storyboard, timeline, byId, read, digest } = input
  if (!Array.isArray(storyboard.scenes) || !Array.isArray(timeline.scenes) || storyboard.scenes.length !== timeline.scenes.length || !Number.isFinite(timeline.fps) || timeline.fps <= 0) fail('invalid storyboard or timeline scenes/fps')
  const needsTiming = storyboard.scenes.some((scene) => scene.cues?.some((cue) => cue.anchor?.kind === 'phrase'))
  let timings = new Map()
  if (needsTiming) {
    const doc = JSON.parse(read('audio/word-timings.json').toString('utf8'))
    if (doc.schemaVersion !== 1 || !Array.isArray(doc.segments)) fail('invalid word timings document')
    for (const row of doc.segments) {
      if (!row?.id || timings.has(row.id)) fail('duplicate or invalid word timing segment')
      timings.set(row.id, row)
    }
  }
  const owned = new Set(), sceneIds = new Set(), order = [...byId.keys()]
  let previousEnd = 0, nextSegment = 0
  const scenes = storyboard.scenes.map((scene, index) => {
    const timed = timeline.scenes[index]
    if (!scene.id || sceneIds.has(scene.id) || scene.id !== timed?.id || scene.source !== timed.source || !Number.isFinite(timed.startSec) || !Number.isFinite(timed.durationSec) || timed.durationSec <= 0 || Math.abs(timed.startSec - previousEnd) > 1e-7) fail(`invalid timeline scene ${scene.id}`)
    sceneIds.add(scene.id)
    previousEnd = timed.startSec + timed.durationSec
    const ids = scene.narrationSegments ?? []
    if (!Array.isArray(ids) || !Array.isArray(timed.narrationSegments ?? []) || JSON.stringify(ids) !== JSON.stringify(timed.narrationSegments ?? [])) fail(`scene ${scene.id} segment ownership differs from timeline`)
    for (const id of ids) {
      const item = byId.get(id)
      if (!item || owned.has(id) || order[nextSegment++] !== id) fail(`invalid or duplicate segment ownership: ${id}`)
      owned.add(id)
      const offset = item.placement.startSec - timed.startSec
      if (offset < -1 / (2 * timeline.fps) - 1e-9 || (offset < 0 && (ids[0] !== id || Math.abs(Math.round(item.placement.startSec * timeline.fps) / timeline.fps - timed.startSec) > 1e-9)) || item.placement.startSec + item.chunk.durationSec > previousEnd + 1e-9) fail(`segment ${id} placement is outside scene ${scene.id}`)
    }
    const cues = scene.cues ?? []
    if (!Array.isArray(cues)) fail(`invalid cues for ${scene.id}`)
    const cueIds = new Set(), covered = new Set()
    const resolved = cues.map((cue) => {
      if (typeof cue.id !== 'string' || !cue.id.trim() || cueIds.has(cue.id) || !ids.includes(cue.segmentId) || typeof cue.expectedVisual !== 'string' || !cue.expectedVisual.trim()) fail(`invalid cue in ${scene.id}`)
      if (cue.build !== undefined && !CUE_BUILDS.includes(cue.build)) fail(`cue ${cue.id} build must be one of: ${CUE_BUILDS.join(', ')}`)
      if (cue.draws !== undefined && (!Array.isArray(cue.draws) || cue.draws.some(name => !DRAWS.includes(name)))) fail(`cue ${cue.id} draws must list board primitives or effects: ${DRAWS.join(', ')}`)
      cueIds.add(cue.id); covered.add(cue.segmentId)
      const item = byId.get(cue.segmentId), anchor = cue.anchor
      let relative, phrase = ''
      if (anchor?.kind === 'start') relative = 0
      else if (anchor?.kind === 'manual') {
        if (!Number.isFinite(anchor.timeSec) || anchor.timeSec < 0 || anchor.timeSec > item.chunk.durationSec || typeof anchor.by !== 'string' || !anchor.by.trim() || typeof anchor.note !== 'string' || !anchor.note.trim()) fail(`invalid manual anchor ${cue.id}`)
        relative = anchor.timeSec
      } else if (anchor?.kind === 'phrase') {
        if (typeof anchor.text !== 'string' || !tokens(anchor.text).length || (anchor.occurrence !== undefined && (!Number.isInteger(anchor.occurrence) || anchor.occurrence < 1))) fail(`invalid phrase anchor ${cue.id}`)
        const needle = tokens(anchor.text), expected = occurrences(tokens(item.spokenText), needle)
        const row = timings.get(cue.segmentId)
        if (!row || row.audioSha256 !== item.audioSha256 || row.spokenTextSha256 !== item.spokenTextSha256 || typeof row.source !== 'string' || !row.source.trim()) fail(`missing or stale word timings for ${cue.segmentId}`)
        validateWords(row.words, item.chunk.durationSec, cue.segmentId)
        const matches = occurrences(row.words.map((word) => tokens(word.text)[0]), needle)
        if (!expected.length || expected.length !== matches.length || (anchor.occurrence === undefined && expected.length !== 1) || (anchor.occurrence ?? 1) > expected.length) fail(`missing or ambiguous phrase ${anchor.text} for ${cue.segmentId}`)
        relative = row.words[matches[(anchor.occurrence ?? 1) - 1]].startSec
        phrase = anchor.text
      } else fail(`invalid anchor for ${cue.id}`)
      let timeSec = item.placement.startSec + relative - timed.startSec
      if (timeSec < 0 && relative === 0 && ids[0] === cue.segmentId && timeSec >= -1 / (2 * timeline.fps) - 1e-9) timeSec = 0
      if (timeSec < 0 || timeSec >= timed.durationSec) fail(`cue ${cue.id} is outside scene`)
      return { id: cue.id, segmentId: cue.segmentId, expectedVisual: cue.expectedVisual, onScreenText: cue.onScreenText, ...(cue.build ? { build: cue.build } : {}), ...(cue.draws ? { draws: cue.draws } : {}), phrase, timeSec, absoluteSec: timed.startSec + timeSec, anchor }
    })
    for (const id of ids) if (!covered.has(id)) fail(`missing cue coverage for ${id}`)
    return { id: scene.id, source: scene.source, startSec: timed.startSec, durationSec: timed.durationSec, cues: resolved }
  })
  if (owned.size !== byId.size) fail('segments missing from storyboard scenes')
  return { schemaVersion: 1, inputSha256: digest.digest('hex'), scenes }
}

export function loadVisualCues(root) {
  const saved = JSON.parse(fs.readFileSync(episodeFile(root, 'visual-cues.json'), 'utf8'))
  const current = computeVisualCues(root)
  if (JSON.stringify(saved) !== JSON.stringify(current)) fail('visual-cues.json is stale or tampered; rebuild cues')
  return current
}
