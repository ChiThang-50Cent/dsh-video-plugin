#!/usr/bin/env node
/**
 * Episode validation with two clearly different results:
 *
 *   lint     Structural contract only. It is safe to run while editing; it must
 *            not be presented as "the production is finished".
 *   release  Strict completion gate, measured by this script: real master
 *            untouched since render-episode and fresh against current sources,
 *            layout, narration G0, audio/speech, user approval and cue review
 *            (narrated/mixed), no blocker or stale marker.
 *
 * A freshly scaffolded episode is structurally valid but release status is
 * INCOMPLETE: no scenes, no master, no QA.
 *
 * Usage:
 *   node scripts/validate-episode.mjs <episode-dir> [--lint|--release] [--json] [--mode <mode>]
 *
 * Exit codes: 0 pass, 1 lint failure / release not PASS, 2 usage or unreadable input.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { MODES, NARRATED_MODES, sha256File, sha256FileStream } from './lib/narration-model.mjs'
import { findMaster, resolveProductionMode } from './lib/episode-artifacts.mjs'
import { runBounded } from './lib/bounded.mjs'
import { validateNarration } from './validate-narration.mjs'
import { resolveVisualStyle } from './lib/render/theme.mjs'
import { resolveVoicePackage } from './lib/voice.mjs'
import { resolveRuntime } from './synthesize-narration.mjs'
import { loadTtsProvider } from './lib/tts/provider.mjs'
import { currentCandidate, validateCueReview } from './lib/cue-review.mjs'
import { approvalState } from './lib/approval.mjs'
import { measureMasterStreams } from './lib/render/report.mjs'
import { readIssues, waived } from './lib/issues.mjs'
import { storyboardDesignIssues } from './lib/storyboard-design.mjs'
import { storyboardApprovalState } from './lib/storyboard-approval.mjs'
import { styleState } from './lib/style-examples.mjs'
import { isSupervised } from './lib/approval.mjs'
import { gateState } from './lib/agent-gates.mjs'
import { durationState } from './lib/duration.mjs'
import { checkpointState } from './lib/findings.mjs'
import { masterSpeechState } from './lib/master-speech.mjs'

const shellQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`
const layoutModule = new URL('./check-layout.mjs', import.meta.url).href

function measureLayout(scenePath, options) {
  const code = `import { checkLayout } from ${JSON.stringify(layoutModule)}; const [scene, options] = JSON.parse(process.argv[1]); console.log(JSON.stringify(await checkLayout(scene, options)))`
  const result = runBounded(process.execPath, ['--input-type=module', '-e', code, JSON.stringify([scenePath, options])], { timeoutMs: 60_000, retries: 0 })
  if (!result.ok) throw new Error(result.timedOut ? 'timed out after 60 seconds' : result.stderr || result.errorCode || `exit ${result.status}`)
  return JSON.parse(result.stdout)
}

function readJsonFile(file, label, errors) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    errors.push(`Cannot parse ${label}: ${error.message}`)
    return undefined
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function inside(root, relative) {
  const absolute = path.resolve(root, String(relative))
  return absolute === root || absolute.startsWith(`${root}${path.sep}`) ? absolute : undefined
}

/**
 * @param {string} episodeDir
 * @param {{ release?: boolean, mode?: string }} [options]
 */
