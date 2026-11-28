#!/usr/bin/env node
/**
 * Check that every synthesized narration clip says its text: no dropped
 * phrase, no changed number, no letter read the English way.
 *
 * Usage:
 *   node scripts/check-speech.mjs <episode-dir> [--segments audio/segments.json] [--only seg-001,...]
 *        [--transcripts <file.json>] [--timeout-ms <n>] [--json]
 *   node scripts/check-speech.mjs <episode-dir> --review [--by <listener>]
 *   node scripts/check-speech.mjs <episode-dir> --accept <ids> --by <listener> --note <note>
 *
 * Transcribes all clips in one ASR model load (scripts/asr.mjs, which spells
 * numbers and letters out for Vietnamese) and aligns the transcript with the
 * segment's spokenText syllable by syllable. A segment fails when 3 or more
 * consecutive syllables are missing or added, when its numbers differ, or when
 * a standalone letter is not heard as itself. An added run that copies the words
 * beside it is `repeated`: the voice looped, so adjudication never waives it.
 * Single-syllable slips are ASR noise and are ignored. `--transcripts` reuses `{ "<segment id>": "<text>" }`
 * instead of running ASR. Writes `<episode>/qa/speech.json` (each row bound
 * to the clip's SHA-256) and exits 1 when any segment fails; redo those with
 * `synthesize-narration.mjs --redo <ids>` and check them again.
 * `--review` lets a listener play and decide on each flagged take interactively.
 */
import fs from 'node:fs'
import { noteAttempt } from './lib/attempts.mjs'
import { recordIssue, waived } from './lib/issues.mjs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spokenMarkdown } from './lib/speech-text.mjs'
import { loadLanguagePack, episodeLanguage } from './lib/language.mjs'
import { createInterface } from 'node:readline/promises'
import { findMaster } from './lib/episode-artifacts.mjs'

const USAGE = 'Usage: node scripts/check-speech.mjs <episode-dir> [--segments audio/segments.json] [--only seg-001,...] [--transcripts <file.json>] [--data-root <dir>] [--timeout-ms <n>] [--json] [--adjudicate]\n       node scripts/check-speech.mjs <episode-dir> --master [--file <mp4>] [--transcripts <file.json>] [--data-root <dir>]\n       node scripts/check-speech.mjs <episode-dir> --review [--by <listener>]\n       node scripts/check-speech.mjs <episode-dir> --accept seg-010 --by <listener> --note "<what was heard>"'
const MIN_RUN = 3
export function syllables(text, language) { return loadLanguagePack(language).speech.syllables(text) }

function align(expected, heard) {
  const n = expected.length, m = heard.length
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = expected[i].key === heard[j].key ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const ops = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m && expected[i].key === heard[j].key) { ops.push({ type: 'same', i, j }); i += 1; j += 1 }
    else if (j < m && (i === n || table[i][j + 1] >= table[i + 1][j])) { ops.push({ type: 'added', j }); j += 1 }
    else { ops.push({ type: 'missing', i }); i += 1 }
  }
  return ops
}

