#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { recordFeedback } from './lib/feedback.mjs'

export function feedbackCommand(argv) {
  let episode, at, note, kind, dataRoot, resolve, status
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (['--at', '--note', '--kind', '--data-root', '--resolve', '--status'].includes(arg)) {
      const value = argv[++i]
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`)
      if (arg === '--at') at = value
      if (arg === '--note') note = value
      if (arg === '--kind') kind = value
      if (arg === '--data-root') dataRoot = value
      if (arg === '--resolve') resolve = value
      if (arg === '--status') status = value
    } else if (arg.startsWith('-') || episode) throw new Error(`unexpected argument: ${arg}`)
    else episode = arg
  }
  if (!episode) throw new Error('episode is required')
  if (!resolve) {
    if (status) throw new Error('--status requires --resolve')
    return recordFeedback(episode, { at, note, kind, dataRoot })
  }
  if (!['fixed', 'wontfix'].includes(status) || !note?.trim()) throw new Error('--resolve requires --status fixed|wontfix and --note explaining the resolution')
  const file = path.join(path.resolve(episode), 'qa/feedback.json')
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'))
  const item = doc.items.find(row => row.id === resolve && row.status === 'open')
  if (!item) throw new Error('open feedback item not found')
  item.status = status; item.fixedAt = new Date().toISOString(); item.resolution = note.trim()
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`)
  return item
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { console.log(JSON.stringify(feedbackCommand(process.argv.slice(2)), null, 2)) }
  catch (error) { console.error(`record-feedback: ${error.message}`); process.exitCode = 1 }
}
