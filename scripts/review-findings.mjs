#!/usr/bin/env node
import { checkpointState, respondFinding, rejectedFindings } from './lib/findings.mjs'

try {
  const [root, action, ...args] = process.argv.slice(2)
  if (!root || !['list', 'respond'].includes(action)) throw new Error('usage: review-findings.mjs <episode> list|respond [--checkpoint script|storyboard|master] [--gate <gate> --id <id> --action fixed|rejected --reason <reason>]')
  const options = {}
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] === undefined) throw new Error(`invalid option ${args[i]}`)
    const key = args[i].slice(2)
    if (!['checkpoint', 'gate', 'id', 'action', 'reason'].includes(key)) throw new Error(`unknown option ${args[i]}`)
    options[key] = args[i + 1]
  }
  const result = action === 'respond' ? respondFinding(root, options) : options.checkpoint ? checkpointState(root, options.checkpoint) : { checkpoints: ['script', 'storyboard', 'master'].map(checkpoint => checkpointState(root, checkpoint)), rejected: rejectedFindings(root) }
  console.log(JSON.stringify(result, null, 2))
} catch (error) { console.error(error.message); process.exitCode = 1 }
