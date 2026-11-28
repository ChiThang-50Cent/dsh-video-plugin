import fs from 'node:fs'
import path from 'node:path'
import { sha256FileStream } from './narration-model.mjs'
import { CUE_LATE_SEC, loadVisualCues } from './visual-cues.mjs'
import { resolveVisualStyle } from './render/theme.mjs'
import { sceneKey } from '../render-episode.mjs'
import { activeRejected, masterDisposition } from './findings.mjs'
export { CUE_LATE_SEC } from './visual-cues.mjs'

/** Number of contiguous review shards, one per eight pending cues, at most four. */
export const shardCount = total => Math.min(4, Math.ceil(total / 8))

export function shardRows(rows, shard) {
  if (!Number.isInteger(shard) || shard < 1 || shard > 4) throw new Error('shard must be between 1 and 4')
  return rows.filter(row => row.shard === shard)
}

export function assignShards(rows) {
  const pending = rows.filter(row => row.status === 'PENDING')
  const count = shardCount(pending.length)
  pending.forEach((row, index) => { row.shard = Math.floor(((index + 1) * count - 1) / pending.length) + 1 })
}

export function cueReviewShards(root) {
  const report = JSON.parse(fs.readFileSync(path.join(root, 'qa/cue-review.json'), 'utf8'))
  if (!Array.isArray(report.rows)) throw new Error('cue review rows must be an array')
  const total = report.rows.length
  const shards = [...new Set(report.rows.map(row => row.shard).filter(Number.isInteger))].sort((a, b) => a - b).map(shard => {
    const rows = shardRows(report.rows, shard)
    return { shard, total: rows.length, pending: rows.filter(row => row.status === 'PENDING').length }
  })
  return { total, pending: shards.reduce((sum, shard) => sum + shard.pending, 0), shards }
}

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
export const fileHash = sha256FileStream
const nonempty = (s) => typeof s === 'string' && s.trim().length > 0
const normalized = s => typeof s === 'string' ? s.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ') : ''
const reviewerValid = reviewer => {
  const id = typeof reviewer === 'string' ? reviewer : reviewer?.id
  return (typeof reviewer === 'string' || ['human', 'subagent'].includes(reviewer?.kind)) && nonempty(id) && !/^(producer|main)$/i.test(id.trim())
}
const repeated = values => {
  if (values.length < 4) return false
  const counts = new Map()
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  return Math.max(0, ...counts.values()) >= Math.max(4, Math.ceil(values.length * 0.85))
}

// Seconds from the cue to the first contact-sheet frame where the reviewer found its visual readable.
export const cueLagSec = row => row.clipStartSec + row.observedAtSec - row.cueAbsoluteSec
export const lateCue = row => Number.isFinite(row?.observedAtSec) && cueLagSec(row) > CUE_LATE_SEC + 1e-6
const visualFields = ['hero', 'narrationText', 'legible', 'onStyle']
export const rowFails = row => row?.status === 'FAIL' || visualFields.some(field => row?.visual?.[field] === 'fail') || (row?.status === 'PASS' && lateCue(row))

// All review artifacts must resolve inside the actual episode, including symlinks.
export function episodePath(root, relative) {
  if (!nonempty(relative) || path.isAbsolute(relative)) throw new Error(`expected an episode-relative path: ${relative}`)
  const base = fs.realpathSync(root)
  const file = fs.realpathSync(path.resolve(base, relative))
  if (!file.startsWith(`${base}${path.sep}`) || !fs.statSync(file).isFile()) throw new Error(`artifact escapes episode or is not a file: ${relative}`)
  return file
}

export function currentCandidate(root, masterFile, { narrated = true } = {}) {
  root = fs.realpathSync(root)
  const master = episodePath(root, path.isAbsolute(masterFile) ? path.relative(root, masterFile) : masterFile)
  const receipt = json(episodePath(root, `${path.relative(root, master)}.render.json`))
  const cues = narrated ? loadVisualCues(root) : null
  const timeline = json(episodePath(root, 'timeline.json'))
  const settings = receipt.renderSettings
  if (receipt.schemaVersion !== 1 || receipt.output !== master || receipt.outputSha256 !== fileHash(master)) throw new Error('candidate render receipt does not match current master bytes/path; re-render candidate')
  if (receipt.cuesInputSha256 !== (cues?.inputSha256 ?? null)) throw new Error('candidate render receipt has stale visual cues; re-render candidate')
  if (!settings || settings.styleSha256 !== resolveVisualStyle({ episodeRoot: root }).sha256 || !nonempty(settings.engine) || !nonempty(settings.encoder) || !(settings.bodyFont === null || typeof settings.bodyFont === 'string')) throw new Error('candidate render settings or current visual style differ; re-render candidate')
  if (!Array.isArray(timeline.scenes) || !Array.isArray(receipt.scenes) || receipt.scenes.length !== timeline.scenes.length || (cues && cues.scenes.length !== timeline.scenes.length)) throw new Error('candidate receipt scene coverage differs from current timeline')
  for (const [index, scene] of timeline.scenes.entries()) {
    const resolved = cues?.scenes[index]
    const recorded = receipt.scenes[index]
    if ((cues && resolved?.id !== scene.id) || recorded?.id !== scene.id) throw new Error(`candidate receipt scene order differs at ${scene.id}`)
    const file = episodePath(root, scene.source)
    const result = sceneKey({ ...scene, file }, root, cues ? { ...settings, cues: resolved.cues } : settings)
    if (!result.cacheable || recorded.cacheable !== true) throw new Error(`scene ${scene.id} has unresolvable imports; source freshness cannot be verified. Use static imports and re-render`)
    if (result.key !== recorded.cacheKey) throw new Error(`scene ${scene.id} source/assets/render code changed; re-render candidate`)
  }
  return { master, masterSha256: receipt.outputSha256, cues, receipt }
}

