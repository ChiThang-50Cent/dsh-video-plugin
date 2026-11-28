#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { assignShards, currentCandidate, episodePath, fileHash } from './lib/cue-review.mjs'
import { settleMasterReview } from './lib/findings.mjs'
import { CUE_SHEET_OFFSETS } from './lib/visual-cues.mjs'
import { runBounded } from './lib/bounded.mjs'

const SHEET_FRAMES = 8

const usage = 'Usage: node scripts/preview-cues.mjs <episode> --master <episode-relative-candidate.mp4> [--before n --after n --json]'
function run(command, args) {
  const result = runBounded(command, args, { timeoutMs: 120_000, retries: 0 })
  if (!result.ok) throw new Error(`${command} failed: ${result.errorCode ?? (result.timedOut ? 'timeout' : result.stderr || `exit ${result.status}`)}`)
  return result.stdout
}
function safeDirectory(root, name) {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  const real = fs.realpathSync(dir)
  if (!real.startsWith(`${root}${path.sep}`)) throw new Error(`${name} directory escapes episode`)
  return real
}
export function previewCues(episode, master, { before = 2, after = 2 } = {}) {
  if (!Number.isFinite(before) || !Number.isFinite(after) || before < 0 || after < 0 || before + after <= 0) throw new Error('--before and --after must be nonnegative seconds with positive total')
  if (!master || path.isAbsolute(master) || path.extname(master).toLowerCase() !== '.mp4') throw new Error('--master must be an episode-relative candidate .mp4')
  const root = fs.realpathSync(episode)
  const current = currentCandidate(root, master)
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', current.master]))
  const duration = Number(probe.format?.duration)
  if (!Number.isFinite(duration) || duration <= 0 || !probe.streams?.some(s => s.codec_type === 'video') || !probe.streams?.some(s => s.codec_type === 'audio')) throw new Error('candidate must contain measurable video and audio')
  const qa = safeDirectory(root, 'qa')
  const reportFile = path.join(qa, 'cue-review.json')
  const old = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(episodePath(root, 'qa/cue-review.json'), 'utf8')) : null
  if (old && (!/^[a-f0-9]{64}$/.test(old.masterSha256) || (old.masterSha256 === current.masterSha256 && old.cuesInputSha256 === current.cues.inputSha256))) throw new Error('existing cue review has the same master and visual cues, or an invalid master hash')
  const review = safeDirectory(root, 'review')
  const history = safeDirectory(root, 'review/cue-review-history')
  // A storyboard edit that leaves every scene's pixels alone re-renders to the same master; its review archives beside the first.
  let archive = old ? path.join(history, `${old.masterSha256.slice(0, 12)}.json`) : null
  for (let n = 2; archive && old.masterSha256 === current.masterSha256 && fs.existsSync(archive); n++) archive = path.join(history, `${old.masterSha256.slice(0, 12)}-${n}.json`)
  if (archive && fs.existsSync(archive)) throw new Error(`cue review archive already exists: ${archive}`)
  // The review round is the master checkpoint round this review will record: 1 is full, 2 is targeted.
  const round = Math.min(2, settleMasterReview(root, old) + 1)
  const oldRows = new Map((old?.rows ?? []).map(row => [`${row.sceneId}\0${row.cueId}`, row]))
  const sceneKeys = new Map(current.receipt.scenes.map(scene => [scene.id, scene.cacheKey]))
  const dir = fs.mkdtempSync(path.join(review, `cues-${current.masterSha256.slice(0, 12)}-`))
  const rows = []
  for (const scene of current.cues.scenes) for (const cue of scene.cues) {
    const nextCue = scene.cues.filter(other => other.absoluteSec > cue.absoluteSec).reduce((next, other) => Math.min(next, other.absoluteSec), scene.startSec + scene.durationSec)
    const spanEndSec = Math.max(cue.absoluteSec, Math.min(duration, nextCue - 0.2))
    const start = Math.max(0, cue.absoluteSec - before)
    const end = Math.min(duration, Math.max(cue.absoluteSec + after, spanEndSec + 0.2))
    if (cue.absoluteSec < 0 || cue.absoluteSec > duration || end <= start) throw new Error(`cue ${scene.id}/${cue.id} lies outside candidate`)
    const previous = oldRows.get(`${scene.id}\0${cue.id}`)
    const sceneCacheKey = sceneKeys.get(scene.id)
    // A verdict carries per cue: the same scene render, cue text and clip window need no fresh look.
    let reusable = previous?.sceneCacheKey === sceneCacheKey && previous.segmentId === cue.segmentId && previous.phrase === cue.phrase && previous.expectedVisual === cue.expectedVisual && previous.cueAbsoluteSec === cue.absoluteSec && previous.clipStartSec === start && previous.clipEndSec === end && previous.spanEndSec === spanEndSec && previous.frameTimesSec?.length === SHEET_FRAMES && ['PASS', 'FAIL'].includes(previous.status) && previous.frameTimesSec.includes(previous.observedAtSec)
    if (reusable) {
      try {
        reusable = fileHash(episodePath(root, previous.clipPath)) === previous.clipSha256
        episodePath(root, previous.contactSheetPath)
      } catch { reusable = false }
    }
    if (reusable) {
      const row = { ...previous, carriedFrom: { masterSha256: old.masterSha256, reviewer: previous.reviewer, archive: path.relative(root, archive) } }
      delete row.shard
      delete row.skippedBy
      rows.push(row)
      continue
    }
    const clip = path.join(dir, `cue-${String(rows.length + 1).padStart(4, '0')}.mp4`)
    run('ffmpeg', ['-v', 'error', '-ss', String(start), '-i', current.master, '-t', String(end - start), '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart', '-n', clip])
    const clipProbe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,r_frame_rate,width,height', '-of', 'json', clip]))
    const video = clipProbe.streams?.find(s => s.codec_type === 'video')
    if (!video || !clipProbe.streams?.some(s => s.codec_type === 'audio') || !(Number(clipProbe.format?.duration) > 0)) throw new Error(`generated clip lacks audio/video: ${clip}`)
    const [num, den = 1] = String(video.r_frame_rate).split('/').map(Number)
    const fps = num / den
    if (!(fps > 0)) throw new Error(`generated clip has no frame rate: ${clip}`)
    const frameCount = Math.floor(Math.min(end - start, Number(clipProbe.format.duration)) * fps + 1e-6)
    if (frameCount < 1) throw new Error(`cue ${scene.id}/${cue.id} clip has no frames`)
    // Frames up to +1.6 s show when a build lands, so the first readable frame is not the span midpoint.
    const desired = [...CUE_SHEET_OFFSETS.slice(0, SHEET_FRAMES - 2).map(offset => cue.absoluteSec + offset), (cue.absoluteSec + spanEndSec) / 2, spanEndSec]
    const frames = desired.map(time => Math.min(frameCount - 1, Math.max(0, Math.round((time - start) * fps)))).sort((a, b) => a - b)
    const frameTimesSec = frames.map(n => Number((n / fps).toFixed(3)))
    const contactSheet = path.join(dir, `cue-${String(rows.length + 1).padStart(4, '0')}.png`)
    const scale = video.height > video.width ? '-2:800' : '800:-2'
    const branches = frames.map((n, i) => `[s${i}]trim=start_frame=${n}:end_frame=${n + 1},setpts=PTS-STARTPTS[f${i}]`).join(';')
    const layout = video.height > video.width ? '4x2' : '2x4'
    const filter = `[0:v]split=${SHEET_FRAMES}${frames.map((_, i) => `[s${i}]`).join('')};${branches};${frames.map((_, i) => `[f${i}]`).join('')}concat=n=${SHEET_FRAMES}:v=1:a=0,scale=${scale},tile=${layout}[out]`
    run('ffmpeg', ['-v', 'error', '-i', clip, '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', '-threads', '1', '-n', contactSheet])
    rows.push({ sceneId: scene.id, cueId: cue.id, sceneCacheKey, segmentId: cue.segmentId, phrase: cue.phrase, expectedVisual: cue.expectedVisual, cueAbsoluteSec: cue.absoluteSec, spanEndSec, clipStartSec: start, clipEndSec: end, clipPath: path.relative(root, clip), clipSha256: fileHash(clip), contactSheetPath: path.relative(root, contactSheet), frameTimesSec, status: 'PENDING', reviewer: '', observedVisual: '', timingObservation: '', observedAtSec: null, visual: { hero: '', narrationText: '', legible: '', onStyle: '', note: '' } })
  }
  assignShards(rows)
  const report = { schemaVersion: 1, round, status: rows.some(row => row.status === 'PENDING') ? 'PENDING' : rows.some(row => row.status === 'FAIL') ? 'FAIL' : 'PASS', masterSha256: current.masterSha256, cuesInputSha256: current.cues.inputSha256, rows }
  const manifest = { schemaVersion: 1, masterSha256: report.masterSha256, cuesInputSha256: report.cuesInputSha256, rows: rows.map(({ sceneId, cueId, clipStartSec, clipEndSec, spanEndSec, clipPath, clipSha256, contactSheetPath, frameTimesSec }) => ({ sceneId, cueId, clipStartSec, clipEndSec, spanEndSec, clipPath, clipSha256, contactSheetPath, frameTimesSec })) }
  fs.writeFileSync(path.join(dir, 'clips.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' })
  const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ')
  const relative = r => r.frameTimesSec.map(t => { const d = t + r.clipStartSec - r.cueAbsoluteSec; return `${t} (cue ${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)})` }).join(', ')
  const sheet = ['# Cue review', '', 'Review each contact sheet. Frames run left to right then top to bottom. The table lists actual times in seconds from the clip start and offsets from the cue. Set observedAtSec to the first frame time where the expected idea is readable. Record observations with scripts/review-cue.mjs; no result is automatically approved.', '', '| Scene / cue | Master time | Phrase | Expected visual | Clip | Contact sheet frames |', '|---|---:|---|---|---|---|', ...rows.map(r => `| ${esc(r.sceneId)}/${esc(r.cueId)} | ${r.cueAbsoluteSec} | ${esc(r.phrase)} | ${esc(r.expectedVisual)} | ${esc(r.clipPath)} | ${esc(r.contactSheetPath)}: ${relative(r)} |`), ''].join('\n')
  fs.writeFileSync(path.join(dir, 'cue-sheet.md'), sheet, { flag: 'wx' })
  report.clipManifest = path.relative(root, path.join(dir, 'clips.json'))
  report.clipManifestSha256 = fileHash(episodePath(root, report.clipManifest))
  if (archive) fs.copyFileSync(reportFile, archive, fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, { flag: old ? 'w' : 'wx' })
  return { report: reportFile, cueSheet: path.join(dir, 'cue-sheet.md'), clips: rows.length }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = process.argv.slice(2); let episode, master, before = 2, after = 2, json = false
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]
      if (arg === '--json') json = true
      else if (['--master', '--before', '--after'].includes(arg)) {
        const value = args[++i]
        if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`)
        if (arg === '--master') master = value
        else if (arg === '--before') before = Number(value)
        else after = Number(value)
      } else if (arg.startsWith('--') || episode) throw new Error(`unexpected argument: ${arg}`)
      else episode = arg
    }
    if (!episode || !master) throw new Error(usage)
    const result = previewCues(episode, master, { before, after })
    console.log(json ? JSON.stringify(result, null, 2) : `${result.clips} clips: ${result.cueSheet}\n${result.report}`)
  } catch (error) { console.error(`preview-cues: ${error.message}`); process.exitCode = 1 }
}
