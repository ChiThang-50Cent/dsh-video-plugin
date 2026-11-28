#!/usr/bin/env node
/**
 * Start a G0 narration review and show what it still has to cover.
 *
 * With no narration-review.json, writes one that is structurally valid, bound
 * to the current narration hash and not passing: status "blocked", every
 * criterion "needs-work", no evidence. A named reviewer starting on a review
 * that has not passed and is bound to another script or reviewer (the
 * new-episode scaffold, or the author binding revise-narration.mjs leaves)
 * restarts it the same way, keeping evidence carried from unchanged sections.
 * Otherwise it writes nothing and reports coverage. It never records a
 * verdict or evidence; those are the reviewer's, and validate-narration.mjs
 * judges them.
 *
 * Usage:
 *   node scripts/narration-review.mjs <episode-dir> [--reviewer <id>] [--kind <kind>] [--method <method>] [--reset] [--json]
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CRITERIA, claimRisk, isPlainObject, lower } from './lib/narration-model.mjs'
import { REVIEWER_KINDS, REVIEWER_METHODS, loadNarrationEpisode } from './lib/narration-integrity.mjs'
import { citedSectionIds, validateNarrationEditorial } from './lib/narration-editorial.mjs'
import { spokenView } from './lib/spoken-view.mjs'
import { listenerLoad, loadListenerOptions } from './lib/editorial-heuristics.mjs'
import { checkpointState } from './lib/findings.mjs'

const usage = `Usage: node scripts/narration-review.mjs <episode-dir> [--reviewer <id> --kind <kind> --method <method>] [--reset] [--json]
  bind-map | bind-claims  (after rechecking the map or completing the claim audit)
  cite --criterion <key> --section <id> --excerpt <text> [--note <text>] [--claim <id>]
  finding add --criterion <key> --section <id> --excerpt <text> --severity <level> --problem <text> --evidence <text> --fix <text>
  finding resolve --id <id> --resolution <text>
  bridge --id <id> --grade pass|weak [--suggestion <text>]
  load --code <code> --paragraph <n> --status resolved|accepted --reason <text>
  criterion --name <key> --status pass|needs-work|block [--note <text>]
  central --section <id> --excerpt <text> --example <text>
  cold-open --checked
  verdict --status pass|blocked`

function parseArgs(argv) {
  const args = { episode: undefined, reviewer: undefined, kind: undefined, method: undefined, reset: false, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--reset') args.reset = true
    else if (value === '--json') args.json = true
    else if (value === '--checked') args.checked = true
    else if (['--reviewer', '--kind', '--method', '--criterion', '--section', '--excerpt', '--note', '--claim', '--id', '--severity', '--problem', '--evidence', '--fix', '--resolution', '--grade', '--suggestion', '--code', '--paragraph', '--status', '--reason', '--name', '--example'].includes(value)) {
      index += 1
      if (argv[index] === undefined || argv[index].startsWith('--')) throw new Error(`${value} needs a value`)
      args[value.slice(2)] = argv[index]
    } else if (value.startsWith('--')) throw new Error(`unknown option: ${value}`)
    else if (args.episode === undefined) args.episode = value
    else if (args.action === undefined) args.action = value
    else if (args.subaction === undefined) args.subaction = value
    else throw new Error(`unexpected argument: ${value}`)
  }
  if (args.episode === undefined) throw new Error('missing episode directory')
  if (args.kind !== undefined && !REVIEWER_KINDS.includes(args.kind)) throw new Error(`--kind must be one of ${REVIEWER_KINDS.join(', ')}`)
  if (args.method !== undefined && !REVIEWER_METHODS.includes(args.method)) throw new Error(`--method must be one of ${REVIEWER_METHODS.join(', ')}`)
  return args
}

/**
 * @param {ReturnType<typeof loadNarrationEpisode>} context
 * @param {{ reviewer: string, kind: string, method: string }} reviewer
 * @param {object} [previous] - a non-passing review whose revision history is kept.
 */