/** Problems found by comparing what a segment should say with what ASR heard. */
export function compareSpeech(spokenText, transcript, language) {
  const pack = loadLanguagePack(language)
  const { numbers, operators, negations: NEGATIONS } = pack.speech
  spokenText = spokenMarkdown(spokenText)
  transcript = spokenMarkdown(transcript)
  const expected = syllables(spokenText, language)
  const heard = syllables(transcript, language)
  const problems = []
  const ops = align(expected, heard)
  let index = 0
  while (index < ops.length) {
    if (ops[index].type === 'same') { index += 1; continue }
    const gap = []
    while (index < ops.length && ops[index].type !== 'same') gap.push(ops[index++])
    const missing = gap.filter((op) => op.type === 'missing').map((op) => expected[op.i])
    const added = gap.filter((op) => op.type === 'added').map((op) => heard[op.j])
    const words = (list) => list.map((word) => word.raw).join(' ')
    if (missing.length >= MIN_RUN && added.length >= MIN_RUN) problems.push({ type: 'changed', expected: words(missing), heard: words(added) })
    else if (missing.length >= MIN_RUN) problems.push({ type: 'dropped', expected: words(missing), heard: words(added) })
    else if (added.length >= MIN_RUN) problems.push({ type: repeatsNeighbour(heard, gap.filter((op) => op.type === 'added').map((op) => op.j)) ? 'repeated' : 'added', expected: words(missing), heard: words(added) })
    else for (const word of missing.filter((item) => item.letter)) problems.push({ type: 'letter', expected: word.raw, heard: words(added) || '(nothing)' })
  }
  const want = numbers(spokenText), got = numbers(transcript)
  const expectedOperators = operators(spokenText), heardOperators = operators(transcript)
  if (JSON.stringify(expectedOperators) !== JSON.stringify(heardOperators)) problems.push({ type: 'operator', expected: expectedOperators.join(' '), heard: heardOperators.join(' ') })
  const missingNegations = ops.filter((op) => op.type === 'missing' && NEGATIONS.has(expected[op.i].raw)).map((op) => expected[op.i].raw)
  const addedNegations = ops.filter((op) => op.type === 'added' && NEGATIONS.has(heard[op.j].raw)).map((op) => heard[op.j].raw)
  if (missingNegations.length || addedNegations.length) problems.push({ type: 'negation', expected: missingNegations.join(' '), heard: addedNegations.join(' ') })
  if (!numbersMatch(want.map((token) => token.slice(4)), got.map((token) => token.slice(4)))) problems.push({ type: 'numbers', expected: want.map((token) => token.slice(4)).join(' '), heard: got.map((token) => token.slice(4)).join(' ') })
  return problems
}

// ASR can merge a spoken digit list into one written number.
function numbersMatch(want, got) {
  let i = 0, j = 0
  while (i < want.length && j < got.length) {
    if (want[i] === got[j]) { i += 1; j += 1; continue }
    let k = i, joined = ''
    while (k < want.length && /^\d$/.test(want[k]) && joined.length < got[j].length) joined += want[k++]
    if (k - i < 2 || joined !== got[j]) return false
    i = k; j += 1
  }
  return i === want.length && j === got.length
}

export async function checkSpeech(episodeDir, options = {}) {
  const root = path.resolve(episodeDir)
  const document = JSON.parse(fs.readFileSync(path.resolve(root, options.segments ?? 'audio/segments.json'), 'utf8'))
  const only = options.only ? new Set(options.only) : null
  const segments = document.segments.filter((segment) => only === null || only.has(segment.id))
  if (only !== null) for (const id of only) if (!segments.some((segment) => segment.id === id)) throw new Error(`unknown segment ${id}`)
  const files = segments.map((segment) => path.resolve(root, segment.audio))
  for (const file of files) if (!fs.existsSync(file)) throw new Error(`audio not synthesized yet: ${path.relative(root, file)}`)
  let transcripts
  if (options.transcripts) transcripts = options.transcripts
  else {
    const { transcribe } = await import('./asr.mjs')
    const rows = transcribe(files, { timeoutMs: options.timeoutMs, dataRoot: options.dataRoot, language: episodeLanguage(root) })
    transcripts = Object.fromEntries(segments.map((segment, index) => [segment.id, rows[index].text]))
  }
  const manifestPath = path.join(root, 'audio/manifest.json')
  const chunks = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')).chunks ?? [] : []
  const rows = segments.map((segment, index) => {
    const transcript = transcripts[segment.id]
    if (typeof transcript !== 'string') throw new Error(`no transcript for ${segment.id}`)
    const problems = compareSpeech(segment.spokenText ?? segment.text, transcript, episodeLanguage(root))
    const sha256 = createHash('sha256').update(fs.readFileSync(files[index])).digest('hex')
    const chunk = chunks.find((item) => (item.segmentId ?? item.id) === segment.id && item.path === segment.audio && item.sha256 === sha256)
    return { id: segment.id, audio: segment.audio, sha256, spokenTextSha256: createHash('sha256').update(segment.spokenText ?? segment.text).digest('hex'), ...(chunk?.takeId ? { takeId: chunk.takeId } : {}), status: problems.length ? 'FAIL' : 'PASS', transcript, problems }
  })
  return { schemaVersion: 1, status: rows.every((row) => row.status === 'PASS') ? 'PASS' : 'FAIL', checkedAt: new Date().toISOString(), complete: only === null, segments: rows }
}

