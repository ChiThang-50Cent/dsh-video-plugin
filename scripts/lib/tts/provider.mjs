import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const root = new URL('../../../adapters/tts/', import.meta.url)
const providers = new Map()
export function ttsProviderIds() { return existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && existsSync(new URL(entry.name + '/provider.mjs', root))).map(entry => entry.name) : [] }
export function loadTtsProvider(id) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('select a TTS provider in a voice package or tts.config.json')
  if (providers.has(id)) return providers.get(id)
  const file = new URL(id + '/provider.mjs', root)
  if (!existsSync(file)) throw new Error('unsupported TTS provider ' + id)
  const provider = require(fileURLToPath(file)).default
  providers.set(id, provider)
  return provider
}