export function blankReview(context, reviewer, previous = {}) {
  return {
    schemaVersion: 2,
    narrationFile: context.narrationName,
    narrationSha256: context.sha256,
    status: 'blocked',
    reviewedAt: new Date().toISOString(),
    reviewer: { kind: reviewer.kind, id: reviewer.reviewer, method: reviewer.method, readFullScript: false },
    criteria: Object.fromEntries(CRITERIA.map((criterion) => [criterion, 'needs-work'])),
    criteriaEvidence: Object.fromEntries(CRITERIA.map((criterion) => [criterion, (previous.criteriaEvidence?.[criterion] ?? []).filter((item) => item?.carriedFrom)])),
    blockers: ['Review not completed: no criterion has cited evidence yet.'],
    actionableFindings: [],
    throughlineMap: previous.throughlineMap ?? 'throughline-map.json',
    claimCheckFile: previous.claimCheckFile ?? 'claim-check.json',
    reviewPasses: 0,
    reviewedSections: [],
    independentReview: { required: previous.independentReview?.required === true, status: previous.independentReview?.required === true ? 'missing' : 'not-required' },
    revision: Number.isInteger(previous.revision) ? previous.revision : 1,
    ...(previous.revisionReason === undefined ? {} : { revisionReason: previous.revisionReason }),
    ...(Array.isArray(previous.revisions) ? { revisions: previous.revisions } : {}),
  }
}

/**
 * What the review covers so far, in the terms the gate checks.
 * @param {ReturnType<typeof loadNarrationEpisode>} context
 * @param {object} review
 */
export function reviewCoverage(context, review) {
  const evidence = isPlainObject(review.criteriaEvidence) ? review.criteriaEvidence : {}
  const entries = (criterion) => (Array.isArray(evidence[criterion]) ? evidence[criterion] : [])
  const cited = citedSectionIds(context, review, [], [])
  const accuracyRefs = new Set(entries('accuracy').flatMap((item) => (Array.isArray(item?.claimRefs) ? item.claimRefs : [])))
  const findings = Array.isArray(review.actionableFindings) ? review.actionableFindings : []
  return {
    status: review.status ?? null,
    hashCurrent: typeof review.narrationSha256 === 'string' && review.narrationSha256.toLowerCase() === context.sha256,
    readFullScript: review.reviewer?.readFullScript === true,
    criteria: CRITERIA.map((criterion) => ({ criterion, value: review.criteria?.[criterion] ?? null, evidence: entries(criterion).length })),
    sections: context.parsed.sections.map((section) => ({
      sectionId: section.sectionId,
      heading: section.heading ?? null,
      paragraphs: section.paragraphs.map((paragraph) => paragraph.index),
      cited: cited.has(section.sectionId),
    })),
    claimsToCheck: (Array.isArray(context.claims?.claims) ? context.claims.claims : [])
      .filter((claim) => claimRisk(claim) !== 'low')
      .map((claim) => ({ id: claim.id ?? null, risk: claimRisk(claim), cited: accuracyRefs.has(claim.id) })),
    unresolvedFindings: findings
      .filter((finding) => ['block', 'needs-work', 'critical', 'major'].includes(lower(finding?.severity)) && ['open', 'escalated'].includes(lower(finding?.status)))
      .map((finding) => finding.id ?? finding.excerpt ?? 'unnamed'),
    blockers: Array.isArray(review.blockers) ? review.blockers.length : 0,
    bridges: spokenView(context.narrationRaw, context.throughline).bridges.map((bridge) => ({ ...bridge, grade: review.bridgeGrades?.find((item) => item.id === bridge.id) ?? null })),
    load: listenerLoad(spokenView(context.narrationRaw, context.throughline).paragraphs, loadListenerOptions(context.root)).filter((item) => item.severity === 'warn').map((item) => ({ ...item, decision: review.loadDecisions?.find((entry) => entry.code === item.code && entry.paragraph === item.paragraph) ?? null })),
  }
}

