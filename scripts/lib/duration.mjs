import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { parseNarration } from './narration-model.mjs'
import { resolveVoicePackage, resolveTempo } from './voice.mjs'
import { loadTtsProvider } from './tts/provider.mjs'
import { resolveRuntime } from '../synthesize-narration.mjs'
import { episodeLanguage, loadLanguagePack } from './language.mjs'
import { projectContext } from './style-packages.mjs'

function selectedVoice(root) {
  try {
    const pkg = resolveVoicePackage({ episodeRoot: root })
    const runtime = resolveRuntime({ episode: root })
    const voice = pkg?.voice.providerVoice ?? (!pkg ? loadTtsProvider(runtime.provider).defaultVoice : null)
    const reference = pkg?.reference?.sha256 ?? null
    if (!voice && !reference) return null
    return JSON.stringify([runtime.provider, runtime.model, voice ?? null, reference, resolveTempo({ episode: root }, pkg?.voice.tempo)])
  } catch {
    return null
  }
}

function selectedTempo(root) {
  try { return resolveTempo({ episode: root }, resolveVoicePackage({ episodeRoot: root })?.voice.tempo) } catch { return 1 }
}

function recordedVoice(engine) {
  if (!engine?.provider || !engine.model || (!engine.voice && !engine.voiceReferenceSha256)) return null
  return JSON.stringify([engine.provider, engine.model, engine.voice ?? null, engine.voiceReferenceSha256 ?? null, engine.settings?.tempo ?? 1])
}

const SHORT_TARGET_SEC = 180
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}
const wordCount = (text) => text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
const hash = (text) => createHash('sha256').update(text).digest('hex')

