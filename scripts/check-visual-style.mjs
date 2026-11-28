#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveDataRoot } from './studio-paths.mjs'
import { resolveVisualStyle, visualStylePackage, VISUAL_STYLE_ID } from './lib/render/theme.mjs'
import { readStyleExamples, coverage, goldenProblem, stylePackageSha256, MIN_DOMAINS_PER_BEAT } from './lib/style-examples.mjs'
import { checkLayout } from './check-layout.mjs'

// Every recipe opens with a comment that tells a worker when to use it and what to keep or replace.
const HEADER = ['Use when:', 'Avoid when:', 'Keep:', 'Change:']
function headerComment(source) {
  const end = source.search(/^export\s/m)
  return source.slice(0, end < 0 ? undefined : end).split(/\r?\n/).filter(line => line.trim().startsWith('//')).join('\n')
}

export async function checkVisualStyle(id, options = {}) {
  const dataRoot = path.resolve(options.dataRoot ?? resolveDataRoot().dataRoot)
  if (!VISUAL_STYLE_ID.test(id ?? '')) throw new Error('style id must be a lowercase slug')
  let dir
  try { dir = visualStylePackage(id, dataRoot) } catch (error) {
    dir = path.join(dataRoot, 'library/visual-styles', id)
    if (!fs.existsSync(dir)) throw error
  }
  const issues = []
  let style
  try { style = resolveVisualStyle({ id, dataRoot }) } catch (error) { issues.push(error.message) }
  const { entries, errors } = readStyleExamples(dir)
  issues.push(...errors)
  const { thinBeats, narrated } = coverage(entries)
  for (const { beat, domains } of thinBeats) issues.push(`beat ${beat} needs references from ${MIN_DOMAINS_PER_BEAT} domains (has ${domains.length ? domains.join(', ') : 'none'})`)
  if (!narrated) issues.push('no narrated reference with cues')
  for (const entry of entries) {
    if (!entry.file || !fs.existsSync(entry.file)) continue
    const comment = headerComment(fs.readFileSync(entry.file, 'utf8'))
    for (const field of HEADER) if (!comment.includes(field)) issues.push(`${entry.id}: header comment is missing "${field}"`)
    let params
    try { ({ params } = await import(pathToFileURL(entry.file).href)) } catch (error) { issues.push(`${entry.id}: cannot load scene: ${error.message}`); continue }
    if (!params || typeof params !== 'object' || Array.isArray(params)) issues.push(`${entry.id}: scene must export params with its placeholder content`)
    else for (const key of Object.keys(entry.variant ?? {})) if (!(key in params)) issues.push(`${entry.id}: variant overrides unknown param ${key}`)
    if (!style) continue
    const problem = goldenProblem(entry, style.sha256)
    if (problem) issues.push(`${entry.id}: ${problem}`)
    const runs = entry.variant ? [['layout', undefined], ['variant layout', entry.variant]] : [['layout', undefined]]
    for (const [label, overrides] of runs) {
      try {
        const report = await checkLayout(entry.file, { visualStyle: id, dataRoot, params: overrides })
        for (const item of report.issues) issues.push(`${entry.id}: ${label} ${item.type}: ${item.message}`)
        for (const item of report.warnings) issues.push(`${entry.id}: ${label} warning ${item.type}: ${item.message}`)
      } catch (error) { issues.push(`${entry.id}: ${label} check failed: ${error.message}`) }
    }
  }
  const notesFile = path.join(dir, 'notes.md')
  if (!fs.existsSync(notesFile)) issues.push('notes.md is missing')
  else {
    const headings = fs.readFileSync(notesFile, 'utf8').split(/\r?\n/).map(line => line.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/)?.[1]?.toLowerCase()).filter(Boolean)
    for (const section of ['frame', 'type', 'diagrams and data', 'motion', 'do not']) {
      if (!headings.some(heading => heading === section || (section === 'motion' && heading.startsWith('motion ')))) issues.push(`notes.md missing section: ${section}`)
    }
  }
  if (fs.existsSync(path.join(dir, 'refs'))) {
    let refs
    try { refs = JSON.parse(fs.readFileSync(path.join(dir, 'refs/refs.json'), 'utf8')) } catch {}
    if (!Array.isArray(refs?.sources) || !refs.sources.length || refs.sources.some(source => typeof source.rights !== 'string' || !source.rights.trim())) issues.push('refs/refs.json must contain a rights note for every source')
  }
  const receipt = { schemaVersion: 1, packageSha256: stylePackageSha256(dir), ok: issues.length === 0, issues, checkedAt: new Date().toISOString() }
  fs.writeFileSync(path.join(dir, 'check.json'), `${JSON.stringify(receipt, null, 2)}\n`)
  return receipt
}

async function main() {
  const args = process.argv.slice(2), options = {}
  let id, json = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--data-root' && args[i + 1] && !args[i + 1].startsWith('--')) options.dataRoot = args[++i]
    else if (args[i] === '--json') json = true
    else if (!args[i].startsWith('-') && !id) id = args[i]
    else throw new Error(`unexpected argument or missing value: ${args[i]}`)
  }
  if (!id) throw new Error('Usage: check-visual-style.mjs <style-id> [--data-root <dir>] [--json]')
  const result = await checkVisualStyle(id, options)
  console.log(json ? JSON.stringify(result, null, 2) : result.ok ? 'Visual style: PASS' : result.issues.join('\n'))
  if (!result.ok) process.exitCode = 1
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch(error => { console.error(error.message); process.exitCode = 1 })
