#!/usr/bin/env node
/**
 * What is set up in this studio, and the next setup step.
 *
 * Usage:
 *   node scripts/studio-status.mjs [--data-root <dir>] [--json]
 *
 * Reports the version, both roots, whether the workspace is initialized, the
 * saved TTS runtime, voice packages, visual styles and each series with its
 * episodes. `nextSteps` lists the missing setup in order. Read-only.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { readIssues, recordIssue, waived } from './lib/issues.mjs'
import { noteAttempt } from './lib/attempts.mjs'
import { codeRoot, resolveDataRoot } from './studio-paths.mjs'
import { readTtsConfig } from './lib/tts-config.mjs'
import { loadVoicePackage } from './lib/voice.mjs'
import { findMaster } from './lib/episode-artifacts.mjs'
import { loadTtsProvider, ttsProviderIds } from './lib/tts/provider.mjs'
import { resolveVoicePackage } from './lib/voice.mjs'
import { validateNarration } from './validate-narration.mjs'
import { loadNarrationEpisode, validateNarrationIntegrity } from './lib/narration-integrity.mjs'
import { CUE_LATE_SEC, loadVisualCues } from './lib/visual-cues.mjs'
import { changedScenes, cueLagSec, currentCandidate, rowFails } from './lib/cue-review.mjs'
import { sha256File } from './lib/narration-model.mjs'
import { approvalState, isSupervised } from './lib/approval.mjs'
import { openFeedback, feedbackCardValues } from './lib/feedback.mjs'
import { storyboardDesignIssues } from './lib/storyboard-design.mjs'
import { storyboardApprovalState } from './lib/storyboard-approval.mjs'
import { DEFAULT_VISUAL_STYLE, resolveVisualStyle, visualStylePackage } from './lib/render/theme.mjs'
import { examplesForBeat, styleState } from './lib/style-examples.mjs'
import { cueReviewShards } from './review-cue.mjs'
import { checkLayout } from './check-layout.mjs'
import { resolveFrame, storyboardEntrySha256 } from './lib/frame.mjs'
import { durationState } from './lib/duration.mjs'
import { sceneKey } from './render-episode.mjs'
import { lintParsed, narrationStyleRules } from './lint-narration.mjs'
import { parseNarration } from './lib/narration-model.mjs'
import { loadListenerOptions } from './lib/editorial-heuristics.mjs'
import { spokenLengthBudget } from './lib/duration.mjs'
import { agentName } from './lib/agent-name.mjs'
import { checkpointState, masterDisposition } from './lib/findings.mjs'
import { masterSpeechState } from './lib/master-speech.mjs'
import { unrequestedOverrides } from './lib/series-settings.mjs'

const staleStoryboardIssue = 'storyboard entry changed since render; scene unchanged'
function staleStoryboardScenes(root, production, timeline, storyboard, sceneId) {
  const master = findMaster(root, production, timeline)
  const receipt = master && readJson(`${master.path}.render.json`)
  if (!receipt?.renderSettings || !Array.isArray(receipt.scenes)) return new Set()
  let cues = null
  if (!['silent', 'text-only'].includes(production.mode)) {
    try { cues = loadVisualCues(root) } catch { return new Set() }
  }
  return new Set(timeline.scenes.filter((scene, index) => {
    if (sceneId && scene.id !== sceneId) return false
    const recorded = receipt.scenes.find(item => item.id === scene.id)
    const entry = storyboard.scenes.find(item => item.id === scene.id)
    if (!recorded?.storyboardSha256 || !entry || recorded.storyboardSha256 === storyboardEntrySha256(entry) || !scene.source) return false
    const settings = cues ? { ...receipt.renderSettings, cues: cues.scenes[index]?.cues } : receipt.renderSettings
    const current = sceneKey({ ...scene, file: path.join(root, scene.source) }, root, settings)
    return current.cacheable && current.key === recorded.cacheKey
  }).map(scene => scene.id))
}

async function sceneFacts(root, id) {
  const entry = readJson(path.join(root, 'storyboard.json'))?.scenes?.find(scene => scene.id === id) ?? {}
  const timelineScene = readJson(path.join(root, 'timeline.json'))?.scenes?.find(scene => scene.id === id)
  const source = timelineScene?.source ?? `scenes/${id}.mjs`
  let meta
  if (!readJson(path.join(root, 'production.json'))?.frame && source) {
    try { meta = (await import(pathToFileURL(path.join(root, source)).href)).meta } catch {}
  }
  const frame = resolveFrame(root, meta)
  const { top, bottom, left, right } = frame.safe
  const style = resolveVisualStyle({ episodeRoot: root })
  const examples = examplesForBeat(style.dir, entry.beat)
  const goldens = examples.map(example => example.golden?.file).filter(Boolean)
  const cues = readJson(path.join(root, 'visual-cues.json'))?.scenes?.find(scene => scene.id === id)?.cues ?? []
  const segmentIds = new Set(timelineScene?.narrationSegments ?? entry.narrationSegments ?? [])
  const segments = (readJson(path.join(root, 'audio/segments.json'))?.segments ?? []).filter(segment => segmentIds.has(segment.id))
  const frames = path.join(root, 'work', id, 'frames')
  return {
    frame: `${frame.width}×${frame.height}@${frame.fps}, ${frame.platform}, safe margins px: top ${top}, bottom ${bottom}, left ${left}, right ${right}, centre x = ${frame.centerX}`,
    api: path.join(codeRoot, 'skills/video-scene-code/api.md'),
    goldens: goldens.join(', ') || 'none available',
    storyboard_entry: JSON.stringify(entry),
    cues: JSON.stringify(cues),
    spoken: JSON.stringify(segments.map(({ id, text, spokenText }) => ({ id, text: spokenText ?? text }))),
    style_notes: path.join(style.dir, 'notes.md'),
    style_example: examples[0]?.file ?? 'none available',
    frames,
    render: `node ${quote(path.join(codeRoot, 'scripts/render-scene.mjs'))} ${quote(path.join(root, source))} --episode-dir ${quote(root)} --scene-id ${quote(id)} --frames-dir ${quote(frames)}`,
    query: `node ${quote(path.join(codeRoot, 'scripts/studio-query.mjs'))} ${quote(root)} scene ${quote(id)} --json`,
  }
}

export const hasPendingCueReview = report => (report?.rows ?? []).some(row => row.status === 'PENDING')
const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`

export async function episodeStatus(episodeDir, options = {}) {
  const root = path.resolve(episodeDir)
  const file = (name) => path.join(root, name)
  if (!fs.existsSync(file('production.json'))) throw new Error(`production.json not found in ${root}`)
  readIssues(root)
  return episodeStatusUnblocked(root, options)
}

async function episodeStatusUnblocked(root, options = {}) {
  const file = name => path.join(root, name)
  const json = name => readJson(file(name))
  const command = (script, suffix = '') => `node ${quote(path.join(codeRoot, 'scripts', script))} ${quote(root)}${suffix}`
  const next = (stage, skill, cmd, detail) => ({ episode: root, stage, skill, command: cmd, ...(detail ? { detail } : {}) })
  const production = json('production.json')
  if (!production) throw new Error('production.json is invalid')
  if (findMaster(root, production, json('timeline.json')) && openFeedback(root).length) return next('feedback fixes', 'video-scene-code', command('studio-status.mjs', ' --prompt'), 'Apply open feedback.')
  const overrides = findMaster(root, production, json('timeline.json')) ? [] : unrequestedOverrides(root, production)
  if (overrides.length) return next('series settings', 'video-intake', command('studio-status.mjs'), `production.json overrides the series without a request: ${overrides.map(o => `${o.field} ${JSON.stringify(o.episode)} (series ${JSON.stringify(o.series)})`).join('; ')}. Delete these fields so the series settings apply. Keep one only when the user asked for it in this request: then add production.json "seriesOverrides": { "<field>": "<the user's words, quoted verbatim in request.md>" }. Fit a length by cutting words, never by voice, tempo or pauses.`)
  const narrated = !['silent', 'text-only'].includes(production.mode)
  if (narrated) {
    const writer = detail => ({ ...next('G0 narration', 'video-narration', command('validate-narration.mjs'), detail), writerNeeded: true })
    const scriptReview = checkpointState(root, 'script')
    const scriptWaived = waived(root, 'checkpoint', 'script') || waived(root, 'studio_dispatch', 'script:g0')
    let g0
    try { g0 = validateNarration(root) } catch (error) { g0 = { ok: false, errors: [error.message] } }
    let writerErrors
    try {
      const context = loadNarrationEpisode(root)
      const map = g0.ok || scriptWaived ? { diagnostics: [] } : validateNarration(root, { mode: 'map' })
      const integrity = validateNarrationIntegrity(context, { writerOnly: true, reviewWaived: scriptWaived })
      writerErrors = [...map.diagnostics.map((item) => `[${item.code}] ${item.location}: ${item.fix}`), ...integrity.errors.filter((error) => !error.startsWith('[map.')).map((error) => `[integrity.writer] ${error}`)]
      // Preserve already frozen scripts; new and revised drafts must pass lint.
      if (!g0.ok && fs.existsSync(file('narration.md'))) {
        const text = fs.readFileSync(file('narration.md'), 'utf8')
        const lint = lintParsed(parseNarration(text), { rules: narrationStyleRules(root), load: loadListenerOptions(root) })
        writerErrors.push(...lint.errors.map(error => `[lint] ${error}`))
        const budget = spokenLengthBudget(root, text)
        if (budget.severity === 'error') writerErrors.push(`[lint] ${budget.message}`)
      }
    } catch (error) { writerErrors = [`[integrity.writer] ${error.message}`] }
    if (writerErrors.length) return writer(writerErrors.join('\n'))
    if (!scriptReview.ok) {
      if (scriptReview.needsReview) return { ...next('G0 narration', 'video-narration', command('review-findings.mjs', ' list'), scriptReview.detail), checkpoint: 'script', review: scriptReview }
      return writer(`${scriptReview.detail}; findings: ${JSON.stringify(scriptReview.blocking)}. Fix or reject findings with a reason using review-findings.mjs.`)
    }
    const preflight = json('qa/audio-preflight.json')
    if (preflight?.status !== 'PASS' || preflight.readyForBatch !== true) {
      const project = readJson(path.resolve(root, '..', '..', 'project.json')) ?? {}
      const dataRoot = path.resolve(root, '..', '..', '..', '..')
      const voice = production.voicePackage ?? project.voicePackage
      const config = readJson(path.join(dataRoot, 'tts.config.json'))
      const provider = resolveVoicePackage({ episodeRoot: root })?.voice.provider ?? config?.provider
      if (!provider) return next('audio preflight', 'video-audio', `node ${quote(path.join(codeRoot, 'scripts/setup-tts.mjs'))} --provider <provider> --python <interpreter> --data-root ${quote(dataRoot)}`, 'Select a speech provider and device before synthesis.')
      const selection = voice ? `--voice-package ${quote(voice)}` : `--provider ${quote(provider)}`
      return next('audio preflight', 'video-audio', `mkdir -p ${quote(file('qa'))} && node ${quote(path.join(codeRoot, 'scripts/audio-preflight.mjs'))} ${selection} --data-root ${quote(dataRoot)} --synthesize-sample${config?.requireGpu === true || (ttsProviderIds().includes(provider) && loadTtsProvider(provider).requireGpu === true) ? ' --require-gpu' : ''} --json > ${quote(file('qa/audio-preflight.json'))}`, 'Verify the selected provider and voice before running this command.')
    }
    const manifest = json('audio/manifest.json')
    if (!Array.isArray(manifest?.chunks) || !manifest.chunks.length) return next('synthesis', 'video-audio', command('synthesize-narration.mjs'))
    const speech = json('qa/speech.json')
    const rows = new Map((speech?.segments ?? []).map((row) => [row.id, row]))
    const stale = manifest.chunks.filter((chunk) => {
      const row = rows.get(chunk.segmentId ?? chunk.id)
      return !row || row.sha256 !== chunk.sha256
    })
    const flagged = manifest.chunks.map((chunk) => chunk.segmentId ?? chunk.id).filter((id) => rows.get(id)?.status !== 'PASS' && !waived(root, 'check-speech', id))
    if (!speech || stale.length) return next('check speech', 'video-audio', command('check-speech.mjs'))
    if (flagged.length) {
      // A critical mismatch is often a one-off synthesis slip (a repeated or dropped phrase), so redo it
      // like any flagged clip first; only a mismatch that survives two redos needs the sentence reworded.
      const exhausted = flagged.some(id => (rows.get(id)?.redoRounds ?? 0) >= 2)
      const redo = flagged.filter(id => (rows.get(id)?.redoRounds ?? 0) < 2)
      const critical = flagged.filter(id => rows.get(id)?.reason === 'critical-mismatch' && (rows.get(id)?.redoRounds ?? 0) >= 2)
      if (critical.length) {
        const reword = []
        for (const id of critical) {
          const row = rows.get(id)
          const attempt = noteAttempt(root, { scope: `speech-reword:${id}`, signature: row.spokenTextSha256 ?? row.sha256, input: row.spokenTextSha256 ?? row.sha256 })
          if (attempt.attempts > 2) recordIssue(root, { stage: 'check speech', gate: 'check-speech', scope: id, reason: 'Speech mismatch persists after two rewording attempts', output: JSON.stringify(row), attempts: 2 })
          else reword.push(id)
        }
        if (reword.length) return writer(`Reword these critical-mismatch sentences yourself, preserving their meaning, then resynthesize and check them: ${reword.join(', ')}. Do not request human acceptance or another review after the final checkpoint round.`)
      }
      if (flagged.some(id => !waived(root, 'check-speech', id))) return next('check speech', 'video-audio', exhausted ? command('check-speech.mjs', ' --adjudicate') : command('synthesize-narration.mjs', ` --redo ${quote(redo.join(','))}`), `${flagged.length} flagged clip(s). Redo each at most twice, then run check-speech.mjs --adjudicate.`)
    }
    const duration = durationState(root)
    if (!duration.ok) return writer(duration.error)
    const approval = approvalState(root)
    if (!approval.ok) return next('user approval', 'video-produce', command('preview-narration.mjs'), `${approval.error}. The user listens, then runs in their own terminal: ${command('preview-narration.mjs', ' --approve')}`)
  }
  const dataRoot = path.resolve(root, '..', '..', '..', '..')
  const project = readJson(path.resolve(root, '..', '..', 'project.json')) ?? {}
  const styleId = production.visualStyle ?? project.visualStyle ?? DEFAULT_VISUAL_STYLE
  const styleCommand = (script, suffix = '') => `node ${quote(path.join(codeRoot, 'scripts', script))} ${quote(styleId)} --data-root ${quote(dataRoot)}${suffix}`
  let state
  try { state = styleState(visualStylePackage(styleId, dataRoot)) } catch (error) {
    return next('visual style', 'video-workspace', styleCommand('check-visual-style.mjs'), error.message)
  }
  if (!state.checked) return next('visual style', 'video-workspace', styleCommand('check-visual-style.mjs'), state.checkIssues?.join(' | ') || `Visual style "${styleId}" needs a current passing check.`)
  if (isSupervised(production) && !state.approved) return next('style approval', 'video-produce', styleCommand('preview-visual-style.mjs'), `The user must approve the checked visual style "${styleId}".`)
  const storyboard = json('storyboard.json'), timeline = json('timeline.json')
  if (!storyboard?.scenes?.length || !timeline?.scenes?.length) return next('storyboard and timeline', 'video-storyboard', command('build-timeline.mjs'))
  const design = storyboardDesignIssues(root)
  if (design.length) return next('storyboard design', 'video-storyboard', command('check-storyboard.mjs'), design.slice(0, 5).map(issue => `${issue.sceneId}${issue.cueId ? `/${issue.cueId}` : ''}: ${issue.message}`).join(' | '))
  if (narrated) {
    try { loadVisualCues(root) } catch (error) { return next('storyboard and cues', 'video-storyboard', command('build-cues.mjs'), error.message) }
  }
  const storyboardApproval = storyboardApprovalState(root)
  if (!storyboardApproval.ok) return next('storyboard approval', 'video-produce', command('preview-storyboard.mjs'), `${storyboardApproval.error}. The user reviews the preview, then runs in their own terminal: ${command('preview-storyboard.mjs', ' --approve')}`)
  if (!isSupervised(production)) {
    const storyboardReview = checkpointState(root, 'storyboard')
    if (!storyboardReview.ok) {
      if (storyboardReview.needsReview) return { ...next('storyboard review', 'video-storyboard', command('review-findings.mjs', ' list'), storyboardReview.detail), checkpoint: 'storyboard', review: storyboardReview }
      return next('storyboard design', 'video-storyboard', command('check-storyboard.mjs'), `${storyboardReview.detail}; findings: ${JSON.stringify(storyboardReview.blocking)}`)
    }
  }
  const scenes = timeline.scenes.map((scene) => quote(file(scene.source ?? 'scenes'))).join(' ')
  const layoutCommand = `node ${quote(path.join(codeRoot, 'scripts/check-layout.mjs'))} ${scenes}`
  const staleScenes = staleStoryboardScenes(root, production, timeline, storyboard, options.scene)
  for (const scene of timeline.scenes.filter(scene => !options.scene || scene.id === options.scene)) {
    if (!scene.source || !fs.existsSync(file(scene.source))) return next('scenes and layout', 'video-scene-code', `node ${quote(path.join(codeRoot, 'scripts/check-layout.mjs'))} ${quote(file(scene.source ?? 'scenes'))}`, waived(root, 'studio_dispatch', `scene:${scene.id}`) ? `The scene worker for ${scene.id} failed (see qa/issues.json); implement the scene yourself, then check layout.` : `Implement scene ${scene.id} before checking layout.`)
    if (waived(root, 'check-layout', `scene:${scene.id}`) || waived(root, 'studio_dispatch', `scene:${scene.id}`)) continue
    if (staleScenes.has(scene.id)) return next('scenes and layout', 'video-scene-code', layoutCommand, `${scene.id}: ${staleStoryboardIssue}`)
    try {
      const report = await checkLayout(file(scene.source), { episodeDir: root })
      if (report.issues.length) return next('scenes and layout', 'video-scene-code', layoutCommand, `${scene.id}: ${report.issues.length} layout issue(s).`)
    } catch (error) { return next('scenes and layout', 'video-scene-code', layoutCommand, `${scene.id}: ${error.message}`) }
  }
  const freshOut = () => { let n = 1; while (fs.existsSync(file(`exports/candidate-${n}.mp4`))) n++; return `exports/candidate-${n}.mp4` }
  const render = (detail) => waived(root, 'render', 'master')
    ? next('final report', 'video-produce', command('final-report.mjs'), 'Rendering failed after its budget (qa/issues.json, gate render, scope master); no current master exists. Write the final report listing the open issues and end the run.')
    : ({ ...next('render', 'video-produce', command('render-episode.mjs', ` --out ${quote(freshOut())} --json`), detail ? `${detail}. Then set production.json finalOutput to the new candidate.` : 'Then set production.json finalOutput to the new candidate.'), output: freshOut() })
  const master = findMaster(root, production, timeline)
  if (!master) return render()
  const cueReview = narrated ? json('qa/cue-review.json') : null
  const sameMaster = cueReview?.masterSha256 === sha256File(master.path)
  if (sameMaster) {
    const review = checkpointState(root, 'master')
    if (!review.ok && review.round === 2 && !review.needsReview && hasPendingCueReview(cueReview)) {
      const pending = cueReview.rows.filter(row => row.status === 'PENDING')
      const eligible = pending.filter(row => masterDisposition(root, row.sceneId))
      if (eligible.length) return { ...next('author cue observations', 'video-qa', command('review-cue.mjs', ' status'), `Inspect and record actual observations for ${eligible.map(row => `${row.sceneId}/${row.cueId}`).join(', ')}; do not request a third review.`), cues: eligible.map(row => `${row.sceneId}/${row.cueId}`) }
      return next('master findings', 'video-qa', command('review-findings.mjs', ' list'), `Pending cues have no fixed round-two author disposition; resolve the checkpoint without starting a third review: ${pending.map(row => `${row.sceneId}/${row.cueId}`).join(', ')}`)
    }
    if (review.needsReview) return { ...next('independent cue review', 'video-qa', command('review-cue.mjs', ' status'), review.detail), checkpoint: 'master', review }
    if (!review.ok) {
      const ids = new Set(review.blocking.map(finding => finding.id))
      const unfixed = unfixedCues(root, cueReview, master.path).filter(row => ids.has(`${row.sceneId}/${row.cueId}`))
      if (unfixed.length) return { ...next('cue fixes', 'video-scene-code', command('studio-status.mjs', ' --prompt'), `${review.detail}: ${unfixed.map(row => `${row.sceneId}/${row.cueId}`).join(', ')}`), findingIds: [...ids] }
      return next('master findings', 'video-qa', command('review-findings.mjs', ' list'), `${review.detail}; fix or reject each finding with a reason: ${JSON.stringify(review.blocking)}`)
    }
  }
  try { currentCandidate(root, master.path, { narrated }) } catch (error) { return render(error.message) }
  if (narrated) {
    const speech = masterSpeechState(root, master.path)
    if (!speech.ok) return next('check speech', 'video-audio', command('check-speech.mjs', ` --master --file ${quote(master.path)}`), `Master speech ${speech.status}: ${speech.detail}`)
    if (!sameMaster) return next('preview cues', 'video-qa', command('preview-cues.mjs', ` --master ${quote(master.relative)}`), cueReview ? 'qa/cue-review.json belongs to an older master.' : undefined)
    const pending = (cueReview.rows ?? []).filter((row) => row.status === 'PENDING').length
    const review = checkpointState(root, 'master')
    if (!review.ok) return next('master findings', 'video-qa', command('review-findings.mjs', ' list'), `${review.detail}; fix or reject each finding with a reason: ${JSON.stringify(review.blocking)}`)
  }
  return next('release', 'video-qa', command('validate-episode.mjs', ' --release'))
}

const dirs = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name).sort() : [])
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
function unfixedCues(root, cueReview, masterPath) {
  const failed = (cueReview.rows ?? []).filter(failedCue)
  if (!failed.length) return []
  let changed
  try { changed = changedScenes(root, masterPath) } catch { return [] }
  return failed.filter(row => !changed.has(row.sceneId))
}
const failedCue = rowFails
const cardCommand = (script, ...args) => `node ${quote(path.join(codeRoot, 'scripts', script))} ${args.map(quote).join(' ')}`
const stageNumbers = { 'series settings': 1, 'G0 narration': 1, 'student check': 1, 'audio preflight': 2, synthesis: 3, 'check speech': 4, 'user approval': 5, 'visual style': 6, 'style approval': 6, 'storyboard and timeline': 6, 'storyboard design': 6, 'storyboard and cues': 6, 'storyboard review': 6, 'storyboard approval': 6, 'scenes and layout': 7, 'feedback fixes': 7, 'cue fixes': 7, render: 8, 'preview cues': 9, 'independent cue review': 9, release: 10 }
const stageScripts = {
  'G0 narration': ['validate-narration', 'editorial-review'],
  'audio preflight': ['audio-preflight'],
  synthesis: ['synthesize-narration'],
  'check speech': ['check-speech'],
  'user approval': ['preview-narration'],
  'visual style': ['check-visual-style'],
  'style approval': ['preview-visual-style'],
  'storyboard and timeline': ['build-timeline'],
  'storyboard design': ['check-storyboard'],
  'storyboard and cues': ['build-cues'],
  'storyboard approval': ['preview-storyboard'],
  'scenes and layout': ['check-layout'],
  'cue fixes': ['check-layout'],
  render: ['render-episode'],
  'preview cues': ['preview-cues'],
  'independent cue review': ['validate-episode'],
  release: ['validate-episode'],
}

export async function episodePrompt(status, options = {}) {
  const root = status.episode
  const file = name => path.join(root, name)
  const json = name => readJson(file(name))
  const cmd = (script, ...args) => cardCommand(script, root, ...args)
  const dataRoot = path.resolve(root, '..', '..', '..', '..')
  const style = () => {
    const styleId = json('production.json')?.visualStyle ?? readJson(path.resolve(root, '..', '..', 'project.json'))?.visualStyle ?? DEFAULT_VISUAL_STYLE
    try { return { styleId, styleDir: visualStylePackage(styleId, dataRoot) } } catch { return { styleId, styleDir: path.join(dataRoot, 'library', 'visual-styles', String(styleId)) } }
  }
  let template = 'generic'
  const scenePrompts = (ids, name = id => agentName('scene-worker', id)) => [...new Set(ids)].map(id => {
    const childName = name(id)
    const prompt = `Your name is ${childName}. Run: ${cmd('studio-status.mjs', '--prompt', '--scene', id)} — and do exactly what that card says.`
    options.dispatch?.push({ name: childName, preset: 'video-scene-worker', prompt, sceneId: id })
    return prompt
  }).join('\n') || 'None.'
  const values = { ...status, number: stageNumbers[status.stage] ?? '?', detail: status.detail ?? 'No additional detail.', status_command: cmd('studio-status.mjs', '--prompt') }
  if (status.stage === 'author cue observations') {
    values.detail = `${values.detail}\nFor each eligible cue, inspect its contact sheet and record only what you actually see. Run ${cmd('review-cue.mjs', 'record')} --cue SCENE/CUE --author --at FRAME --hero pass --text pass --legible pass --style pass --seen OBSERVATION --timing TIMING --note NOTE. Use the observed verdicts rather than assuming pass.`
  }
  if (status.checkpoint && status.review?.needsReview) values.detail = `${values.detail} Call studio_dispatch for this checkpoint, then rerun status. Do not perform the review yourself.`
  const targeted = status.review?.needsReview === 'targeted' ? `Targeted round: review only changed regions and previous findings, overriding full-review instructions. Changed regions: ${JSON.stringify(status.review.changedRegions ?? [])}. Previous findings: ${JSON.stringify(status.review.previousFindings ?? [])}. ` : ''
  const writerNeeded = status.writerNeeded === true
  if (status.stage === 'G0 narration' && writerNeeded) {
    template = 'narration'
    Object.assign(values, { map: file('throughline-map.json'), map_check: cmd('validate-narration.mjs', '--map'), lint: cmd('lint-narration.mjs'), revise: cmd('revise-narration.mjs'), respond: cmd('review-findings.mjs', 'respond') })
  } else if (status.stage === 'G0 narration') {
    template = 'generic'
    const reviewValues = { spoken: cmd('preview-narration.mjs', '--spoken'), review: cmd('narration-review.mjs'), validate: cmd('validate-narration.mjs'), claims: file('claim-check.json'), research: file('research-notes.md'), record: cmd('agent-gate.mjs', 'record') }
    for (const gate of ['g0', 'student']) {
      if (status.review?.reviewers?.find(item => item.gate === gate)?.state === 'current') continue
      const name = agentName('review', gate)
      const text = fs.readFileSync(path.join(codeRoot, 'skills/video-produce/cards', gate === 'g0' ? 'g0-review.md' : 'student-check.md'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => String(reviewValues[key] ?? 'not available'))
      // A listener cannot follow only the changed lines: the student still retells and assesses every
      // section, named by ID because a targeted round otherwise skips the unheaded preamble.
      let sectionIds = 'every mapped section'
      try { sectionIds = `every mapped section (${JSON.parse(fs.readFileSync(file('throughline-map.json'), 'utf8')).sections.map(section => section.sectionId).join(', ')})` } catch {}
      const scope = gate !== 'student' ? targeted : targeted ? targeted.replace('review only changed regions and previous findings, overriding full-review instructions.', `still listen to the whole narration, retell it and assess ${sectionIds} as the card says, but raise findings only for changed regions and previous findings.`) : `Assess ${sectionIds}. `
      options.dispatch?.push({ name, gate, preset: 'video-reviewer', prompt: `Your name is ${name}. ${scope}${text}` })
    }
  }
  if (status.stage === 'render') {
    template = 'render'
    Object.assign(values, { render: status.command, out: status.output })
  }
  if (status.stage === 'check speech' && !status.command.includes(' --master')) {
    template = 'check-speech'
    const chunks = json('audio/manifest.json')?.chunks ?? []
    const rows = new Map((json('qa/speech.json')?.segments ?? []).map(row => [row.id, row]))
    const flagged = chunks.map(chunk => chunk.segmentId ?? chunk.id).filter(id => rows.get(id)?.status !== 'PASS' && !waived(root, 'check-speech', id))
    const ids = flagged.filter(id => (rows.get(id)?.redoRounds ?? 0) < 2).join(',')
    Object.assign(values, {
      flagged: flagged.map(id => `${id}: ${JSON.stringify(rows.get(id)?.problems ?? ['unchecked'])}`).join('; ') || 'None recorded; check stale or missing evidence.',
      speech_file: file('qa/speech.json'), check: cmd('check-speech.mjs'),
      redo: ids ? cmd('synthesize-narration.mjs', '--redo', ids) : 'use --redo with the flagged ids after checking',
      only: ids ? cmd('check-speech.mjs', '--only', ids) : cmd('check-speech.mjs'),
      adjudicate: cmd('check-speech.mjs', '--adjudicate'),
    })
  }
  if (status.stage === 'storyboard review') {
    template = 'generic'
    const { styleDir } = style()
    const vars = { storyboard: file('storyboard.json'), narration: file('narration.md'), production: file('production.json'), style_notes: path.join(styleDir, 'notes.md'), style_manifest: path.join(styleDir, 'examples/manifest.json'), check: cmd('check-storyboard.mjs'), record: cmd('agent-gate.mjs', 'record') }
    const text = fs.readFileSync(path.join(codeRoot, 'skills/video-produce/cards/storyboard-review.md'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => String(vars[key] ?? 'not available'))
    const name = agentName('review', 'storyboard')
    options.dispatch?.push({ name, gate: 'storyboard', preset: 'video-reviewer', prompt: `Your name is ${name}. ${targeted}${text}` })
  }
  if (status.stage === 'feedback fixes') {
    template = 'feedback-fixes'
    Object.assign(values, feedbackCardValues(root, options.scene))
  }
  if (status.stage === 'release') {
    template = 'release'
    Object.assign(values, { validate: cmd('validate-episode.mjs', '--release'), report: cmd('final-report.mjs'), report_path: file('reports/final-review.md') })
  }
  if (status.stage === 'user approval') {
    template = 'user-approval'
    Object.assign(values, { preview: cmd('preview-narration.mjs'), approve: cmd('preview-narration.mjs', '--approve'), narration: file('narration.md'), audio: file('review/narration-preview.m4a'), sheet: file('review/narration-preview.md') })
  }
  if (['visual style', 'style approval'].includes(status.stage)) {
    template = status.stage === 'visual style' ? 'visual-style' : 'style-approval'
    const { styleId, styleDir } = style()
    const styleCmd = (script, ...args) => cardCommand(script, styleId, '--data-root', dataRoot, ...args)
    Object.assign(values, {
      style_id: styleId, style_dir: styleDir, manifest: path.join(styleDir, 'examples/manifest.json'),
      check: styleCmd('check-visual-style.mjs'), render_examples: styleCmd('render-style-examples.mjs'),
      preview: styleCmd('preview-visual-style.mjs'), approve: styleCmd('preview-visual-style.mjs', '--approve'),
    })
  }
  if (status.stage === 'storyboard design') {
    template = 'storyboard-design'
    Object.assign(values, { storyboard: file('storyboard.json'), narration: file('narration.md'), brief: file('execution-brief.md'), check: cmd('check-storyboard.mjs'), timeline: cmd('build-timeline.mjs'), cues: cmd('build-cues.mjs') })
  }
  if (status.stage === 'storyboard approval') {
    template = 'storyboard-approval'
    Object.assign(values, { preview: cmd('preview-storyboard.mjs'), approve: cmd('preview-storyboard.mjs', '--approve'), sheet: file('review/storyboard-preview.md') })
  }
  if (status.stage === 'scenes and layout') {
    template = 'scenes-and-layout'
    const timeline = json('timeline.json')?.scenes ?? []
    const cues = json('visual-cues.json')?.scenes ?? []
    const staleScenes = staleStoryboardScenes(root, json('production.json'), json('timeline.json'), json('storyboard.json'), options.scene)
    const results = []
    for (const scene of timeline.filter(scene => !options.scene || scene.id === options.scene)) {
      if (!scene.source || !fs.existsSync(file(scene.source))) results.push({ scene, issues: ['source missing'] })
      else {
        try { results.push({ scene, issues: [...(await checkLayout(file(scene.source), { episodeDir: root })).issues, ...(staleScenes.has(scene.id) ? [staleStoryboardIssue] : [])] }) }
        catch (error) { results.push({ scene, issues: [error.message] }) }
      }
    }
    if (json('production.json')?.sceneWorkers === true && !options.scene) values.dispatch_prompts = scenePrompts(results.filter(result => result.issues.length && !waived(root, 'studio_dispatch', `scene:${result.scene.id}`)).map(result => result.scene.id))
    const index = options.scene ? results.findIndex(result => result.scene.id === options.scene && result.issues.length) : results.findIndex(result => result.issues.length)
    if (options.scene && index < 0) throw new Error(`scene ${options.scene} is not pending`)
    const selected = results[index]
    if (selected) {
      const { scene, issues } = selected
      const example = results.map((result, i) => ({ ...result, i })).filter(result => !result.issues.length).sort((a, b) => Math.abs(a.i - index) - Math.abs(b.i - index))[0]
      const source = file(scene.source ?? `scenes/${scene.id}.mjs`)
      const narrated = !['silent', 'text-only'].includes(json('production.json')?.mode)
      Object.assign(values, {
        ...await sceneFacts(root, scene.id),
        scene: scene.id, source, duration: scene.durationSec ?? 'unknown', issues: JSON.stringify(issues),
        cues: JSON.stringify(cues.find(item => item.id === scene.id)?.cues ?? []),
        example: example ? `${example.scene.id}: ${file(example.scene.source)}` : 'none available',
        others: results.filter(result => result.issues.length && result.scene.id !== scene.id).map(result => result.scene.id).join(', ') || 'none',
        verify: cardCommand('check-layout.mjs', source, '--episode-dir', root, '--scene-id', scene.id, '--json'),
        timing_step: narrated ? 'Use api.cue(id) for every idea change.' : 'Keep the approved beat times.',
        timing_rule: narrated ? 'Do not invent cue times; record missing cues as an issue and continue.' : 'Do not add api.cue calls.',
      })
    }
  }
  if (['preview cues', 'independent cue review'].includes(status.stage)) {
    const report = json('qa/cue-review.json')
    const production = json('production.json'), timeline = json('timeline.json')
    const master = findMaster(root, production, timeline)
    template = status.stage === 'preview cues' ? 'preview-cues' : 'independent-cue-review'
    const shardInfo = status.stage === 'independent cue review' ? cueReviewShards(root) : { shards: [] }
    Object.assign(values, {
      round: report?.round ?? 1,
      shards: shardInfo.shards.filter(shard => shard.pending).map(shard => `${shard.shard} (${shard.pending} of ${shard.total} pending)`).join(', ') || 'none',
      shard_count: shardInfo.shards.filter(shard => shard.pending).length,
      dispatch_prompts: shardInfo.shards.filter(shard => shard.pending && status.review?.needsReview).map(shard => {
        const base = agentName('cue-review', String(shard.shard), `r${report?.round ?? 1}`)
        const retry = agentName('cue-review', String(shard.shard), `r${report?.round ?? 1}-retry`)
        const rows = (report?.rows ?? []).filter(row => row.shard === shard.shard && row.status === 'PENDING')
        if (rows.some(row => new Set(row.skippedBy ?? []).size >= 2)) {
          const message = `Shard ${shard.shard}: retry skipped pending rows`
          options.dispatch?.push({ name: retry, shard: shard.shard, prompt: cmd('review-cue.mjs', 'status'), error: message })
          return `${message}; record an issue and continue.`
        }
        const name = rows.some(row => row.skippedBy?.length) ? retry : base
        const cueScope = status.review?.needsReview === 'targeted' ? `Targeted round: review every PENDING cue in your shard (${rows.map(row => `${row.sceneId}/${row.cueId}`).join(', ')}); carried cues are already settled. ` : ''
        const prompt = `Your name is ${name}. ${cueScope}Run: ${cmd('review-cue.mjs', 'brief', '--shard', String(shard.shard), '--reviewer', name)} — and follow it.`
        options.dispatch?.push({ name, preset: 'video-reviewer', prompt, shard: shard.shard })
        return prompt
      }).join('\n') || 'None.',
      review_cmd: cmd('review-cue.mjs'),
      goldens_note: '',
      preview: master ? cmd('preview-cues.mjs', '--master', master.relative) : 'preview-cues requires a current candidate',
      verify: cmd('validate-episode.mjs', '--release'),
    })
  }
  if (status.stage === 'cue fixes') {
    template = 'cue-fixes'
    const failed = unfixedCues(root, json('qa/cue-review.json'), findMaster(root, json('production.json'), json('timeline.json')).path).filter(row => !status.findingIds || status.findingIds.includes(`${row.sceneId}/${row.cueId}`))
    const scene = options.scene ?? failed[0]?.sceneId
    if (!failed.some(row => row.sceneId === scene)) throw new Error(`scene ${scene} is not pending`)
    const source = file(`scenes/${scene}.mjs`)
    let lateResults = []
    try { const report = await checkLayout(source, { episodeDir: root, sceneId: scene }); lateResults = [...report.issues, ...report.warnings].filter(item => item.type.startsWith('late-')) } catch (error) { lateResults = [error.message] }
    Object.assign(values, {
      ...await sceneFacts(root, scene),
      scene, source,
      findings: failed.filter(row => row.sceneId === scene).map(row => `${row.cueId} (${row.cueAbsoluteSec} s, expected: ${row.expectedVisual}): seen: ${row.observedVisual}; visual verdict: ${JSON.stringify(row.visual)}; timing: ${row.timingObservation}${Number.isFinite(row.observedAtSec) ? `; first readable ${cueLagSec(row).toFixed(2)} s after the cue (limit ${CUE_LATE_SEC} s)` : ''}; contact sheet: ${row.contactSheetPath ? file(row.contactSheetPath) : 'unavailable'}; frame times: ${JSON.stringify(row.frameTimesSec ?? [])}`).join(' | '),
      late_results: JSON.stringify(lateResults),
      others: [...new Set(failed.filter(row => row.sceneId !== scene).map(row => row.sceneId))].join(', ') || 'none',
      verify: cardCommand('check-layout.mjs', source, '--episode-dir', root, '--scene-id', scene, '--json'),
    })
  }
  const text = fs.readFileSync(path.join(codeRoot, 'skills/video-produce/cards', `${template}.md`), 'utf8')
  const card = text.replace(/\{\{(\w+)\}\}/g, (_, key) => String(values[key] ?? 'not available'))
  if (process.env.VIDEO_STUDIO_LESSONS === 'off') return card
  const lessons = readJson(path.resolve(root, '..', '..', '..', '..', 'library', 'lessons.json'))
  if (lessons?.schemaVersion !== 1 || !lessons.scripts || typeof lessons.scripts !== 'object') return card
  const failures = (stageScripts[status.stage] ?? []).flatMap(script => {
    const rows = lessons.scripts[script]?.failures
    return Array.isArray(rows) ? rows.map(row => ({ ...row, script })) : []
  }).filter(row => row && typeof row.pattern === 'string' && Number.isFinite(row.count))
    .sort((a, b) => b.count - a.count).slice(0, 6)
  if (!failures.length) return card
  return `${card}\n<known_failures>Most frequent failures of this gate in earlier sessions here (occurrences): ${failures.map((row, i) => `${i + 1}. ${row.pattern} (${row.count}; tightening candidate: Gate ${row.script} — ${row.pattern})`).join('; ')}. Check your work against these before running the verification command.</known_failures>`
}

export function studioStatus(options = {}) {
  const resolution = resolveDataRoot({ dataRoot: options.dataRoot })
  const dataRoot = resolution.dataRoot
  const initialized = fs.existsSync(path.join(dataRoot, 'library', 'catalog.json'))
  let tts
  try {
    const config = readTtsConfig(dataRoot)
    tts = config && { file: config.path, provider: config.provider, model: config.model ?? null, requireGpu: config.requireGpu === true, verifiedAt: config.verified?.at ?? null, device: config.verified?.device ?? null }
  } catch (error) {
    tts = { error: error.message }
  }
  const voices = dirs(path.join(dataRoot, 'library', 'voices')).map((id) => {
    try {
      const pkg = loadVoicePackage(id, dataRoot)
      return { id, name: pkg.voice.name ?? id, provider: pkg.voice.provider, language: pkg.voice.language }
    } catch (error) {
      return { id, error: error.message }
    }
  })
  const workspaceStyles = dirs(path.join(dataRoot, 'library', 'visual-styles'))
  const visualStyles = [...new Set([...workspaceStyles, ...dirs(path.join(codeRoot, 'library', 'visual-styles'))])].sort()
  const projects = dirs(path.join(dataRoot, 'projects')).map((slug) => {
    const project = readJson(path.join(dataRoot, 'projects', slug, 'project.json')) ?? {}
    const episodes = dirs(path.join(dataRoot, 'projects', slug, 'episodes')).map((id) => {
      const root = path.join(dataRoot, 'projects', slug, 'episodes', id)
      const production = readJson(path.join(root, 'production.json')) ?? {}
      return {
        id,
        mode: production.mode ?? null,
        voicePackage: production.voicePackage ?? project.voicePackage ?? null,
        visualStyle: production.visualStyle ?? project.visualStyle ?? 'default',
        master: findMaster(root, production, readJson(path.join(root, 'timeline.json')))?.relative ?? null,
      }
    })
    return { slug, voicePackage: project.voicePackage ?? null, visualStyle: project.visualStyle ?? 'default', episodes }
  })
  const nextSteps = []
  if (!initialized) nextSteps.push(`initialize the workspace: node ${path.join(codeRoot, 'scripts', 'init-workspace.mjs')} --data-root ${dataRoot}`)
  if (tts === null) nextSteps.push('narrated videos: verify and save the speech engine with scripts/setup-tts.mjs')
  else if (tts.error) nextSteps.push(`fix or re-create the TTS runtime: ${tts.error}`)
  if (projects.length === 0) nextSteps.push('start a series: ask the video-producer, or node scripts/new-episode.mjs <series> <episode>')
  return {
    version: readJson(path.join(codeRoot, 'package.json'))?.version ?? null,
    codeRoot,
    dataRoot,
    dataRootSource: resolution.source,
    initialized,
    tts,
    voices,
    visualStyles,
    projects,
    nextSteps,
  }
}

async function main() {
  const args = process.argv.slice(2)
  let dataRoot, episode, scene, json = false, prompt = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true
    else if (args[i] === '--prompt') prompt = true
    else if (args[i] === '--scene' && args[i + 1] && !args[i + 1].startsWith('--')) scene = args[++i]
    else if (args[i] === '--data-root' && args[i + 1] !== undefined) dataRoot = args[++i]
    else if (args[i] === '--episode' && args[i + 1] !== undefined && episode === undefined) episode = args[++i]
    else if (!args[i].startsWith('-') && episode === undefined) episode = args[i]
    else {
      console.error('Usage: node scripts/studio-status.mjs [<episode-dir>|--episode <dir>] [--data-root <dir>] [--json] [--prompt [--scene <id>]]')
      process.exitCode = 2
      return
    }
  }
  if (episode !== undefined) {
    try {
      const status = await episodeStatus(episode, { scene })
      if (scene && (!prompt || !['scenes and layout', 'cue fixes', 'feedback fixes'].includes(status.stage))) throw new Error('--scene requires --prompt at a scene stage')
      if (prompt || json) {
        const dispatch = []
        const card = await episodePrompt(status, { scene, dispatch })
        if (prompt) status.prompt = card
        if (json) status.dispatch = dispatch
      }
      if (json) console.log(JSON.stringify(status, null, 2))
      else if (prompt) console.log(status.prompt.trimEnd())
      else console.log(`Episode: ${status.episode}\nStage: ${status.stage}\nLoad skill: ${status.skill}\nNext: ${status.command}${status.detail ? `\n${status.detail}` : ''}`)
    } catch (error) {
      console.error(`studio-status: ${error.message}`)
      process.exitCode = 1
    }
    return
  }
  if (prompt || scene) { console.error('studio-status: --prompt requires an episode'); process.exitCode = 2; return }
  const status = studioStatus({ dataRoot })
  if (json) {
    console.log(JSON.stringify(status, null, 2))
    return
  }
  console.log(`Video studio ${status.version}\n  code root: ${status.codeRoot}\n  data root: ${status.dataRoot} (${status.dataRootSource}${status.initialized ? '' : ', not initialized'})`)
  console.log(`  TTS runtime: ${status.tts === null ? 'not set up' : status.tts.error ?? `${status.tts.provider}, verified ${status.tts.verifiedAt ?? 'never'} on ${status.tts.device ?? 'unknown device'}`}`)
  console.log(`  voices: ${status.voices.map((voice) => (voice.error ? `${voice.id} (invalid)` : voice.id)).join(', ') || 'none'}`)
  console.log(`  visual styles: ${status.visualStyles.join(', ')}`)
  for (const project of status.projects) {
    console.log(`  series ${project.slug} (voice ${project.voicePackage ?? `default (${'configured provider'})`}, style ${project.visualStyle})`)
    for (const episode of project.episodes) console.log(`    ${episode.id}: ${episode.mode ?? 'no mode'}, master ${episode.master ?? 'none'}`)
  }
  if (status.nextSteps.length) console.log(`Next:\n${status.nextSteps.map((step) => `  - ${step}`).join('\n')}`)
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) main()