// A run heard twice in a row is the voice looping, not ASR noise: ASR does not invent a copy of the words beside it.
// The added run counts as a loop when it starts with a copy of the words just before it or ends with a copy of those just after.
function repeatsNeighbour(heard, indexes) {
  const first = indexes[0], length = indexes.length
  const keys = (from, to) => heard.slice(Math.max(0, from), to).map((word) => word.key).join(' ')
  for (let k = MIN_RUN; k <= length; k += 1) {
    if (first - k >= 0 && keys(first, first + k) === keys(first - k, first)) return true
    if (keys(first + length - k, first + length) === keys(first + length, first + length + k)) return true
  }
  return false
}

function criticalMismatch(expected, transcript, problems, language) {
  const NEGATIONS = loadLanguagePack(language).speech.negations
  if (problems.some((problem) => ['numbers', 'letter', 'operator', 'negation', 'repeated'].includes(problem.type))) return true
  const left = syllables(spokenMarkdown(expected), language), right = syllables(spokenMarkdown(transcript), language)
  return align(left, right).some((op) => op.type !== 'same' && (() => {
    const word = op.type === 'missing' ? left[op.i] : right[op.j]
    return word.letter || NEGATIONS.has(word.raw)
  })())
}

export async function checkMasterSpeech(episodeDir, options = {}) {
  const root = path.resolve(episodeDir)
  const timeline = JSON.parse(fs.readFileSync(path.join(root, 'timeline.json'), 'utf8'))
  const productionFile = path.join(root, 'production.json')
  const production = fs.existsSync(productionFile) ? JSON.parse(fs.readFileSync(productionFile, 'utf8')) : {}
  const master = options.file ? path.resolve(root, options.file) : findMaster(root, production, timeline)?.path
  if (!master || !fs.existsSync(master)) throw new Error('master file not found; use --file')
  const segments = JSON.parse(fs.readFileSync(path.join(root, 'audio/segments.json'), 'utf8')).segments
  const chunks = JSON.parse(fs.readFileSync(path.join(root, 'audio/manifest.json'), 'utf8')).chunks
  const placements = timeline.audio?.segments
  if (!Array.isArray(placements) || !placements.length || placements.length !== segments.length) throw new Error('timeline must place every narration segment')
  if (new Set(placements.map(item => item.id)).size !== segments.length || new Set(segments.map(item => item.id)).size !== segments.length) throw new Error('timeline and narration segment ids must be unique')
  const jobs = placements.map((placement) => {
    const segment = segments.find(item => item.id === placement.id)
    const chunk = chunks.find(item => (item.segmentId ?? item.id) === placement.id)
    if (!segment || !chunk || !Number.isFinite(placement.startSec) || placement.startSec < 0 || !(chunk.durationSec > 0)) throw new Error(`missing segment, timing or measured duration for ${placement.id}`)
    return { placement, segment, duration: chunk.durationSec }
  })
  let transcripts = options.transcripts
  if (!transcripts) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'master-speech-'))
    try {
      const files = jobs.map(({ placement, duration }, index) => {
        const file = path.join(dir, `${index}.wav`)
        const result = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(placement.startSec), '-i', master, '-t', String(duration), '-vn', '-ar', '16000', '-ac', '1', file], { encoding: 'utf8', timeout: options.timeoutMs ?? 600000 })
        if (result.error || result.status !== 0) throw new Error(`ffmpeg failed: ${result.error?.message ?? result.stderr}`)
        return file
      })
      const { transcribe } = await import('./asr.mjs')
      const rows = transcribe(files, { timeoutMs: options.timeoutMs, dataRoot: options.dataRoot, language: episodeLanguage(root) })
      transcripts = Object.fromEntries(jobs.map(({ placement }, index) => [placement.id, rows[index]?.text]))
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const rows = jobs.map(({ placement, segment }) => {
    const transcript = transcripts[placement.id]
    if (typeof transcript !== 'string') throw new Error(`no transcript for ${placement.id}`)
    const expected = segment.spokenText ?? segment.text
    const problems = compareSpeech(expected, transcript, episodeLanguage(root))
    return { id: placement.id, startSec: placement.startSec, status: criticalMismatch(expected, transcript, problems, episodeLanguage(root)) ? 'FAIL' : 'PASS', transcript, problems }
  })
  return { schemaVersion: 1, master: path.relative(root, master), masterSha256: createHash('sha256').update(fs.readFileSync(master)).digest('hex'), status: rows.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', checkedAt: new Date().toISOString(), segments: rows }
}

