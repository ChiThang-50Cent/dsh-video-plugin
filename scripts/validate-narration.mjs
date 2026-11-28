#!/usr/bin/env node
/**
 * Deterministic G0 gate for a video episode's narration.
 *
 * Two gates exist and mean different things:
 *
 *   --integrity   Mechanical integrity: schemas, hashes, references, required
 *                 fields, claim structure/locations, through-line coverage,
 *                 review evidence locations and exact TTS segment coverage.
 *   --editorial   Content/editorial trust: the review is evidence-based, cites
 *                 the whole script, resolves its findings, covers high-risk
 *                 claims, and addresses high-confidence editorial issues.
 *   --gate        Both (default). A PASS requires both.
 *
 * Neither deterministic mode proves that a factual or mathematical statement is
 * true. `narration-review.json` records the semantic review and its evidence;
 * high-risk work must use an independent reviewer.
 *
 * Usage:
 *   node scripts/validate-narration.mjs <episode-dir> [--integrity|--editorial|--gate]
 *        [--segments <file>] [--require-segments] [--json]
 *
 * Exit codes: 0 pass, 1 gate/content failure, 2 usage or unreadable input.
 */
import path from 'node:path'
import { checkpointState } from './lib/findings.mjs'
import { waived } from './lib/issues.mjs'
import { pathToFileURL } from 'node:url'
import {
  CRITERIA,
  NARRATED_MODES,
  normalizeText,
  sha256File,
} from './lib/narration-model.mjs'
import {
  loadNarrationEpisode,
  validateNarrationIntegrity,
  validateThroughlineMap,
} from './lib/narration-integrity.mjs'
import { validateNarrationEditorial } from './lib/narration-editorial.mjs'
import { resolveProductionMode } from './lib/episode-artifacts.mjs'
import { spokenLengthBudget } from './lib/duration.mjs'
export { CRITERIA, sha256File }
export { loadNarrationEpisode, validateNarrationIntegrity, validateNarrationEditorial }

/** @param {string} text */
export function normalizeSpoken(text) {
  return normalizeText(text)
}

function dedupe(list) {
  return [...new Set(list)]
}

function diagnostic(message, episode) {
  const mapCode = /^\[(map\.[a-z-]+)\]\s+([^:]+): expected ([\s\S]*)$/.exec(message)
  const mapFixes = {
    'map.missing': 'create throughline-map.json using the v2 schema in references/script-review.md',
    'map.schema-version': 'migrate the map to schemaVersion 2; see references/script-review.md#through-line-map-schema-v2',
    'map.required': 'fill the named field with specific non-placeholder text',
    'map.tension': 'add tension{intuitiveAnswer,whyInsufficient,turnExcerpt}; see references/script-review.md#through-line-map-schema-v2',
    'map.cut': 'add cut as an array of {material,reason}, even if empty',
    'map.sections': 'add the ordered spoken sections to the map',
    'map.section-id': 'give each entry a unique spoken sectionId',
    'map.role': 'choose a documented role for the section',
    'map.chain': 'point answers to central or the preceding raises.id',
    'map.hook': 'move the answer out of the hook and set answers to its opening question',
    'map.raises': 'supply a nonempty, unique question id and question',
    'map.bridge': 'copy the first spoken sentence into bridgeExcerpt',
    'map.key': 'mark exactly one section as key',
    'map.aside-count': 'remove or integrate extra asides into the causal chain',
    'map.aside-duration': 'shorten or cut the aside',
    'map.post-key-tail': 'move or cut the listed post-key sections, or mark a genuine payoff as payoff',
    'map.strand-share': 'the series style needs more of this strand (see its notes.md and structure.json): write sections of that strand, tag them strand in throughline-map.json, and weave them between the other sections; run validate-narration --map for the measured share',
    'map.strand-gap': 'the series style needs this strand at regular intervals: split the long untagged run with a tagged section of that strand; run validate-narration --map for the measured gap',
    'map.turn': 'copy the turn sentence from the preamble or first section',
    'map.coverage': 'map each spoken section once in narration order',
  }
  if (mapCode) return { code: mapCode[1], location: mapCode[2], expected: mapCode[3], fix: mapFixes[mapCode[1]] ?? 'correct the named map field', message }
  const rules = [
    [/claim/i, 'narration.claim', 'claim-check.json'],
    [/throughline|through.line/i, 'narration.map', 'throughline-map.json'],
    [/segment|pronunciation/i, 'narration.segment', 'audio/segments.json'],
    [/review|criterion|finding|bridge|listener load|evidence/i, 'narration.review', 'narration-review.json'],
    [/production|mode/i, 'narration.production', 'production.json'],
  ]
  const rule = rules.find(([pattern]) => pattern.test(message))
  // Review evidence is recorded through narration-review.mjs; a hand-edited review file is never the fix.
  const fix = /not cited by accuracy evidence/.test(message)
    ? 'after checking the claim, run narration-review.mjs <episode> cite --criterion accuracy --section <id> --excerpt <text> --claim <id>'
    : rule?.[1] === 'narration.review'
      ? 'record it with narration-review.mjs <episode> <command> (run it with --help for the commands); never edit narration-review.json by hand or read plugin source'
      : `correct ${rule?.[2] ?? 'narration.md'} to satisfy the stated requirement`
  return { code: rule?.[1] ?? 'narration.prose', location: rule?.[2] ?? 'narration.md', expected: message, fix, message }
}