// Calibrate only against sibling episodes whose segment set is bound to their
// current narration and has a measured duration for every segment.
export function spokenLengthBudget(root, narrationText) {
  root = path.resolve(root)
  const production = readJson(path.join(root, 'production.json'))
  const targetSec = Number.isFinite(production?.targetDurationSec) && production.targetDurationSec > 0 ? production.targetDurationSec : null
  const text = narrationText ?? (() => { try { return readFileSync(path.join(root, 'narration.md'), 'utf8') } catch { return '' } })()
  const words = wordCount(parseNarration(text).normalizedSpoken)
  const brief = readJson(path.join(root, 'execution-brief.json'))
  const map = readJson(path.join(root, 'throughline-map.json'))
  const language = episodeLanguage(root, text).toLowerCase().split('-')[0]
  const { project: config, projectDir: project } = projectContext(root)
  const episodesDir = path.resolve(project ?? root, config?.episodesDir ?? 'episodes')
  let siblings = []
  try { if (config) siblings = readdirSync(episodesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(episodesDir, entry.name)).sort() } catch {}
  let totalWords = 0
  let totalSeconds = 0
  const sources = []
  const voice = selectedVoice(root)
  for (const sibling of siblings) {
    if (sibling === root) continue
    let source
    try { source = readFileSync(path.join(sibling, 'narration.md'), 'utf8') } catch { continue }
    const segments = readJson(path.join(sibling, 'audio', 'segments.json'))
    const manifest = readJson(path.join(sibling, 'audio', 'manifest.json'))
    const siblingLanguage = readJson(path.join(sibling, 'execution-brief.json'))?.language ?? readJson(path.join(sibling, 'throughline-map.json'))?.language
    if (typeof siblingLanguage === 'string' && siblingLanguage.toLowerCase().split('-')[0] !== language) continue
    const siblingVoice = recordedVoice(manifest?.engine)
    if (!voice || siblingVoice !== voice) continue
    if (segments?.narrationSha256?.toLowerCase() !== hash(source) || !Array.isArray(segments.segments) || !segments.segments.length || !Array.isArray(manifest?.chunks)) continue
    const chunks = new Map(manifest.chunks.map((chunk) => [chunk.id, chunk]))
    if (segments.segments.some((segment) => !chunks.has(segment.id) || !Number.isFinite(chunks.get(segment.id).durationSec) || chunks.get(segment.id).durationSec <= 0)) continue
    const count = wordCount(parseNarration(source).normalizedSpoken)
    if (!count) continue
    totalWords += count
    const timeline = readJson(path.join(sibling, 'timeline.json'))
    const timelineIds = new Set(timeline?.audio?.segments?.map((segment) => segment.id) ?? [])
    const timelineBound = timeline?.narrationSha256?.toLowerCase() === hash(source)
      && Number.isFinite(timeline.durationSec) && timeline.durationSec > 0
      && segments.segments.every((segment) => timelineIds.has(segment.id))
    totalSeconds += timelineBound ? timeline.durationSec : segments.segments.reduce((sum, segment) => sum + chunks.get(segment.id).durationSec + (chunks.get(segment.id).pauseSec ?? 0), 0)
    sources.push(path.basename(sibling))
  }
  // The language default is the engine's pace at tempo 1; a series voice at another tempo speaks proportionally faster or slower.
  const tempo = totalWords ? 1 : selectedTempo(root)
  const wordsPerMinute = totalWords ? totalWords * 60 / totalSeconds : loadLanguagePack(language).duration.wordsPerMinute * tempo
  const paceSource = sources.length ? `project audio (${sources.join(', ')})` : `${loadLanguagePack(language).id === 'neutral' ? 'general' : loadLanguagePack(language).id} language default${tempo === 1 ? '' : ` at tempo ${tempo}`}`
  const estimateSec = words * 60 / wordsPerMinute
  const review = readJson(path.join(root, 'narration-review.json'))
  const frozen = review?.status?.toLowerCase() === 'pass' && review?.narrationSha256?.toLowerCase() === hash(text)
  let severity = null
  let message = null
  if (targetSec !== null && words) {
    // A short target (a reel, a teaser) is a hard format limit; a longer one is guidance, so running
    // over it warns instead of forcing cuts that the series style or a reviewer asked for.
    if (estimateSec > targetSec * 1.15 && !frozen) {
      severity = targetSec < SHORT_TARGET_SEC ? 'error' : 'warning'
      const cut = Math.ceil(words - targetSec * wordsPerMinute / 60)
      message = severity === 'error'
        ? `spoken length: estimated ${Math.round(estimateSec)}s vs target ${targetSec}s; cut about ${cut} words to reach target (pace: ${paceSource}, ${Math.round(wordsPerMinute)} words/min)`
        : `spoken length: estimated ${Math.round(estimateSec)}s vs target ${targetSec}s (pace: ${paceSource}, ${Math.round(wordsPerMinute)} words/min); the target is guidance, so keep the material that serves the argument and cut only filler`
    } else if (estimateSec < targetSec * 0.75) {
      severity = 'warning'
      message = `spoken length: estimated ${Math.round(estimateSec)}s vs target ${targetSec}s; substantially under target (pace: ${paceSource}, ${Math.round(wordsPerMinute)} words/min)`
    }
  }
  return { estimateSec, targetSec, words, wordsPerMinute, paceSource, sources, frozen, severity, message }
}

export function durationState(root) {
  let targetSec = null
  const capSec = 1200
  const fail = (error) => ({ ok: false, targetSec, capSec, measuredSec: null, error })
  let production
  try {
    production = JSON.parse(readFileSync(path.join(root, 'production.json'), 'utf8'))
  } catch (error) {
    return fail(`cannot read production.json: ${error.message}`)
  }
  targetSec = production.targetDurationSec ?? null
  if (targetSec !== null && (!Number.isFinite(targetSec) || targetSec <= 0 || targetSec > capSec)) {
    return fail('production.json targetDurationSec must be positive and at most 1200 or null')
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path.join(root, 'audio', 'manifest.json'), 'utf8'))
  } catch (error) {
    return fail(`cannot read audio/manifest.json: ${error.message}`)
  }
  if (!Array.isArray(manifest.chunks) || manifest.chunks.length === 0
    || manifest.chunks.some((chunk) => !Number.isFinite(chunk?.durationSec) || chunk.durationSec <= 0
      || (chunk.pauseSec !== undefined && (!Number.isFinite(chunk.pauseSec) || chunk.pauseSec < 0)))) {
    return fail('audio/manifest.json needs measured chunk durations and valid pauses')
  }
  const measuredSec = manifest.chunks.reduce((sum, chunk) => sum + chunk.durationSec + (chunk.pauseSec ?? 0), 0)
  const ok = measuredSec <= capSec
  return { ok, targetSec, capSec, measuredSec, error: ok ? null : `narration is ${measuredSec.toFixed(1)}s, over the ${capSec}s limit; cut to fit` }
}
