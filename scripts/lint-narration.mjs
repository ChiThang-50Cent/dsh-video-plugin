#!/usr/bin/env node
/**
 * Lightweight narration Markdown/style lint, separate from G0.
 *
 * It is safe (and cheap) to run while drafting: it reports concrete style
 * problems but never issues a production PASS and never claims the content is
 * correct. G0 remains the evidence-based review.
 *
 * Usage: node scripts/lint-narration.mjs <episode-dir|narration.md> [--json] [--strict]
 * Exit: 0 no errors (warnings allowed), 1 errors (or warnings with --strict), 2 usage.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseNarration, splitSentences } from './lib/narration-model.mjs'
import { runEditorialHeuristics, listenerLoad, loadListenerOptions } from './lib/editorial-heuristics.mjs'
import { spokenView } from './lib/spoken-view.mjs'
import { ambiguousSpeech } from './lib/speech-text.mjs'
import { spokenLengthBudget } from './lib/duration.mjs'
import { loadLanguagePack, episodeLanguage } from './lib/language.mjs'
import { styleConfigs, projectContext } from './lib/style-packages.mjs'

const ABBREVIATION = /\b[A-Z]{2,}\b/g

function checkRule(rule, file) {
  if (typeof rule?.id !== 'string' || typeof rule.pattern !== 'string' || typeof rule.message !== 'string') throw new Error(`${file}: each rule needs id, pattern and message`)
  if (rule.severity !== undefined && !['error', 'warning'].includes(rule.severity)) throw new Error(`${file}: rule ${rule.id} severity must be error or warning`)
  if (rule.maxPer1000 !== undefined && (rule.severity !== 'warning' || typeof rule.maxPer1000 !== 'number' || rule.maxPer1000 < 0)) throw new Error(`${file}: rule ${rule.id} maxPer1000 needs severity warning and a number of at least 0`)
  return rule
}

export function narrationStyleRules(root) {
  const pack = loadLanguagePack(episodeLanguage(root))
  const defaults = [...pack.lint.rules, ...(projectContext(root).project.styleRefs ?? []).flatMap(id => pack.lint.styleRules?.[id] ?? [])]
  const rules = new Map(defaults.map(rule => [rule.id, rule]))
  for (const { file, config } of styleConfigs(root, 'lint.json')) {
    if (config.rules !== undefined && !Array.isArray(config.rules)) throw new Error(file + ': rules must be an array')
    for (const rule of config.rules ?? []) rules.set(rule.id, checkRule(rule, file))
  }
  return [...rules.values()]
}

export function houseStyleErrors(parsed, rules = []) {
  return rules.filter((rule) => rule.severity !== 'warning').flatMap((rule) => {
    const pattern = new RegExp(rule.pattern, 'iu')
    return parsed.paragraphs.filter((paragraph) => pattern.test(paragraph.text))
      .map((paragraph) => `paragraph ${paragraph.index}: ${rule.id}: ${rule.message}`)
  })
}

/** Warning rules: with maxPer1000 they fire on density across the script (never on a single hit), otherwise once per matching paragraph. */
export function styleWarnings(parsed, rules = []) {
  const words = parsed.normalizedSpoken.split(/\s+/u).filter(Boolean).length
  return rules.filter((rule) => rule.severity === 'warning').flatMap((rule) => {
    const hits = parsed.paragraphs.flatMap((paragraph) => [...paragraph.text.matchAll(new RegExp(rule.pattern, 'giu'))].map((match) => ({ paragraph: paragraph.index, text: match[0] })))
    if (rule.maxPer1000 === undefined) return [...new Set(hits.map((hit) => hit.paragraph))].map((index) => `paragraph ${index}: ${rule.id}: ${rule.message}`)
    const density = words ? hits.length * 1000 / words : 0
    if (hits.length < 2 || density <= rule.maxPer1000) return []
    const where = hits.slice(0, 4).map((hit) => `paragraph ${hit.paragraph} "${hit.text}"`).join(', ')
    return [`${rule.id}: ${hits.length} times, ${density.toFixed(1)} per 1000 words (limit ${rule.maxPer1000}); ${rule.message} Seen at ${where}${hits.length > 4 ? ', …' : ''}`]
  })
}

