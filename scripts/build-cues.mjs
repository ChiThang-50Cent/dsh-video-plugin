#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { computeVisualCues } from './lib/visual-cues.mjs'

export function buildCues(episode) {
  const root = fs.realpathSync(path.resolve(episode))
  const result = computeVisualCues(root)
  const target = path.join(root, 'visual-cues.json')
  if (fs.existsSync(target) && !fs.realpathSync(target).startsWith(`${root}${path.sep}`)) throw new Error('visual-cues.json escapes episode')
  const temp = `${target}.tmp-${process.pid}`
  try { fs.writeFileSync(temp, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' }); fs.renameSync(temp, target) } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp) }
  return result
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = process.argv.slice(2), json = args.includes('--json'), rest = args.filter((arg) => arg !== '--json')
    if (rest.length !== 1 || rest[0].startsWith('--')) throw new Error('Usage: node scripts/build-cues.mjs <episode> [--json]')
    const result = buildCues(rest[0])
    console.log(json ? JSON.stringify(result, null, 2) : `Wrote visual-cues.json (${result.scenes.reduce((n, scene) => n + scene.cues.length, 0)} cues)`)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
