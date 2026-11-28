#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { transcribe } from './asr.mjs'
import { episodeFile, readCueInputs, validateWords } from './lib/visual-cues.mjs'

export function timeSpeech(episode, options = {}) {
  const input = readCueInputs(episode)
  const needed = new Set(input.storyboard.scenes.flatMap((scene) => (scene.cues ?? []).filter((cue) => cue.anchor?.kind === 'phrase').map((cue) => cue.segmentId)))
  const selected = options.only ? new Set(options.only) : needed
  for (const id of selected) if (!input.byId.has(id)) throw new Error(`unknown segment ${id}`)
  const ids = [...input.byId.keys()].filter((id) => selected.has(id))
  const target = path.join(input.root, 'audio/word-timings.json')
  let old = []
  if (fs.existsSync(target)) {
    const previous = JSON.parse(fs.readFileSync(episodeFile(input.root, 'audio/word-timings.json'), 'utf8'))
    if (previous.schemaVersion !== 1 || !Array.isArray(previous.segments)) throw new Error('invalid word timings document')
    old = previous.segments.filter((row) => {
      const item = input.byId.get(row.id)
      if (!item || selected.has(row.id) || row.audioSha256 !== item.audioSha256 || row.spokenTextSha256 !== item.spokenTextSha256) return false
      try { validateWords(row.words, item.chunk.durationSec, row.id); return typeof row.source === 'string' && !!row.source.trim() } catch { return false }
    })
    if (new Set(old.map((row) => row.id)).size !== old.length) throw new Error('duplicate word timing rows')
  }
  const rows = ids.length ? transcribe(ids.map((id) => episodeFile(input.root, input.byId.get(id).segment.audio)), { timeoutMs: options.timeoutMs, dataRoot: options.dataRoot, wordTimestamps: true }) : []
  if (rows.length !== ids.length) throw new Error('ASR returned an unexpected number of transcripts')
  const fresh = ids.map((id, index) => {
    const item = input.byId.get(id), words = rows[index].words
    validateWords(words, item.chunk.durationSec, id)
    return { id, audioSha256: item.audioSha256, spokenTextSha256: item.spokenTextSha256, source: 'whisper', words }
  })
  const all = new Map([...old, ...fresh].map((row) => [row.id, row]))
  const result = { schemaVersion: 1, segments: [...input.byId.keys()].filter((id) => all.has(id)).map((id) => all.get(id)) }
  const temp = `${target}.tmp-${process.pid}`
  try { fs.writeFileSync(temp, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' }); fs.renameSync(temp, target) } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp) }
  return result
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = process.argv.slice(2), options = {}; let episode, json = false
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]
      if (arg === '--json') json = true
      else if (['--only', '--timeout-ms', '--data-root'].includes(arg)) {
        const value = args[++i]
        if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`)
        if (arg === '--only') { options.only = value.split(',').map((id) => id.trim()).filter(Boolean); if (!options.only.length) throw new Error('--only needs segment ids') }
        else if (arg === '--timeout-ms') { options.timeoutMs = Number(value); if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) throw new Error('--timeout-ms must be positive') }
        else options.dataRoot = value
      } else if (arg.startsWith('--') || episode) throw new Error(`unexpected argument: ${arg}`)
      else episode = arg
    }
    if (!episode) throw new Error('Usage: node scripts/time-speech.mjs <episode> [--only ids] [--timeout-ms n] [--data-root dir] [--json]')
    const result = timeSpeech(episode, options)
    console.log(json ? JSON.stringify(result, null, 2) : `Wrote audio/word-timings.json (${result.segments.length} segments)`)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