// Trim each clip independently, then use word timestamps to isolate the target
// while Whisper hears its immediate neighbours.
async function contextualTranscripts(root, segments, targets, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-context-'))
  const run = (command, args) => {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: options.timeoutMs ?? 600000 })
    if (result.error || result.status !== 0) throw new Error(`${command} failed: ${result.error?.message ?? result.stderr}`)
    return result.stdout
  }
  try {
    options.progress?.('Trimming clips')
    const needed = new Set(targets.flatMap((index) => [index - 1, index, index + 1]).filter((index) => index >= 0 && index < segments.length))
    const clips = new Map()
    for (const index of needed) {
      const source = path.resolve(root, segments[index].audio)
      const file = path.join(dir, `${index}.wav`)
      run('ffmpeg', ['-v', 'error', '-y', '-i', source, '-af', 'silenceremove=start_periods=1:start_duration=0.05:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.05:start_threshold=-45dB,areverse', '-ar', '16000', '-ac', '1', file])
      const duration = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]).trim())
      if (!(duration > 0)) throw new Error(`no speech after trimming ${segments[index].id}`)
      clips.set(index, { file, duration })
    }
    options.progress?.('Building context audio')
    const contexts = targets.map((index) => {
      const indexes = [index - 1, index, index + 1].filter((i) => clips.has(i))
      const file = path.join(dir, `context-${index}.wav`)
      const inputs = indexes.flatMap((i) => ['-i', clips.get(i).file])
      run('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', `concat=n=${indexes.length}:v=0:a=1`, file])
      const start = indexes.filter((i) => i < index).reduce((sum, i) => sum + clips.get(i).duration, 0)
      return { file, start, end: start + clips.get(index).duration }
    })
    options.progress?.('Transcribing context audio')
    const { transcribe } = await import('./asr.mjs')
    const rows = transcribe(contexts.map((context) => context.file), { timeoutMs: options.timeoutMs, dataRoot: options.dataRoot, language: episodeLanguage(root), wordTimestamps: true })
    return Object.fromEntries(targets.map((index, n) => {
      if (!Array.isArray(rows[n]?.words)) throw new Error(`ASR returned no word timestamps for ${segments[index].id}`)
      const { start, end } = contexts[n]
      const text = rows[n].words.filter((word) => Number.isFinite(word.startSec) && Number.isFinite(word.endSec) && (word.startSec + word.endSec) / 2 >= start && (word.startSec + word.endSec) / 2 < end).map((word) => word.text ?? '').join('').trim()
      return [segments[index].id, text]
    }))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

export async function adjudicateSpeech(episodeDir, previous, options = {}) {
  if (!previous?.segments) throw new Error('run check-speech before adjudication')
  const root = path.resolve(episodeDir)
  const segments = JSON.parse(fs.readFileSync(path.resolve(root, options.segments ?? 'audio/segments.json'), 'utf8')).segments
  const failed = previous.segments.filter((row) => row.status === 'FAIL')
  const targets = failed.map((row) => {
    const index = segments.findIndex((segment) => segment.id === row.id)
    if (index < 0 || segments[index].audio !== row.audio || createHash('sha256').update(fs.readFileSync(path.resolve(root, row.audio))).digest('hex') !== row.sha256) throw new Error(`stale speech check for ${row.id}; recheck first`)
    return index
  })
  options.progress?.(`Checking ${targets.length} failed segments`)
  const transcripts = options.transcripts ?? (targets.length ? await contextualTranscripts(root, segments, targets, options) : {})
  options.progress?.('Comparing transcripts')
  const replacements = new Map(failed.map((row, n) => {
    const transcript = transcripts[row.id]
    if (typeof transcript !== 'string') throw new Error(`no transcript for ${row.id}`)
    const expected = segments[targets[n]].spokenText ?? segments[targets[n]].text
    const problems = compareSpeech(expected, transcript, episodeLanguage(root))
    const critical = criticalMismatch(expected, transcript, problems, episodeLanguage(root))
    const updated = { ...row, transcript, problems, status: critical ? 'FAIL' : 'PASS' }
    if (critical) { updated.reason = 'critical-mismatch'; delete updated.verdict }
    else if (problems.length) { updated.verdict = 'asr-unverified'; updated.reason = 'persistent non-critical ASR mismatch' }
    else { delete updated.reason; delete updated.verdict }
    return [row.id, updated]
  }))
  const rows = previous.segments.map((row) => replacements.get(row.id) ?? row)
  return { ...previous, checkedAt: new Date().toISOString(), status: rows.every((row) => row.status === 'PASS') ? 'PASS' : 'FAIL', segments: rows }
}

