#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { resolveDataRoot } from './studio-paths.mjs'
import { visualStylePackage } from './lib/render/theme.mjs'
import { readStyleExamples, styleState } from './lib/style-examples.mjs'
import { BEATS } from './lib/beats.mjs'

export function writeStyleSheet(dir) {
  const { entries } = readStyleExamples(dir)
  const lines = ['# Visual style review', '', '| Beat | Reference | Domain | Teaches | Golden |', '|---|---|---|---|---|']
  const link = file => path.relative(path.join(dir, 'review'), file).split(path.sep).join('/')
  const cell = value => String(value ?? '').replaceAll('|', '\\|')
  for (const beat of BEATS) {
    const references = entries.filter(item => item.beats.includes(beat.id))
    if (!references.length) lines.push(`| ${beat.id} | Missing | | ${cell(beat.purpose)} | Missing |`)
    for (const entry of references) {
      const source = entry.file ? `[${entry.id}](${link(entry.file)})` : entry.id
      const golden = entry.golden ? `[${path.basename(entry.golden.file)}](${link(entry.golden.file)})` : 'Missing'
      lines.push(`| ${beat.id} | ${source} | ${cell(entry.domain)} | ${cell(entry.teaches)} | ${golden} |`)
    }
  }
  const output = path.join(dir, 'review/style-sheet.md')
  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(output, `${lines.join('\n')}\n`)
  return output
}

async function main() {
  const args = process.argv.slice(2)
  let id, dataRoot, by = 'user', approve = false, hasBy = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--approve') approve = true
    else if ((arg === '--data-root' || arg === '--by') && args[i + 1] && !args[i + 1].startsWith('--')) {
      if (arg === '--by') { by = args[++i]; hasBy = true } else dataRoot = args[++i]
    } else if (!arg.startsWith('-') && !id) id = arg
    else throw new Error(`unexpected argument or missing value: ${arg}`)
  }
  if (!id || (hasBy && !approve) || !by.trim()) throw new Error('Usage: preview-visual-style.mjs <style-id> [--data-root <dir>] [--approve [--by <name>]]')
  const dir = visualStylePackage(id, path.resolve(dataRoot ?? resolveDataRoot().dataRoot))
  console.log(writeStyleSheet(dir))
  if (!approve) return
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Only the user may approve the visual style in an interactive terminal.')
  const state = styleState(dir)
  if (!state.checked) throw new Error('Visual style must pass check-visual-style before approval.')
  if (state.approved) { console.log('Already approved for the current visual style.'); return }
  const input = readline.createInterface({ input: process.stdin, output: process.stdout })
  let answer
  try { answer = await input.question('Approve the current visual style? Type approve: ') } finally { input.close() }
  if (answer.trim() !== 'approve') throw new Error('approval cancelled')
  const current = styleState(dir)
  if (!current.checked || current.packageSha256 !== state.packageSha256) throw new Error('Visual style changed during approval; check and review it again.')
  const approval = { schemaVersion: 1, packageSha256: current.packageSha256, by: by.trim(), at: new Date().toISOString() }
  fs.writeFileSync(path.join(dir, 'approval.json'), `${JSON.stringify(approval, null, 2)}\n`)
  console.log(`Approved: ${JSON.stringify(approval)}`)
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch(error => { console.error(error.message); process.exitCode = 1 })
