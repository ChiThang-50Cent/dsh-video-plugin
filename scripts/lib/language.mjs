import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { projectContext } from './style-packages.mjs'
const require = createRequire(import.meta.url)
const packs = new Map()
export function loadLanguagePack(language) {
  const id = typeof language === 'string' ? language.toLowerCase().split(/[-_]/)[0] : 'neutral'
  const safe = /^[a-z]{2,8}$/.test(id) ? id : 'neutral'
  if (packs.has(safe)) return packs.get(safe)
  const file = new URL('../../packs/' + safe + '/pack.mjs', import.meta.url)
  const pack = require(fileURLToPath(existsSync(file) ? file : new URL('../../packs/neutral/pack.mjs', import.meta.url))).default
  packs.set(safe, pack)
  return pack
}
function json(file) { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {} }
export function episodeLanguage(root, narration) {
  const source = narration ?? (existsSync(root + '/narration.md') ? readFileSync(root + '/narration.md', 'utf8') : '')
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1]
  const language = /^language:\s*['"]?([a-zA-Z][a-zA-Z_-]*)/m.exec(front ?? '')?.[1]
  const { project, dataRoot } = projectContext(root)
  const production = json(root + '/production.json')
  const voiceId = production.voicePackage ?? project.voicePackage
  const voiceLanguage = typeof voiceId === 'string' && /^[a-z][a-z0-9-]*$/.test(voiceId) ? json(path.join(dataRoot, 'library', 'voices', voiceId, 'voice.json')).language : undefined
  return language ?? json(root + '/execution-brief.json').language ?? json(root + '/throughline-map.json').language ?? production.language ?? project.language ?? voiceLanguage ?? 'neutral'
}