/**
 * Rows of a partial check replace their ids in the previous report; the other rows stay.
 * A listener's acceptance survives a recheck of the same audio hash, because rerunning ASR
 * does not change what was heard; a new take still invalidates it.
 */
export function mergeReport(previous, report) {
  if (!previous) return report
  const old = new Map(previous.segments.map((row) => [row.id, row]))
  const keep = (row) => {
    const prior = old.get(row.id)
    const newTake = prior && (prior.sha256 !== row.sha256 || (row.takeId && row.takeId !== prior.takeId))
    // A reworded sentence starts a fresh redo budget; another take of the same words does not.
    const reworded = !!prior?.spokenTextSha256 && !!row.spokenTextSha256 && prior.spokenTextSha256 !== row.spokenTextSha256
    const redoRounds = reworded ? 0 : (prior?.redoRounds ?? 0) + (prior?.status === 'FAIL' && newTake ? 1 : 0)
    const accepted = prior?.accepted
    return { ...row, redoRounds, ...(accepted && prior.sha256 === row.sha256 ? { status: 'PASS', accepted } : {}) }
  }
  const fresh = new Map(report.segments.map((row) => [row.id, keep(row)]))
  const segments = report.complete ? [...fresh.values()] : previous.segments.map((row) => fresh.get(row.id) ?? row)
  if (!report.complete) for (const row of fresh.values()) if (!old.has(row.id)) segments.push(row)
  return { ...report, status: segments.every((row) => row.status === 'PASS') ? 'PASS' : 'FAIL', complete: report.complete || previous.complete, segments }
}

/**
 * A person who listened to a take can overrule the ASR for it: the row keeps the ASR problems
 * and records who accepted which audio hash. A new take makes the acceptance stale.
 */
export function acceptTakes(report, root, ids, { by, note }) {
  if (!by || !note) throw new Error('--accept needs --by <listener> and --note <what was heard>')
  for (const id of ids) {
    const row = report?.segments.find((item) => item.id === id)
    if (!row) throw new Error(`${id} has not been checked yet; run check-speech first`)
    const sha256 = createHash('sha256').update(fs.readFileSync(path.resolve(root, row.audio))).digest('hex')
    if (sha256 !== row.sha256) throw new Error(`${id} audio changed since it was checked; run check-speech --only ${id} first`)
    Object.assign(row, { status: 'PASS', accepted: { by, note, at: new Date().toISOString() } })
  }
  return { ...report, status: report.segments.every((row) => row.status === 'PASS') ? 'PASS' : 'FAIL' }
}

function requireTerminal(mode) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`Only the person who listened may accept a take. Run --${mode} in an interactive terminal.`)
}

// Read WAV byte rate and data size to bound playback even if ffplay hangs.
function playbackTimeout(file) {
  const wav = fs.readFileSync(file)
  let byteRate, dataSize
  for (let offset = 12; offset + 8 <= wav.length;) {
    const size = wav.readUInt32LE(offset + 4)
    const chunk = wav.toString('ascii', offset, offset + 4)
    if (chunk === 'fmt ' && size >= 16 && offset + 16 <= wav.length) byteRate = wav.readUInt32LE(offset + 16)
    if (chunk === 'data') dataSize = size
    offset += 8 + size + (size % 2)
  }
  return byteRate && dataSize !== undefined ? Math.ceil(dataSize / byteRate * 1000) + 5000 : 60000
}

