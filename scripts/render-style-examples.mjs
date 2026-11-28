#!/usr/bin/env node
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveDataRoot } from './studio-paths.mjs'
import { resolveVisualStyle } from './lib/render/theme.mjs'
import { readStyleExamples, MANIFEST, goldenInputSha256 } from './lib/style-examples.mjs'
import { renderScene } from './render-scene.mjs'

export async function renderStyleExamples(id, options = {}) {
  const dataRoot = path.resolve(options.dataRoot ?? resolveDataRoot().dataRoot)
  const style = resolveVisualStyle({ id, dataRoot })
  const { entries, errors } = readStyleExamples(style.dir)
  if (errors.length) throw new Error(errors.join('\n'))
  const selected = options.only ? new Set(options.only) : null
  if (selected) for (const name of selected) if (!entries.some(entry => entry.id === name)) throw new Error(`unknown example: ${name}`)
  const manifestPath = path.join(style.dir, MANIFEST)
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const rendered = []
  for (const [index, entry] of entries.entries()) {
    if (selected && !selected.has(entry.id)) continue
    const { meta } = await import(pathToFileURL(entry.file).href)
    if (!Number.isFinite(meta?.durationSec) || meta.durationSec <= 0) throw new Error(`${entry.id}: invalid duration`)
    const end = Math.max(0, meta.durationSec - 0.5)
    const start = Math.min(1, end)
    const frames = entry.golden?.frames ?? Array.from({ length: 6 }, (_, i) => Number((start + (end - start) * i / 5).toFixed(3)))
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'style-frames-'))
    const sheet = path.join(style.dir, 'examples', `${entry.id}.png`)
    try {
      await renderScene(entry.file, { dataRoot, visualStyle: id, snapshotsOnly: true, frames, framesDir: temp, contactSheet: sheet })
    } finally { fs.rmSync(temp, { recursive: true, force: true }) }
    manifest.examples[index].golden = { file: `${entry.id}.png`, frames, sourceSha256: createHash('sha256').update(fs.readFileSync(entry.file)).digest('hex'), styleSha256: style.sha256, inputSha256: goldenInputSha256(entry.cues, frames) }
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    rendered.push(entry.id)
  }
  return rendered
}

async function main() {
  const args = process.argv.slice(2), options = {}
  let id
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if ((arg === '--data-root' || arg === '--only') && args[i + 1] && !args[i + 1].startsWith('--')) {
      const value = args[++i]
      if (arg === '--data-root') options.dataRoot = value
      else { options.only = value.split(','); if (options.only.some(name => !name)) throw new Error('--only requires example ids') }
    } else if (!arg.startsWith('-') && !id) id = arg
    else throw new Error(`unexpected argument or missing value: ${arg}`)
  }
  if (!id) throw new Error('Usage: render-style-examples.mjs <style-id> [--only <id,...>] [--data-root <dir>]')
  console.log(`Rendered examples: ${(await renderStyleExamples(id, options)).join(', ')}`)
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch(error => { console.error(error.message); process.exitCode = 1 })
