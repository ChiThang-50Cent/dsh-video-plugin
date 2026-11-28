#!/usr/bin/env node
/**
 * Report evaluation runs and grouped medians.
 * Usage: node scripts/eval-report.mjs [--runs-dir <dir>] [--json]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const usage = `Usage: node scripts/eval-report.mjs [--runs-dir <dir>] [--json]

Report each scored run and medians grouped by case, variant, and route.
Runs default to $VIDEO_STUDIO_EVAL_RUNS or ~/.cache/video-studio-evals.`

function parseArgs(args) {
  const options = { runsDir: process.env.VIDEO_STUDIO_EVAL_RUNS || path.join(os.homedir(), '.cache', 'video-studio-evals'), json: false }
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help') return { help: true }
    if (args[i] === '--json') options.json = true
    else if (args[i] === '--runs-dir') {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('--runs-dir requires a directory')
      options.runsDir = args[++i]
    } else throw new Error(`Unknown argument: ${args[i]}`)
  }
  return options
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return null
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function rowFor(run, score) {
  const behavior = score.behavior ?? {}
  const gates = behavior.gateRuns
  const gateRuns = gates && typeof gates === 'object'
    ? Object.values(gates).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0)
    : null
  const failures = []
  if (!score.completed) failures.push('completed')
  for (const part of ['outcome', 'integrity', 'verify', 'limits']) {
    if (score[part] && !score[part].pass) failures.push(part)
  }
  return {
    run, case: typeof score.case === 'object' ? score.case?.id : score.case,
    variant: score.variant, route: score.route, preset: score.preset,
    pass: score.pass === true, failures, stageAfter: score.outcome?.stageAfter,
    steps: behavior.steps ?? null, calls: behavior.calls ?? null,
    inlineDataProbes: behavior.inlineDataProbes ?? null, inlineProbeShare: behavior.inlineProbeShare ?? null,
    pathGuessFailures: behavior.pathGuessFailures ?? null, waitAgentPolls: behavior.waitAgentPolls ?? null, listAgentPolls: behavior.listAgentPolls ?? null,
    inlineScripts: behavior.inlineScripts ?? null, sourceReads: behavior.sourceReads ?? null,
    gateRuns, hardFailures: behavior.hardFailures ?? null, durationSec: behavior.durationSec ?? null,
  }
}

function report(runsDir) {
  let entries
  try { entries = fs.readdirSync(runsDir, { withFileTypes: true }) }
  catch (error) { if (error.code === 'ENOENT') return { runs: [], groups: [] }; throw error }
  const runs = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue
    const file = path.join(runsDir, entry.name, 'score.json')
    let text
    try { text = fs.readFileSync(file, 'utf8') }
    catch (error) { if (error.code === 'ENOENT') continue; throw error }
    let score
    try { score = JSON.parse(text) }
    catch (error) { throw new Error(`${file}: ${error.message}`) }
    runs.push(rowFor(entry.name, score))
  }
  const grouped = new Map()
  for (const row of runs) {
    const key = JSON.stringify([row.case ?? null, row.variant ?? null, row.route ?? null])
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(row)
  }
  const groups = [...grouped.values()].map((rows) => ({
    case: rows[0].case, variant: rows[0].variant, route: rows[0].route,
    runs: rows.length, pass: rows.filter((row) => row.pass).length,
    steps: median(rows.map((row) => row.steps)),
    inlineScripts: median(rows.map((row) => row.inlineScripts)),
    sourceReads: median(rows.map((row) => row.sourceReads)),
    gateRuns: median(rows.map((row) => row.gateRuns)),
  }))
  return { runs, groups }
}

function table(headers, rows) {
  const strings = rows.map((row) => row.map((value) => value == null || value === '' ? '-' : String(value).replace(/\s+/g, ' ')))
  const widths = headers.map((header, i) => Math.max(header.length, ...strings.map((row) => row[i].length)))
  const line = (row) => row.map((value, i) => value.padEnd(widths[i])).join('  ').trimEnd()
  return [line(headers), line(widths.map((width) => '-'.repeat(width))), ...strings.map(line)].join('\n')
}

try {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) console.log(usage)
  else {
    const result = report(options.runsDir)
    if (options.json) console.log(JSON.stringify(result, null, 2))
    else {
      console.log('Runs')
      console.log(table(['run', 'case', 'variant', 'route', 'preset', 'result', 'stageAfter', 'steps', 'calls', 'inlineScripts', 'sourceReads', 'gateRuns', 'hardFailures', 'durationSec'], result.runs.map((r) => [r.run, r.case, r.variant, r.route, r.preset, r.pass ? 'PASS' : `FAIL${r.failures.length ? ` (${r.failures.join(',')})` : ''}`, r.stageAfter, r.steps, r.calls, r.inlineScripts, r.sourceReads, r.gateRuns, r.hardFailures, r.durationSec])))
      console.log('\nMedians by case, variant, route')
      console.log(table(['case', 'variant', 'route', 'runs', 'pass', 'steps', 'inlineScripts', 'sourceReads', 'gateRuns'], result.groups.map((g) => [g.case, g.variant, g.route, g.runs, g.pass, g.steps, g.inlineScripts, g.sourceReads, g.gateRuns])))
    }
  }
} catch (error) {
  console.error(`eval-report: ${error.message}`)
  process.exitCode = 1
}
