import { loadLanguagePack, episodeLanguage } from './language.mjs'
import { styleConfigs } from './style-packages.mjs'
import { normalizeForMatch, splitSentences } from './narration-model.mjs'
import fs from 'node:fs'
import path from 'node:path'
export function loadListenerOptions(root) {
  const overrides = Object.assign({}, ...styleConfigs(root, 'lint.json').map(item => item.config.load ?? {}))
  const read = name => { const file = path.join(root, name); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {} }
  const brief = read('execution-brief.json'), map = read('throughline-map.json')
  return { language: episodeLanguage(root), audience: brief.audience ?? map.audience ?? '', overrides }
}
export function listenerLoad(paragraphs, options = {}) {
  const pack = loadLanguagePack(options.language)
  return pack.editorial.listenerLoad(paragraphs, { ...options, language: pack.id })
}
export function runEditorialHeuristics(parsed, options = {}) {
  if (parsed === undefined) return { findings: [], warnings: ['narration is unavailable; heuristics not run'] }
  const result = loadLanguagePack(options.language).editorial.run(parsed, options)
  const findings = [...detectRepetition(parsed), ...result.findings]
  findings.sort((a, b) => (a.paragraph ?? 0) - (b.paragraph ?? 0) || a.code.localeCompare(b.code))
  return { ...result, findings }
}

function sentenceEntries(parsed) {
  const entries = []
  for (const paragraph of parsed.paragraphs) {
    for (const sentence of splitSentences(paragraph.text)) {
      entries.push({ sentence, paragraph: paragraph.index, sectionId: paragraph.sectionId })
    }
  }
  return entries
}

function finding(code, category, severity, excerpt, paragraph, sectionId, problem, evidence, proposedFix, confidence = 'high') {
  return {
    code,
    category,
    severity,
    excerpt,
    paragraph,
    sectionRef: { sectionId },
    problem,
    evidence,
    proposedFix,
    confidence,
  }
}

function detectRepetition(parsed) {
  const entries = sentenceEntries(parsed)
  const byNormalized = new Map()
  for (const entry of entries) {
    const key = normalizeForMatch(entry.sentence)
      .replace(/[.!?…]+$/u, '')
      .trim()
    if (key.split(/\s+/u).length < 4) continue
    if (!byNormalized.has(key)) byNormalized.set(key, [])
    byNormalized.get(key).push(entry)
  }
  const findings = []
  for (const [key, occurrences] of byNormalized) {
    if (occurrences.length < 2) continue
    const first = occurrences[0]
    const places = occurrences.map((entry) => `paragraph ${entry.paragraph}`).join(', ')
    findings.push(finding(
      'repetition.verbatim',
      'styleAndOriginality',
      'needs-work',
      first.sentence,
      first.paragraph,
      first.sectionId,
      `The same sentence is repeated at ${places}. Repetition is only useful when it changes meaning or emphasis; here it restates an abstract conclusion.`,
      `Repeated sentence: "${key}". A listener hears this as filler rather than development, and it inflates the perceived length without adding a new step.`,
      'Keep at most one occurrence at the point where it lands; replace the others with a concrete consequence, a new example, or a transition that advances the argument.',
    ))
  }

  return findings
}