function playClip(file) {
  try {
    const result = spawnSync('ffplay', ['-nodisp', '-autoexit', '-loglevel', 'error', file], { stdio: 'ignore', timeout: playbackTimeout(file) })
    if (result.error || result.status !== 0) console.log(`Playback unavailable; listen to: ${file}`)
  } catch {
    console.log(`Playback unavailable; listen to: ${file}`)
  }
}

async function reviewTakes(previous, root, out, args) {
  if (!previous) throw new Error('No qa/speech.json; run check-speech first')
  const flagged = previous.segments.filter(row => row.status !== 'PASS')
  if (!flagged.length) {
    console.log('No flagged clips to review.')
    return
  }
  const segments = JSON.parse(fs.readFileSync(path.resolve(root, args.segments ?? 'audio/segments.json'), 'utf8')).segments
  const input = createInterface({ input: process.stdin, output: process.stdout })
  let report = previous
  const accepted = [], redo = [], skipped = []
  try {
    const by = (args.by ?? await input.question('Listener name: ')).trim()
    if (!by) throw new Error('Listener name is required')
    for (const row of flagged) {
      const segment = segments.find(item => item.id === row.id)
      if (!segment) throw new Error(`${row.id} is missing from segments`)
      const audio = path.resolve(root, row.audio)
      console.log(`\n${row.id}\nExpected: ${segment.spokenText ?? segment.text}\nASR transcript: ${row.transcript ?? ''}\nASR problems: ${JSON.stringify(row.problems ?? [])}\nAudio: ${audio}`)
      playClip(audio)
      while (true) {
        const answer = (await input.question('[y] accept, [r] redo, [s] skip, [p] replay, [q] quit: ')).trim().toLowerCase()
        if (answer === 'p') { playClip(audio); continue }
        if (answer === 'q') break
        if (answer === 'y') {
          const note = (await input.question('Optional note (Enter for default): ')).trim() || 'listened in check-speech --review'
          report = acceptTakes(report, root, [row.id], { by, note })
          const verdict = report.segments.find(item => item.id === row.id).accepted
          Object.assign(verdict, { interactive: true, method: 'review' })
          fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`)
          accepted.push(row.id)
        } else if (answer === 'r') redo.push(row.id)
        else if (answer === 's') skipped.push(row.id)
        else { console.log('Enter y, r, s, p, or q.'); continue }
        break
      }
      if (!accepted.includes(row.id) && !redo.includes(row.id) && !skipped.includes(row.id)) break
    }
  } finally {
    input.close()
  }
  console.log(`Summary: accepted ${accepted.length}, redo ${redo.length}, skipped ${skipped.length}`)
  if (redo.length) {
    const quote = value => `'${value.replaceAll("'", "'\\''")}'`
    const studio = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
    const ids = redo.join(',')
    console.log(`node ${quote(path.join(studio, 'scripts/synthesize-narration.mjs'))} ${quote(args.episode)} --redo ${ids}`)
    console.log(`node ${quote(path.join(studio, 'scripts/check-speech.mjs'))} ${quote(args.episode)} --only ${ids}`)
  }
}

function parseArgs(argv) {
  const args = { json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    const need = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${value} needs a value`)
      index += 1
      return next
    }
    if (value === '--json') args.json = true
    else if (value === '--master') args.master = true
    else if (value === '--file') args.file = need()
    else if (value === '--segments') args.segments = need()
    else if (value === '--only') args.only = need().split(',').map((id) => id.trim()).filter(Boolean)
    else if (value === '--accept') args.accept = need().split(',').map((id) => id.trim()).filter(Boolean)
    else if (value === '--review') args.review = true
    else if (value === '--adjudicate') args.adjudicate = true
    else if (value === '--by') args.by = need()
    else if (value === '--note') args.note = need()
    else if (value === '--transcripts') args.transcripts = JSON.parse(fs.readFileSync(need(), 'utf8'))
    else if (value === '--data-root') args.dataRoot = need()
    else if (value === '--timeout-ms') args.timeoutMs = Number(need())
    else if (value.startsWith('--') || args.episode) throw new Error(`unexpected argument: ${value}`)
    else args.episode = value
  }
  if (!args.episode) throw new Error('give the episode directory')
  if ([args.review, args.accept, args.adjudicate].filter(Boolean).length > 1) throw new Error('--review, --accept and --adjudicate cannot be combined')
  if (args.file && !args.master) throw new Error('--file requires --master')
  if (args.master && (args.review || args.accept || args.adjudicate || args.only || args.segments)) throw new Error('--master cannot be combined with clip-only options')
  return args
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = parseArgs(process.argv.slice(2))
    const root = path.resolve(args.episode)
    const out = path.join(root, 'qa', args.master ? 'master-speech.json' : 'speech.json')
    const previous = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null
    let report
    if (args.review) {
      requireTerminal('review')
      await reviewTakes(previous, root, out, args)
    } else if (args.accept) {
      requireTerminal('accept')
      if (!args.accept.length) throw new Error('--accept needs at least one segment id')
      const segments = JSON.parse(fs.readFileSync(path.resolve(root, args.segments ?? 'audio/segments.json'), 'utf8')).segments
      for (const id of args.accept) {
        const row = previous?.segments.find(item => item.id === id)
        const segment = segments.find(item => item.id === id)
        if (!row || !segment) throw new Error(`${id} has not been checked or is missing from segments`)
        console.log(`\n${id}\nExpected: ${segment.spokenText ?? segment.text}\nASR problems: ${JSON.stringify(row.problems ?? [])}\nAudio: ${path.resolve(root, row.audio)}`)
      }
      const input = createInterface({ input: process.stdin, output: process.stdout })
      let answer
      try { answer = await input.question(`Only the person who listened may accept. Type yes or the segment IDs (${args.accept.join(',')}) to confirm: `) } finally { input.close() }
      const entered = answer.trim().split(/[\s,]+/).filter(Boolean)
      if (answer.trim().toLowerCase() !== 'yes' && (entered.length !== new Set(args.accept).size || args.accept.some(id => !entered.includes(id)))) throw new Error('Acceptance not confirmed')
      report = acceptTakes(previous, root, args.accept, args)
      for (const id of args.accept) report.segments.find(row => row.id === id).accepted.interactive = true
    } else if (args.master) report = await checkMasterSpeech(args.episode, args)
    else if (args.adjudicate) report = await adjudicateSpeech(args.episode, previous, { ...args, progress: (stage) => console.error(`adjudicate: ${stage}`) })
    else report = mergeReport(previous, await checkSpeech(args.episode, args))
    if (!args.review) {
      if (args.master && report.status !== 'PASS') {
        const attempt = noteAttempt(root, { scope: 'master-speech', signature: JSON.stringify(report.segments.filter(row => row.status !== 'PASS').map(row => [row.id, row.problems])) })
        if (attempt.repeated || attempt.exhausted) recordIssue(root, { stage: 'check speech', gate: 'master-speech', scope: 'master', reason: 'Master speech repair budget exhausted', output: JSON.stringify(report.segments), attempts: attempt.attempts })
      }
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`)
      if (args.json) console.log(JSON.stringify(report, null, 2))
      else {
        const failed = report.segments.filter((row) => row.status === 'FAIL')
        console.log(`speech ${report.status}: ${report.segments.length - failed.length}/${report.segments.length} segments pass (${out})`)
        for (const row of failed) for (const problem of row.problems) console.log(`  ${row.id} ${problem.type}: expected "${problem.expected}" heard "${problem.heard}"`)
        if (failed.length && !args.adjudicate && !args.master) console.log(`redo: node scripts/synthesize-narration.mjs <episode> --redo ${failed.map((row) => row.id).join(',')}`)
        if (failed.length && args.adjudicate) console.log('Reword affected sentences autonomously, at most twice per segment; retain the latest take and record a known issue when the budget is exhausted.')
      }
      if (report.status !== 'PASS' && !(args.master ? waived(root, 'master-speech', 'master') : report.segments.every(row => row.status === 'PASS' || waived(root, 'check-speech', row.id)))) process.exitCode = 1
    }
  } catch (error) {
    console.error(`check-speech: ${error.message}\n${USAGE}`)
    process.exitCode = 1
  }
}