export async function validateEpisode(episodeDir, options = {}) {
  const root = path.resolve(episodeDir)
  const errors = []
  const warnings = []
  let stat
  try {
    stat = statSync(root)
  } catch {
    const error = new Error(`episode directory not found: ${root}`)
    error.code = 'ENOENT_EPISODE'
    throw error
  }
  if (!stat.isDirectory()) {
    const error = new Error(`not a directory: ${root}`)
    error.code = 'ENOTDIR_EPISODE'
    throw error
  }

  const modeInfo = resolveProductionMode(root, options.mode)
  const mode = modeInfo.mode
  if (!MODES.includes(mode)) errors.push(`Production mode is ${JSON.stringify(mode)}; expected one of ${MODES.join(', ')}`)
  if (modeInfo.error !== undefined) warnings.push(modeInfo.error)
  const productionPath = path.join(root, 'production.json')
  const production = existsSync(productionPath) ? readJsonFile(productionPath, 'production.json', errors) : {}
  if (production !== undefined) {
    if (production.schemaVersion !== undefined && production.schemaVersion !== 1) warnings.push('production.json schemaVersion should be 1')
    if (production.targetDurationSec !== undefined && production.targetDurationSec !== null
      && (!Number.isFinite(production.targetDurationSec) || production.targetDurationSec <= 0 || production.targetDurationSec > 1200)) {
      errors.push('production.json targetDurationSec must be positive and at most 1200 or null')
    }
  }

  const storyboard = readJsonFile(path.join(root, 'storyboard.json'), 'storyboard.json', errors) ?? {}
  const timeline = readJsonFile(path.join(root, 'timeline.json'), 'timeline.json', errors) ?? {}
  const audio = readJsonFile(path.join(root, 'audio', 'manifest.json'), 'audio/manifest.json', errors) ?? {}

  const scenes = Array.isArray(storyboard.scenes) ? storyboard.scenes : []
  if (!Array.isArray(storyboard.scenes)) errors.push('storyboard.json scenes must be an array')
  const seen = new Set()
  for (const scene of scenes) {
    if (!isObject(scene)) {
      errors.push('storyboard scene must be an object')
      continue
    }
    if (!/^[a-z][a-z0-9-]{2,}$/.test(scene.id || '')) errors.push(`Invalid scene id: ${scene.id}`)
    if (seen.has(scene.id)) errors.push(`Duplicate scene id: ${scene.id}`)
    seen.add(scene.id)
    if (!['A', 'B', 'C'].includes(scene.reuseClass)) errors.push(`Missing reuseClass A/B/C: ${scene.id}`)
    if (scene.reuseClass === 'B' && !scene.reuseFrom) errors.push(`B scene without reuseFrom: ${scene.id}`)
    if (scene.reuseClass === 'A' && !scene.reuseFrom && !scene.templateId) errors.push(`A scene without reuseFrom or templateId: ${scene.id}`)
    if (scene.reuseClass === 'C' && scene.reuseFrom) warnings.push(`Custom scene ${scene.id} has reuseFrom; verify classification`)
    if (scene.durationSec !== undefined && (!Number.isFinite(scene.durationSec) || scene.durationSec <= 0)) {
      errors.push(`Scene ${scene.id} durationSec must be positive`)
    }
    for (const asset of (Array.isArray(scene.assets) ? scene.assets : [])) {
      if (typeof asset === 'string' && inside(root, asset) === undefined) errors.push(`Scene ${scene.id} asset escapes the episode: ${asset}`)
    }
    if (NARRATED_MODES.has(mode)) {
      const refs = scene.narrationSegments ?? scene.beatIds
      if (!Array.isArray(refs) || refs.length === 0) warnings.push(`Scene ${scene.id} has no narrationSegments/beatIds reference in a narrated mode`)
    }
  }

  const timedScenes = Array.isArray(timeline.scenes) ? timeline.scenes : []
  let duration = timeline.durationSec
  if (duration !== null && !(Number.isFinite(duration) && duration > 0)) errors.push('timeline.durationSec must be positive or null')
  const timed = new Set()
  let previousEnd = 0
  for (const scene of timedScenes) {
    if (!isObject(scene)) {
      errors.push('timeline scene must be an object')
      continue
    }
    if (!seen.has(scene.id)) errors.push(`Timeline references unknown scene: ${scene.id}`)
    if (timed.has(scene.id)) errors.push(`Timeline repeats scene: ${scene.id}`)
    timed.add(scene.id)
    if (scene.source !== undefined && (typeof scene.source !== 'string' || !scene.source.endsWith('.mjs') || path.isAbsolute(scene.source) || inside(root, scene.source) === undefined)) {
      errors.push(`Timeline scene ${scene.id} source must be an episode-relative .mjs path`)
    }
    if (!(Number.isFinite(scene.startSec) && scene.startSec >= 0 && Number.isFinite(scene.durationSec) && scene.durationSec > 0)) {
      errors.push(`Invalid timing ${scene.id}`)
      continue
    }
    const end = scene.startSec + scene.durationSec
    if (duration !== null && end > duration + 1e-3) errors.push(`Scene ${scene.id} ends after film`)
    if (scene.startSec + 1e-3 < previousEnd) warnings.push(`Timeline scene ${scene.id} overlaps the previous scene by ${(previousEnd - scene.startSec).toFixed(3)}s`)
    previousEnd = Math.max(previousEnd, end)
    for (const keyframe of (scene.keyframes || [])) {
      if (!(Number.isFinite(keyframe) && keyframe >= 0 && keyframe <= scene.durationSec + 1e-3)) errors.push(`Out-of-bounds keyframe ${scene.id}@${keyframe}`)
    }
  }
  if (scenes.length > 0 && timedScenes.length === 0) warnings.push('Storyboard has scenes but timeline has no timed scenes')
  if (scenes.length !== timedScenes.length && timedScenes.length > 0) warnings.push(`Storyboard scenes=${scenes.length}, timeline scenes=${timedScenes.length}`)
  for (const scene of scenes) {
    if (!timed.has(scene.id) && timedScenes.length > 0) warnings.push(`Storyboard scene has no timeline entry: ${scene.id}`)
  }
  const declaredAudioDuration = (Array.isArray(audio.chunks) ? audio.chunks : []).reduce((sum, chunk) => sum + (Number.isFinite(chunk?.durationSec) ? chunk.durationSec : 0), 0)
  if (Number.isFinite(duration) && declaredAudioDuration > duration + 0.05) warnings.push(`declared audio duration (${declaredAudioDuration.toFixed(2)}s) exceeds timeline duration (${duration}s)`)
  if (!Array.isArray(audio.chunks)) errors.push('audio/manifest.json chunks must be an array')

  const presentNarration = ['narration.md', 'narration-review.json', 'claim-check.json'].filter((file) => existsSync(path.join(root, file)))
  if (NARRATED_MODES.has(mode)) {
    if (presentNarration.length === 0) {
      errors.push(`Production mode is "${mode}" but no narration artifacts exist`)
    } else {
      const claimPath = path.join(root, 'claim-check.json')
      if (existsSync(claimPath)) {
        const claim = readJsonFile(claimPath, 'claim-check.json', errors) ?? {}
        if (String(claim.status).toUpperCase() !== 'PASS') warnings.push('Source/fact audit is not PASS; do not synthesize narration (G0 has not passed)')
      }
    }
  } else if (presentNarration.length > 0) {
    warnings.push(`Mode "${mode}" does not use voice-over, but narration artifacts are present; they are informational only`)
  }

  // Staleness markers are never a release PASS.
  for (const [file, value] of [['storyboard.json', storyboard], ['timeline.json', timeline], ['audio/manifest.json', audio]]) {
    if (value?.stale === true) warnings.push(`${file} is marked stale: ${value.staleReason ?? 'reason not recorded'}`)
  }
  const issues = readIssues(root).filter(item => item.status === 'open')
  if (!options.release) warnings.push(...issues.map(item => `Known issue ${item.gate}/${item.scope}: ${item.reason}`))


  const lintOk = errors.length === 0
  const release = { checked: options.release === true, status: 'NOT_CHECKED', errors: [], warnings: [] }
  let master = null

  if (options.release === true) {
    const releaseErrors = []
    const releaseWarnings = []
    try {
      const style = resolveVisualStyle({ episodeRoot: root })
      const state = styleState(style.dir)
      if (!state.checked) releaseErrors.push(`visual style "${style.id}" needs a current passing check-visual-style.mjs check${state.checkIssues?.length ? `: ${state.checkIssues.join(' | ')}` : ''}`)
      else if (isSupervised(production) && !state.approved) releaseErrors.push(`visual style "${style.id}" needs user approval with preview-visual-style.mjs --approve`)
    } catch (error) { releaseErrors.push(`visual style gate could not be checked: ${error.message}`) }
    try {
      for (const issue of storyboardDesignIssues(root)) releaseErrors.push(`storyboard design ${issue.sceneId}${issue.cueId ? `/${issue.cueId}` : ''}: ${issue.message}`)
    } catch (error) { releaseErrors.push(`storyboard design could not be checked: ${error.message}`) }
    const storyboardApproval = storyboardApprovalState(root)
    if (!storyboardApproval.ok) releaseErrors.push(`storyboard approval: ${storyboardApproval.error}; run preview-storyboard.mjs --approve in a terminal`)
    if (!isSupervised(production)) {
      const gate = gateState(root, 'storyboard')
      if (!gate.ok) releaseErrors.push(`storyboard review: ${gate.error}`)
    }
    if (NARRATED_MODES.has(mode)) {
      const gate = gateState(root, 'student')
      const duration = durationState(root)
      if (!duration.ok) releaseErrors.push(`narration duration: ${duration.error}`)
      if (!gate.ok) releaseErrors.push(`student check: ${gate.error}`)
    }
    if (modeInfo.conflict !== undefined) releaseErrors.push(modeInfo.conflict)
    for (const [file, value] of [['storyboard.json', storyboard], ['timeline.json', timeline], ['audio/manifest.json', audio]]) {
      if (value?.stale === true) releaseErrors.push(`${file} is marked stale`)
    }
    for (const configured of [production?.finalOutput, timeline?.finalOutput]) {
      if (typeof configured === 'string' && inside(root, configured) === undefined) releaseErrors.push(`configured finalOutput escapes the episode: ${configured}`)
    }
    const incomplete = []
    const staleMaster = path.join(root, 'exports', 'master.stale.json')
    if (existsSync(staleMaster)) {
      releaseErrors.push('exports/master.stale.json marks the existing master as built from a superseded narration; render and QA a new master, then remove the marker')
    }
    master = findMaster(root, production, timeline)
    if (master === null) {
      const configured = [production?.finalOutput, timeline?.finalOutput].find((value) => typeof value === 'string' && value.length > 0)
      incomplete.push(configured === undefined ? 'no final master found (expected exports/master.mp4 or production.finalOutput)' : `configured final master not found: ${configured}`)
    }
    if (master !== null) {
      const size = statSync(master.path).size
      if (size < 1024) releaseErrors.push(`final master is implausibly small (${size} bytes)`)
      master.size = size
      master.sha256 = sha256FileStream(master.path)
      const probe = runBounded('ffprobe', [
        '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', master.path,
      ], { timeoutMs: 30_000, retries: 0 })
      if (!probe.ok) {
        incomplete.push(`cannot verify the final master with ffprobe (${probe.errorCode ?? (probe.timedOut ? 'timeout' : `exit ${probe.status}`)})`)
      } else {
        try {
          const parsed = JSON.parse(probe.stdout)
          const streams = parsed.streams ?? []
          const video = streams.find((stream) => stream.codec_type === 'video')
          const sound = streams.find((stream) => stream.codec_type === 'audio')
          const actualDuration = Number(parsed.format?.duration)
          master.probe = {
            durationSec: Number.isFinite(actualDuration) ? actualDuration : null,
            width: video?.width ?? null,
            height: video?.height ?? null,
            fps: video?.r_frame_rate ?? null,
            hasAudio: sound !== undefined,
          }
          if (video === undefined) releaseErrors.push('final master has no video stream')
          if (NARRATED_MODES.has(mode) && sound === undefined) releaseErrors.push(`mode "${mode}" requires a final master with an audio stream`)
          if (Number.isFinite(actualDuration) && Number.isFinite(duration) && Math.abs(actualDuration - duration) > Math.max(1, duration * 0.02)) {
            releaseErrors.push(`final master duration ${actualDuration.toFixed(2)}s does not match timeline ${duration}s within 2%`)
          }
        } catch (error) {
          releaseErrors.push(`final master probe JSON is invalid: ${error.message}`)
        }
      }
      const receiptPath = `${master.path}.render.json`
      const fallbackRender = ['node', 'scripts/render-episode.mjs', root, '--out', path.relative(root, master.path), '--overwrite'].map(shellQuote).join(' ')
      const receipt = existsSync(receiptPath) ? readJsonFile(receiptPath, 'render receipt', releaseErrors) : undefined
      const renderCommand = typeof receipt?.rerenderCommand === 'string' ? receipt.rerenderCommand : fallbackRender
      if (!receipt || typeof receipt.streamHashes !== 'string') {
        releaseErrors.push(`render receipt lacks measured master streams; re-render: ${renderCommand}`)
      } else {
        try {
          if (receipt.outputSha256 !== master.sha256 || receipt.streamHashes !== measureMasterStreams(master.path)) {
            releaseErrors.push(`master was modified after render-episode; re-render: ${renderCommand}`)
          }
        } catch (error) {
          releaseErrors.push(`cannot measure master streams: ${error.message}; re-render: ${renderCommand}`)
        }
      }
    }
    if (master !== null) {
      try { currentCandidate(root, master.path, { narrated: NARRATED_MODES.has(mode) }) } catch (error) { releaseErrors.push(`candidate: ${error.message}`) }
    }
    if (NARRATED_MODES.has(mode)) {
      const approval = approvalState(root)
      if (!approval.ok) releaseErrors.push(`approval: ${approval.error}; the user runs preview-narration.mjs <episode> --approve after listening`)
    }
    if (NARRATED_MODES.has(mode) && master !== null) {
      const checkpoint = checkpointState(root, 'master')
      if (!checkpoint.ok) releaseErrors.push(`master checkpoint: ${checkpoint.detail}`)
      const speech = masterSpeechState(root, master.path)
      if (!speech.ok) releaseErrors.push(`master speech: ${speech.detail}`)
      if (!existsSync(path.join(root, 'qa', 'cue-review.json'))) {
        incomplete.push('qa/cue-review.json is missing; run scripts/preview-cues.mjs and review the actual clips')
      } else {
        const cueReview = validateCueReview(root, master.path)
        release.cueReview = cueReview
        if (!cueReview.ok && !waived(root, 'checkpoint', 'master') && !waived(root, 'studio_dispatch', 'master:master')) releaseErrors.push(...cueReview.errors.map(error => `cue review: ${error}`))
      }
    }
    if (scenes.length === 0) {
      incomplete.push('storyboard has no scenes')
    } else if (timedScenes.length !== scenes.length) {
      releaseErrors.push(`storyboard has ${scenes.length} scene(s) but timeline has ${timedScenes.length}; release needs a consistent timed scene for every storyboard scene`)
    }
    for (const scene of timedScenes) {
      if (waived(root, 'check-layout', `scene:${scene.id}`) || waived(root, 'studio_dispatch', `scene:${scene.id}`)) continue
      const source = typeof scene?.source === 'string' && !path.isAbsolute(scene.source) ? inside(root, scene.source) : undefined
      const command = ['node', 'scripts/check-layout.mjs', source ?? String(scene?.source ?? ''), '--episode-dir', root, '--scene-id', String(scene?.id ?? '')].map(shellQuote).join(' ')
      if (!source || !existsSync(source)) {
        releaseErrors.push(`scene ${scene?.id} has no valid layout source; run: ${command}`)
        continue
      }
      try {
        const layout = measureLayout(source, { episodeDir: root, sceneId: scene.id, visualStyle: resolveVisualStyle({ episodeRoot: root, dataRoot: options.dataRoot }).id, dataRoot: options.dataRoot })
        if (layout.id !== scene.id || Math.abs(layout.durationSec - scene.durationSec) > 1e-6) throw new Error('scene metadata does not match timeline')
        if (layout.issues.length) releaseErrors.push(`scene ${scene.id} layout issues: ${layout.issues.slice(0, 3).map(issue => issue.message).join(' | ')}; run: ${command}`)
      } catch (error) {
        releaseErrors.push(`scene ${scene.id} layout check failed: ${error.message}; run: ${command}`)
      }
    }

    if (NARRATED_MODES.has(mode)) {
      try {
        const gate = validateNarration(root, { requireSegments: true, productionMode: mode })
        if (!gate.ok && !waived(root, 'checkpoint', 'script') && !waived(root, 'studio_dispatch', 'script:g0')) {
          releaseErrors.push(`narration G0 failed: ${gate.errors.slice(0, 3).join(' | ')}`)
        }
        release.narration = { ok: gate.ok, errors: gate.errors, warnings: gate.warnings }
      } catch (error) {
        releaseErrors.push(`narration G0 could not run: ${error.message}`)
      }

      const chunks = Array.isArray(audio.chunks) ? audio.chunks : []
      const segmentFile = path.join(root, 'audio', 'segments.json')
      const segments = existsSync(segmentFile) ? readJsonFile(segmentFile, 'audio/segments.json', releaseErrors)?.segments : undefined
      if (Array.isArray(segments)) {
        const expected = new Set(segments.map((segment) => segment.id))
        const seenChunks = new Set()
        for (const chunk of chunks) {
          const id = chunk?.segmentId ?? chunk?.id
          if (!expected.has(id)) releaseErrors.push(`audio chunk references unknown segment: ${id}`)
          if (seenChunks.has(id)) releaseErrors.push(`audio chunk repeats segment: ${id}`)
          seenChunks.add(id)
        }
        for (const id of expected) if (!seenChunks.has(id)) releaseErrors.push(`approved segment has no audio chunk: ${id}`)
      }
      if (chunks.length === 0) {
        incomplete.push('audio manifest has no synthesized chunks')
      } else {
        let total = 0
        for (const [index, chunk] of chunks.entries()) {
          const label = `audio chunk ${chunk?.id ?? index + 1}`
          const chunkRelative = chunk?.path
          if (!isObject(chunk) || typeof chunkRelative !== 'string') {
            releaseErrors.push(`${label} has no path`)
            continue
          }
          const chunkPath = inside(root, chunkRelative)
          if (chunkPath === undefined) {
            releaseErrors.push(`${label} path escapes the episode: ${chunk.path}`)
            continue
          }
          if (!existsSync(chunkPath) || !statSync(chunkPath).isFile()) {
            incomplete.push(`${label} audio file is missing: ${chunkRelative}`)
            continue
          }
          if (statSync(chunkPath).size < 44) releaseErrors.push(`${label} audio file is empty or header-only`)
          if (!Number.isFinite(chunk.durationSec) || chunk.durationSec <= 0) releaseErrors.push(`${label} durationSec must be positive and measured`)
          if (typeof chunk.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(chunk.sha256)) releaseErrors.push(`${label} requires a sha256`)
          else if (sha256File(chunkPath) !== chunk.sha256.toLowerCase()) releaseErrors.push(`${label} sha256 does not match the file`)
          const probe = runBounded('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', chunkPath], { timeoutMs: 30_000, retries: 0 })
          if (!probe.ok) incomplete.push(`${label} could not be verified with ffprobe`)
          else {
            try {
              const parsed = JSON.parse(probe.stdout)
              const measured = Number(parsed.format?.duration)
              if (!parsed.streams?.some((stream) => stream.codec_type === 'audio')) releaseErrors.push(`${label} has no audio stream`)
              if (!Number.isFinite(measured) || measured <= 0) releaseErrors.push(`${label} has no measurable duration`)
              else {
                total += measured
                if (Number.isFinite(chunk.durationSec) && Math.abs(measured - chunk.durationSec) > Math.max(0.05, measured * 0.02)) releaseErrors.push(`${label} declared duration does not match measured duration`)
              }
            } catch { releaseErrors.push(`${label} probe returned invalid JSON`) }
          }
        }
        if (Number.isFinite(duration) && total > duration + 0.05) {
          releaseErrors.push(`audio chunk durations (${total.toFixed(2)}s) exceed timeline duration (${duration}s)`)
        }
        const narrationPath = path.join(root, 'narration.md')
        if (audio.narrationSha256 === undefined) {
          releaseErrors.push('audio/manifest.json has no narrationSha256 binding; release cannot prove the audio belongs to the frozen script')
        } else if (existsSync(narrationPath) && String(audio.narrationSha256).toLowerCase() !== sha256File(narrationPath)) {
          releaseErrors.push('audio/manifest.json narrationSha256 is stale relative to narration.md')
        }
        let voice = null
        try {
          voice = resolveVoicePackage({ episodeRoot: root })
        } catch (error) {
          releaseErrors.push(`voice package cannot be resolved: ${error.message}`)
        }
        let defaultVoice
        if (voice === null) {
          try { defaultVoice = loadTtsProvider(resolveRuntime({ episode: root }).provider).defaultVoice } catch (error) { releaseErrors.push(error.message) }
        }
        const recorded = audio.engine?.voicePackage
        if (voice !== null && (recorded?.id !== voice.id || typeof recorded?.sha256 !== 'string' || recorded.sha256.toLowerCase() !== voice.sha256)) {
          releaseErrors.push(`audio/manifest.json was not synthesized with the selected voice package "${voice.id}" (current sha256); re-synthesize with --voice-package ${voice.id}`)
        }
        if (voice === null && defaultVoice !== undefined && (recorded != null || audio.engine?.voice !== defaultVoice || audio.engine?.voiceReference != null)) {
          releaseErrors.push(`no voice package is selected, so the narrator is the default voice "${defaultVoice}", but audio/manifest.json was made with ${recorded?.id ? `package "${recorded.id}"` : audio.engine?.voice ? `voice "${audio.engine.voice}"` : 'another speaker'}; re-synthesize`)
        }
        const speechPath = path.join(root, 'qa', 'speech.json')
        const speech = existsSync(speechPath) ? readJsonFile(speechPath, 'qa/speech.json', releaseErrors) : undefined
        if (speech === undefined) releaseErrors.push('qa/speech.json is missing; run scripts/check-speech.mjs on the synthesized audio')
        else {
          const rows = new Map((Array.isArray(speech.segments) ? speech.segments : []).map((row) => [row?.id, row]))
          for (const chunk of chunks) {
            const id = chunk?.segmentId ?? chunk?.id
            const row = rows.get(id)
            if (row === undefined) releaseErrors.push(`qa/speech.json has no check for ${id}`)
            else if (typeof chunk?.sha256 !== 'string' || String(row.sha256).toLowerCase() !== chunk.sha256.toLowerCase()) releaseErrors.push(`qa/speech.json checked another take of ${id}; re-run check-speech.mjs`)
            else if (row.status !== 'PASS' && !waived(root, 'check-speech', id)) releaseErrors.push(`speech check failed for ${id}: ${(row.problems ?? []).map((problem) => `${problem.type} "${problem.expected}"`).join('; ')}`)
          }
        }
      }
    } else if (Array.isArray(audio.chunks) && audio.chunks.length > 0) {
      const total = audio.chunks.reduce((sum, chunk) => sum + (Number.isFinite(chunk?.durationSec) ? chunk.durationSec : 0), 0)
      release.note = `mode "${mode}" has ${audio.chunks.length} audio chunk(s), total ${total.toFixed(2)}s; voice-over not required`
    }

    const validateCommand = ['node', 'scripts/validate-episode.mjs', root, '--release'].map(shellQuote).join(' ')
    release.errors = releaseErrors.map(message => `${message}; rerun: ${validateCommand}`)
    release.warnings = [...releaseWarnings, ...readIssues(root).filter(item => item.status === 'open').map(item => `Known issue ${item.gate}/${item.scope}: ${item.reason}`)]
    const coreMissing = master === null || scenes.length === 0
    if (coreMissing) release.status = 'INCOMPLETE'
    else if (releaseErrors.length > 0) release.status = 'FAIL'
    else if (incomplete.length > 0) release.status = 'INCOMPLETE'
    else release.status = 'PASS'
    if (incomplete.length > 0) release.missing = incomplete.map(message => `${message}; rerun: ${validateCommand}`)
    release.master = master
  }

  const ok = lintOk && (options.release !== true || release.status === 'PASS')
  return {
    ok,
    lint: { ok: lintOk, errors, warnings },
    release,
    errors: [...errors, ...release.errors],
    warnings: [...warnings, ...release.warnings],
    scenes: scenes.length,
    timedScenes: timedScenes.length,
    mode,
    master: master === null ? undefined : { path: path.relative(root, master.path), size: master.size, sha256: master.sha256 },
    releaseStatus: release.checked ? release.status : undefined,
  }
}


