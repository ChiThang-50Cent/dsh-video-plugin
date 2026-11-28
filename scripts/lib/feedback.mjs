import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { episodeDataRoot, findMaster } from './episode-artifacts.mjs'

const json = (file, fallback = null) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
const hash = file => fs.existsSync(file) && fs.statSync(file).isFile() ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null
const inside = (root, relative) => {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) return null
  const file = path.resolve(root, relative), rel = path.relative(root, file)
  return rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) ? file : null
}
const sceneSource = (root, scene) => inside(root, scene?.source)
const audioFile = (root, id) => {
  const chunks = json(path.join(root, 'audio/manifest.json'), {}).chunks ?? []
  const chunk = chunks.find(row => (row.segmentId ?? row.id) === id)
  return inside(root, chunk?.path ?? chunk?.file)
}
const fileHash = file => file ? hash(file) : null

export function parseFeedbackTime(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  if (typeof value !== 'string') throw new Error('timestamp must be seconds or mm:ss')
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value)
  const match = /^(\d+):([0-5]\d(?:\.\d+)?)$/.exec(value)
  if (!match) throw new Error('timestamp must be seconds or mm:ss')
  return Number(match[1]) * 60 + Number(match[2])
}

export function recordFeedback(root, options = {}) {
  root = path.resolve(root)
  const atSec = parseFeedbackTime(options.atSec ?? options.at)
  const note = options.note?.trim(), kind = options.kind ?? 'other'
  if (!note) throw new Error('feedback note is required')
  if (!['content-structure', 'listener-load', 'opening', 'scope', 'visual', 'timing', 'speech', 'other', 'narration', 'audio'].includes(kind)) throw new Error('invalid feedback kind')
  const timeline = json(path.join(root, 'timeline.json'))
  const master = findMaster(root, json(path.join(root, 'production.json'), {}), timeline)
  if (!master) throw new Error('current master not found')
  const scene = timeline?.scenes?.find(row => atSec >= row.startSec && atSec < row.startSec + row.durationSec)
  if (!scene) throw new Error('timestamp is outside the timeline')
  const cues = json(path.join(root, 'visual-cues.json'), { scenes: [] }).scenes?.find(row => row.id === scene.id)?.cues ?? []
  const cue = cues.filter(row => (row.absoluteSec ?? scene.startSec + row.timeSec) <= atSec).sort((a, b) => (b.absoluteSec ?? scene.startSec + b.timeSec) - (a.absoluteSec ?? scene.startSec + a.timeSec))[0]
  const placements = timeline.audio?.segments ?? []
  const segmentId = placements.filter(row => scene.narrationSegments?.includes(row.id) && row.startSec <= atSec).sort((a, b) => b.startSec - a.startSec)[0]?.id ?? cue?.segmentId ?? null
  const createdAt = new Date().toISOString(), masterSha256 = hash(master.path)
  const item = { id: randomUUID(), masterSha256, atSec, sceneId: scene.id, cueId: cue?.id ?? null, kind, note, status: 'open', createdAt,
    sourceSha256: fileHash(sceneSource(root, scene)), narrationSha256: fileHash(path.join(root, 'narration.md')), segmentId, audioSha256: fileHash(audioFile(root, segmentId)) }
  const feedbackFile = path.join(root, 'qa/feedback.json')
  const feedback = json(feedbackFile, { schemaVersion: 1, items: [] })
  if (feedback.schemaVersion !== 1 || !Array.isArray(feedback.items)) throw new Error('invalid qa/feedback.json')
  const dataRoot = path.resolve(options.dataRoot ?? episodeDataRoot(root)), regressions = path.join(dataRoot, 'library/regressions.jsonl')
  fs.mkdirSync(path.dirname(regressions), { recursive: true })
  fs.mkdirSync(path.dirname(feedbackFile), { recursive: true })
  fs.appendFileSync(regressions, `${JSON.stringify({ episode: path.relative(dataRoot, root), atSec, sceneId: scene.id, cueId: item.cueId, kind, note, masterSha256, createdAt })}\n`)
  feedback.items.push(item)
  fs.writeFileSync(feedbackFile, `${JSON.stringify(feedback, null, 2)}\n`)
  return item
}

export function openFeedback(root) {
  root = path.resolve(root)
  const feedback = json(path.join(root, 'qa/feedback.json'), { items: [] })
  const timeline = json(path.join(root, 'timeline.json'), { scenes: [] })
  return (feedback.items ?? []).filter(item => {
    if (item.status !== 'open') return false
    if (item.kind === 'visual' && item.sourceSha256) {
      const scene = timeline.scenes?.find(row => row.id === item.sceneId)
      const current = fileHash(sceneSource(root, scene))
      if (current && current !== item.sourceSha256) return false
    }
    if (['narration', 'content-structure', 'listener-load', 'opening', 'scope'].includes(item.kind) && item.narrationSha256) {
      const current = fileHash(path.join(root, 'narration.md'))
      if (current && current !== item.narrationSha256) return false
    }
    if (['audio', 'speech'].includes(item.kind) && item.audioSha256) {
      const current = fileHash(audioFile(root, item.segmentId))
      if (current && current !== item.audioSha256) return false
    }
    return true
  })
}

export function feedbackCardValues(root, sceneId) {
  const items = openFeedback(root).filter(item => !sceneId || item.sceneId === sceneId)
  return { feedback_items: items.map(item => `- ${item.id}: ${item.kind} ${item.sceneId}/${item.cueId ?? 'no cue'} at ${item.atSec}s${item.segmentId ? ` segment ${item.segmentId}` : ''}: ${item.note}`).join('\n') || 'No open feedback.', feedback_scene: sceneId ?? 'all scenes' }
}
