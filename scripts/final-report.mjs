#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { findMaster } from './lib/episode-artifacts.mjs'
import { CUE_LATE_SEC } from './lib/visual-cues.mjs'
import { validateEpisode } from './validate-episode.mjs'
import { readIssues } from './lib/issues.mjs'
import { writeEpisodeRetro } from './retro.mjs'
import { episodeDataRoot } from './lib/episode-artifacts.mjs'
import { masterSpeechState } from './lib/master-speech.mjs'
import { rejectedFindings } from './lib/findings.mjs'

const json = (file, fallback = null) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`
const timestamp = seconds => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`

export async function finalReport(episode, options = {}) {
  const root = path.resolve(episode)
  const timeline = json(path.join(root, 'timeline.json'), { scenes: [] })
  const master = findMaster(root, json(path.join(root, 'production.json'), {}), timeline)
  const sha = master ? createHash('sha256').update(fs.readFileSync(master.path)).digest('hex') : null
  const result = master ? await (options.validate ?? validateEpisode)(root, { release: true }) : { release: { status: 'INCOMPLETE' } }
  const speech = masterSpeechState(root, master?.path)
  const rejected = rejectedFindings(root)
  const issues = readIssues(root).filter(item => item.status === 'open')
  const review = json(path.join(root, 'qa/cue-review.json'), { rows: [] })
  const historyDir = path.join(root, 'review/cue-review-history')
  const history = fs.existsSync(historyDir) ? fs.readdirSync(historyDir).filter(name => name.endsWith('.json')).map(name => json(path.join(historyDir, name))).sort((a, b) => (b.round ?? 0) - (a.round ?? 0)) : []
  const previous = history[0]
  const watch = [], seen = new Set()
  const add = (sec, reason) => {
    if (!Number.isFinite(sec) || sec < 0) return
    const key = `${sec.toFixed(3)}:${reason}`
    if (!seen.has(key)) { seen.add(key); watch.push({ sec, reason }) }
  }
  const oldFailures = new Set((previous?.rows ?? []).filter(row => row.status === 'FAIL').map(row => `${row.sceneId}\0${row.cueId}`))
  for (const row of review.rows ?? []) {
    if (row.status === 'PASS' && oldFailures.has(`${row.sceneId}\0${row.cueId}`)) add(row.cueAbsoluteSec, `fixed scene ${row.sceneId}, cue ${row.cueId}`)
    const lag = row.clipStartSec + row.observedAtSec - row.cueAbsoluteSec
    if (row.carriedFrom && Number.isFinite(row.observedAtSec) && lag >= CUE_LATE_SEC - 0.2) add(row.cueAbsoluteSec, `carried cue ${row.sceneId}/${row.cueId}, lag ${lag.toFixed(2)}s`)
  }
  const placements = timeline.audio?.segments ?? []
  for (const row of json(path.join(root, 'qa/speech.json'), { segments: [] }).segments ?? []) {
    if (row.verdict === 'asr-unverified') add(placements.find(item => item.id === row.id)?.startSec, `asr-unverified speech ${row.id}: ${row.reason ?? 'ASR mismatch'}`)
  }
  const gateNotes = []
  const gateDir = path.join(root, 'qa/agent-gates')
  for (const name of fs.existsSync(gateDir) ? fs.readdirSync(gateDir).filter(name => name.endsWith('.json')) : []) {
    const receipt = json(path.join(gateDir, name))
    for (const finding of receipt?.findings ?? []) if (finding.severity === 'note') gateNotes.push(`${receipt.gate ?? name} review note: ${finding.note} (${finding.quote})`)
  }
  for (const scene of timeline.scenes ?? []) {
    if (watch.length >= 5) break
    add(scene.startSec, `scene ${scene.id}`)
  }
  const command = `node ${quote(fileURLToPath(new URL('./record-feedback.mjs', import.meta.url)))} ${quote(root)} --at 0:00 --note "Describe the issue" --kind other`
  const lines = ['# Final review', '', ...(master ? [`Master: ${master.path}`, `SHA-256: ${sha}`] : ['No master yet']), `Release: ${result.release?.status ?? result.releaseStatus ?? 'NOT_CHECKED'}`, '',
    '## Known issues', '', ...(issues.length ? issues.map(item => `- ${item.stage} / ${item.gate} / ${item.scope}: ${item.reason}. ${item.output}${item.command ? ` Command: ${item.command}` : ''}`) : ['- None.']), '',
    '## Master speech', '', `- ${speech.status}: ${speech.detail}`, '', '## Rejected findings', '', ...(rejected.length ? rejected.map(finding => `- ${finding.checkpoint} / ${finding.id} (${finding.severity}): ${finding.criterion} — ${finding.response?.reason ?? ''}`) : ['- None.']), '',
    '## Watch', '', ...(watch.slice(0, 10).map(item => `- ${timestamp(item.sec)} — ${item.reason}`)), ...(watch.length ? [] : ['- No timestamp evidence available.']), '', '## Not verified', '', '- Voice timbre and visual taste require the viewer’s judgment.', '- ASR-unverified speech remains unverified where listed above.', ...gateNotes.map(note => `- ${note}`), '', '## Feedback', '', 'Record each observation against this master:', '', `\`${command}\``, '']
  const target = path.join(root, 'reports/final-review.md')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, lines.join('\n'))
  if ((result.release?.status ?? result.releaseStatus) === 'PASS') {
    const dataRoot = options.dataRoot ?? episodeDataRoot(root)
    writeEpisodeRetro(root, { dataRoot, readSessions: false, append: options.dataRoot !== undefined || path.basename(path.dirname(root)) === 'episodes' })
  }
  return { path: target, master: master?.path ?? null, sha256: sha, release: result.release?.status ?? result.releaseStatus, watch }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: final-report.mjs <episode>')
    const result = await finalReport(process.argv[2])
    console.log(result.path)
  } catch (error) { console.error(`final-report: ${error.message}`); process.exitCode = 1 }
}