function parseArgs(argv) {
  const args = { episode: undefined, release: false, json: false, mode: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--release') args.release = true
    else if (value === '--lint') args.release = false
    else if (value === '--json') args.json = true
    else if (value === '--mode') {
      index += 1
      if (argv[index] === undefined) throw new Error('--mode needs a value')
      args.mode = argv[index]
    } else if (value.startsWith('--')) throw new Error(`unknown option: ${value}`)
    else if (args.episode === undefined) args.episode = value
    else throw new Error(`unexpected argument: ${value}`)
  }
  if (args.episode === undefined) throw new Error('missing episode directory')
  return args
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`Usage: node scripts/validate-episode.mjs <episode-dir> [--lint|--release] [--json] [--mode <mode>]\n${error.message}`)
    process.exitCode = 2
    return
  }
  let result
  try {
    result = await validateEpisode(args.episode, { release: args.release, mode: args.mode })
  } catch (error) {
    console.error(`validate-episode: ${error.message}`)
    process.exitCode = 2
    return
  }
  if (args.json || true) {
    console.log(JSON.stringify({
      ok: result.ok,
      lint: result.lint,
      release: result.release,
      errors: result.errors,
      warnings: result.warnings,
      scenes: result.scenes,
      timedScenes: result.timedScenes,
      mode: result.mode,
      ...(result.releaseStatus === undefined ? {} : { releaseStatus: result.releaseStatus }),
    }, null, 2))
  }
  process.exitCode = result.ok ? 0 : 1
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) main()
