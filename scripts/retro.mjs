#!/usr/bin/env node
/**
 * Summarize recurring studio gate failures from local session logs.
 * Usage: node scripts/retro.mjs [--sessions <dir>]... [--data-root <dir>] [--out <file>] [--json]
 */
import { episodeLanguage, loadLanguagePack } from './lib/language.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { behavior, readSessions, sessionsForCwd, toolCalls } from './lib/session-log.mjs'
import { readRuns } from './lib/runs-log.mjs'
import { episodeDataRoot } from './lib/episode-artifacts.mjs'
import { spokenView } from './lib/spoken-view.mjs'
import { resolveDataRoot } from './studio-paths.mjs'

const usage = 'Usage: node scripts/retro.mjs [<episode>] [--sessions <dir>]... [--root-session <id>] [--data-root <dir>] [--out <file>] [--json]'

// Only admit diagnostic-shaped lines, never transcripts, JSON or stack traces.
function failurePattern(line) {
  line = line.trim()
  if (!line || /^(?:NOTE|Usage|at |File |Traceback|[{}\[\]"])/i.test(line)) return null
  if (/^numbers\s+[\d.\s-]+\s*->\s*[\d.\s-]+$/.test(line)) return 'numbers: expected <value> heard <value>'
  if (/\b(?:overlap|over-shape)\s*[:|]/i.test(line) && /\boverlaps\b/i.test(line)) {
    line = line.replace(/^.*?\b(overlap|over-shape)\s*[:|]\s*/i, '$1: ')
  } else if (/^(?:seg[-_\w]*\s+)?numbers:\s*expected\s+"/i.test(line)) {
    line = line.replace(/^seg[-_\w]*\s+/i, '')
  } else if (/^ERROR:\s+\S/i.test(line)) {
    line = line.replace(/^ERROR:\s*/i, '')
  } else return null
  return line
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '<value>')
    .replace(/(?:\.?\.?\/|[\w.-]+\/)[\w./~@%+\-]+/g, '<path>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<id>')
    .replace(/\b(?:seg|scene|cue|ep)[-_]?\d+[a-z]*\b/gi, '<id>')
    .replace(/\b\d+(?:\.\d+)?%?/g, '<number>')
    .replace(/\s+/g, ' ').trim()
}

export function lessonsFromSessions(sessions) {
  const calls = toolCalls(sessions).filter(call => call.kind.startsWith('studio:'))
  const scripts = new Map()
  for (const call of calls) {
    const name = call.kind.slice('studio:'.length)
    if (!scripts.has(name)) scripts.set(name, { runs: new Map(), failures: new Map() })
    const script = scripts.get(name)
    script.runs.set(call.sessionId, (script.runs.get(call.sessionId) ?? 0) + 1)
    for (const line of (call.output ?? '').split('\n')) {
      const pattern = failurePattern(line)
      if (!pattern) continue
      if (!script.failures.has(pattern)) script.failures.set(pattern, { count: 0, sessions: new Set() })
      const failure = script.failures.get(pattern)
      failure.count++
      failure.sessions.add(call.sessionId)
    }
  }
  const result = {}
  for (const [name, script] of scripts) {
    const counts = [...script.runs.values()].sort((a, b) => a - b)
    const middle = Math.floor(counts.length / 2)
    const failures = [...script.failures].map(([pattern, item]) => ({ pattern, count: item.count, sessions: item.sessions.size }))
      .filter(item => item.count >= 3 && item.sessions >= 2)
      .sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern)).slice(0, 5)
    result[name] = { runs: counts.reduce((a, b) => a + b, 0), sessions: counts.length, medianRunsPerSession: counts.length % 2 ? counts[middle] : (counts[middle - 1] + counts[middle]) / 2, failures }
  }
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), source: { sessions: sessions.length, calls: calls.length }, scripts: result }
}

const readJson = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null