/**
 * Validate one episode's narration gate.
 * @param {string} episodeDir
 * @param {{
 *   segments?: string,
 *   requireSegments?: boolean,
 *   mode?: 'gate'|'integrity'|'editorial'
 * }} [options]
 */
export function validateNarration(episodeDir, options = {}) {
  const mode = options.mode ?? 'gate'
  if (!['gate', 'integrity', 'editorial', 'map'].includes(mode)) {
    throw new Error(`unknown narration gate mode: ${mode}`)
  }
  const context = loadNarrationEpisode(episodeDir)
  if (mode === 'map') {
    const result = validateThroughlineMap(context)
    const lengthBudget = spokenLengthBudget(context.root)
    return { ...result, data: { ...result.data, lengthBudget }, diagnostics: result.errors.map((error) => diagnostic(error, context.root)) }
  }
  checkpointState(context.root, 'script')
  const reviewWaived = waived(context.root, 'checkpoint', 'script') || waived(context.root, 'studio_dispatch', 'script:g0')
  context.mode = resolveProductionMode(context.root, options.productionMode).mode
  const integrity = mode === 'editorial'
    ? undefined
    : validateNarrationIntegrity(context, { segments: options.segments, requireSegments: options.requireSegments, reviewWaived })
  const editorial = mode === 'integrity' || reviewWaived
    ? undefined
    : validateNarrationEditorial(context, { segments: options.segments, requireSegments: options.requireSegments })

  const errors = dedupe([...(integrity?.errors ?? []), ...(editorial?.errors ?? [])])
  const warnings = dedupe([...(reviewWaived ? ['Narration review waived by a known issue in qa/issues.json'] : []),...(integrity?.warnings ?? []), ...(editorial?.warnings ?? [])])
  const integrityData = integrity?.data ?? {}
  const data = {
    episodeDir: context.root,
    mode: context.mode,
    narrationFile: integrityData.narrationFile ?? (context.narrationExists ? path.relative(context.root, context.narrationPath) : context.narrationName),
    sha256: context.sha256,
    spokenChars: integrityData.spokenChars,
    spokenWords: integrityData.spokenWords,
    sections: integrityData.sections,
    reviewStatus: context.review?.status,
    reviewSchemaVersion: context.review?.schemaVersion,
    claimStatus: context.claims?.status,
    claimCount: integrityData.claimCount,
    segments: integrityData.segments,
    integrity: integrity === undefined ? undefined : { ok: integrity.ok, errors: integrity.errors, warnings: integrity.warnings, data: integrity.data },
    editorial: editorial === undefined ? undefined : { ok: editorial.ok, errors: editorial.errors, warnings: editorial.warnings, data: editorial.data },
    gate: mode,
    caveat: 'Deterministic checks enforce structure, identity and evidence presence. They do not prove prose quality or mathematical truth.',
  }
  return {
    ok: (integrity?.ok ?? true) && (editorial?.ok ?? true),
    errors,
    diagnostics: errors.map((error) => diagnostic(error, context.root)),
    warnings,
    data,
  }
}