// Scenes whose source, imports, assets or cues changed since `masterFile` was rendered.
export function changedScenes(root, masterFile) {
  root = fs.realpathSync(root)
  const master = episodePath(root, path.isAbsolute(masterFile) ? path.relative(root, masterFile) : masterFile)
  const receipt = json(episodePath(root, `${path.relative(root, master)}.render.json`))
  const cues = loadVisualCues(root)
  const recorded = new Map((receipt.scenes ?? []).map(scene => [scene.id, scene.cacheKey]))
  return new Set(json(episodePath(root, 'timeline.json')).scenes.filter((scene, index) => {
    const key = sceneKey({ ...scene, file: episodePath(root, scene.source) }, root, { ...receipt.renderSettings, cues: cues.scenes[index]?.cues })
    return !key.cacheable || key.key !== recorded.get(scene.id)
  }).map(scene => scene.id))
}

export function validateCueReview(root, masterFile) {
  const errors = []
  try {
    const current = currentCandidate(root, masterFile)
    const accepted = new Set(activeRejected(root, 'master').map(f => f.id))
    const report = json(episodePath(root, 'qa/cue-review.json'))
    if (report.schemaVersion !== 1 || !['PASS', 'FAIL'].includes(report.status)) errors.push('cue review must have schemaVersion 1 and a completed status')
    if (report.masterSha256 !== current.masterSha256 || report.cuesInputSha256 !== current.cues.inputSha256) errors.push('cue review is bound to a different master or visual cues')
    const manifestFile = episodePath(root, report.clipManifest)
    if (fileHash(manifestFile) !== report.clipManifestSha256) throw new Error('clip manifest hash mismatch')
    const manifest = json(manifestFile)
    if (manifest.schemaVersion !== 1 || manifest.masterSha256 !== current.masterSha256 || manifest.cuesInputSha256 !== current.cues.inputSha256 || !Array.isArray(manifest.rows)) throw new Error('clip manifest is stale or invalid')
    const clips = new Map()
    for (const entry of manifest.rows) {
      const key = `${entry?.sceneId}\0${entry?.cueId}`
      if (clips.has(key)) throw new Error('clip manifest contains duplicate cues')
      clips.set(key, entry)
    }
    if (manifest.rows.length !== current.cues.scenes.reduce((n, scene) => n + scene.cues.length, 0)) throw new Error('clip manifest cue coverage differs')
    const expected = new Map(current.cues.scenes.flatMap((scene) => scene.cues.map((cue) => [`${scene.id}\0${cue.id}`, { scene, cue }])))
    const storyboard = new Map(json(episodePath(root, 'storyboard.json')).scenes.map(scene => [scene.id, scene]))
    const evidence = []
    const seen = new Set()
    if (!Array.isArray(report.rows)) errors.push('cue review rows must be an array')
    for (const row of Array.isArray(report.rows) ? report.rows : []) {
      const key = `${row?.sceneId}\0${row?.cueId}`
      const item = expected.get(key)
      if (!item) { errors.push(`unknown cue ${row?.sceneId}/${row?.cueId}`); continue }
      if (seen.has(key)) errors.push(`duplicate cue ${row.sceneId}/${row.cueId}`)
      seen.add(key)
      const label = `${row.sceneId}/${row.cueId}`
      if (row.sceneCacheKey !== current.receipt.scenes.find(scene => scene.id === row.sceneId)?.cacheKey) errors.push(`${label} sceneCacheKey differs from current receipt`)
      if (row.carriedFrom) {
        try {
          const { masterSha256, reviewer, archive } = row.carriedFrom
          if (!/^[a-f0-9]{64}$/.test(masterSha256)) throw new Error('invalid archived master hash')
          if (!new RegExp(`^review/cue-review-history/${masterSha256.slice(0, 12)}(-[2-9]|-[1-9]\\d+)?\\.json$`).test(archive)) throw new Error('invalid archive path')
          const archived = json(episodePath(root, archive))
          const old = archived.rows?.find(r => r.sceneId === row.sceneId && r.cueId === row.cueId)
          const fields = ['status', 'reviewer', 'observedVisual', 'timingObservation', 'observedAtSec', 'visual', 'sceneCacheKey', 'segmentId', 'phrase', 'expectedVisual', 'cueAbsoluteSec', 'clipStartSec', 'clipEndSec', 'spanEndSec', 'clipPath', 'clipSha256', 'contactSheetPath', 'frameTimesSec']
          if (archived.masterSha256 !== masterSha256 || !old || JSON.stringify(reviewer) !== JSON.stringify(old.reviewer) || fields.some(field => JSON.stringify(row[field]) !== JSON.stringify(old[field]))) throw new Error('archived verdict differs')
        } catch (error) { errors.push(`${label} carried review: ${error.message}`) }
      }
      const clipRecord = clips.get(key)
      if (!clipRecord || ['clipStartSec', 'clipEndSec', 'spanEndSec', 'clipPath', 'clipSha256', 'contactSheetPath', 'frameTimesSec'].some(field => JSON.stringify(row[field]) !== JSON.stringify(clipRecord[field]))) errors.push(`${label} clip evidence differs from generated manifest`)
      const disposition = row.authorDisposition && masterDisposition(root, row.sceneId)
      const authorAccepted = disposition && row.authorDisposition.id === disposition.id && row.authorDisposition.masterSha256 === current.masterSha256 && row.authorDisposition.sceneCacheKey === row.sceneCacheKey && row.reviewer?.kind === 'author'
      if (!['PASS', 'FAIL'].includes(row.status) || (!reviewerValid(row.reviewer) && !authorAccepted) || !nonempty(row.observedVisual) || !nonempty(row.timingObservation)) errors.push(`${label} requires a completed verdict, an independent reviewer or a current author disposition, observedVisual and timingObservation`)
      if (!row.visual || typeof row.visual !== 'object' || visualFields.some(field => !['pass', 'fail'].includes(row.visual[field])) || !nonempty(row.visual.note)) errors.push(`${label} requires visual hero, narrationText, legible and onStyle verdicts (pass or fail) and a note`)
      else if (rowFails(row) && !accepted.has(label)) errors.push(`${label} has an unresolved cue finding`)
      const goal = storyboard.get(row.sceneId)?.visualGoal
      const visual = normalized(row.observedVisual)
      if (visual && (visual.includes(normalized(item.cue.expectedVisual)) || (normalized(goal) && visual.includes(normalized(goal))))) errors.push(`${label} visual observation repeats the expected visual or storyboard visualGoal`)
      evidence.push({ row, visual: visual.replaceAll(normalized(goal) || '\0', '').replaceAll(normalized(item.cue.expectedVisual) || '\0', '').replaceAll(normalized(row.sceneId) || '\0', '').replace(/\s+/g, ' ').trim(), timing: normalized(row.timingObservation).replaceAll(normalized(row.sceneId) || '\0', '').replaceAll(normalized(goal) || '\0', '').replaceAll(normalized(item.cue.expectedVisual) || '\0', '').replace(/\s+/g, ' ').trim() })
      if (row.segmentId !== item.cue.segmentId || row.cueAbsoluteSec !== item.cue.absoluteSec || row.expectedVisual !== item.cue.expectedVisual || row.phrase !== item.cue.phrase) errors.push(`${label} cue details differ from current cues`)
      if (!Number.isFinite(row.clipStartSec) || !Number.isFinite(row.clipEndSec) || row.clipStartSec < 0 || row.clipEndSec <= row.clipStartSec || item.cue.absoluteSec < row.clipStartSec || item.cue.absoluteSec > row.clipEndSec) errors.push(`${label} has invalid clip offsets`)
      if (!clipRecord?.frameTimesSec?.some(time => Math.abs(time - row.observedAtSec) < 1e-6)) errors.push(`${label} observedAtSec must be one of its contact-sheet frame times`)
      else if (lateCue(row) && !accepted.has(label)) errors.push(`${label} visual is first readable ${cueLagSec(row).toFixed(2)} s after its cue (limit ${CUE_LATE_SEC} s); the scene must show it earlier`)
      try {
        const clip = episodePath(root, row.clipPath)
        if (!nonempty(row.clipSha256) || fileHash(clip) !== row.clipSha256) errors.push(`${label} clip hash mismatch`)
      } catch (error) { errors.push(`${label} clip: ${error.message}`) }
    }
    if (evidence.length >= 4) {
      if (repeated(evidence.map(item => item.visual))) errors.push('cue review observedVisual is templated across rows')
      if (repeated(evidence.map(item => item.timing))) errors.push('cue review timingObservation is templated across rows')
    }
    const notes = evidence.map(item => normalized(item.row.visual?.note))
    if (notes.length > 1 && notes.every(note => note && note === notes[0])) errors.push('cue review visual notes are templated across rows')
    for (const [key, item] of expected) if (!seen.has(key)) errors.push(`missing cue ${item.scene.id}/${item.cue.id}`)
  } catch (error) { errors.push(`cue review prerequisite: ${error.message}`) }
  return { ok: errors.length === 0, errors }
}