export function episodeRetro(episode, options = {}) {
  const root = path.resolve(episode)
  const dataRoot = path.resolve(options.dataRoot ?? episodeDataRoot(root))
  const runs = readRuns(root)
  let sessions = options.sessions ?? []
  if (!runs.length && !options.sessions && options.readSessions !== false) {
    const selection = options.rootSession ? { rootSession: options.rootSession } : { episode: root, episodeRelative: path.relative(dataRoot, root) }
    sessions = options.sessionDirs?.length
      ? options.sessionDirs.flatMap(dir => sessionsForCwd(dataRoot, dir, selection))
      : sessionsForCwd(dataRoot, undefined, selection)
  }
  if (options.rootSession) {
    const ids = new Set([options.rootSession.replace(/^session-/, '')])
    let changed = true
    while (changed) {
      changed = false
      for (const session of sessions) if (ids.has(session.parentId) && !ids.has(session.sessionId)) { ids.add(session.sessionId); changed = true }
    }
    sessions = sessions.filter(session => ids.has(session.sessionId))
  }
  const stats = behavior(sessions)
  const candidates = []
  const add = (name, cost, detail) => { if (cost > 0) candidates.push({ name, cost, detail }) }
  const stages = {}, codes = {}, stops = {}
  for (const run of runs) {
    if (run.kind === 'child') {
      const stage = stages[run.stage ?? 'unknown'] ??= { steps: 0, durationMs: 0, children: 0 }
      stage.steps += run.steps ?? 0; stage.durationMs += run.durationMs ?? 0; stage.children++
      if (run.stopReason) stops[run.stopReason] = (stops[run.stopReason] ?? 0) + 1
    }
    if (run.kind === 'gate') {
      for (const code of run.codes ?? []) codes[code] = (codes[code] ?? 0) + 1
      const gate = run.gate ?? 'unknown'
      stats.gateRuns[gate] = (stats.gateRuns[gate] ?? 0) + 1
      if (gate === 'check-layout' && run.sceneId) stats.layoutRounds[run.sceneId] = (stats.layoutRounds[run.sceneId] ?? 0) + 1
      if (gate !== 'check-layout') stats.reviewRounds[gate] = (stats.reviewRounds[gate] ?? 0) + 1
    }
  }
  if (!runs.length) for (const session of sessions) {
    if (!session.header.parentSession) continue
    const stage = session.header.agentPreset ?? session.header.subagent?.descriptor?.label ?? 'unknown'
    const value = stages[stage] ??= { steps: 0, durationMs: 0, children: 0 }
    value.children++
    value.steps += session.events.filter(event => event.type === 'step/start').length
    const times = session.events.map(event => event.time).filter(Number.isFinite)
    if (times.length) value.durationMs += Math.max(...times) - Math.min(...times)
  }
  if (!runs.length) for (const [script, item] of Object.entries(lessonsFromSessions(sessions).scripts)) {
    for (const failure of item.failures) add(`Gate ${script} — ${failure.pattern}`, failure.count, `${failure.count} occurrences`)
  }
  for (const [stage, value] of Object.entries(stages)) add(`Stage ${stage}`, value.steps || value.durationMs / 1000 || value.children, `${value.steps} steps, ${(value.durationMs / 1000).toFixed(1)}s, ${value.children} children`)
  for (const [code, count] of Object.entries(codes)) add(`Gate ${code}`, count, `${count} occurrences`)
  for (const [code, count] of Object.entries(runs.length ? stops : stats.stopReasons)) if (code !== 'completed') add(`Child stop ${code}`, count, `${count} child stops`)
  for (const [scene, count] of Object.entries(stats.layoutRounds)) add(`Check-layout rounds ${scene}`, count, `${count} runs`)
  for (const [gate, count] of Object.entries(stats.gateRuns)) add(`Gate runs ${gate}`, count, `${count} runs`)
  add('Inline data probes', stats.inlineDataProbes, `${stats.inlineDataProbes}/${stats.calls} calls (${(100 * stats.inlineProbeShare).toFixed(1)}%)`)
  add('Studio source reads', stats.sourceReads, `${stats.sourceReads} reads`)
  add('Path guess failures', stats.pathGuessFailures, `${stats.pathGuessFailures} failed reads`)
  add('Agent polling', stats.waitAgentPolls + stats.listAgentPolls, `${stats.waitAgentPolls} waits, ${stats.listAgentPolls} lists`)
  const historyDir = path.join(root, 'review/cue-review-history')
  const history = fs.existsSync(historyDir) ? fs.readdirSync(historyDir).filter(name => name.endsWith('.json')).map(name => readJson(path.join(historyDir, name))).sort((a, b) => (a.round ?? 0) - (b.round ?? 0)) : []
  const first = history[0] ?? readJson(path.join(root, 'qa/cue-review.json'))
  const cueRows = first?.round === 1 ? first.rows ?? [] : []
  const cueFails = cueRows.filter(row => row.status === 'FAIL')
  const late = cueFails.filter(row => loadLanguagePack(episodeLanguage(root)).cueTimingTerms.test(JSON.stringify([row.timingObservation, row.visual, row.findings])) || (Number.isFinite(row.observedAtSec) && row.clipStartSec + row.observedAtSec - row.cueAbsoluteSec > 0.8))
  add('First-round cue failures', cueFails.length, `${cueFails.length}/${cueRows.length} failed; ${late.length} late`)
  add('Cue late failures', late.length, `${late.length} first-round late cues`)
  const map = readJson(path.join(root, 'throughline-map.json'))
  const content = {}
  if (Array.isArray(map?.sections)) {
    content.sections = map.sections.length
    const key = map.sections.findIndex(row => row.role === 'key')
    if (key >= 0) {
      const narrationFile = path.join(root, 'narration.md')
      const paragraphs = fs.existsSync(narrationFile) ? spokenView(fs.readFileSync(narrationFile, 'utf8'), map).paragraphs : []
      const words = map.sections.map(row => paragraphs.filter(p => p.sectionId === row.sectionId).reduce((sum, p) => sum + p.text.trim().split(/\s+/).length, 0))
      const total = words.reduce((a, b) => a + b, 0)
      if (total) content.postKeyShare = words.slice(key + 1).reduce((a, b, i) => a + (map.sections[key + i + 1].role === 'payoff' ? 0 : b), 0) / total
    }
  }
  if (Array.isArray(map?.cut)) content.cuts = map.cut.length
  const gateDir = path.join(root, 'qa/agent-gates')
  const receipts = fs.existsSync(gateDir) ? fs.readdirSync(gateDir).filter(name => name.endsWith('.json')).map(name => readJson(path.join(gateDir, name))) : []
  const findings = receipts.flatMap(receipt => receipt?.findings ?? [])
  content.studentGaps = findings.filter(item => item.severity === 'gap').length
  const review = readJson(path.join(root, 'narration-review.json'))
  content.loadWarnings = [...findings, ...(review?.findings ?? [])].filter(item => String(item.code ?? '').startsWith('load.') && (item.severity === 'warn' || item.severity === 'warning')).length
  add('Student gaps', content.studentGaps, `${content.studentGaps} gaps`)
  add('Listener load warnings', content.loadWarnings, `${content.loadWarnings} warnings`)
  const regressionFile = path.join(dataRoot, 'library/regressions.jsonl')
  const labels = {}
  if (fs.existsSync(regressionFile)) for (const line of fs.readFileSync(regressionFile, 'utf8').split('\n').filter(Boolean)) {
    const row = JSON.parse(line)
    if (row.kind && row.episode) (labels[row.kind] ??= new Set()).add(row.episode)
  }
  for (const [label, episodes] of Object.entries(labels)) if (episodes.size >= 2) add(`Recurring feedback ${label}`, episodes.size, `${episodes.size} episodes; review structure/listener-load thresholds`)
  candidates.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name))
  const summary = { episode: path.relative(dataRoot, root), at: new Date().toISOString(), source: runs.length ? 'runs' : 'sessions', runs: runs.length, behavior: stats, stages, content, cue: { firstRound: cueRows.length, failed: cueFails.length, late: late.length }, candidates }
  const lines = ['# Production retrospective', '', `Episode: ${summary.episode}`, `Source: ${summary.source}`, '', '## Code-tightening candidates', '', ...(candidates.length ? candidates.map((item, i) => `${i + 1}. **${item.name}** — ${item.detail} (cost: ${item.cost.toFixed(1)})`) : ['No measured candidates.']), '', '## Content', '', ...Object.entries(content).map(([name, value]) => `- ${name}: ${value}`), '', '## Behavior', '', `- Steps: ${stats.steps}; duration: ${stats.durationSec}s`, `- Inline probe share: ${(100 * stats.inlineProbeShare).toFixed(1)}%`, `- Child stop reasons: ${JSON.stringify(runs.length ? stops : stats.stopReasons)}`, `- Retries: ${JSON.stringify(stats.retries)}`, `- Check-layout rounds: ${JSON.stringify(stats.layoutRounds)}`, `- Review rounds: ${JSON.stringify(stats.reviewRounds)}`, `- First-round cue fails: ${cueFails.length}/${cueRows.length}; late: ${late.length}`, '']
  return { summary, markdown: lines.join('\n') }
}

