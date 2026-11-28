#!/usr/bin/env node
import path from 'node:path'
import { storyboardDesignIssues } from './lib/storyboard-design.mjs'

const args = process.argv.slice(2)
const episode = args.find(arg => !arg.startsWith('--'))
if (!episode || args.some(arg => arg.startsWith('--') && arg !== '--json')) {
  console.error('Usage: node scripts/check-storyboard.mjs <episode> [--json]')
  process.exit(2)
}
try {
  const issues = storyboardDesignIssues(path.resolve(episode))
  if (args.includes('--json')) console.log(JSON.stringify({ ok: issues.length === 0, issues }, null, 2))
  else console.log(issues.length ? issues.map(issue => `${issue.sceneId}${issue.cueId ? `/${issue.cueId}` : ''}: ${issue.message}`).join('\n') : 'Storyboard design: PASS')
  if (issues.length) process.exitCode = 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