function report(coverage) {
  const lines = []
  const range = (numbers) => (numbers.length === 0 ? 'no spoken paragraphs' : numbers.length === 1 ? `paragraph ${numbers[0]}` : `paragraphs ${numbers[0]}-${numbers.at(-1)}`)
  lines.push(`  status ${coverage.status}; narration hash ${coverage.hashCurrent ? 'current' : 'DOES NOT MATCH narration.md (use revise-narration.mjs)'}; reviewer.readFullScript ${coverage.readFullScript}`)
  lines.push('Criteria (each needs "pass" and at least one evidence entry):')
  for (const item of coverage.criteria) lines.push(`  ${item.criterion}: ${item.value ?? 'missing'}, ${item.evidence} evidence`)
  lines.push('Sections (each must be cited by at least one criteriaEvidence entry of any criterion; reviewedSections does not count):')
  for (const section of coverage.sections) lines.push(`  ${section.cited ? 'cited    ' : 'NOT CITED'} ${section.sectionId}${section.heading ? ` "${section.heading}"` : ''} (${range(section.paragraphs)})`)
  lines.push('Bridges (grade each pass or weak; weak needs a suggested sentence):')
  for (const item of coverage.bridges) lines.push(`  ${item.id}: ${item.grade?.grade ?? 'UNGRADED'} | ${item.before} → ${item.after}`)
  lines.push('Listener load warnings (resolve or accept with reason):')
  for (const item of coverage.load) lines.push(`  ${item.code} ¶${item.paragraph}: ${item.decision?.status ?? 'UNADDRESSED'} ${item.message}`)
  if (coverage.claimsToCheck.length > 0) {
    lines.push('Claims to check (every claim above low risk; each id must be in claimRefs of a criteriaEvidence.accuracy entry, after you re-derive or source it yourself):')
    for (const claim of coverage.claimsToCheck) lines.push(`  ${claim.cited ? 'cited    ' : 'NOT CITED'} ${claim.id} (${claim.risk})`)
  }
  if (coverage.unresolvedFindings.length > 0) lines.push(`Open critical/major findings: ${coverage.unresolvedFindings.join(', ')}`)
  if (coverage.blockers > 0) lines.push(`Blockers listed: ${coverage.blockers} (scaffold or revision notes; verdict --status pass clears them)`)
  lines.push('Record everything with the commands below; never edit narration-review.json by hand or read plugin source:')
  lines.push(usage.split('\n').slice(1).map((line) => `  ${line.trim()}`).join('\n'))
  lines.push('Carried evidence for unchanged sections is kept; score changed sections and read the whole script once for continuity.')
  lines.push('verdict --status pass|blocked records that you read the full script; a pass runs the editorial gate and prints anything still missing.')
  return lines.join('\n')
}