function parseArgs(argv) {
  const args = { json: false, segments: undefined, requireSegments: false, episode: undefined, mode: 'gate' }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--json') args.json = true
    else if (value === '--require-segments') args.requireSegments = true
    else if (value === '--integrity') args.mode = 'integrity'
    else if (value === '--map') args.mode = 'map'
    else if (value === '--editorial') args.mode = 'editorial'
    else if (value === '--gate') args.mode = 'gate'
    else if (value === '--segments') {
      index += 1
      if (argv[index] === undefined) throw new Error('--segments needs a file path')
      args.segments = argv[index]
    } else if (value.startsWith('--')) throw new Error(`unknown option: ${value}`)
    else if (args.episode === undefined) args.episode = value
    else throw new Error(`unexpected argument: ${value}`)
  }
  if (args.episode === undefined) throw new Error('missing episode directory')
  return args
}

function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`Usage: node scripts/validate-narration.mjs <episode-dir> [--gate|--integrity|--editorial] [--segments <file>] [--require-segments] [--json]\n${error.message}`)
    process.exitCode = 2
    return
  }
  let result
  try {
    result = validateNarration(args.episode, { segments: args.segments, requireSegments: args.requireSegments, mode: args.mode })
  } catch (error) {
    console.error(`validate-narration: ${error.message}`)
    process.exitCode = 2
    return
  }
  if (args.json) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    const { data } = result
    console.log(`Narration gate (${args.mode}): ${data.episodeDir ?? args.episode}`)
    if (data.mode !== undefined) console.log(`  production mode: ${data.mode}${NARRATED_MODES.has(data.mode) ? '' : ' (no narration gate)'}`)
    if (data.spokenChars !== undefined) console.log(`  narration: ${data.spokenChars} spoken characters, ${data.sections ?? 0} section(s), sha256 ${data.sha256 ?? 'unknown'}`)
    if (data.lengthBudget?.words) console.log(`  estimated spoken length: ${Math.round(data.lengthBudget.estimateSec)}s${data.lengthBudget.targetSec === null ? '' : ` / ${data.lengthBudget.targetSec}s target`} (${data.lengthBudget.paceSource})`)
    console.log(`  review: ${data.reviewStatus ?? 'missing'} (schema ${data.reviewSchemaVersion ?? 'missing'})`)
    console.log(`  claims: ${data.claimStatus ?? 'missing'} (${data.claimCount ?? 0})`)
    console.log(`  segments: ${data.segments === undefined ? 'not checked' : `${data.segments.count} in ${data.segments.path}, ${data.segments.overrides} override(s)`}`)
    if (data.integrity !== undefined) console.log(`  mechanical integrity: ${data.integrity.ok ? 'PASS' : 'FAIL'}`)
    if (data.editorial !== undefined) console.log(`  editorial evidence: ${data.editorial.ok ? 'PASS' : 'FAIL'}`)
    for (const warning of result.warnings) console.log(`WARN: ${warning}`)
    for (const item of result.diagnostics) console.log(`ERROR [${item.code}] ${item.location}: expected ${item.expected}; fix: ${item.fix}`)
    if (result.errors.length) console.log(`Recheck: node scripts/validate-narration.mjs "${data.episodeDir ?? args.episode}" --${args.mode}`)
    console.log(`RESULT: ${result.ok ? 'PASS' : 'FAIL'}`)
    if (data.caveat !== undefined) console.log(`NOTE: ${data.caveat}`)
  }
  process.exitCode = result.ok ? 0 : 1
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) main()
