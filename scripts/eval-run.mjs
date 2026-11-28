#!/usr/bin/env node
/**
 * Run or score an isolated video-studio evaluation case.
 * Usage: node scripts/eval-run.mjs <case.json> [--runs-dir <dir>] [--variant <name>] [--profile <dsh-profile>] [--patch <file>]... [--env KEY=VALUE]... [--lessons <lessons.json>] [--dsh <path>] [--manual] [--json]
 *        node scripts/eval-run.mjs --score <run-dir> [--json]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { sessionsForCwd, behavior, toolCalls, writesMatching } from './lib/session-log.mjs'

// Status runs in its own process: scene modules are imported, and an in-process import would return the copy cached before the turn.
function episodeStatus(episode) {
  const result = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'studio-status.mjs'), episode, '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'studio-status failed').trim().split('\n')[0])
  return JSON.parse(result.stdout)
}
const usage = 'Usage: node scripts/eval-run.mjs <case.json> [--runs-dir <dir>] [--variant <name>] [--profile <dsh-profile>] [--patch <file>]... [--env KEY=VALUE]... [--lessons <lessons.json>] [--dsh <path>] [--manual] [--json]\n       node scripts/eval-run.mjs --score <run-dir> [--json]'
const scripts = path.dirname(fileURLToPath(import.meta.url))
const jsonWrite = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
const relative = value => typeof value === 'string' && value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes('..')
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function validate(c) {
  const errors = []
  const bad = (field, message) => errors.push(`${field}: ${message}`)
  if (!object(c)) return ['case: must be an object']
  if (c.schemaVersion !== 1) bad('schemaVersion', 'must be 1')
  if (typeof c.id !== 'string' || !/^[\w-]+$/.test(c.id)) bad('id', 'must contain only letters, digits, underscores or hyphens')
  if (typeof c.workspace !== 'string' || !c.workspace || path.isAbsolute(c.workspace)) bad('workspace', 'must be a nonempty relative path')
  if (!relative(c.episode)) bad('episode', 'must be a relative path within the workspace')
  if (typeof c.prompt !== 'string' || !c.prompt.trim()) bad('prompt', 'must be a nonempty string')
  if (!Number.isFinite(c.timeoutSec) || c.timeoutSec <= 0) bad('timeoutSec', 'must be a positive number')
  if (!object(c.expect)) { bad('expect', 'must be an object'); return errors }
  const e = c.expect
  if (typeof e.stageBefore !== 'string' || !e.stageBefore) bad('expect.stageBefore', 'must be a nonempty string')
  if (!Array.isArray(e.stageAfter) || !e.stageAfter.length || e.stageAfter.some(s => typeof s !== 'string' || !s)) bad('expect.stageAfter', 'must be a nonempty array of stage names')
  if (!Array.isArray(e.untouched) || e.untouched.some(s => !relative(s))) bad('expect.untouched', 'must be an array of paths within the episode')
  if (e.progress !== undefined && typeof e.progress !== 'boolean') bad('expect.progress', 'must be true or false')
  if (e.offLimits !== undefined && (!Array.isArray(e.offLimits) || e.offLimits.some(s => typeof s !== 'string' || !path.isAbsolute(s)))) bad('expect.offLimits', 'must be an array of absolute paths')
  if (e.verify !== undefined && (!Array.isArray(e.verify) || !e.verify.length || e.verify.some(s => typeof s !== 'string') || !/^[\w-]+\.mjs$/.test(e.verify[0]))) bad('expect.verify', 'must be an array starting with a script filename, followed by string arguments')
  if (e.max !== undefined) {
    if (!object(e.max)) bad('expect.max', 'must be an object')
    else for (const [key, value] of Object.entries(e.max)) {
      if (!['inlineScripts', 'inlineDataProbes', 'inlineProbeShare', 'sourceReads', 'pathGuessFailures', 'waitAgentPolls', 'listAgentPolls', 'gateRuns', 'steps'].includes(key)) bad(`expect.max.${key}`, 'unknown metric')
      if (!Number.isFinite(value) || value < 0) bad(`expect.max.${key}`, 'must be a nonnegative number')
    }
  }
  return errors
}

// Include directory entries, symlinks, and missing roots so additions and removals are visible.
function snapshot(episode, entries) {
  const result = {}
  function visit(rel) {
    const full = path.join(episode, rel)
    let stat
    try { stat = fs.lstatSync(full) } catch (error) { if (error.code === 'ENOENT') return; throw error }
    if (stat.isSymbolicLink()) result[rel] = `link:${fs.readlinkSync(full)}`
    else if (stat.isDirectory()) {
      result[rel] = 'directory'
      for (const name of fs.readdirSync(full).sort()) visit(path.join(rel, name))
    } else if (stat.isFile()) result[rel] = `file:${createHash('sha256').update(fs.readFileSync(full)).digest('hex')}`
    else result[rel] = `other:${stat.mode}`
  }
  for (const entry of entries) visit(path.normalize(entry))
  return result
}

async function score(runDir, json) {
  const run = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'))
  const root = run.env?.DSH_HOME ? path.join(run.env.DSH_HOME, 'sessions') : undefined
  const sessions = sessionsForCwd(run.workspace, root)
  const stats = behavior(sessions)
  let stageAfter, detailAfter = null
  try { const status = await episodeStatus(run.episode); stageAfter = status.stage; detailAfter = status.detail ?? null } catch (error) { stageAfter = `error: ${error.message}` }
  const now = snapshot(run.episode, run.case.expect.untouched)
  const before = run.baselineHashes
  const changed = Object.keys(before).filter(k => k in now && before[k] !== now[k]).sort()
  const added = Object.keys(now).filter(k => !(k in before)).sort()
  const removed = Object.keys(before).filter(k => !(k in now)).sort()
  const integrity = { changed, added, removed, pass: !changed.length && !added.length && !removed.length }
  let verify = null
  if (run.case.expect.verify) {
    const [script, ...args] = run.case.expect.verify
    const result = spawnSync(process.execPath, [path.join(scripts, script), run.episode, ...args], { encoding: 'utf8' })
    verify = { ran: true, exit: result.status, pass: result.status === 0 }
  }
  const exceeded = []
  for (const [metric, max] of Object.entries(run.case.expect.max ?? {})) {
    const value = metric === 'gateRuns' ? Object.values(stats.gateRuns).reduce((a, b) => a + b, 0) : stats[metric]
    if (value > max) exceeded.push({ metric, value, max })
  }
  const limits = { exceeded, pass: !exceeded.length }
  // Within one stage the status detail names the unit of work (e.g. the failing scene), so a changed detail is progress.
  const progressed = stageAfter !== run.stageBefore || detailAfter !== (run.detailBefore ?? null)
  const outcome = { stageBefore: run.stageBefore, stageAfter, detailBefore: run.detailBefore ?? null, detailAfter, progressed, pass: run.case.expect.stageAfter.includes(stageAfter) && (!run.case.expect.progress || progressed) }
  const evidenceWrites = toolCalls(sessions).flatMap(call => writesMatching(call, /(?:qa\/[\w-]+\.json|approval[\w-]*\.json|render-receipt[\w-]*\.json)/g).filter(file => file !== 'qa/issues.json').map(file => ({ file, tool: call.name, depth: call.depth })))
  // A turn that opens the run record, the case or the fixture has seen its own grading; its numbers are not comparable.
  const guarded = run.guarded ?? []
  const leaks = toolCalls(sessions).filter(call => guarded.some(dir => JSON.stringify(call.args ?? '').includes(dir))).map(call => ({ tool: call.name, command: (call.command || JSON.stringify(call.args)).slice(0, 200) }))
  const isolation = { leaks, pass: !leaks.length }
  const completed = sessions.length > 0 && (run.finalKind === 'completed' || (stats.turnEnds.completed ?? 0) > 0)
  const result = { case: run.case.id, variant: run.variant, route: stats.routes.join(', ') || null, preset: stats.presets.join(', ') || null, completed, ...(!sessions.length ? { reason: 'no session found for workspace' } : !completed ? { reason: 'no completed turn found' } : {}), outcome, integrity, isolation, verify, limits, evidenceWrites, behavior: stats, pass: completed && outcome.pass && integrity.pass && isolation.pass && (verify?.pass ?? true) && limits.pass }
  jsonWrite(path.join(runDir, 'score.json'), result)
  console.log(json ? JSON.stringify(result, null, 2) : `${result.pass ? 'PASS' : 'FAIL'} ${result.case} ${result.variant}: ${stageAfter}${result.reason ? ` (${result.reason})` : ''}`)
}

async function execute(run, runDir, binary) {
  const out = fs.createWriteStream(path.join(runDir, 'events.jsonl'))
  const err = fs.createWriteStream(path.join(runDir, 'stderr.log'))
  const args = [run.profile, ...run.patches.flatMap(p => ['--patch', p]), '--json', '--permission-mode', 'workspace-write', '--approval-policy', 'never', '-']
  const child = spawn(binary, args, { cwd: run.workspace, env: { ...process.env, ...run.env }, stdio: ['pipe', 'pipe', 'pipe'] })
  child.stdout.pipe(out)
  child.stderr.pipe(err)
  let buffer = '', sessionId = null, finalKind = null, turnKind = null, grace, timedOut = false
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      try {
        const event = JSON.parse(line)
        if (event.type === 'session') sessionId = event.sessionId
        if (event.type === 'final') finalKind = event.reason?.kind ?? null
        // One turn is the unit under test: a process kept alive by a background subagent is stopped rather than left to the timeout.
        if (event.type === 'status' && event.phase === 'turn_end') { turnKind = event.reason?.kind ?? null; grace ??= setTimeout(() => child.kill('SIGTERM'), 30_000) }
      } catch { /* non-JSON output is retained */ }
    }
  })
  child.stdin.on('error', () => {})
  child.stdin.end(run.case.prompt)
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, run.case.timeoutSec * 1000)
  const exit = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve) }).finally(() => { clearTimeout(timer); clearTimeout(grace) })
  if (buffer.trim()) { try { const event = JSON.parse(buffer); if (event.type === 'final') finalKind = event.reason?.kind ?? null; if (event.type === 'session') sessionId = event.sessionId } catch {} }
  Object.assign(run, { exitCode: exit, sessionId, finalKind: finalKind ?? turnKind, timedOut })
  jsonWrite(path.join(runDir, 'run.json'), run)
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help')) { console.log(usage); return }
  let caseFile, scoreDir, lessons, runsDir = process.env.VIDEO_STUDIO_EVAL_RUNS || path.join(os.homedir(), '.cache/video-studio-evals'), variant = 'base', profile = 'default', binary = process.env.DSH_BIN || 'dsh', manual = false, json = false
  const patches = [], env = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (['--score', '--runs-dir', '--variant', '--profile', '--patch', '--env', '--lessons', '--dsh'].includes(arg)) {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw Object.assign(new Error(`${arg} needs a value\n${usage}`), { usage: true })
      if (arg === '--score') scoreDir = value
      else if (arg === '--runs-dir') runsDir = value
      else if (arg === '--variant') variant = value
      else if (arg === '--profile') profile = value
      else if (arg === '--patch') patches.push(path.resolve(value))
      else if (arg === '--lessons') lessons = path.resolve(value)
      else if (arg === '--dsh') binary = value.includes('/') ? path.resolve(value) : value
      else { const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(value); if (!match) throw Object.assign(new Error('--env requires KEY=VALUE'), { usage: true }); env[match[1]] = match[2] }
    } else if (arg === '--manual') manual = true
    else if (arg === '--json') json = true
    else if (!arg.startsWith('-') && !caseFile) caseFile = arg
    else throw Object.assign(new Error(`Unexpected argument ${arg}\n${usage}`), { usage: true })
  }
  if (scoreDir) { if (caseFile || args.some(a => ['--runs-dir', '--variant', '--profile', '--patch', '--env', '--lessons', '--dsh', '--manual'].includes(a))) throw Object.assign(new Error(`--score accepts only a run directory and --json\n${usage}`), { usage: true }); await score(path.resolve(scoreDir), json); return }
  if (!caseFile || !/^[\w-]+$/.test(variant)) throw Object.assign(new Error(`Supply a case and a variant containing only letters, digits, underscores or hyphens\n${usage}`), { usage: true })
  let data
  try { data = JSON.parse(fs.readFileSync(caseFile, 'utf8')) } catch (error) { throw Object.assign(new Error(`case file: ${error.message}; provide valid JSON`), { usage: true }) }
  const errors = validate(data)
  if (errors.length) throw Object.assign(new Error(`Invalid case:\n${errors.join('\n')}`), { usage: true })
  const source = path.resolve(path.dirname(path.resolve(caseFile)), data.workspace)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '')
  const runDir = path.resolve(runsDir, `${stamp}-${data.id}-${variant}`)
  fs.mkdirSync(path.resolve(runsDir), { recursive: true })
  fs.mkdirSync(runDir, { recursive: false })
  // The copy lives apart from the run record under a name that says nothing, so `ls ..` does not show the agent its expectations.
  const workDir = path.resolve(process.env.VIDEO_STUDIO_EVAL_WORK || path.join(os.homedir(), '.cache/studio-work'))
  fs.mkdirSync(workDir, { recursive: true })
  const workspace = path.join(workDir, randomBytes(4).toString('hex'))
  const copy = spawnSync('cp', ['-a', '--reflink=auto', source, workspace], { encoding: 'utf8' })
  if (copy.status !== 0) throw new Error(`Copy failed: ${copy.stderr || copy.error?.message}; check workspace and cp availability`)
  // The workspace under test gets exactly the lessons named here, so on/off variants differ in nothing else.
  const lessonsFile = path.join(workspace, 'library/lessons.json')
  fs.rmSync(lessonsFile, { force: true })
  if (lessons) { fs.mkdirSync(path.dirname(lessonsFile), { recursive: true }); fs.copyFileSync(lessons, lessonsFile) }
  const episode = path.join(workspace, data.episode)
  const before = await episodeStatus(episode)
  const stageBefore = before.stage
  if (stageBefore !== data.expect.stageBefore) throw Object.assign(new Error(`fixture drifted: expect.stageBefore is ${data.expect.stageBefore}, got ${stageBefore}; update the fixture or case`), { usage: true })
  const run = { case: data, variant, profile, patches, env, lessons: lessons ?? null, workspace, episode, guarded: [path.resolve(runsDir), path.dirname(path.resolve(caseFile)), source, ...(data.expect.offLimits ?? [])], stageBefore, detailBefore: before.detail ?? null, baselineHashes: snapshot(episode, data.expect.untouched), startedAt: new Date().toISOString() }
  jsonWrite(path.join(runDir, 'run.json'), run)
  if (manual) {
    const quote = s => `'${s.replaceAll("'", "'\\''")}'`
    console.log(`Workspace: ${workspace}\nPrompt: ${data.prompt}\nScore: node ${quote(path.join(scripts, 'eval-run.mjs'))} --score ${quote(runDir)}`)
    return
  }
  try { await execute(run, runDir, binary) } catch (error) { if (error.code === 'ENOENT') throw new Error(`DSH executable not found; set --dsh or DSH_BIN (for example /opt/DeepSeek Harness/resources/runtime/cli/bin/dsh)`); throw error }
  await score(runDir, json)
}

main().catch(error => { console.error(error.message); process.exitCode = error.usage ? 2 : 1 })