export function narrationReview(options) {
  const context = loadNarrationEpisode(options.episode)
  if (!context.narrationExists || context.parsed === undefined) throw new Error(`${context.narrationName} is missing or unreadable; a review needs the script`)
  if (context.errors.length > 0) throw new Error(context.errors[0])
  if (options.action === 'bind-map' || options.action === 'bind-claims') {
    const map = options.action === 'bind-map'
    const document = map ? context.throughline : context.claims
    const target = map ? context.throughlinePath : context.claimPath
    if (!isPlainObject(document) || !target) throw new Error(`${map ? 'throughline map' : 'claim-check'} is missing or invalid`)
    if (!map && lower(document.status) !== 'pass') throw new Error('claim-check status must be PASS after completing the audit')
    document.narrationSha256 = context.sha256
    delete document.stale
    delete document.staleAt
    delete document.staleReason
    fs.writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`)
    return { file: target, action: 'bound to current narration', coverage: reviewCoverage(context, context.review ?? {}) }
  }
  if (options.action) {
    const review = context.review
    if (!review) throw new Error('start a review before recording evidence')
    if (review.narrationSha256 !== context.sha256) throw new Error('review hash is stale; use revise-narration.mjs')
    if (options.action === 'cite' || (options.action === 'finding' && options.subaction === 'add')) {
      if (!CRITERIA.includes(options.criterion)) throw new Error('--criterion must name a review criterion')
      const paragraph = context.parsed.paragraphs.find((item) => item.sectionId === options.section && options.excerpt && item.text.includes(options.excerpt))
      if (!paragraph) throw new Error('--excerpt must occur in the spoken text of --section')
      if (options.action === 'cite') {
        review.criteriaEvidence[options.criterion].push({ sectionRef: options.section, paragraph: paragraph.index, excerpt: options.excerpt, note: options.note ?? 'Reviewer cited this spoken excerpt.', ...(options.claim ? { claimRefs: [options.claim] } : {}) })
      } else {
        for (const key of ['severity', 'problem', 'evidence', 'fix']) if (!options[key]?.trim()) throw new Error(`finding add needs --${key}`)
        const severity = ({ block: 'critical', 'needs-work': 'major', note: 'minor' })[options.severity] ?? options.severity
        if (!['critical', 'major', 'minor'].includes(severity)) throw new Error('--severity must be critical, major or minor')
        const id = options.id ?? `F${String(review.actionableFindings.length + 1).padStart(2, '0')}`
        if (review.actionableFindings.some((item) => item.id === id)) throw new Error(`finding ${id} already exists`)
        review.actionableFindings.push({ id, criterion: options.criterion, severity, status: 'open', evidence: options.evidence, impact: options.problem, fix: options.fix })
      }
    } else if (options.action === 'finding' && options.subaction === 'resolve') {
      const finding = review.actionableFindings.find((item) => item.id === options.id)
      if (!finding || !options.resolution?.trim()) throw new Error('finding resolve needs an existing --id and --resolution')
      finding.status = 'fixed'
      finding.response = { action: 'fixed', reason: options.resolution, at: new Date().toISOString() }
    } else if (options.action === 'bridge') {
      if (!spokenView(context.narrationRaw, context.throughline).bridges.some((item) => item.id === options.id)) throw new Error('--id must name a bridge in the current spoken view')
      if (!['pass', 'weak'].includes(options.grade)) throw new Error('--grade must be pass or weak')
      if (options.grade === 'weak' && !options.suggestion?.trim()) throw new Error('a weak bridge needs --suggestion')
      review.bridgeGrades ??= []
      review.bridgeGrades = review.bridgeGrades.filter((item) => item.id !== options.id)
      review.bridgeGrades.push({ id: options.id, grade: options.grade, ...(options.suggestion ? { suggestion: options.suggestion } : {}), reviewer: review.reviewer.id, at: new Date().toISOString() })
    } else if (options.action === 'load') {
      const paragraph = Number(options.paragraph)
      const warnings = listenerLoad(spokenView(context.narrationRaw, context.throughline).paragraphs, loadListenerOptions(context.root)).filter((item) => item.severity === 'warn')
      if (!Number.isInteger(paragraph) || !warnings.some((item) => item.code === options.code && item.paragraph === paragraph)) throw new Error('--code and --paragraph must identify a current listener-load warning')
      if (!['resolved', 'accepted'].includes(options.status) || !options.reason?.trim()) throw new Error('load needs --status resolved|accepted and --reason')
      review.loadDecisions ??= []
      review.loadDecisions = review.loadDecisions.filter((item) => item.code !== options.code || item.paragraph !== paragraph)
      review.loadDecisions.push({ code: options.code, paragraph, status: options.status, reason: options.reason, reviewer: review.reviewer.id, at: new Date().toISOString() })
    } else if (options.action === 'criterion') {
      if (!CRITERIA.includes(options.name) || !['pass', 'needs-work', 'block'].includes(options.status)) throw new Error('criterion needs --name <criterion> and --status pass|needs-work|block')
      review.criteria[options.name] = options.status
      if (options.note) {
        review.criteriaNotes ??= {}
        review.criteriaNotes[options.name] = { note: options.note, reviewer: review.reviewer.id, at: new Date().toISOString() }
      }
    } else if (options.action === 'central') {
      const section = context.parsed.sections.find((item) => item.sectionId === options.section)
      if (!options.excerpt?.trim() || !options.example?.trim() || !section?.paragraphs.some((item) => item.text.includes(options.excerpt))) throw new Error('central needs --section, an excerpt from its spoken text, and --example')
      review.centralAnswerEvidence = { sectionRef: options.section, excerpt: options.excerpt, example: options.example }
    } else if (options.action === 'cold-open') {
      if (!options.checked) throw new Error('cold-open requires --checked after checking every cold-open number')
      review.coldOpenNumbersChecked = true
    } else if (options.action === 'verdict') {
      const checkpoint = checkpointState(context.root, 'script')
      // Findings recorded during the review make G0 count as current before its verdict; only a second verdict is refused.
      if (checkpoint.round === 2 && review.reviewer?.readFullScript && checkpoint.reviewers.find(item => item.gate === 'g0')?.state === 'current') throw new Error('checkpoint review limit reached')
      if (!['pass', 'blocked'].includes(options.status)) throw new Error('verdict requires --status pass|blocked')
      review.status = options.status
      review.reviewer.readFullScript = true
      if (options.status === 'pass') {
        // Every listed blocker is a scaffold or revision note; the reviewer's own issues are findings.
        review.blockers = []
        const result = validateNarrationEditorial({ ...context, review })
        if (!result.ok) throw new Error(`cannot record pass:\n${result.errors.join('\n')}`)
      }
    } else throw new Error('unknown review command')
    review.reviewedAt = new Date().toISOString()
    if (options.action === 'verdict') checkpointState(context.root, 'script')
    fs.writeFileSync(context.reviewPath, `${JSON.stringify(review, null, 2)}\n`)
    if (options.action === 'verdict') checkpointState(context.root, 'script')
    return { file: context.reviewPath, action: 'updated', coverage: reviewCoverage(context, review) }
  }
  let review = context.review
  let action = 'unchanged'
  const boundToCaller = review !== undefined && review.narrationSha256 === context.sha256
    && review.reviewer?.id === options.reviewer && review.reviewer?.kind === options.kind && review.reviewer?.method === options.method
  const rebind = options.reviewer !== undefined && review !== undefined && !boundToCaller && lower(review.status) !== 'pass'
  if (review === undefined || options.reset || rebind) {
    // Who reviews and how they relate to the author is an attestation, so it is never filled in by default.
    if (options.reviewer === undefined || options.kind === undefined || options.method === undefined) {
      throw new Error(`starting a review needs --reviewer <id>, --kind (${REVIEWER_KINDS.join('|')}) and --method (${REVIEWER_METHODS.join('|')}); state who is reviewing and how they relate to the author`)
    }
    if (review !== undefined && lower(review.status) === 'pass') throw new Error('narration-review.json is a passing review; --reset only restarts a review that has not passed')
    review = blankReview(context, options, review)
    fs.writeFileSync(context.reviewPath, `${JSON.stringify(review, null, 2)}\n`)
    action = context.review === undefined ? 'created' : 'reset'
  }
  return { file: context.reviewPath, action, coverage: reviewCoverage(context, review) }
}

function main(argv) {
  if (argv.includes('--help')) { console.log(usage); return }
  const args = parseArgs(argv)
  const result = narrationReview(args)
  if (args.json) console.log(JSON.stringify(result, null, 2))
  else console.log(`${path.relative(process.cwd(), result.file) || result.file}: ${result.action}\n${report(result.coverage)}`)
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { main(process.argv.slice(2)) } catch (error) { console.error(`narration-review: ${error.message}\n${usage}`); process.exitCode = 1 }
}