export function lintParsed(parsed, options = {}) {
  const errors = []
  const warnings = []
  const pack = loadLanguagePack(options.language ?? options.load?.language)
  const { filler: FILLER, visualDeixis: VISUAL_DEIXIS } = pack.lint
  errors.push(...houseStyleErrors(parsed, options.rules ?? pack.lint.rules))
  warnings.push(...styleWarnings(parsed, options.rules))
  const stats = {
    spokenChars: parsed.normalizedSpoken.length,
    words: parsed.normalizedSpoken.split(/\s+/u).filter(Boolean).length,
    paragraphs: parsed.paragraphs.length,
    sections: parsed.sections.length,
    sentences: parsed.sentences.length,
    displayBlocks: parsed.displayBlocks.length,
  }
  if (stats.words === 0) errors.push('no spoken prose; headings, notes and fenced blocks are not spoken')
  if (/\\[A-Za-z]+|\$\$[^$]+\$\$/.test(parsed.normalizedSpoken)) errors.push('raw LaTeX or display math appears in spoken prose; move it to a fenced block and write the spoken form')
  if (stats.sections === 1 && parsed.sections[0]?.heading === null) warnings.push('narration has no section headings; a through-line may still work, but the map cannot show section structure')
  let previousLevel = 0
  for (const section of parsed.sections) {
    if (section.heading === null) continue
    const levelMatch = /^#{1,6}/.exec(parsed.source.split('\n')[section.startLine - 1] ?? '')
    const level = levelMatch === null ? 1 : levelMatch[0].length
    if (previousLevel > 0 && level > previousLevel + 1) warnings.push(`heading level jumps from ${previousLevel} to ${level} before "${section.heading}"`)
    previousLevel = level
  }
  for (const paragraph of parsed.paragraphs) {
    const words = paragraph.normalized.split(/\s+/u).filter(Boolean)
    if (words.length > 140) errors.push(`paragraph ${paragraph.index} has ${words.length} words; split it for listening`)
    else if (words.length > 90) warnings.push(`paragraph ${paragraph.index} has ${words.length} words; consider splitting`)
    for (const sentence of splitSentences(paragraph.text)) {
      const sentenceWords = sentence.split(/\s+/u).filter(Boolean).length
      if (sentenceWords > 55) warnings.push(`paragraph ${paragraph.index} has a ${sentenceWords}-word sentence; check it aloud`)
      const items = new Set()
      for (const part of sentence.split(/[,:;]/u)) {
        const item = part.normalize('NFC').toLowerCase().replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '').replace(/\s+/gu, ' ')
        const count = item ? item.split(' ').length : 0
        if (count >= 2 && count <= 4 && items.has(item)) {
          warnings.push(`paragraph ${paragraph.index}: TTS engines may loop on repeated list items; rephrase so items differ`)
          break
        }
        items.add(item)
      }
    }
    FILLER.lastIndex = 0
    if (FILLER.test(paragraph.text)) warnings.push(`paragraph ${paragraph.index} contains filler: "${(paragraph.text.match(FILLER) ?? [])[0]}"`)
    VISUAL_DEIXIS.lastIndex = 0
    if (VISUAL_DEIXIS.test(paragraph.text)) errors.push(`paragraph ${paragraph.index} uses visual-only deixis in spoken prose: "${(paragraph.text.match(VISUAL_DEIXIS) ?? [])[0]}"`)
    for (const match of paragraph.text.matchAll(ABBREVIATION)) {
      const token = match[0]
      if (!/^(?:OK|TV|URL|GPS|AI|PDF|MP4|USD|VND|UNESCO|ADN|DNA)$/.test(token)) warnings.push(`paragraph ${paragraph.index} contains unexpanded abbreviation "${token}"; expand it on first use`)
    }
  }
  const paragraphs = spokenView(parsed.source).paragraphs
  const load = listenerLoad(paragraphs, options.load)
  const speech = paragraphs.flatMap(p => ambiguousSpeech(p.text, pack.id).map(item => ({ ...item, paragraph: p.index, sectionId: p.sectionId })))
  for (const item of load) warnings.push(`${item.code} (paragraph ${item.paragraph}): ${item.message}`)
  for (const item of speech) warnings.push(`${item.code} (paragraph ${item.paragraph}): "${item.excerpt}" — suggested spoken form: ${item.suggestion}`)
  const heuristic = runEditorialHeuristics(parsed, { centralQuestion: options.centralQuestion, language: pack.id })
  for (const item of heuristic.findings) {
    const message = `${item.code} (paragraph ${item.paragraph}): ${item.problem}`
    if (item.severity === 'block') warnings.push(message)
    else warnings.push(message)
  }
  return { errors, warnings, stats, load, speech, heuristic: heuristic.findings.map((item) => ({ code: item.code, severity: item.severity, paragraph: item.paragraph, excerpt: item.excerpt })) }
}

