import fs from 'node:fs'
import path from 'node:path'
import { loadLanguagePack, episodeLanguage } from './language.mjs'

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/**
 * Episode fields that override a series choice in project.json without the user asking.
 * `production.seriesOverrides[field]` must quote the user's words, and the quote must appear in request.md.
 * The tempo belongs to the series voice package, so any episode tempo other than that package's is an override.
 */
export function unrequestedOverrides(root, production) {
  const project = readJson(path.resolve(root, '..', '..', 'project.json'))
  if (!project) return []
  const request = (() => { try { return fs.readFileSync(path.join(root, 'request.md'), 'utf8').normalize('NFC') } catch { return '' } })()
  const dataRoot = path.resolve(root, '..', '..', '..', '..')
  const packageTempo = project.voicePackage ? readJson(path.join(dataRoot, 'library', 'voices', project.voicePackage, 'voice.json'))?.tempo : undefined
  const series = { visualStyle: project.visualStyle, voicePackage: project.voicePackage, tempo: packageTempo, pacing: project.pacing }
  const quoted = (field) => {
    const quote = production.seriesOverrides?.[field]
    return typeof quote === 'string' && quote.trim().length >= 3 && loadLanguagePack(episodeLanguage(root)).settingTopics[field].test(quote) && request.includes(quote.trim().normalize('NFC'))
  }
  return Object.entries(series)
    .filter(([field, value]) => value !== undefined && production[field] !== undefined && !same(production[field], value) && !quoted(field))
    .map(([field, value]) => ({ field, episode: production[field], series: value }))
}