export function writeEpisodeRetro(episode, options = {}) {
  const result = episodeRetro(episode, options)
  const out = path.resolve(options.out ?? path.join(episode, 'reports/retro.md'))
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, result.markdown)
  if (options.append !== false) {
    const dataRoot = path.resolve(options.dataRoot ?? episodeDataRoot(path.resolve(episode)))
    const target = path.join(dataRoot, 'library/retro.jsonl')
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.appendFileSync(target, `${JSON.stringify(result.summary)}\n`)
  }
  return { ...result, path: out }
}

function main(args) {
  const dirs = []
  let dataRoot, out, episode, rootSession, json = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help') { console.log(usage); return }
    if (arg === '--json') { json = true; continue }
    if (['--sessions', '--data-root', '--out', '--root-session'].includes(arg) && args[i + 1] && !args[i + 1].startsWith('--')) {
      const value = args[++i]
      if (arg === '--sessions') dirs.push(value)
      else if (arg === '--data-root') dataRoot = value
      else if (arg === '--root-session') rootSession = value
      else out = value
      continue
    }
    if (!arg.startsWith('-') && !episode) { episode = arg; continue }
    throw new Error(`Invalid argument ${arg}; provide a value for each option.\n${usage}`)
  }
  if (episode) {
    for (const dir of dirs) if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Sessions directory not found: ${dir}`)
    const result = writeEpisodeRetro(episode, { dataRoot, out, rootSession, sessionDirs: dirs, append: !out })
    console.log(json ? JSON.stringify(result.summary, null, 2) : result.markdown)
    return
  }
  dataRoot = resolveDataRoot({ dataRoot }).dataRoot
  for (const dir of dirs) if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Sessions directory not found: ${dir}; supply an existing directory with --sessions.`)
  const sessions = dirs.length ? dirs.flatMap(dir => readSessions(dir)) : sessionsForCwd(dataRoot)
  const lessons = lessonsFromSessions(sessions)
  const destination = path.resolve(out ?? path.join(dataRoot, 'library/lessons.json'))
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, `${JSON.stringify(lessons, null, 2)}\n`)
  if (json) console.log(JSON.stringify(lessons, null, 2))
  else {
    console.log(`Lessons from ${lessons.source.sessions} sessions and ${lessons.source.calls} studio calls → ${destination}`)
    for (const [name, script] of Object.entries(lessons.scripts)) {
      if (!script.failures.length) continue
      console.log(`\n${name}: ${script.runs} runs in ${script.sessions} sessions (median ${script.medianRunsPerSession})`)
      for (const failure of script.failures) console.log(`  ${failure.count} occurrences / ${failure.sessions} sessions: ${failure.pattern}`)
    }
  }
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { main(process.argv.slice(2)) } catch (error) { console.error(`retro: ${error.message}`); process.exitCode = 1 }
}