function parseArgs(argv) {
  const args = { json: false, strict: false, centralQuestion: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--json') args.json = true
    else if (value === '--strict') args.strict = true
    else if (value === '--central-question') {
      index += 1
      if (argv[index] === undefined) throw new Error('--central-question needs text')
      args.centralQuestion = argv[index]
    } else if (value.startsWith('--')) throw new Error(`unknown option: ${value}`)
    else if (args.target === undefined) args.target = value
    else throw new Error(`unexpected argument: ${value}`)
  }
  if (args.target === undefined) throw new Error('missing episode directory or narration file')
  return args
}

function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`Usage: node scripts/lint-narration.mjs <episode-dir|narration.md> [--json] [--strict]\n${error.message}`)
    process.exitCode = 2
    return
  }
  let file
  try {
    file = args.target
    if (existsSync(file) && !file.endsWith('.md')) file = path.join(path.resolve(file), 'narration.md')
    if (!existsSync(file)) throw new Error(`narration not found: ${file}`)
    const parsed = parseNarration(readFileSync(file, 'utf8'))
    const lengthBudget = spokenLengthBudget(path.dirname(path.resolve(file)), parsed.source)
    const result = lintParsed(parsed, { centralQuestion: args.centralQuestion, rules: narrationStyleRules(path.dirname(path.resolve(file))), load: loadListenerOptions(path.dirname(path.resolve(file))) })
    result.lengthBudget = lengthBudget
    if (lengthBudget.severity === 'error') result.errors.push(lengthBudget.message)
    if (lengthBudget.severity === 'warning') result.warnings.push(lengthBudget.message)
    const ok = result.errors.length === 0 && (!args.strict || result.warnings.length === 0)
    if (args.json) {
      console.log(JSON.stringify({ ok, file, ...result, caveat: 'Style lint only; it cannot prove correctness or production completion.' }, null, 2))
    } else {
      console.log(`Narration lint: ${file}`)
      console.log(`  ${result.stats.words} words, ${result.stats.paragraphs} paragraphs, ${result.stats.sections} sections, ${result.stats.displayBlocks} display blocks`)
      if (lengthBudget.words) console.log(`  estimated spoken length: ${Math.round(lengthBudget.estimateSec)}s${lengthBudget.targetSec === null ? '' : ` / ${lengthBudget.targetSec}s target`} (${lengthBudget.paceSource})`)
      for (const warning of result.warnings) console.log(`WARN: ${warning}`)
      for (const error of result.errors) console.log(`ERROR: ${error}`)
      console.log(`RESULT: ${ok ? 'PASS' : 'FAIL'}${ok ? ' (lint only, not G0)' : ''}`)
    }
    process.exitCode = ok ? 0 : 1
  } catch (error) {
    console.error(`lint-narration: ${error.message}`)
    process.exitCode = 2
  }
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) main()
