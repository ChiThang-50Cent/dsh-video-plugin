#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CUE_LATE_SEC, cueLagSec, cueReviewShards, episodePath, shardRows } from './lib/cue-review.mjs'
import { examplesForBeat } from './lib/style-examples.mjs'
import { resolveVisualStyle } from './lib/render/theme.mjs'
import { masterDisposition } from './lib/findings.mjs'
import { readRuns } from './lib/runs-log.mjs'
export { cueReviewShards }

const nonempty = value => typeof value === 'string' && value.trim().length > 0
const normalized = value => String(value ?? '').normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ')
const readReport = root => JSON.parse(fs.readFileSync(episodePath(root, 'qa/cue-review.json'), 'utf8'))
// studio_dispatch logs `child-start` before it spawns a reviewer and `child` when it ends. Only a reviewer it
// started and that is still running may record: a producer that spawns its own reviewer, or reuses a finished
// reviewer's name, cannot fill the review.
const reviewerId = (root, value) => {
  if (!/^cue-review-[1-4]-r[1-9]\d*(-retry)?(-a[1-9]\d*)?$/.test(value ?? '')) throw new Error('reviewer must match cue-review-[1-4]-r<round>[-retry][-a<attempt>]')
  const runs = readRuns(root).filter(row => row.name === value)
  if (!runs.some(row => row.kind === 'child-start')) throw new Error(`reviewer ${value} was not started by studio_dispatch; call studio_dispatch with the episode, never start reviewers yourself`)
  if (runs.some(row => row.kind === 'child')) throw new Error(`reviewer ${value} has finished; call studio_dispatch for a fresh reviewer`)
  return value.trim()
}
const reviewerShard = reviewer => Number(reviewer.match(/^cue-review-(\d)/)[1])
const requireRound = (report, reviewer) => {
  const round = report.round ?? 1
  if (Number(reviewer.match(/-r(\d+)/)[1]) !== round) throw new Error(`reviewer ${reviewer} must use round ${round}`)
}
const ownRow = (row, reviewer) => {
  if (row.shard !== reviewerShard(reviewer) && (row.status === 'PENDING' || row.shard !== undefined)) throw new Error(`${row.sceneId}/${row.cueId} belongs to shard ${row.shard ?? 'none'}; reviewer ${reviewer} reviews shard ${reviewerShard(reviewer)}`)
  return row
}
function claimShard(report, shard, reviewer, acquire = false) {
  const pending = shardRows(report.rows, shard).some(row => row.status === 'PENDING')
  report.claims ??= {}
  const claim = report.claims[shard]
  if (!pending) { delete report.claims[shard]; return }
  if (claim && claim.reviewer !== reviewer && Date.now() - claim.claimedAtMs < 15 * 60 * 1000) throw new Error(`shard ${shard} is claimed by ${claim.reviewer}`)
  if (acquire) report.claims[shard] = { reviewer, claimedAtMs: Date.now() }
}
function reviewerBrief(root, shard, reviewer, round) {
  const cmd = `node ${JSON.stringify(path.resolve(path.dirname(new URL(import.meta.url).pathname), 'review-cue.mjs'))} ${JSON.stringify(root)}`
  return `You are an independent cue reviewer. Review shard ${shard} only. Your name is ${reviewer}. Round ${round}.
${round === 2 ? 'Targeted round: only cues whose scene changed or that failed before are PENDING. Review every cue next prints with the full rubric; carried cues are settled, do not revisit them.' : 'Full review: inspect each cue in your shard.'}
1. Run ${cmd} next --shard ${shard} --reviewer ${reviewer}.
2. Next prints up to 3 pending contact sheets. Judge and record each, then run next again until DONE or SKIPPED.
3. If read_image errors or returns no pixels, re-read that sheet once alone. If it still fails, run ${cmd} skip --cue SCENE/CUE --reviewer ${reviewer} --reason "read_image failed after solo re-read".
4. For each visible sheet run ${cmd} record --cue SCENE/CUE --reviewer ${reviewer} --at FRAME --hero pass|fail --text pass|fail --legible pass|fail --style pass|fail --seen "what you see" --timing "when it appears" --note "specific finding". Do not copy expected visual into seen.
5. Set FRAME to the printed clip time of the first frame where the idea starts to read. Landscape sheets have 2 columns and 4 rows; portrait sheets have 4 columns and 2 rows. Frames run left to right, then top to bottom. If it never starts, use the last frame and say so.
6. Judge hero by whether the full idea is shown by the last frame. Wrong: pass a label-only hero. Right: fail it. A blank, black or unreadable-content sheet fails hero; note "blank frame".
7. Text fails if a narration sentence is on screen. Legible fails for unreadable or overlapping text at sheet size; note "unreadable at sheet size".
8. Style fails if the frame would not sit next to the printed golden sheet. Judge surfaces, type scale, light and density, not subject.
9. Never use browser screenshots, crop, zoom, enhance or re-encode images. Never run python, PIL, numpy or image analysis; judge only what read_image shows.
10. Older images become 'image omitted' placeholders. Wrong: re-read or reset recorded cues. Right: trust next; only PENDING cues need work.
11. Report reviewed and skipped counts and blockers.`
}
function withLock(root, fn) {
  const file = path.join(root, 'qa/cue-review.json.lock')
  const deadline = Date.now() + 10000
  let fd
  while (fd === undefined) {
    try { fd = fs.openSync(file, 'wx') } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try { if (Date.now() - fs.statSync(file).mtimeMs > 30000) fs.unlinkSync(file) } catch (err) { if (err.code !== 'ENOENT') throw err }
      if (Date.now() >= deadline) throw new Error('timed out acquiring cue review lock')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 + Math.floor(Math.random() * 50))
    }
  }
  let temp
  try {
    const report = readReport(root)
    const result = fn(report)
    temp = path.join(root, 'qa', `.cue-review-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`)
    fs.writeFileSync(temp, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' })
    fs.renameSync(temp, path.join(root, 'qa/cue-review.json'))
    return result
  } finally {
    if (temp && fs.existsSync(temp)) fs.unlinkSync(temp)
    fs.closeSync(fd)
    fs.unlinkSync(file)
  }
}
function options(args, allowed, flags = []) {
  const result = {}
  for (let i = 0; i < args.length; i++) {
    const key = args[i]
    if (!key.startsWith('--') || !allowed.includes(key.slice(2)) || Object.hasOwn(result, key.slice(2))) throw new Error(`unexpected option: ${key}`)
    const name = key.slice(2)
    if (flags.includes(name)) result[name] = true
    else {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw new Error(`${key} requires a value`)
      result[name] = value
    }
  }
  return result
}
function required(opts, names) {
  for (const name of names) if (!nonempty(opts[name])) throw new Error(`--${name} is required`)
}
function findRow(report, cue) {
  const matches = report.rows.filter(row => `${row.sceneId}/${row.cueId}` === cue)
  if (matches.length !== 1) throw new Error(`cue not found or ambiguous: ${cue}`)
  return matches[0]
}
export function reviewCue(episode, command, args) {
  const root = fs.realpathSync(episode)
  if (command === 'status') {
    options(args, [])
    const report = readReport(root)
    return cueReviewShards(root).shards.map(s => {
      const skipped = shardRows(report.rows, s.shard).filter(row => row.status === 'PENDING' && row.skippedBy?.length)
      return `shard ${s.shard}: ${s.pending} of ${s.total} pending${skipped.length ? `; skipped: ${skipped.map(row => `${row.sceneId}/${row.cueId} (${row.skippedBy.join(', ')})`).join('; ')}` : ''}`
    }).join('\n')
  }
  if (command === 'brief') {
    const opts = options(args, ['shard', 'reviewer'])
    required(opts, ['shard', 'reviewer'])
    const reviewer = reviewerId(root, opts.reviewer), shard = Number(opts.shard)
    if (shard !== reviewerShard(reviewer)) throw new Error(`reviewer ${reviewer} reviews shard ${reviewerShard(reviewer)}, not ${shard}`)
    const report = readReport(root)
    requireRound(report, reviewer)
    shardRows(report.rows, shard)
    return reviewerBrief(root, shard, reviewer, report.round ?? 1)
  }
  if (command === 'next') {
    const opts = options(args, ['shard', 'reviewer', 'count'])
    required(opts, ['shard', 'reviewer'])
    const reviewer = reviewerId(root, opts.reviewer), shard = Number(opts.shard), count = opts.count === undefined ? 3 : Number(opts.count)
    if (shard !== reviewerShard(reviewer)) throw new Error(`reviewer ${reviewer} reviews shard ${reviewerShard(reviewer)}, not ${shard}`)
    if (!Number.isInteger(count) || count < 1 || count > 3) throw new Error('count must be an integer from 1 to 3')
    const rows = withLock(root, report => {
      requireRound(report, reviewer)
      claimShard(report, shard, reviewer, true)
      return shardRows(report.rows, shard).filter(row => row.status === 'PENDING' && !(row.skippedBy ?? []).includes(reviewer)).slice(0, count)
    })
    if (!rows.length) {
      const report = readReport(root)
      const skipped = shardRows(report.rows, shard).filter(row => row.status === 'PENDING' && (row.skippedBy ?? []).includes(reviewer))
      return skipped.length ? `SKIPPED shard ${shard}: ${skipped.map(row => `${row.sceneId}/${row.cueId}`).join(', ')}` : `DONE shard ${shard}`
    }
    const storyboard = JSON.parse(fs.readFileSync(episodePath(root, 'storyboard.json'), 'utf8'))
    const style = resolveVisualStyle({ episodeRoot: root })
    return rows.map(row => {
      const entry = storyboard.scenes.find(scene => scene.id === row.sceneId)
      const beat = entry?.beat
      const build = entry?.cues?.find(cue => cue.id === row.cueId)?.build === 'sequential' ? '\nbuild: sequential (the storyboard plans a step-by-step build; set FRAME where it starts to read, and judge hero on the last frame)' : ''
      const goldens = examplesForBeat(style.dir, beat).map(example => example.golden?.file).filter(Boolean)
      const frames = row.frameTimesSec.map(time => `${time} (cue ${time + row.clipStartSec - row.cueAbsoluteSec >= 0 ? '+' : ''}${(time + row.clipStartSec - row.cueAbsoluteSec).toFixed(2)}s)`).join(', ')
      return `cue ${row.sceneId}/${row.cueId}\nphrase: ${row.phrase}\nexpected visual: ${row.expectedVisual}${build}\ncontact sheet: ${episodePath(root, row.contactSheetPath)}\nframe times (clip seconds): ${frames}\ngolden style sheets (${beat ?? 'unknown'}): ${goldens.join(', ') || 'missing golden reference'}`
    }).join('\n\n')
  }
  if (command === 'record') {
    const opts = options(args, ['cue', 'reviewer', 'at', 'hero', 'text', 'legible', 'style', 'seen', 'timing', 'note', 'replace', 'author'], ['replace', 'author'])
    required(opts, ['cue', 'at', 'hero', 'text', 'legible', 'style', 'seen', 'timing', 'note', ...(opts.author ? [] : ['reviewer'])])
    const reviewer = opts.author ? null : reviewerId(root, opts.reviewer), at = Number(opts.at)
    for (const field of ['hero', 'text', 'legible', 'style']) if (!['pass', 'fail'].includes(opts[field])) throw new Error(`--${field} must be pass or fail`)
    if (!Number.isFinite(at)) throw new Error('--at must be a frame time')
    return withLock(root, report => {
      if (!opts.author) requireRound(report, reviewer)
      const row = opts.author ? findRow(report, opts.cue) : ownRow(findRow(report, opts.cue), reviewer)
      const disposition = opts.author ? masterDisposition(root, row.sceneId) : null
      if (opts.author && !disposition) throw new Error('author observation requires a fixed round-2 finding for this scene on the current master')
      if (!opts.author) claimShard(report, row.shard, reviewer)
      if (row.status !== 'PENDING' && !opts.replace) throw new Error('cue is not PENDING; use --replace to overwrite')
      if (!row.frameTimesSec?.some(time => time === at)) throw new Error('--at must be a contact-sheet frame time')
      if (normalized(row.expectedVisual) && normalized(opts.seen).includes(normalized(row.expectedVisual))) throw new Error('--seen must not contain expectedVisual')
      delete row.carriedFrom
      row.reviewer = opts.author ? { kind: 'author', id: 'root' } : { kind: 'subagent', id: reviewer }
      if (opts.author) row.authorDisposition = { id: disposition.id, masterSha256: report.masterSha256, sceneCacheKey: row.sceneCacheKey }
      else delete row.authorDisposition
      row.observedVisual = opts.seen.trim()
      row.timingObservation = opts.timing.trim()
      row.observedAtSec = at
      row.visual = { hero: opts.hero, narrationText: opts.text, legible: opts.legible, onStyle: opts.style, note: opts.note.trim() }
      row.status = ['hero', 'text', 'legible', 'style'].some(field => opts[field] === 'fail') || cueLagSec(row) > CUE_LATE_SEC + 1e-6 ? 'FAIL' : 'PASS'
      if (opts.author && row.status !== 'PASS') throw new Error('author observation still fails; fix the scene before recording')
      report.status = report.rows.some(r => r.status === 'PENDING') ? 'PENDING' : report.rows.some(r => r.status === 'FAIL') ? 'FAIL' : 'PASS'
      const shard = row.shard
      const pending = shardRows(report.rows, shard).filter(r => r.status === 'PENDING').length
      if (!pending) delete report.claims?.[shard]
      const late = cueLagSec(row) > CUE_LATE_SEC + 1e-6 ? `; first readable ${cueLagSec(row).toFixed(2)} s after the cue, over the ${CUE_LATE_SEC} s limit` : ''
      return `${row.sceneId}/${row.cueId}: ${row.status}${late}\nshard ${shard}: ${pending} pending${pending ? '' : '; your review is complete, report your counts and stop'}`
    })
  }
  if (command === 'skip') {
    const opts = options(args, ['cue', 'reviewer', 'reason'])
    required(opts, ['cue', 'reviewer', 'reason'])
    const reviewer = reviewerId(root, opts.reviewer)
    return withLock(root, report => {
      requireRound(report, reviewer)
      const row = ownRow(findRow(report, opts.cue), reviewer)
      claimShard(report, row.shard, reviewer)
      if (row.status !== 'PENDING') throw new Error('only PENDING cues can be skipped')
      row.skippedBy ??= []
      if (!row.skippedBy.includes(reviewer)) row.skippedBy.push(reviewer)
      return `skipped ${opts.cue} for ${reviewer}: ${opts.reason.trim()}`
    })
  }
  throw new Error('usage: review-cue.mjs <episode> brief|next|record|skip|status [options]')
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [episode, command, ...args] = process.argv.slice(2)
    if (!episode || !command) throw new Error('usage: review-cue.mjs <episode> brief|next|record|skip|status [options]')
    console.log(reviewCue(episode, command, args))
  } catch (error) { console.error(`review-cue: ${error.message}`); process.exitCode = 1 }
}
