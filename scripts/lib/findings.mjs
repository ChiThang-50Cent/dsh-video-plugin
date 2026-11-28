import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { findMaster } from './episode-artifacts.mjs'
import { CUE_LATE_SEC } from './visual-cues.mjs'
import { recordIssue, waived } from './issues.mjs'
import { appendRun, readRuns } from './runs-log.mjs'

const gates = { script: ['g0', 'student'], storyboard: ['storyboard'], master: ['master'] }
const stages = { script: 'G0 narration', storyboard: 'storyboard review', master: 'independent cue review' }
const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const file = (root, checkpoint) => path.join(root, 'qa', 'checkpoints', `${checkpoint}.json`)
const save = (root, checkpoint, value) => { const target = file(root, checkpoint); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`) }
// qa/runs.jsonl records every change in a checkpoint's round count, so deleting or rewriting
// qa/checkpoints/<checkpoint>.json cannot restart its review rounds unnoticed.
const logRounds = (root, checkpoint, rounds, event) => appendRun(root, { kind: 'checkpoint', checkpoint, rounds, event })
const loggedRounds = (root, checkpoint) => readRuns(root).filter(r => r.kind === 'checkpoint' && r.checkpoint === checkpoint).at(-1)?.rounds ?? 0
const hashFile = file => { try { return createHash('sha256').update(fs.readFileSync(file)).digest('hex') } catch { return null } }
const severity = s => ({ block: 'critical', blocker: 'critical', 'needs-work': 'major', gap: 'major', note: 'minor' })[s] ?? s
const normalize = (f, i) => ({ id: f.id ?? `finding-${i + 1}`, severity: severity(f.severity), criterion: f.criterion ?? 'review', evidence: f.evidence ?? f.quote ?? f.excerpt ?? '', impact: f.impact ?? f.problem ?? f.note ?? '', fix: f.fix ?? f.proposedFix ?? f.note ?? '', status: ({ resolved: 'fixed', withdrawn: 'rejected', accepted: 'rejected', escalated: 'open' })[f.status] ?? f.status ?? 'open', ...(f.response ? { response: f.response } : {}) })
export function validFinding(f) {
  return f && ['id', 'criterion', 'evidence', 'impact', 'fix'].every(k => nonempty(f[k])) && ['critical', 'major', 'minor'].includes(f.severity) && ['open', 'fixed', 'rejected'].includes(f.status) && (f.status !== 'rejected' || (f.response?.action === 'rejected' && nonempty(f.response.reason)))
}
function source(root, gate) {
  if (gate === 'g0') {
    const r = read(path.join(root, 'narration-review.json'))
    // A G0 review counts once its verdict is recorded; findings added mid-review are not a finished round.
    if (!r?.reviewer?.readFullScript) return null
    return { hash: r.narrationSha256, findings: (r.actionableFindings ?? []).map(normalize), passing: r.status === 'pass' }
  }
  if (gate === 'master') return masterSource(read(path.join(root, 'qa/cue-review.json')))
  const r = read(path.join(root, 'qa/agent-gates', `${gate}.json`))
  if (!r) return null
  return { hash: r.artifactSha256, findings: (r.findings ?? []).map(normalize), passing: r.status === 'pass', schemaVersion: r.schemaVersion }
}
function masterSource(r) {
  if (!r || !Array.isArray(r.rows) || r.rows.some(row => row.status === 'PENDING')) return null
  const findings = r.rows.filter(row => row.status === 'FAIL' || Object.values(row.visual ?? {}).includes('fail') || (Number.isFinite(row.observedAtSec) && row.clipStartSec + row.observedAtSec - row.cueAbsoluteSec > CUE_LATE_SEC + 1e-6)).map(row => ({ id: `${row.sceneId}/${row.cueId}`, severity: 'major', criterion: 'cue', evidence: `${row.contactSheetPath ?? 'cue'} at ${row.observedAtSec}s`, impact: row.timingObservation || row.observedVisual || 'Cue visual failed', fix: 'Correct cue timing or visual', status: 'open' }))
  // Every row carries a fresh verdict, so a cue the targeted round passed settles its earlier finding.
  return { hash: r.masterSha256, findings, passing: r.status === 'PASS', round: r.round, reviewed: new Set(r.rows.map(row => `${row.sceneId}/${row.cueId}`)) }
}
// A completed cue review counts as a master round even when the master was re-rendered before
// status ran; preview-cues settles it before archiving so the next review is numbered correctly.
export function settleMasterReview(root, report) {
  const src = masterSource(report)
  const state = read(file(root, 'master')) ?? { schemaVersion: 1, rounds: [] }
  if (!src || state.rounds.length >= 2 || state.rounds.some(round => round.hash === src.hash)) return state.rounds.length
  const findings = src.findings
  if (state.rounds.length === 1) {
    for (const previous of state.rounds[0].reviewers.master?.findings ?? []) {
      if (!findings.some(f => f.id === previous.id) && previous.status === 'open' && !src.reviewed.has(previous.id)) findings.push(previous)
    }
  }
  state.rounds.push({ hash: src.hash, artifact: null, reviewers: { master: { findings, passing: src.passing } } })
  save(root, 'master', state)
  logRounds(root, 'master', state.rounds.length, 'round')
  return state.rounds.length
}
export const masterRounds = root => read(file(root, 'master'))?.rounds?.length ?? 0
function artifact(root, checkpoint) {
  if (checkpoint !== 'master') return hashFile(path.join(root, checkpoint === 'script' ? 'narration.md' : 'storyboard.json'))
  const master = findMaster(root, read(path.join(root, 'production.json')), read(path.join(root, 'timeline.json')))
  return master ? hashFile(master.path) : null
}
function snapshot(root, checkpoint) {
  if (checkpoint === 'master') return null
  try { return fs.readFileSync(path.join(root, checkpoint === 'script' ? 'narration.md' : 'storyboard.json'), 'utf8') } catch { return null }
}
function legacyPublishedMaster(root, hash) {
  const master = findMaster(root, read(path.join(root, 'production.json')), read(path.join(root, 'timeline.json')))
  const receipt = master && read(`${master.path}.publish.json`)
  return !!hash && receipt?.schemaVersion === 1 && Object.values(receipt.platforms ?? {}).some(entry => entry?.sha256 === hash)
}
// Moving a cue anchor changes only when the cue fires; the master cue review checks that timing,
// so an anchor-only edit (for example after a re-synthesized segment) keeps the storyboard review.
function anchorOnlyEdit(root, round) {
  const strip = text => {
    try {
      const doc = JSON.parse(text)
      for (const scene of doc.scenes ?? []) for (const cue of scene.cues ?? []) delete cue.anchor
      return JSON.stringify(doc)
    } catch { return null }
  }
  // A fixed round-2 finding records the accepted storyboard as the resolution; later edits compare with it.
  const reviewed = round?.resolutionArtifact ?? round?.artifact
  const before = typeof reviewed === 'string' ? strip(reviewed) : null
  return before !== null && before === strip(snapshot(root, 'storyboard'))
}
export function checkpointState(root, checkpoint) {
  if (!gates[checkpoint]) throw new Error(`unknown checkpoint: ${checkpoint}`)
  const currentHash = artifact(root, checkpoint)
  if (checkpoint === 'master' && !fs.existsSync(file(root, checkpoint)) && legacyPublishedMaster(root, currentHash)) return { checkpoint, round: 1, reviewers: [{ gate: 'master', state: 'current' }], needsReview: null, blocking: [], rejected: [], blocked: false, ok: true, previousFindings: [], changedRegions: [], detail: 'legacy published master: checkpoint grandfathered' }
  const state = read(file(root, checkpoint)) ?? { schemaVersion: 1, rounds: [] }
  const logged = loggedRounds(root, checkpoint)
  if (logged > state.rounds.length) recordIssue(root, { stage: stages[checkpoint], gate: 'checkpoint', scope: checkpoint, reason: 'Checkpoint review history was deleted or rewritten', output: `Recorded rounds: ${logged}; remaining rounds: ${state.rounds.length}`, attempts: logged })
  const sources = Object.fromEntries(gates[checkpoint].map(g => [g, waived(root, 'studio_dispatch', `${checkpoint}:${g}`) ? { hash: currentHash, findings: [], passing: true } : source(root, g)]))
  let latest = state.rounds.at(-1)
  const roundsBefore = state.rounds.length
  if (!latest && currentHash && gates[checkpoint].some(g => sources[g]?.hash === currentHash)) {
    latest = { hash: currentHash, artifact: snapshot(root, checkpoint), reviewers: {} }; state.rounds.push(latest)
  } else if (latest && latest.hash !== currentHash && currentHash && state.rounds.length < 2 && gates[checkpoint].some(g => sources[g]?.hash === currentHash)) {
    latest = { hash: currentHash, artifact: snapshot(root, checkpoint), reviewers: {} }; state.rounds.push(latest)
  }
  if (latest && latest.hash === currentHash) {
    for (const gate of gates[checkpoint]) {
      const src = sources[gate]
      if (src?.hash !== currentHash) continue
      const old = latest.reviewers[gate]
      const findings = src.findings.map(f => {
        const previous = old?.findings.find(item => item.id === f.id)
        return previous?.response ? { ...f, status: previous.status, response: previous.response } : f
      })
      if (state.rounds.length === 2) {
        for (const previous of state.rounds[0].reviewers[gate]?.findings ?? []) {
          if (!findings.some(f => f.id === previous.id) && previous.status === 'open' && !src.reviewed?.has(previous.id)) findings.push(previous)
        }
      }
      latest.reviewers[gate] = { findings, passing: src.passing }
    }
    // The duration target the narration was first G0-reviewed against; later edits to it are checked against this.
    if (checkpoint === 'script' && state.rounds.some(r => r.reviewers.g0) && !Object.hasOwn(state, 'targetDurationSec')) state.targetDurationSec = read(path.join(root, 'production.json'))?.targetDurationSec ?? null
    save(root, checkpoint, state)
    if (state.rounds.length !== roundsBefore) logRounds(root, checkpoint, state.rounds.length, 'round')
  }
  const round = state.rounds.length
  // Once the master is under cue review, storyboard edits are cue fixes that the master review itself
  // checks; they must not restart the storyboard checkpoint, whose final round is already spent.
  const masterReviewed = checkpoint === 'storyboard' && (read(file(root, 'master'))?.rounds?.length ?? 0) > 0
  const timingOnly = checkpoint === 'storyboard' && anchorOnlyEdit(root, latest)
  const reviewers = gates[checkpoint].map(gate => ({ gate, state: !latest?.reviewers[gate] ? (sources[gate] ? 'stale' : 'missing') : latest.hash === currentHash || latest.resolutionHash === currentHash || masterReviewed || timingOnly ? 'current' : 'stale' }))
  const findings = Object.values(latest?.reviewers ?? {}).flatMap(r => r.findings)
  const blocking = findings.filter(f => f.status === 'open' && ['critical', 'major'].includes(f.severity))
  const rejected = state.rounds.flatMap(r => Object.values(r.reviewers).flatMap(item => item.findings.filter(f => f.status === 'rejected')))
  const allCurrent = reviewers.every(r => r.state === 'current')
  const checkpointWaived = waived(root, 'checkpoint', checkpoint)
  if (round === 2 && allCurrent && blocking.length) recordIssue(root, { stage: stages[checkpoint], gate: 'checkpoint', scope: checkpoint, reason: blocking.some(f => f.severity === 'critical') ? 'Critical finding remains open after targeted review' : 'Finding remains open after targeted review', output: JSON.stringify(blocking), attempts: round })
  const needsReview = checkpointWaived ? null : !allCurrent ? (round === 0 ? 'full' : round === 1 && latest?.hash === currentHash ? 'full' : round < 2 || latest?.hash === currentHash ? 'targeted' : null) : null
  let ok = checkpointWaived || (allCurrent && !blocking.length && Object.values(latest?.reviewers ?? {}).every(r => r.passing || r.findings.length > 0))
  const previousRound = state.rounds[0]
  const previousFindings = round ? Object.entries(previousRound.reviewers).flatMap(([gate, r]) => r.findings.map(f => ({ gate, ...f }))) : []
  const before = previousRound?.artifact?.split('\n') ?? []
  const after = snapshot(root, checkpoint)?.split('\n') ?? []
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let endBefore = before.length, endAfter = after.length
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) { endBefore--; endAfter-- }
  const changedRegions = start === before.length && start === after.length ? [] : [{ line: start + 1, before: before.slice(start, endBefore).join('\n'), after: after.slice(start, endAfter).join('\n') }]
  // Spent review budgets preserve the artifact and expose unreviewed changes as known issues.
  const afterFinalRound = round === 2 && latest?.hash !== currentHash
  if (afterFinalRound) recordIssue(root, { stage: stages[checkpoint], gate: 'checkpoint', scope: checkpoint, reason: `${checkpoint} changed after final review round; changed regions unreviewed`, output: JSON.stringify(changedRegions), attempts: round })
  if (waived(root, 'checkpoint', checkpoint)) ok = true
  const afterFinalDetail = 'Final review budget exhausted; known issue recorded. Continue.'
  const detail = ok && !allCurrent ? 'Checkpoint continues with known issues' : afterFinalRound ? afterFinalDetail : !allCurrent ? 'review required for current artifact' : blocking.length ? `${blocking.length} open blocking finding(s)` : ok ? 'checkpoint passed' : 'review did not pass'
  return { checkpoint, round, reviewers, needsReview, blocking, rejected, blocked: false, ok, previousFindings, changedRegions, detail }
}
export function reviewHashAccepted(root, checkpoint, gate, reviewedHash) {
  const state = checkpointState(root, checkpoint)
  const record = read(file(root, checkpoint))
  const round = record?.rounds?.at(-1)
  // Once the master is reviewed, cue review covers later storyboard edits, as in checkpointState.
  return state.ok && !!round?.reviewers?.[gate] && round.hash === reviewedHash && ((state.round === 2 && !!round.resolutionHash && round.resolutionHash === artifact(root, checkpoint)) || (checkpoint === 'storyboard' && (masterRounds(root) > 0 || anchorOnlyEdit(root, round))))
}
export function masterDisposition(root, sceneId) {
  const state = checkpointState(root, 'master')
  const round = read(file(root, 'master'))?.rounds?.at(-1)
  if (!state.ok || state.round !== 2 || round?.resolutionHash !== artifact(root, 'master')) return null
  return round.reviewers.master?.findings.find(f => f.id.startsWith(`${sceneId}/`) && f.status === 'fixed' && f.response?.action === 'fixed' && nonempty(f.response.reason)) ?? null
}
export function activeRejected(root, checkpoint) {
  const state = checkpointState(root, checkpoint)
  if (!state.ok) return []
  const round = read(file(root, checkpoint))?.rounds?.at(-1)
  return Object.values(round?.reviewers ?? {}).flatMap(r => r.findings.filter(f => f.status === 'rejected'))
}
export function respondFinding(root, { checkpoint, gate, id, action, reason }) {
  if (!gates[checkpoint]?.includes(gate)) throw new Error('invalid checkpoint or gate')
  if (!['fixed', 'rejected'].includes(action) || !nonempty(reason)) throw new Error('response requires fixed|rejected and a non-empty reason')
  checkpointState(root, checkpoint)
  const state = read(file(root, checkpoint)); const round = state?.rounds.at(-1)
  const finding = round?.reviewers[gate]?.findings.find(f => f.id === id)
  if (!finding) throw new Error(`finding not found: ${gate}/${id}`)
  const currentHash = artifact(root, checkpoint)
  const previousHash = round.resolutionHash ?? round.hash
  if (currentHash !== previousHash && action !== 'fixed') throw new Error('changed artifact must be accounted for by a fixed finding before rejection')
  const previousArtifact = round.resolutionArtifact ?? round.artifact
  const currentArtifact = snapshot(root, checkpoint)
  finding.status = action; finding.response = { action, reason: reason.trim(), at: new Date().toISOString(), ...(currentHash !== previousHash ? { artifactSha256: currentHash, previousArtifactSha256: previousHash, changedRegion: { before: previousArtifact, after: currentArtifact } } : {}) }
  if (state.rounds.length === 2 && action === 'fixed' && currentHash !== previousHash) { round.resolutionHash = currentHash; round.resolutionArtifact = currentArtifact }
  if (state.rounds.length === 2 && Object.keys(round.reviewers).length === gates[checkpoint].length && Object.values(round.reviewers).every(r => r.findings.every(f => f.status !== 'open' || !['critical', 'major'].includes(f.severity)))) round.resolutionHash = currentHash
  save(root, checkpoint, state)
  return finding
}
export function rejectedFindings(root) {
  return Object.keys(gates).flatMap(checkpoint => checkpointState(root, checkpoint).rejected.map(f => ({ checkpoint, ...f })))
}
